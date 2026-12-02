// Definição na camada de banco (etapa 6b): o jsonb dos itens vai como parâmetro (snake_case, só
// inteiros), pré-checagens do lote numa transação, leituras pela visão e com colunas listadas
// (nunca SELECT *), total certo além do fim da lista e regras lidas de regra_taxa.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import pg from 'pg';

import { ErroPapelBanco } from '../../../src/banco.ts';
import {
  type Conexao,
  criarBancoCentral,
  type PoolCentral,
  SENTINELA_0022,
  SENTINELA_0024,
  verificarPapelCentral,
} from '../../../src/central/banco.ts';
import type { ItemDefinicao } from '../../../src/central/definicao.ts';
import { ErroFuncaoBanco } from '../../../src/central/erros.ts';
import { uuidTeste } from '../../apoio-central.ts';

const ATOR = uuidTeste(0x3a);
const LOTE = uuidTeste(0x3b);
const MOTIVO = 'Motivo fictício do teste';
const ITEM: ItemDefinicao = {
  tipoParceiro: 'guincho',
  servico: 'reboque',
  componente: 'base',
  valor: 15000,
  regiao: 'sul',
};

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

const semSelectAsterisco = (consultas: { texto: string }[]) => {
  for (const { texto } of consultas) {
    assert.doesNotMatch(texto, /SELECT\s+(\w+\.)?\*/i, texto);
    assert.doesNotMatch(texto, /,\s*(\w+\.)?\*/, texto);
  }
};

/** Primeiro elemento, que precisa existir. */
function primeiro<T>(lista: T[]): T {
  const item = lista.at(0);
  assert.ok(item !== undefined, 'lista vazia');
  return item;
}

const textos = (consultas: { texto: string }[]) => consultas.map((c) => c.texto.trim());

describe('solicitarDefinicao', () => {
  test('jsonb em snake_case como parâmetro, numa transação, e o retorno pela visão', async () => {
    const { banco, consultas } = poolFalso([
      ['solicitar_definicao_taxa(', [{ id: LOTE }]],
      ['FROM ler_definicao(', [{ situacao: 'solicitado', itens: '3' }]],
    ]);
    const criada = await banco.solicitarDefinicao({ ator: ATOR, itens: [ITEM], motivo: MOTIVO });
    assert.deepEqual(criada, { id: LOTE, situacao: 'solicitado', itens: 3 });
    assert.deepEqual(textos(consultas).at(0), 'BEGIN');
    assert.deepEqual(textos(consultas).at(-1), 'COMMIT');
    const chamada = consultas.find((c) => c.texto.includes('solicitar_definicao_taxa('));
    assert.ok(chamada !== undefined);
    assert.match(chamada.texto, /\$2::jsonb/);
    assert.deepEqual(chamada.valores, [
      ATOR,
      '[{"tipo_parceiro":"guincho","servico":"reboque","componente":"base","valor":15000,"regiao":"sul"}]',
      MOTIVO,
    ]);
    assert.ok(!chamada.texto.includes(MOTIVO) && !chamada.texto.includes('guincho'));
    assert.ok(
      !textos(consultas).some((t) => /FROM (definicao_taxa|vw_definicao_taxa)\b/.test(t)),
      'lê pela função ler_definicao (0022), nunca pela tabela nem pela visão',
    );
    semSelectAsterisco(consultas);
  });
});

describe('decisões: pré-checagem do lote na transação', () => {
  test('lote inexistente: recusa sem chamar a função, com ROLLBACK', async () => {
    const { banco, consultas } = poolFalso();
    const resultado = await banco.aprovarDefinicao({ ator: ATOR, id: LOTE, motivo: MOTIVO });
    assert.deepEqual(resultado, { ok: false, recusa: 'alvo_inexistente' });
    assert.ok(!textos(consultas).some((t) => t.includes('aprovar_definicao_taxa(')));
    assert.equal(textos(consultas).at(-1), 'ROLLBACK');
  });

  for (const situacao of ['aprovado', 'rejeitado', 'cancelado']) {
    test(`lote ${situacao}: ja_decidido em aprovar, rejeitar e cancelar`, async () => {
      for (const metodo of [
        'aprovarDefinicao',
        'rejeitarDefinicao',
        'cancelarDefinicao',
      ] as const) {
        const { banco, consultas } = poolFalso([['FROM ler_definicao(', [{ situacao }]]]);
        const resultado = await banco[metodo]({ ator: ATOR, id: LOTE, motivo: MOTIVO });
        assert.deepEqual(resultado, { ok: false, recusa: 'ja_decidido' }, metodo);
        assert.ok(!textos(consultas).some((t) => t.includes('_definicao_taxa($1')), metodo);
      }
    });
  }

  test('aprovação: chama a função e devolve as regras de ler_definicao_regras, valores inteiros', async () => {
    const inicio = new Date('2026-12-01T12:00:00Z');
    const { banco, consultas } = poolFalso([
      ['SELECT situacao FROM ler_definicao(', [{ situacao: 'solicitado' }]],
      ['aprovar_definicao_taxa(', [{}]],
      ['inicio_efetivo, regras_afetadas', [{ inicio_efetivo: inicio, regras_afetadas: 1 }]],
      [
        'FROM ler_definicao_regras(',
        [
          {
            id: uuidTeste(0x3c),
            regra_origem_id: null,
            tipo_parceiro_codigo: 'guincho',
            servico_codigo: 'reboque',
            uf: 'RS',
            componente: 'base',
            unidade: 'centavos',
            valor: '15000',
            inicio_vigencia: inicio,
          },
        ],
      ],
    ]);
    const resultado = await banco.aprovarDefinicao({ ator: ATOR, id: LOTE, motivo: MOTIVO });
    assert.ok(resultado.ok);
    assert.deepEqual(resultado.valor, {
      id: LOTE,
      regrasAfetadas: 1,
      inicioEfetivo: inicio.toISOString(),
      regras: [
        {
          regraId: uuidTeste(0x3c),
          regraOrigemId: null,
          tipoParceiro: 'guincho',
          servico: 'reboque',
          uf: 'RS',
          componente: 'base',
          unidade: 'centavos',
          valor: 15000,
          inicioVigencia: inicio.toISOString(),
        },
      ],
    });
    assert.equal(textos(consultas).at(-1), 'COMMIT');
    assert.ok(
      consultas.every((c) => c.via === 'conexao'),
      'tudo na mesma conexão (transação)',
    );
    semSelectAsterisco(consultas);
  });
});

describe('simulações e leituras', () => {
  test('simulação por itens: jsonb como parâmetro e valores bigint convertidos', async () => {
    const { banco, consultas } = poolFalso([
      [
        'FROM simular_definicao_taxa',
        [
          {
            tipo_parceiro_codigo: 'guincho',
            servico_codigo: 'reboque',
            uf: 'RS',
            regiao_codigo: 'sul',
            abrangencia: 'UF RS',
            componente: 'base',
            unidade: 'centavos',
            valor_novo: '15000',
            regra_atual_id: null,
            situacao_atual: null,
            unidade_atual: null,
            valor_atual: null,
            fim_atual: null,
            acao: 'criar',
            problema: null,
          },
        ],
      ],
    ]);
    const simulacao = await banco.simularDefinicao({ ator: ATOR, itens: [ITEM] });
    const item = primeiro(simulacao.itens);
    assert.equal(item.valorNovo, 15000);
    assert.equal(item.valorAtual, null);
    const [chamada] = consultas;
    assert.ok(chamada !== undefined);
    assert.match(chamada.texto, /simular_definicao_taxa\(\$1::uuid, \$2::jsonb\)/);
    semSelectAsterisco(consultas);
  });

  test('lista: página além do fim devolve itens vazios e o total da contagem', async () => {
    const { banco, consultas } = poolFalso([['FROM ler_definicoes(', [{ total: 7, id: null }]]]);
    const pagina = await banco.listarDefinicoes(ATOR, { pagina: 3, limite: 5 });
    assert.deepEqual(pagina, { pagina: 3, limite: 5, total: 7, itens: [] });
    assert.deepEqual(consultas[0]?.valores, [ATOR, 5, 10, null, null, null]);
    semSelectAsterisco(consultas);
  });

  test('detalhe: itens e regras pelas funções ler_definicao_itens e ler_definicao_regras', async () => {
    const { banco, consultas } = poolFalso([
      [
        'FROM ler_definicao(',
        [
          {
            id: LOTE,
            situacao: 'solicitado',
            itens: '1',
            solicitado_por: ATOR,
            solicitado_em: new Date('2026-12-01T10:00:00Z'),
            decidido_por: null,
            decidido_em: null,
            inicio_efetivo: null,
            regras_afetadas: null,
            motivo: MOTIVO,
            motivo_decisao: null,
          },
        ],
      ],
      [
        'FROM ler_definicao_itens(',
        [
          {
            id: uuidTeste(0x3d),
            tipo_parceiro_codigo: 'guincho',
            servico_codigo: 'reboque',
            uf: 'RS',
            regiao_codigo: 'sul',
            componente: 'base',
            unidade: 'centavos',
            valor: '15000',
          },
        ],
      ],
    ]);
    const detalhe = await banco.definicao(ATOR, LOTE);
    assert.ok(detalhe !== undefined);
    assert.equal(detalhe.itens, 1);
    const gravado = primeiro(detalhe.itensGravados);
    assert.equal(gravado.regiao, 'sul');
    assert.equal(gravado.valor, 15000);
    assert.deepEqual(detalhe.regras, []);
    semSelectAsterisco(consultas);
  });
});

describe('listarRegioes (ler_regioes, 0024)', () => {
  test('uma consulta no pool, com o ator como parâmetro e as colunas listadas', async () => {
    const regioes = [
      { codigo: 'norte', nome: 'Norte', ufs: ['AC', 'AM'] },
      { codigo: 'sul', nome: 'Sul', ufs: ['PR', 'RS', 'SC'] },
    ];
    const { banco, consultas } = poolFalso([['FROM ler_regioes(', regioes]]);
    assert.deepEqual(await banco.listarRegioes(ATOR), regioes);
    assert.equal(consultas.length, 1);
    const consulta = primeiro(consultas);
    assert.equal(consulta.via, 'pool', 'leitura avulsa, sem transação');
    assert.equal(consulta.texto, 'SELECT codigo, nome, ufs FROM ler_regioes($1::uuid)');
    assert.deepEqual(consulta.valores, [ATOR]);
    semSelectAsterisco(consultas);
  });

  test('erro do banco vira ErroFuncaoBanco de ler_regioes, sem a mensagem', async () => {
    const pool: PoolCentral = {
      query: () => {
        const erro = new pg.DatabaseError(`mensagem com ${ATOR}`, 0, 'error');
        erro.code = 'SC016';
        return Promise.reject(erro);
      },
    };
    const erro = await criarBancoCentral(pool)
      .listarRegioes(ATOR)
      .catch((e: unknown) => e);
    assert.ok(erro instanceof ErroFuncaoBanco);
    assert.equal(erro.funcao, 'ler_regioes');
    assert.equal(erro.sqlstate, 'SC016');
    assert.ok(!erro.message.includes(ATOR));
  });
});

describe('verificarPapelCentral: sentinelas da 0022 e da 0024', () => {
  const linha = (extra: Record<string, unknown> = {}) => ({
    papel: 'safetycar_central',
    superusuario: false,
    ddl: false,
    le_usuario: false,
    ator_central: true,
    leituras_0022: true,
    leituras_0024: true,
    ...extra,
  });
  const executor = (resposta: Record<string, unknown>) => {
    const valores: unknown[][] = [];
    const pool: PoolCentral = {
      query: ((_texto: string, v: unknown[]) => {
        valores.push(v);
        return Promise.resolve({ rows: [resposta] } as unknown as pg.QueryResult);
      }) as PoolCentral['query'],
    };
    return { pool, valores };
  };

  test('com as duas sentinelas, sobe; as assinaturas vão como parâmetros', async () => {
    const { pool, valores } = executor(linha());
    assert.equal(await verificarPapelCentral(pool), 'safetycar_central');
    assert.deepEqual(valores, [[SENTINELA_0022, SENTINELA_0024]]);
    assert.equal(SENTINELA_0024, 'ler_regioes(uuid)');
  });

  for (const valor of [null, false]) {
    test(`ler_regioes ${valor === null ? 'inexistente' : 'sem EXECUTE'}: não sobe e pede a 0024`, async () => {
      const { pool } = executor(linha({ leituras_0024: valor }));
      await assert.rejects(verificarPapelCentral(pool), (e: unknown) => {
        assert.ok(e instanceof ErroPapelBanco);
        assert.match(e.message, /0024/);
        return true;
      });
    });
  }

  test('sem a 0022, a mensagem continua sendo a da 0022 (conferida antes)', async () => {
    const { pool } = executor(linha({ leituras_0022: null, leituras_0024: null }));
    await assert.rejects(verificarPapelCentral(pool), /0022/);
  });
});
