import {
  Injectable,
  Logger,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { CreateOrderDto, CreateGuestOrderDto } from './dto/create-order.dto';
import { CreateManualOrderDto } from './dto/create-manual-order.dto';
import { UpdateOrderDto } from './dto/update-order.dto';
import { EditOrderDetailsDto } from './dto/edit-order-details.dto';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { ShippingService } from '../shipping/shipping.service';
import { DiscountsService } from '../discounts/discounts.service';
import { ReviewTokenService } from '../reviews/review-token.service';
import { OrderStatus, Prisma } from '@prisma/client';
import { parseCustomText, parsePetName } from './custom-text';
import { parseCustomColors } from './custom-colors';
import * as bcrypt from 'bcrypt';

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailService: MailService,
    private readonly shippingService: ShippingService,
    private readonly discountsService: DiscountsService,
    private readonly reviewToken: ReviewTokenService,
  ) { }

  /**
   * Destinatario de la guia cuando la direccion no lo trae.
   *
   * Las direcciones guardadas en la cuenta no tienen nombre (el modelo Address
   * no lo guarda), asi que los pedidos de clientes con sesion llegan sin
   * `first_name`. Se completa con el nombre de la cuenta; si la direccion ya
   * trae nombre, se respeta tal cual.
   */
  private recipientFallback(
    addr: { first_name?: string; last_name?: string } | undefined,
    accountName: string | null | undefined,
  ): { first_name?: string; last_name?: string } {
    if (addr?.first_name?.trim()) return {};
    const [first = '', ...rest] = (accountName || '').trim().split(/\s+/);
    if (!first) return {};
    return { first_name: first, last_name: addr?.last_name || rest.join(' ') };
  }

  /**
   * Envia un correo dejando rastro de si salio o no.
   *
   * Antes estas llamadas iban sueltas, sin `await` ni `catch`: si el SMTP
   * fallaba, la promesa se rechazaba en el vacio y no quedaba ni una linea en
   * los logs, asi que un cliente sin correo de confirmacion era imposible de
   * diagnosticar. Se espera el envio a proposito (el pedido ya esta guardado,
   * lo unico que se demora es la respuesta) y el error se traga: que falle un
   * correo no puede tumbar una orden que ya se cobro.
   */
  private async sendMail(
    descripcion: string,
    envio: Promise<unknown>,
  ): Promise<void> {
    try {
      await envio;
      this.logger.log(`Correo enviado: ${descripcion}`);
    } catch (error) {
      this.logger.error(`FALLO el correo: ${descripcion}`, error as any);
    }
  }

  /**
   * Calcula el descuento de un cupón sobre los items ya valorados por el
   * servidor. Replica la logica que el checkout muestra al cliente, pero es
   * esta la autoritativa: `order.total` debe ser exactamente lo que se cobra,
   * porque el webhook de Wompi compara contra ese valor.
   *
   * Devuelve 0 si el cupón no existe o no es válido: el pedido sigue su curso
   * a precio lleno en vez de fallar el checkout completo.
   */
  private async resolveCouponDiscount(
    couponCode: string | undefined,
    items: { productId: string; quantity: number; price: number }[],
  ): Promise<{ amount: number; discountId?: string }> {
    if (!couponCode) return { amount: 0 };

    let discount: any;
    try {
      discount = await this.discountsService.validateCoupon(couponCode);
    } catch {
      return { amount: 0 };
    }

    // Si el cupón apunta a productos o colecciones concretas, solo esos items
    // suman para el descuento.
    const targetIds = new Set<string>([
      ...(discount.products?.map((p: any) => p.id) ?? []),
      ...(discount.collections?.flatMap(
        (c: any) => c.products?.map((p: any) => p.id) ?? [],
      ) ?? []),
    ]);

    const applicable = targetIds.size
      ? items
          .filter((i) => targetIds.has(i.productId))
          .reduce((sum, i) => sum + i.price * i.quantity, 0)
      : items.reduce((sum, i) => sum + i.price * i.quantity, 0);

    if (applicable === 0) return { amount: 0 };

    const amount =
      discount.type === 'PERCENTAGE'
        ? applicable * (discount.value / 100)
        : Math.min(applicable, discount.value);

    return { amount, discountId: discount.id };
  }

  async createManualOrder(dto: CreateManualOrderDto) {
    const { userId, customerName, customerPhone, customerEmail, address, city, state, items, paymentMethod, shippingCost, discount, notes } = dto;

    // Si el admin eligió un cliente existente, la orden va a ese usuario: así
    // no se duplica cuando, por ejemplo, ahora escribe desde otro número.
    let user = userId
      ? await this.prisma.user.findUnique({ where: { id: userId } })
      : null;
    if (userId && !user) {
      throw new BadRequestException('El cliente seleccionado ya no existe.');
    }

    // Buscar o crear usuario. Si no hay email, generamos uno interno por teléfono.
    const emailKey = customerEmail || `wa_${customerPhone.replace(/\D/g, '')}@whatsapp.nimvu`;
    if (!user) user = await this.prisma.user.findUnique({ where: { email: emailKey } });

    if (!user) {
      const hashedPassword = await bcrypt.hash(Math.random().toString(36).slice(-10), 10);
      user = await this.prisma.user.create({
        data: {
          email: emailKey,
          password: hashedPassword,
          name: customerName,
          role: 'USER',
          addresses: {
            create: [{
              street: address,
              city,
              state,
              zip: '',
              country: 'Colombia',
              phone: customerPhone,
            }],
          },
        },
      });
    }

    // Calcular total y construir items sin validar stock (orden administrativa)
    let total = 0;
    const orderItemsData: { productId: string; variantId?: string; variantName?: string; quantity: number; price: number }[] = [];

    await this.prisma.$transaction(async (tx) => {
      for (const item of items) {
        // Snapshot del nombre de la variante
        let variantName: string | undefined;
        if (item.variantId) {
          const variant = await tx.variant.findUnique({ where: { id: item.variantId }, select: { name: true } });
          variantName = variant?.name;
        }

        total += item.price * item.quantity;
        orderItemsData.push({
          productId: item.productId,
          variantId: item.variantId,
          variantName,
          quantity: item.quantity,
          price: item.price,
        });

        // Descontar stock para mantener inventario preciso
        if (item.variantId) {
          await tx.variant.update({
            where: { id: item.variantId },
            data: { stock: { decrement: item.quantity } },
          });
        } else {
          await tx.product.update({
            where: { id: item.productId },
            data: { stock: { decrement: item.quantity } },
          });
        }
      }
    });

    const appliedDiscount = Math.max(0, discount || 0);
    const finalTotal = Math.max(0, total + (shippingCost || 0) - appliedDiscount);
    const shippingAddress = {
      first_name: customerName.split(' ')[0] || customerName,
      last_name: customerName.split(' ').slice(1).join(' ') || '',
      address_1: address,
      city,
      province: state,
      country_code: 'CO',
      phone: customerPhone,
      shippingCost: shippingCost || 0,
      discount: appliedDiscount,
      ...(notes ? { notes } : {}),
    };

    const order = await this.prisma.order.create({
      data: {
        userId: user.id,
        total: finalTotal,
        paymentMethod: paymentMethod || 'WHATSAPP',
        shippingAddress,
        items: { create: orderItemsData },
      },
      include: {
        items: { include: { product: { select: { name: true, images: true } }, variant: { select: { name: true, images: true } } } },
        user: { select: { id: true, email: true, name: true } },
      },
    });

    return order;
  }

  async createGuestOrder(createGuestOrderDto: CreateGuestOrderDto) {
    const { email, items, paymentId, paymentMethod, shippingAddress, shippingCost, couponCode } = createGuestOrderDto;

    // Verificar si el usuario ya existe
    let user = await this.prisma.user.findUnique({ where: { email } });
    let isNewUser = false;
    let generatedPassword = '';

    if (!user) {
      // Si no existe, crear usuario
      isNewUser = true;
      generatedPassword = Math.random().toString(36).slice(-8); // simple 8 char password
      const hashedPassword = await bcrypt.hash(generatedPassword, 10);
      
      const addr = shippingAddress as any;
      const nameFromAddress = addr.first_name ? `${addr.first_name} ${addr.last_name || ''}`.trim() : 'Invitado';

      user = await this.prisma.user.create({
        data: {
          email,
          password: hashedPassword,
          name: nameFromAddress,
          role: 'USER',
          addresses: {
            create: [
              {
                street: addr.address_1 || '',
                city: addr.city || '',
                state: addr.province || '',
                zip: addr.postal_code || '',
                country: 'Colombia',
                phone: addr.phone || '',
              }
            ]
          }
        }
      });
    }

    // Delegation to standard order creation using the existing method context,
    // avoiding code duplication of the large logic block.
    const createOrderDto: CreateOrderDto = {
      items,
      paymentId,
      paymentMethod,
      shippingAddress,
      shippingCost,
      couponCode,
    };

    const order = await this.create(createOrderDto, user.id);

    // Send emails: the standard create method already sends order confirmation and admin alert.
    // If it's a new user, we also send the guest welcome email.
    if (isNewUser) {
      await this.sendMail(
        `bienvenida de invitado a ${user.email}`,
        this.mailService.sendGuestWelcome(user, generatedPassword),
      );
    }

    return order;
  }

  // userId llega aparte, siempre desde una fuente confiable (el JWT del
  // controller, o el usuario resuelto en createGuestOrder).
  async create(createOrderDto: CreateOrderDto, userId: string) {
    const {
      items,
      paymentId,
      paymentMethod,
      shippingAddress,
      shippingCost,
      couponCode,
    } = createOrderDto;

    // 1. Validate User exists
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    // 2. Transaction: Validate Stock -> Calculate Total -> Create Order -> Decrement Stock
    const order = await this.prisma.$transaction(async (tx) => {
      let total = 0;
      const orderItemsData: {
        productId: string;
        quantity: number;
        price: number;
        variantId?: string;
        variantName?: string;
        customText?: string;
        customColors?: Prisma.InputJsonValue;
      }[] = [];
      // La paleta se carga solo si algun producto del pedido tiene colores.
      let activePalette: { id: string; name: string; hex: string }[] | undefined;
      // 2. Validate Items & Calculate Total
      for (const item of createOrderDto.items) {
        const product = await tx.product.findUnique({
          where: { id: item.productId },
          include: { variants: true },
        });

        if (!product) {
          throw new NotFoundException(
            `Product with ID ${item.productId} not found`,
          );
        }

        let price = product.price;

        // La frase solo existe en productos personalizables: ahi es
        // obligatoria, y en cualquier otro se descarta aunque el cliente la
        // mande. Se valida antes de tocar el stock.
        const customText = !product.isCustomizable
          ? undefined
          : product.customKind === 'PET_BOWL'
            ? parsePetName(item.customText, product.name)
            : parseCustomText(item.customText, product.name);

        if (product.colorParts.length > 0 && !activePalette) {
          activePalette = await tx.filamentColor.findMany({
            where: { isActive: true },
            select: { id: true, name: true, hex: true },
          });
        }
        const customColors = parseCustomColors(
          item.customColors,
          product,
          activePalette ?? [],
        );

        // Handle Variant Logic
        if (item.variantId) {
          const variant = product.variants.find((v) => v.id === item.variantId);
          if (!variant) {
            throw new NotFoundException(
              `Variant with ID ${item.variantId} not found for product ${product.name}`,
            );
          }
          if (variant.stock < item.quantity) {
            throw new BadRequestException(
              `Insufficient stock for variant ${variant.name} of product ${product.name}`,
            );
          }
          if (variant.price) {
            price = variant.price;
          }

          // Decrement Variant Stock
          await tx.variant.update({
            where: { id: variant.id },
            data: { stock: { decrement: item.quantity } },
          });
        } else {
          // Handle Base Product Logic
          if (product.stock < item.quantity) {
            throw new BadRequestException(
              `Insufficient stock for product ${product.name}`,
            );
          }
          // Decrement Product Stock
          await tx.product.update({
            where: { id: product.id },
            data: { stock: { decrement: item.quantity } },
          });
        }

        // --- B2B vs Normal User Price Logic ---
        const isB2B = user.role === 'B2B' && user.isB2BApproved;

        if (isB2B) {
          // B2B Global Percentage Logic
          if (item.quantity >= 200) {
            price = price * 0.75; // 25% discount
          } else if (item.quantity >= 50) {
            price = price * 0.80; // 20% discount
          } else if (item.quantity >= 12) {
            price = price * 0.90; // 10% discount
          }
        } else {
          // Normal users logic - respects standard discounts if no variant override
          // Or applies product discountPrice if it exists and is valid
          const now = new Date();
          if (
            product.discountPrice &&
            product.discountEndDate &&
            now <= product.discountEndDate &&
            !item.variantId // Typically discounts apply to base products, unless variant has one
          ) {
            price = product.discountPrice;
          }
        }

        // Snapshot del nombre de la variante al momento de la compra
        const variantName = item.variantId
          ? product.variants.find((v) => v.id === item.variantId)?.name
          : undefined;

        total += price * item.quantity;
        orderItemsData.push({
          productId: item.productId,
          variantId: item.variantId,
          variantName,
          customText,
          customColors: customColors as unknown as Prisma.InputJsonValue | undefined,
          quantity: item.quantity,
          price: price,
        });
      }

      // Recalcular el envío de forma autoritativa en el servidor a partir del
      // subtotal calculado aquí: aplica envío gratis sobre el umbral y usa la
      // tarifa configurada para la ubicación. Así el cliente no puede falsear
      // el costo de envío (p. ej. forzar $0 sin alcanzar el umbral).
      const addr = shippingAddress as any;
      const effectiveShippingCost = await this.shippingService.resolveShippingCost({
        subtotal: total,
        country: addr?.country || addr?.country_code || 'Colombia',
        state: addr?.province || addr?.state,
        city: addr?.city,
        fallback: shippingCost,
      });

      // El cupón se revalida aquí, no se confía en el monto del cliente.
      const coupon = await this.resolveCouponDiscount(couponCode, orderItemsData);
      const finalTotal = Math.max(
        0,
        total - coupon.amount + effectiveShippingCost,
      );

      if (coupon.discountId) {
        await tx.discount.update({
          where: { id: coupon.discountId },
          data: { usedCount: { increment: 1 } },
        });
      }

      const addressWithShipping = {
        ...addr,
        ...this.recipientFallback(addr, user.name),
        shippingCost: effectiveShippingCost,
        ...(coupon.amount > 0
          ? { couponCode, discount: coupon.amount }
          : {}),
      };

      // Create Order
      return tx.order.create({
        data: {
          userId,
          total: finalTotal,
          paymentId,
          paymentMethod, // Inherited newly parsed tracking prop
          shippingAddress: addressWithShipping, // Save validated address snapshot
          items: {
            create: orderItemsData,
          },
        },
        include: {
          items: {
            include: {
              product: { select: { name: true, images: true } },
              variant: { select: { name: true, images: true } },
            },
          },
        },
      });
    });

    // Send emails ONLY if it is Cash On Delivery, otherwise wait for Wompi payment confirmation
    if (paymentMethod === 'CASH_ON_DELIVERY') {
      await this.sendMail(
        `confirmacion de la orden ${order.id} (contraentrega) a ${user.email}`,
        this.mailService.sendOrderConfirmation(user, order),
      );
      await this.sendMail(
        `aviso al admin de la orden ${order.id}`,
        this.mailService.sendAdminOrderAlert(user, order),
      );
    }

    return order;
  }

  // Los casos de postventa llevan notas internas y atribucion de culpa, asi
  // que solo se adjuntan cuando quien consulta es un admin.
  findAll(userId?: string) {
    const where = userId ? { userId } : {};
    const isAdminRequest = !userId;
    return this.prisma.order.findMany({
      where,
      include: {
        items: { include: { product: true, variant: true } },
        user: { select: { id: true, email: true, name: true, taxId: true } },
        ...(isAdminRequest
          ? { postSaleCases: { include: { items: true } } }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  findOne(id: string, includePostSale = false) {
    return this.prisma.order.findUnique({
      where: { id },
      include: {
        items: { include: { product: true, variant: true } },
        user: { select: { id: true, email: true, name: true, taxId: true } },
        ...(includePostSale
          ? { postSaleCases: { include: { items: true } } }
          : {}),
      },
    });
  }

  /**
   * Estado del pago para la pagina de regreso de Wompi. Se reduce a tres
   * valores para no exponer el flujo interno (PACKED, SHIPPED...):
   * - `approved`: el webhook ya confirmo el pago (o la orden avanzo despues).
   * - `declined`: el pago fue rechazado y la orden se cancelo.
   * - `pending`: el webhook todavia no llega (PSE y Nequi pueden tardar).
   */
  async paymentStatus(id: string) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      select: { status: true, total: true },
    });
    if (!order) return null;

    const status =
      order.status === OrderStatus.PENDING
        ? 'pending'
        : order.status === OrderStatus.CANCELLED
          ? 'declined'
          : 'approved';
    return { status, total: order.total };
  }

  async update(id: string, updateOrderDto: UpdateOrderDto) {
    const previous = await this.prisma.order.findUnique({
      where: { id },
      select: { trackingNumber: true, shippingCarrier: true, status: true },
    });

    const updated = await this.prisma.order.update({
      where: { id },
      data: updateOrderDto,
      include: {
        items: {
          include: {
            product: { select: { name: true, images: true } },
            variant: { select: { name: true, images: true } },
          },
        },
        user: true,
      },
    });

    // Automatically send purchase confirmation if Wompi payment is successfully processed and the order hits PROCESSING
    if (updateOrderDto.status === 'PROCESSING') {
      await this.sendMail(
        `confirmacion de la orden ${updated.id} a ${updated.user?.email}`,
        this.mailService.sendOrderConfirmation(updated.user, updated),
      );
      await this.sendMail(
        `aviso al admin de la orden ${updated.id}`,
        this.mailService.sendAdminOrderAlert(updated.user, updated),
      );
    }

    // Notify customer when tracking is added or changes
    const trackingChanged =
      updated.trackingNumber &&
      updated.shippingCarrier &&
      (updated.trackingNumber !== previous?.trackingNumber ||
        updated.shippingCarrier !== previous?.shippingCarrier);
    if (trackingChanged) {
      await this.sendMail(
        `guia ${updated.trackingNumber} de la orden ${updated.id} a ${updated.user?.email}`,
        this.mailService.sendShippingNotification(updated.user, updated),
      );
    }

    // Pedir resena al entregar. Solo en la transicion hacia DELIVERED: sin
    // comparar contra el estado anterior, cualquier edicion posterior de una
    // orden ya entregada volveria a enviar el correo.
    const justDelivered =
      updated.status === OrderStatus.DELIVERED &&
      previous?.status !== OrderStatus.DELIVERED;
    if (justDelivered) {
      await this.sendReviewRequest(updated);
    }

    return updated;
  }

  /**
   * Cambios que pide el cliente después de comprar: otro color u otra
   * dirección de entrega. Es una corrección interna del admin, así que a
   * propósito NO envía correos ni cambia el estado de la orden.
   *
   * - Cambiar de variante mueve el inventario: devuelve la unidad a la variante
   *   anterior y la descuenta de la nueva. El precio cobrado no se toca, el
   *   cliente ya pagó.
   * - La nota de cada línea guarda lo que no es una variante (la mayoría de
   *   productos no tiene colores como variantes).
   * - Si cambia la dirección y la etiqueta ya estaba impresa, se marca como
   *   pendiente otra vez: la impresa lleva la dirección vieja.
   */
  async editDetails(id: string, dto: EditOrderDetailsDto) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id },
        select: {
          status: true,
          shippingAddress: true,
          labelPrintedAt: true,
          items: { select: { id: true, productId: true, variantId: true, quantity: true } },
        },
      });
      if (!order) throw new NotFoundException('Orden no encontrada');
      // Una orden cancelada pudo haber devuelto su inventario (el webhook lo
      // hace, la cancelación manual no), así que mover stock aquí sería adivinar.
      if (order.status === OrderStatus.CANCELLED) {
        throw new BadRequestException('No se puede editar una orden cancelada.');
      }

      for (const change of dto.items ?? []) {
        const item = order.items.find((i) => i.id === change.id);
        if (!item) {
          throw new BadRequestException('Uno de los productos no pertenece a esta orden.');
        }

        const data: { variantId?: string; variantName?: string; note?: string | null } = {};

        if (change.variantId && change.variantId !== item.variantId) {
          const variant = await tx.variant.findUnique({
            where: { id: change.variantId },
            select: { productId: true, name: true },
          });
          if (!variant || variant.productId !== item.productId) {
            throw new BadRequestException('Esa variante no es de este producto.');
          }
          if (item.variantId) {
            await tx.variant.update({
              where: { id: item.variantId },
              data: { stock: { increment: item.quantity } },
            });
          } else {
            await tx.product.update({
              where: { id: item.productId },
              data: { stock: { increment: item.quantity } },
            });
          }
          await tx.variant.update({
            where: { id: change.variantId },
            data: { stock: { decrement: item.quantity } },
          });
          data.variantId = change.variantId;
          data.variantName = variant.name;
        }

        if (change.note !== undefined) {
          data.note = change.note.trim() || null;
        }

        if (Object.keys(data).length) {
          await tx.orderItem.update({ where: { id: item.id }, data });
        }
      }

      const orderData: { shippingAddress?: Prisma.InputJsonValue; labelPrintedAt?: null } = {};
      if (dto.shippingAddress) {
        // Algunas órdenes viejas guardaron la dirección como texto JSON.
        const raw = order.shippingAddress;
        const parsed: unknown = typeof raw === 'string' ? JSON.parse(raw) : raw;
        const previous = (parsed && typeof parsed === 'object' ? parsed : {}) as Record<string, unknown>;
        const next: Record<string, unknown> = { ...previous };
        for (const [key, value] of Object.entries(dto.shippingAddress)) {
          if (value === undefined) continue;
          const clean = value.trim();
          if (clean) next[key] = clean;
          else delete next[key];
        }
        const changed = Object.keys(dto.shippingAddress).some(
          (key) => (previous[key] ?? '') !== (next[key] ?? ''),
        );
        if (changed) {
          orderData.shippingAddress = next as Prisma.InputJsonValue;
          if (order.labelPrintedAt) orderData.labelPrintedAt = null;
        }
      }

      return tx.order.update({
        where: { id },
        data: orderData,
        include: {
          items: { include: { product: true, variant: true } },
          user: { select: { id: true, email: true, name: true, taxId: true } },
          postSaleCases: { include: { items: true } },
        },
      });
    });
  }

  /**
   * Correo post-entrega con un enlace firmado por producto.
   *
   * Es lo que de verdad trae resenas: el comprador invitado tiene cuenta pero
   * casi nunca inicia sesion, asi que sin este correo practicamente nadie
   * llegaria al formulario.
   */
  private async sendReviewRequest(order: {
    id: string;
    user?: { email?: string | null; name?: string | null } | null;
    items: Array<{ productId: string; product?: { name?: string; images?: string[] } | null }>;
  }) {
    if (!order.user?.email) return;

    // Un mismo producto puede venir en varias lineas (distintas variantes) y
    // solo se puede resenar una vez.
    const vistos = new Set<string>();
    const items = order.items
      .filter((item) => {
        if (vistos.has(item.productId)) return false;
        vistos.add(item.productId);
        return true;
      })
      .flatMap((item) => {
        // Sin STORE_URL no hay enlace que mandar; ese producto se omite.
        const url = this.reviewToken.buildUrl({
          orderId: order.id,
          productId: item.productId,
        });
        if (!url) return [];
        return [
          {
            name: item.product?.name ?? 'tu producto',
            image: item.product?.images?.[0],
            url,
          },
        ];
      });

    if (!items.length) return;

    await this.sendMail(
      `solicitud de resena de la orden ${order.id} a ${order.user.email}`,
      this.mailService.sendReviewRequest(order.user, items),
    );
  }

  async sendRecoveryEmail(orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        user: { select: { id: true, email: true, name: true } },
        items: {
          include: {
            product: { select: { name: true, images: true } },
            variant: { select: { name: true, images: true } },
          },
        },
      },
    });

    if (!order) throw new NotFoundException('Order not found');

    await this.mailService.sendAbandonedCartEmail(order.user, order);
    await this.prisma.order.update({
      where: { id: orderId },
      data: { recoveryEmailSent: true },
    });

    return { sent: true };
  }

  /**
   * Sella (o limpia) la fecha de impresión de etiquetas de un lote de órdenes.
   *
   * Se usa `updateMany` a propósito: no dispara correos ni toca el estado de la
   * orden, solo deja constancia de que la etiqueta ya salió. Imprimir de nuevo
   * es legítimo —una etiqueta se arruga o la impresora falla—, así que la fecha
   * se sobreescribe con la más reciente en vez de rechazar el segundo intento.
   */
  async markLabelsPrinted(orderIds: string[], printed: boolean) {
    const result = await this.prisma.order.updateMany({
      where: { id: { in: orderIds } },
      data: { labelPrintedAt: printed ? new Date() : null },
    });

    return { updated: result.count };
  }

  async remove(id: string) {
    // Delete referenced order items first to avoid foreign key constraints
    await this.prisma.orderItem.deleteMany({
      where: { orderId: id },
    });

    return this.prisma.order.delete({
      where: { id },
    });
  }
}
