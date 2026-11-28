import { BadRequestException } from '@nestjs/common';
import { parseCustomColors } from './custom-colors';

const palette = [
  { id: 'arena', name: 'Arena', hex: '#E9E1D2' },
  { id: 'petroleo', name: 'Azul petróleo', hex: '#1F5560' },
];
const plato = { name: 'plato para mascotas', colorParts: ['Funda', 'Base'] };

describe('parseCustomColors', () => {
  it('devuelve la copia de cada pieza en el orden del producto', () => {
    const result = parseCustomColors(
      [
        { part: 'Base', colorId: 'petroleo' },
        { part: 'Funda', colorId: 'arena' },
      ],
      plato,
      palette,
    );
    expect(result).toEqual([
      { part: 'Funda', colorId: 'arena', name: 'Arena', hex: '#E9E1D2' },
      {
        part: 'Base',
        colorId: 'petroleo',
        name: 'Azul petróleo',
        hex: '#1F5560',
      },
    ]);
  });

  it('descarta los colores en productos sin piezas de color', () => {
    expect(
      parseCustomColors(
        [{ part: 'Funda', colorId: 'arena' }],
        { name: 'tote', colorParts: [] },
        palette,
      ),
    ).toBeUndefined();
  });

  it('exige un color por pieza', () => {
    expect(() =>
      parseCustomColors([{ part: 'Funda', colorId: 'arena' }], plato, palette),
    ).toThrow(/Base/);
    expect(() => parseCustomColors(undefined, plato, palette)).toThrow(
      BadRequestException,
    );
  });

  it('rechaza piezas que el producto no tiene y piezas repetidas', () => {
    expect(() =>
      parseCustomColors(
        [
          { part: 'Funda', colorId: 'arena' },
          { part: 'Base', colorId: 'arena' },
          { part: 'Tapa', colorId: 'arena' },
        ],
        plato,
        palette,
      ),
    ).toThrow(/Tapa/);
    expect(() =>
      parseCustomColors(
        [
          { part: 'Funda', colorId: 'arena' },
          { part: 'Funda', colorId: 'petroleo' },
        ],
        plato,
        palette,
      ),
    ).toThrow(/dos colores/);
  });

  it('rechaza colores que no están en la paleta activa', () => {
    expect(() =>
      parseCustomColors(
        [
          { part: 'Funda', colorId: 'arena' },
          { part: 'Base', colorId: 'agotado' },
        ],
        plato,
        palette,
      ),
    ).toThrow(/ya no está disponible/);
  });
});
