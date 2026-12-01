// Reajuste na camada de banco: percentual em pontos-base inteiros até o banco (sem float),
// pré-checagens do lote, transação, leituras com colunas listadas (nunca SELECT *).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type pg from 'pg';

import { type Conexao, criarBancoCentral, type PoolCentral } from '../../../src/central/banco.ts';
import { uuidTeste } from '../../apoio-central.ts';

const ATOR = uuidTeste(0x2a);
const LOTE = uuidTeste(0x2b);
const MOTIVO = 'Motivo fictício do teste';

type Resposta = Record<string, unknown>[];

/** Pool falso: registra toda consulta (pool e conexão); responde pela primeira regra que casar. */
function poolFalso(regras: [string, Resposta][] = []) {
  const consultas: { texto: string; valores: unknown[]; via: 'pool' | 'conexao' }[] = [];
  const responder = (via: 'pool' | 'conexao') => (texto: string, valores: unknown[]) => {
    consultas.push({ texto, valores, via });
    const regra = regras.find(([trecho]) => texto.includes(trecho));
    return Promise.resolve({ rows: regra?.[1] ?? [] } as unknown as pg.QueryResult);
  };
  const pool: PoolCentral = {
    query: responder('pool') as PoolCentral['query'],
    connect: () =>
      Promise.resolve({
        query: responder('conexao') as Conexao['query'],
        release: () => undefined,
      }),
  };
  return { banco: criarBancoCentral(pool), consultas };
}

const ESCOPO = {
  tiposParceiro: ['chaveiro'],
  servicos: null,
  ufs: ['SP', 'RJ'],
  regioes: null,
  incluiNacional: true,
  componentes: ['base'],
  incluiPontosBase: false,
};

const semSelectAsterisco = (consultas: { texto: string }[]) => {
  for (const { texto } of consultas) {
    assert.doesNotMatch(texto, /SELECT\s+(\w+\.)?\*/i, texto);
    assert.doesNotMatch(texto, /,\s*(\w+\.)?\*/, texto);
  }
};

describe('solicitarReajuste', () => {
  test('pontos-base inteiros viram percentual no banco (inteiro::numeric / 100), numa transação', async () => {
    const { banco, consultas } = poolFalso([
      ['solicitar_reajuste_taxa(', [{ id: LOTE }]],
      ['FROM reajuste_taxa', [{ percentual_bp: 2550, limite_bp_na_criacao: 2000 }]],
    ]);
    const criado = await banco.solicitarReajuste({
      ator: ATOR,
      percentualBp: 2550,
      ...ESCOPO,
      motivo: MOTIVO,
      motivoExcecao: 'Exceção fictícia do teste',
      indiceReferencia: null,
    });
    assert.deepEqual(criado, {
      id: LOTE,
      percentualBp: 2550,
      limiteBpNaCriacao: 2000,
      acimaDoLimite: true,
    });
    const funcao = consultas.find((c) => c.texto.includes('solicitar_reajuste_taxa('));
    assert.ok(funcao !== undefined);
    assert.match(funcao.texto, /\(\$2::integer::numeric \/ 100\)/);
    assert.equal(funcao.valores[1], 2550, 'o valor enviado é o inteiro, nunca 25.5');
    assert.deepEqual(funcao.valores.slice(2, 9), [
      ['chaveiro'],
      null,
      ['SP', 'RJ'],
      null,
      true,
      ['base'],
      false,
    ]);
    assert.deepEqual(
      consultas.map((c) => c.texto.split(/\s+/)[0]),
      ['BEGIN', 'SELECT', 'SELECT', 'COMMIT'],
    );
    assert.ok(consultas.every((c) => c.via === 'conexao'));
    semSelectAsterisco(consultas);
  });
});

describe('decisões', () => {
  test('lote inexistente ou já decidido: recusa sem chamar a função, ROLLBACK', async () => {
    for (const [regras, recusa] of [
      [[], 'alvo_inexistente'],
      [[['FROM vw_reajuste_taxa', [{ situacao: 'cancelado' }]]], 'ja_decidido'],
    ] as [[string, Resposta][], string][]) {
      const { banco, consultas } = poolFalso(regras);
      const entrada = { ator: ATOR, id: LOTE, motivo: MOTIVO };
      for (const decidir of [
        () => banco.aprovarReajuste(entrada),
        () => banco.rejeitarReajuste(entrada),
        () => banco.cancelarReajuste(entrada),
      ]) {
        consultas.length = 0;
        const resultado = await decidir();
        assert.deepEqual(resultado, { ok: false, recusa });
        assert.ok(
          !consultas.some((c) => /(aprovar|rejeitar|cancelar)_reajuste_taxa\(/.test(c.texto)),
        );
        assert.equal(consultas.at(-1)?.texto, 'ROLLBACK');
      }
    }
  });

  test('aprovação: função e, na MESMA transação, as regras gravadas (ids e valores)', async () => {
    const { banco, consultas } = poolFalso([
      ['SELECT situacao FROM vw_reajuste_taxa', [{ situacao: 'solicitado' }]],
      ['aprovar_reajuste_taxa(', [{ aprovar_reajuste_taxa: 1 }]],
      [
        'FROM vw_reajuste_taxa_regra',
        [
          {
            regra_id: uuidTeste(0x3a),
            regra_origem_id: uuidTeste(0x3b),
            tipo_parceiro_codigo: 'chaveiro',
            servico_codigo: 'bateria',
            uf: null,
            componente: 'base',
            unidade: 'centavos',
            valor_base: '20000',
            valor_novo: '22000',
            inicio_vigencia: new Date('2026-11-30T12:00:00Z'),
          },
        ],
      ],
      [
        'FROM vw_reajuste_taxa',
        [
          {
            id: LOTE,
            situacao: 'aprovado',
            percentual_bp: 1000,
            tipos_parceiro: ['chaveiro'],
            servicos: ['bateria'],
            ufs: null,
            regioes: null,
            inclui_nacional: true,
            componentes: ['base'],
            inclui_pontos_base: false,
            solicitado_por: uuidTeste(0x3c),
            solicitado_em: new Date('2026-11-30T11:00:00Z'),
            decidido_por: ATOR,
            decidido_em: new Date('2026-11-30T12:00:00Z'),
            inicio_efetivo: new Date('2026-11-30T12:00:00Z'),
            regras_afetadas: 1,
            motivo: MOTIVO,
            motivo_excecao: null,
            indice_referencia: null,
            limite_bp_na_criacao: 2000,
            motivo_decisao: MOTIVO,
          },
        ],
      ],
    ]);
    const resultado = await banco.aprovarReajuste({ ator: ATOR, id: LOTE, motivo: MOTIVO });
    assert.deepEqual(resultado, {
      ok: true,
      valor: {
        id: LOTE,
        regrasAfetadas: 1,
        inicioEfetivo: '2026-11-30T12:00:00.000Z',
        regras: [
          {
            regraId: uuidTeste(0x3a),
            regraOrigemId: uuidTeste(0x3b),
            tipoParceiro: 'chaveiro',
            servico: 'bateria',
            uf: null,
            componente: 'base',
            unidade: 'centavos',
            valorBase: 20000,
            valorNovo: 22000,
            inicioVigencia: '2026-11-30T12:00:00.000Z',
          },
        ],
      },
    });
    assert.ok(
      consultas.every((c) => c.via === 'conexao'),
      'tudo na conexão da transação',
    );
    assert.equal(consultas.at(-1)?.texto, 'COMMIT');
    semSelectAsterisco(consultas);
  });
});

describe('simulações', () => {
  test('por parâmetros: fora de transação, colunas listadas, percentual sem float', async () => {
    const { banco, consultas } = poolFalso([
      ['limite_variacao_reajuste', [{ limite_bp: 2000 }]],
      [
        'simular_reajuste_taxa(',
        [
          {
            regra_id: uuidTeste(0x4a),
            tipo_parceiro_codigo: 'chaveiro',
            servico_codigo: 'bateria',
            uf: 'SP',
            componente: 'base',
            unidade: 'centavos',
            situacao: 'definido',
            inicio_vigencia: new Date('2026-01-01T00:00:00Z'),
            fim_vigencia: null,
            valor_atual: '30000',
            valor_novo: '33000',
            problema: null,
          },
        ],
      ],
    ]);
    const simulacao = await banco.simularReajuste({ ator: ATOR, percentualBp: 1000, ...ESCOPO });
    assert.equal(simulacao.limiteVariacaoBp, 2000);
    assert.deepEqual(simulacao.itens[0], {
      regraId: uuidTeste(0x4a),
      tipoParceiro: 'chaveiro',
      servico: 'bateria',
      uf: 'SP',
      componente: 'base',
      unidade: 'centavos',
      situacao: 'definido',
      inicioVigencia: '2026-01-01T00:00:00.000Z',
      fimVigencia: null,
      valorAtual: 30000,
      valorNovo: 33000,
      problema: null,
    });
    const funcao = consultas.find((c) => c.texto.includes('simular_reajuste_taxa('));
    assert.match(funcao?.texto ?? '', /\(\$2::integer::numeric \/ 100\)/);
    assert.equal(funcao?.valores[1], 1000);
    assert.ok(
      consultas.every((c) => c.via === 'pool'),
      'simulação não abre transação',
    );
    semSelectAsterisco(consultas);
  });

  test('por lote: a função de lote, com o ator e o id', async () => {
    const { banco, consultas } = poolFalso();
    const simulacao = await banco.simularLote(ATOR, LOTE);
    assert.deepEqual(simulacao, { limiteVariacaoBp: null, itens: [] });
    const funcao = consultas.find((c) => c.texto.includes('simular_reajuste_taxa('));
    assert.deepEqual(funcao?.valores, [ATOR, LOTE]);
    semSelectAsterisco(consultas);
  });
});
