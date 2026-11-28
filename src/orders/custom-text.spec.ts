import { BadRequestException } from '@nestjs/common';
import {
  normalizeCustomText,
  parseCustomText,
  parsePetName,
} from './custom-text';

describe('frase de producto personalizable', () => {
  it('quita espacios sobrantes, lineas vacias y el punto final', () => {
    expect(normalizeCustomText('  nadie   me \n\n cae bien.  ')).toBe(
      'nadie me\ncae bien',
    );
  });

  it('acepta tildes, ñ y signos de apertura', () => {
    expect(parseCustomText('¿Mañana? ¡Jamás!', 'Tote')).toBe(
      '¿Mañana? ¡Jamás!',
    );
  });

  it.each([
    ['vacia', '   '],
    ['solo un punto', '.'],
    ['con emoji', 'hola 🌵'],
    ['con html', '<b>hola</b>'],
    ['demasiado larga', 'a'.repeat(61)],
    ['con demasiadas lineas', 'a\nb\nc\nd\ne\nf\ng'],
  ])('rechaza una frase %s', (_, frase) => {
    expect(() => parseCustomText(frase, 'Tote')).toThrow(BadRequestException);
  });

  it('rechaza cuando no llega la frase', () => {
    expect(() => parseCustomText(undefined, 'Tote')).toThrow(
      BadRequestException,
    );
  });
});

describe('nombre de mascota del plato', () => {
  it('quita espacios sobrantes y conserva lo que escribio el cliente', () => {
    expect(parsePetName('  Lola   Mía ', 'plato')).toBe('Lola Mía');
    expect(parsePetName("D'Artagnan", 'plato')).toBe("D'Artagnan");
  });

  it.each([
    ['vacio', '  '],
    ['demasiado largo', 'Supercalifrag'],
    ['con emoji', 'Luna 🐶'],
    ['con punto', 'Sr. Bigotes'],
  ])('rechaza un nombre %s', (_, nombre) => {
    expect(() => parsePetName(nombre, 'plato')).toThrow(BadRequestException);
  });
});
