import {
  IsArray,
  IsNotEmpty,
  ValidateNested,
  IsInt,
  Min,
  IsString,
  IsOptional,
  IsNumber,
  IsObject,
  IsBoolean,
  IsEnum,
  ArrayMinSize,
  ArrayMaxSize,
  MaxLength,
} from 'class-validator';
import { Type, Transform } from 'class-transformer';
import { PaymentMethod } from '@prisma/client';

/**
 * Recorta espacios antes de validar. `@IsNotEmpty()` por si solo acepta una
 * cadena de puros espacios ("   "), que para una ciudad o una direccion es
 * tan inservible como el campo vacio.
 */
const Trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

/** Color elegido para una pieza (ver orders/custom-colors.ts). */
class CustomColorChoiceDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  part: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  colorId: string;
}

class OrderItemDto {
  @IsString()
  @IsNotEmpty()
  productId: string;

  @IsString()
  @IsOptional()
  variantId?: string;

  @IsNumber()
  @Min(1)
  quantity: number;

  /**
   * Frase para productos personalizables. Aqui solo se acota el tamano; si el
   * producto la exige y si los caracteres se pueden estampar lo decide el
   * servicio, que es quien sabe si el producto es personalizable.
   */
  @IsString()
  @MaxLength(200)
  @IsOptional()
  customText?: string;

  /**
   * Colores por pieza para productos con `colorParts`. Igual que la frase: si
   * hacen falta y si existen lo decide el servicio.
   */
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => CustomColorChoiceDto)
  @IsOptional()
  customColors?: CustomColorChoiceDto[];
}

/**
 * Direccion de envio del cliente.
 *
 * Antes viajaba como `object` sin validar y eso dejo entrar pedidos sin ciudad
 * ni departamento: imposibles de cotizar y de despachar. Direccion, ciudad y
 * departamento son obligatorios; nombre y telefono no (ver cada campo).
 *
 * El resto se declara aunque no se valide porque el ValidationPipe corre con
 * `whitelist: true`: una propiedad no declarada se elimina del objeto, y el
 * servicio guarda este snapshot completo dentro de la orden.
 */
export class ShippingAddressDto {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'La direccion de envio es obligatoria.' })
  address_1: string;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'La ciudad es obligatoria.' })
  city: string;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'El departamento es obligatorio.' })
  province: string;

  /**
   * Opcional a proposito: las direcciones guardadas en la cuenta no tienen
   * nombre (el modelo Address no lo guarda), y exigirlo dejo sin poder comprar
   * a todo cliente con sesion iniciada. Si falta, el servicio usa el nombre de
   * la cuenta.
   */
  @Trim()
  @IsString()
  @IsOptional()
  first_name?: string;

  /**
   * Opcional por lo mismo: hay direcciones guardadas sin telefono y el checkout
   * no deja editar una direccion guardada. Perder la venta es peor que
   * coordinar la entrega por correo.
   */
  @Trim()
  @IsString()
  @IsOptional()
  phone?: string | null;

  @IsString()
  @IsOptional()
  last_name?: string;

  @IsOptional()
  address_2?: string | null;

  @IsOptional()
  company?: string | null;

  @IsString()
  @IsOptional()
  postal_code?: string;

  @IsString()
  @IsOptional()
  country_code?: string;

  @IsString()
  @IsOptional()
  country?: string;

  @IsString()
  @IsOptional()
  state?: string;

  @IsOptional()
  address_name?: string | null;

  @IsString()
  @IsOptional()
  id?: string;

  @IsString()
  @IsOptional()
  customer_id?: string;

  @IsBoolean()
  @IsOptional()
  is_default_shipping?: boolean;

  @IsBoolean()
  @IsOptional()
  is_default_billing?: boolean;

  @IsOptional()
  metadata?: unknown;

  @IsOptional()
  created_at?: string;

  @IsOptional()
  updated_at?: string;

  @IsOptional()
  deleted_at?: string | null;

  /** Notas internas que agrega el admin en pedidos manuales. */
  @IsOptional()
  notes?: string;
}

/**
 * El dueno de la orden NO viaja en el body: se toma del JWT en el controller.
 * Si el cliente manda `userId`, el ValidationPipe con whitelist lo descarta.
 */
export class CreateOrderDto {
  @IsObject()
  @IsNotEmpty()
  @ValidateNested()
  @Type(() => ShippingAddressDto)
  shippingAddress: ShippingAddressDto;

  @IsArray()
  @ArrayMinSize(1, { message: 'La orden debe contener al menos un producto.' })
  @ValidateNested({ each: true })
  @Type(() => OrderItemDto)
  items: OrderItemDto[];

  @IsString()
  @IsOptional()
  paymentId?: string;

  @IsEnum(PaymentMethod)
  @IsOptional()
  paymentMethod?: PaymentMethod;

  @IsNumber()
  @IsOptional()
  shippingCost?: number;

  /** Cupón que el cliente aplicó. El servidor lo revalida y calcula el monto. */
  @IsString()
  @IsOptional()
  couponCode?: string;
}

export class CreateGuestOrderDto {
  @IsString()
  @IsNotEmpty()
  email: string;

  @IsObject()
  @IsNotEmpty()
  @ValidateNested()
  @Type(() => ShippingAddressDto)
  shippingAddress: ShippingAddressDto;

  @IsArray()
  @ArrayMinSize(1, { message: 'La orden debe contener al menos un producto.' })
  @ValidateNested({ each: true })
  @Type(() => OrderItemDto)
  items: OrderItemDto[];

  @IsString()
  @IsOptional()
  paymentId?: string;

  @IsEnum(PaymentMethod)
  @IsOptional()
  paymentMethod?: PaymentMethod;

  @IsNumber()
  @IsOptional()
  shippingCost?: number;

  /** Cupón que el cliente aplicó. El servidor lo revalida y calcula el monto. */
  @IsString()
  @IsOptional()
  couponCode?: string;
}
