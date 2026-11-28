import { BadRequestException } from '@nestjs/common';

/** Lo que manda la tienda: que color de la paleta va en cada pieza. */
export interface CustomColorChoice {
  part: string;
  colorId: string;
}

/** Lo que se guarda en OrderItem.customColors. */
export interface CustomColorSnapshot {
  part: string;
  colorId: string;
  name: string;
  hex: string;
}

interface PaletteColor {
  id: string;
  name: string;
  hex: string;
}

/**
 * Valida la eleccion de colores contra las piezas del producto y la paleta
 * activa, y devuelve la copia que se guarda en el pedido.
 *
 * - Producto sin `colorParts`: se descarta lo que mande el cliente.
 * - Con `colorParts`: cada pieza necesita exactamente un color activo. Un
 *   color desactivado entre que el cliente abrio la pagina y pago se rechaza:
 *   si se desactivo es porque no hay filamento.
 */
export function parseCustomColors(
  choices: CustomColorChoice[] | undefined,
  product: { name: string; colorParts: string[] },
  activePalette: PaletteColor[],
): CustomColorSnapshot[] | undefined {
  if (product.colorParts.length === 0) return undefined;

  const byPart = new Map<string, string>();
  for (const choice of choices ?? []) {
    if (!product.colorParts.includes(choice.part)) {
      throw new BadRequestException(
        `El ${product.name} no tiene una pieza llamada "${choice.part}".`,
      );
    }
    if (byPart.has(choice.part)) {
      throw new BadRequestException(
        `Elegiste dos colores para la pieza "${choice.part}" del ${product.name}.`,
      );
    }
    byPart.set(choice.part, choice.colorId);
  }

  return product.colorParts.map((part) => {
    const colorId = byPart.get(part);
    if (!colorId) {
      throw new BadRequestException(
        `Elige el color de la pieza "${part}" de tu ${product.name}.`,
      );
    }
    const color = activePalette.find((c) => c.id === colorId);
    if (!color) {
      throw new BadRequestException(
        `El color que elegiste para "${part}" ya no está disponible. Elige otro, por favor.`,
      );
    }
    return { part, colorId, name: color.name, hex: color.hex };
  });
}
