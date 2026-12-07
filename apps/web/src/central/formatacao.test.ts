import { describe, expect, test } from 'vitest';
import { formatarValorParametro, nomeDoParametro } from './formatacao.ts';

describe('formatarValorParametro (texto decimal → tela, sem number)', () => {
  test.each([
    ['20', 'percentual', '20%'],
    ['20.5', 'percentual', '20,5%'],
    ['20.50', 'percentual', '20,5%'],
    ['20.00', 'percentual', '20%'],
    ['0.25', 'percentual', '0,25%'],
    ['-1.5', 'percentual', '-1,5%'],
    ['30', 'dias', '30 dias'],
    ['1', 'dias', '1 dia'],
    ['1.000', 'dias', '1 dia'],
    // Além da precisão de um double: o texto fica exato.
    ['123456789.123456', 'percentual', '123456789,123456%'],
    ['9007199254740993', 'dias', '9007199254740993 dias'],
  ] as const)('%s (%s) → %s', (valor, tipo, esperado) => {
    expect(formatarValorParametro(valor, tipo)).toBe(esperado);
  });

  test('texto fora do formato fica como veio (a guarda já o recusaria)', () => {
    expect(formatarValorParametro('1e2', 'dias')).toBe('1e2');
  });
});

describe('nomeDoParametro', () => {
  test('nomes curtos dos conhecidos; chave nova aparece pela chave', () => {
    expect(nomeDoParametro('limite_variacao_reajuste')).toBe('Limite de variação do reajuste');
    expect(nomeDoParametro('alerta_documento_dias')).toBe('Alerta de vencimento de documento');
    expect(nomeDoParametro('parametro_novo')).toBe('parametro_novo');
    expect(nomeDoParametro('constructor')).toBe('constructor');
  });
});
