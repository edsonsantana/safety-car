import { describe, expect, test } from 'vitest';
import { dicaDoValor, mesmoValorDecimal, validarNovoValor } from './valorParametro.ts';

describe('mesmoValorDecimal (texto normalizado, nunca number)', () => {
  test.each([
    ['20.50', '20.5'],
    ['20', '20.00'],
    ['020.5', '20.50'],
    ['0', '-0.0'],
    ['1234567890123.000000000000001', '1234567890123.000000000000001'],
    [null, null],
  ])('%j = %j', (a, b) => {
    expect(mesmoValorDecimal(a, b)).toBe(true);
    expect(mesmoValorDecimal(b, a)).toBe(true);
  });

  test.each([
    ['20', '20.5'],
    ['20.5', '-20.5'],
    ['20', null],
    // Iguais em number (float), diferentes no texto: a comparação não passa por number.
    ['1234567890123.000000000000001', '1234567890123.000000000000002'],
    ['texto', '20'],
  ])('%j ≠ %j', (a, b) => {
    expect(mesmoValorDecimal(a, b)).toBe(false);
    expect(mesmoValorDecimal(b, a)).toBe(false);
  });
});

// Tudo no texto, sem number (etapa 8b).
const DIAS = { tipo: 'dias', minimo: '1', maximo: '180', valor: '30' } as const;
const PERCENTUAL = { tipo: 'percentual', minimo: '1.00', maximo: '50.00', valor: '20.50' } as const;

describe('validarNovoValor', () => {
  test.each([
    ['45', DIAS, '45'],
    [' 045 ', DIAS, '45'],
    ['45,0', DIAS, '45'],
    ['180', DIAS, '180'],
    ['1', DIAS, '1'],
    ['25,5', PERCENTUAL, '25.5'],
    ['25.50', PERCENTUAL, '25.5'],
    ['1,25', PERCENTUAL, '1.25'],
    ['50', PERCENTUAL, '50'],
  ] as const)('%j (%s) → %j, com ponto', (digitado, parametro, esperado) => {
    expect(validarNovoValor(digitado, parametro)).toEqual({ ok: true, valor: esperado });
  });

  test.each([
    ['', DIAS, 'valor_vazio'],
    ['   ', DIAS, 'valor_vazio'],
    ['abc', DIAS, 'valor_formato'],
    ['1e2', DIAS, 'valor_formato'],
    ['1.000,5', DIAS, 'valor_formato'],
    ['1234567890', DIAS, 'valor_formato'],
    ['1,1234567', PERCENTUAL, 'valor_formato'],
    ['+5', DIAS, 'valor_formato'],
    ['4,5', DIAS, 'valor_inteiro'],
    ['20,555', PERCENTUAL, 'valor_casas'],
    ['0', DIAS, 'valor_faixa'],
    ['-1', DIAS, 'valor_faixa'],
    ['181', DIAS, 'valor_faixa'],
    ['0,99', PERCENTUAL, 'valor_faixa'],
    ['50,01', PERCENTUAL, 'valor_faixa'],
    ['30', DIAS, 'valor_igual'],
    ['030,00', DIAS, 'valor_igual'],
    ['20,5', PERCENTUAL, 'valor_igual'],
  ] as const)('%j (%s) → %s', (digitado, parametro, erro) => {
    expect(validarNovoValor(digitado, parametro)).toEqual({ ok: false, erro });
  });

  test('sem valor vigente ("A definir"): nada é "igual"', () => {
    expect(validarNovoValor('30', { ...DIAS, valor: null })).toEqual({ ok: true, valor: '30' });
  });

  test('faixa além da precisão de um double: comparada no texto', () => {
    const grande = {
      tipo: 'percentual',
      minimo: '0',
      maximo: '123456789.12',
      valor: null,
    } as const;
    expect(validarNovoValor('123456789,12', grande).ok).toBe(true);
    expect(validarNovoValor('123456789,13', grande)).toEqual({ ok: false, erro: 'valor_faixa' });
  });

  test('faixa negativa', () => {
    const negativa = { tipo: 'percentual', minimo: '-10', maximo: '-1', valor: '-5' } as const;
    expect(validarNovoValor('-2,5', negativa)).toEqual({ ok: true, valor: '-2.5' });
    expect(validarNovoValor('-10,01', negativa)).toEqual({ ok: false, erro: 'valor_faixa' });
    expect(validarNovoValor('-0,5', negativa)).toEqual({ ok: false, erro: 'valor_faixa' });
    expect(validarNovoValor('-5,00', negativa)).toEqual({ ok: false, erro: 'valor_igual' });
  });

  test('"-0" vira "0"', () => {
    const zero = { tipo: 'dias', minimo: '0', maximo: '10', valor: null } as const;
    expect(validarNovoValor('-0', zero)).toEqual({ ok: true, valor: '0' });
  });
});

describe('dicaDoValor', () => {
  test('a faixa e a unidade, com vírgula', () => {
    expect(dicaDoValor('dias', '1', '180')).toBe('Em dias, entre 1 e 180, sem casas decimais.');
    expect(dicaDoValor('percentual', '1.00', '50.50')).toBe(
      'Em %, entre 1% e 50,5%, com até 2 casas decimais (vírgula ou ponto).',
    );
  });
});
