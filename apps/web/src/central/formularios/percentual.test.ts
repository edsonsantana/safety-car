import { describe, expect, test } from 'vitest';
import { lerPercentual, MENSAGEM_PERCENTUAL, percentualParaTexto } from './percentual.ts';

describe('lerPercentual (texto → pontos-base inteiros, sem float)', () => {
  test.each([
    ['0,01', 1],
    ['0.01', 1],
    ['+0,01', 1],
    ['50', 5000],
    ['50,00', 5000],
    ['50.0', 5000],
    ['+50', 5000],
    ['-50', -5000],
    ['-50,00', -5000],
    ['+5', 500],
    ['5', 500],
    ['05', 500],
    ['5,5', 550],
    ['5.5', 550],
    ['5,50', 550],
    ['-3', -300],
    ['10,25', 1025],
    ['-0,07', -7],
    [' 5,5 ', 550],
    ['\t-3\n', -300],
  ])('%j → %i pb', (texto, bp) => {
    expect(lerPercentual(texto)).toEqual({ ok: true, bp });
  });

  test.each([
    ['', 'vazio'],
    ['   ', 'vazio'],
    ['0', 'zero'],
    ['0,00', 'zero'],
    ['-0', 'zero'],
    ['+0.0', 'zero'],
    ['00', 'zero'],
    ['50,01', 'faixa'],
    ['-50,01', 'faixa'],
    ['99', 'faixa'],
    ['99,99', 'faixa'],
    ['5,555', 'formato'],
    ['100', 'formato'],
    [',5', 'formato'],
    ['5,', 'formato'],
    ['+-5', 'formato'],
    ['--5', 'formato'],
    ['abc', 'formato'],
    ['1e2', 'formato'],
    ['0x10', 'formato'],
    ['５', 'formato'],
    ['5 ,5', 'formato'],
    ['+ 5', 'formato'],
    ['5%', 'formato'],
    ['5,5,5', 'formato'],
    ['1.000', 'formato'],
  ])('%j → %s', (texto, erro) => {
    expect(lerPercentual(texto)).toEqual({ ok: false, erro });
  });

  test('mensagens sem código', () => {
    for (const texto of Object.values(MENSAGEM_PERCENTUAL)) expect(texto).not.toMatch(/_/);
  });
});

describe('percentualParaTexto (pontos-base → texto do campo)', () => {
  test.each([
    [550, '5,5'],
    [500, '5'],
    [1, '0,01'],
    [-300, '-3'],
    [1025, '10,25'],
    [5000, '50'],
    [-5000, '-50'],
  ])('%i → %j, e de volta', (bp, texto) => {
    expect(percentualParaTexto(bp)).toBe(texto);
    expect(lerPercentual(texto)).toEqual({ ok: true, bp });
  });

  test.each([0, 5001, -5001, 5.5, Number.NaN])('%d fora da faixa ou com fração: ""', (bp) => {
    expect(percentualParaTexto(bp)).toBe('');
  });
});
