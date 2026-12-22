import { describe, expect, test } from 'vitest';
import type { ItemSimulacao, ProblemaSimulacao } from './api/tipos.ts';
import {
  bloqueioDoPedido,
  contarProblemas,
  exigeExcecao,
  LINHAS_VISIVEIS_SIMULACAO,
  linhasVisiveis,
  quantasMudam,
  recusaPrevista,
  TEXTO_RECUSA_PREVISTA,
} from './simulacao.ts';
import { itemSimulacaoFicticio } from '../testes/central.ts';

/** Itens fictícios com os problemas dados (null = muda sem problema), na ordem. */
const itens = (...problemas: (ProblemaSimulacao | null)[]): ItemSimulacao[] =>
  problemas.map((problema, i) => itemSimulacaoFicticio(i, { problema }));

describe('contarProblemas e quantasMudam', () => {
  test('só os presentes, na ordem do CASE do banco (não na ordem dos itens)', () => {
    const lista = itens(
      'sem_alteracao',
      null,
      'a_definir',
      'sem_alteracao',
      null,
      'acima_10000_pb',
    );
    expect(contarProblemas(lista)).toEqual([
      { problema: 'a_definir', quantidade: 1 },
      { problema: 'acima_10000_pb', quantidade: 1 },
      { problema: 'sem_alteracao', quantidade: 2 },
    ]);
    expect(quantasMudam(lista)).toBe(2);
  });

  test('sem itens ou sem problema', () => {
    expect(contarProblemas([])).toEqual([]);
    expect(quantasMudam([])).toBe(0);
    expect(contarProblemas(itens(null, null))).toEqual([]);
    expect(quantasMudam(itens(null, null))).toBe(2);
  });
});

describe('recusaPrevista (ordem de reajuste_exigir_aplicavel, 0015:301-317)', () => {
  test.each([
    ['SC019: escopo vazio', [], 'escopo_vazio'],
    ['SC013: a definir', ['a_definir', null], 'valor_a_definir'],
    [
      'SC013 vem antes do SC021 e do SC022',
      ['acima_10000_pb', 'regra_futura', 'a_definir'],
      'valor_a_definir',
    ],
    ['SC021: regra futura', ['regra_futura', null], 'regra_futura'],
    ['SC021: termina antes do início', ['termina_antes_do_inicio', null], 'regra_futura'],
    ['SC021 vem antes do SC022', ['negativo', 'regra_futura'], 'regra_futura'],
    ['SC022: negativo', ['negativo', null], 'resultado_invalido'],
    ['SC022: zeraria', ['zeraria', null], 'resultado_invalido'],
    ['SC022: acima de 10000 pb', ['acima_10000_pb', null], 'resultado_invalido'],
    ['SC022: todas em sem_alteracao', ['sem_alteracao', 'sem_alteracao'], 'nada_muda'],
  ] as const)('%s', (_nome, problemas, esperado) => {
    expect(recusaPrevista(itens(...problemas))).toBe(esperado);
  });

  test('sem recusa: alguma muda, mesmo com outras em sem_alteracao', () => {
    expect(recusaPrevista(itens(null))).toBeUndefined();
    expect(recusaPrevista(itens('sem_alteracao', null, 'sem_alteracao'))).toBeUndefined();
  });

  test('textos sem código (nem SQLSTATE nem código da API)', () => {
    for (const texto of Object.values(TEXTO_RECUSA_PREVISTA)) {
      expect(texto).not.toMatch(/_|SC0/);
    }
  });
});

describe('linhasVisiveis', () => {
  test('recolhida: só as com problema, na ordem da API', () => {
    const lista = itens(null, 'sem_alteracao', null, 'a_definir');
    const { linhas, filtro } = linhasVisiveis(lista, false);
    expect(filtro).toBe('com_problema');
    expect(linhas.map((l) => l.problema)).toEqual(['sem_alteracao', 'a_definir']);
  });

  test('recolhida e sem problema: as primeiras 50', () => {
    const lista = itens(...Array.from({ length: 120 }, () => null));
    const { linhas, filtro } = linhasVisiveis(lista, false);
    expect(filtro).toBe('primeiras');
    expect(linhas).toHaveLength(LINHAS_VISIVEIS_SIMULACAO);
    expect(linhas[0]).toBe(lista[0]);
  });

  test('recolhida com mais de 50 com problema (banco real: tudo a definir): só 50', () => {
    const lista = itens(...Array.from({ length: 1180 }, () => 'a_definir' as const));
    expect(linhasVisiveis(lista, false).linhas).toHaveLength(50);
  });

  test('aberta: todas', () => {
    const lista = itens(...Array.from({ length: 1180 }, () => 'a_definir' as const));
    const { linhas, filtro } = linhasVisiveis(lista, true);
    expect(filtro).toBe('todas');
    expect(linhas).toHaveLength(1180);
  });
});

describe('bloqueioDoPedido e exigeExcecao (9-3b)', () => {
  const ITEM = itemSimulacaoFicticio(1);

  test('sem recusa e com limite: pode seguir', () => {
    expect(bloqueioDoPedido({ itens: [ITEM], limiteVariacaoBp: 2000 })).toBeUndefined();
  });

  test('recusa prevista vem antes do limite nulo (D11)', () => {
    expect(bloqueioDoPedido({ itens: [], limiteVariacaoBp: 2000 })).toBe('recusa');
    expect(bloqueioDoPedido({ itens: [], limiteVariacaoBp: null })).toBe('recusa');
    expect(bloqueioDoPedido({ itens: [ITEM], limiteVariacaoBp: null })).toBe('limite_indisponivel');
  });

  test.each([
    [2001, 2000, true],
    [2000, 2000, false],
    [1999, 2000, false],
    [-2001, 2000, true],
    [-2000, 2000, false],
    [1026, 1025, true],
    [5000, null, false],
  ])('|%i| contra o limite %s: exige = %s (só acima, em inteiros)', (bp, limite, exige) => {
    expect(exigeExcecao(bp, limite)).toBe(exige);
  });
});
