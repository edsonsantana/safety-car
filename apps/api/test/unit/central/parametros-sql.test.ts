// Parâmetros na camada de banco (etapa 6c, leituras pelas funções da 0022): o valor vai como
// TEXTO ($n::numeric) e sai como texto (::text); a comparação com o vigente é feita no SQL
// (::numeric), nunca em JS; as pré-checagens recusam sem chamar a função; o valor gravado vem de
// ler_parametro_valor; colunas listadas (nunca SELECT *).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import pg from 'pg';

import { type Conexao, criarBancoCentral, type PoolCentral } from '../../../src/central/banco.ts';
import { uuidTeste } from '../../apoio-central.ts';

const ATOR = uuidTeste(0x4a);
const PEDIDO = uuidTeste(0x4b);
const VALOR_ID = uuidTeste(0x4c);
const MOTIVO = 'Motivo fictício do teste';
const INICIO = new Date('2026-12-01T12:00:00Z');

type Resposta = Record<string, unknown>[];

/** Erro do pg com o SQLSTATE, como o banco devolveria. */
function erroPg(sqlstate: string): pg.DatabaseError {
  const erro = new pg.DatabaseError('mensagem do banco', 0, 'error');
  erro.code = sqlstate;
  return erro;
}

/** Pool falso; `erros` faz a consulta que contém o trecho falhar com o SQLSTATE. */
function poolFalso(regras: [string, Resposta][] = [], erros: [string, string][] = []) {
  const consultas: { texto: string; valores: unknown[]; via: 'pool' | 'conexao' }[] = [];
  const responder = (via: 'pool' | 'conexao') => (texto: string, valores: unknown[]) => {
    consultas.push({ texto, valores, via });
    const erro = erros.find(([trecho]) => texto.includes(trecho));
    if (erro !== undefined) return Promise.reject(erroPg(erro[1]));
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

const textos = (consultas: { texto: string }[]) => consultas.map((c) => c.texto.trim());

const semSelectAsterisco = (consultas: { texto: string }[]) => {
  for (const { texto } of consultas) {
    assert.doesNotMatch(texto, /SELECT\s+(\w+\.)?\*/i, texto);
    assert.doesNotMatch(texto, /,\s*(\w+\.)?\*/, texto);
  }
};

const ENTRADA = {
  ator: ATOR,
  chave: 'alerta_documento_dias',
  valor: '45',
  motivo: MOTIVO,
  referenciaAlinhamento: null,
};

const GRAVADO = [
  { chave: 'alerta_documento_dias', valor: '45', inicio_vigencia: INICIO, valor_anterior: '30' },
];

describe('alterarParametro', () => {
  test('pré-checagem compara no SQL (::numeric); a função recebe o valor como texto', async () => {
    const { banco, consultas } = poolFalso([
      ['WHERE chave = $2::text', [{ sensivel: false, igual: false }]],
      ['alterar_parametro(', [{ id: VALOR_ID }]],
      ['FROM ler_parametro_valor(', GRAVADO],
    ]);
    const resultado = await banco.alterarParametro(ENTRADA);
    assert.deepEqual(resultado, {
      ok: true,
      valor: {
        chave: 'alerta_documento_dias',
        valor: '45',
        valorAnterior: '30',
        inicioVigencia: INICIO.toISOString(),
        valorId: VALOR_ID,
      },
    });
    const pre = consultas.find((c) => c.texto.includes('FROM ler_parametros('));
    assert.ok(pre !== undefined);
    assert.match(pre.texto, /valor = \$3::numeric/);
    assert.deepEqual(pre.valores, [ATOR, 'alerta_documento_dias', '45']);
    const gravado = consultas.find((c) => c.texto.includes('FROM ler_parametro_valor('));
    assert.ok(gravado !== undefined);
    assert.deepEqual(gravado.valores, [ATOR, VALOR_ID]);
    const funcao = consultas.find((c) => c.texto.includes('alterar_parametro('));
    assert.ok(funcao !== undefined);
    assert.match(funcao.texto, /\$3::numeric/);
    assert.equal(typeof funcao.valores[2], 'string', 'o valor vai como texto, nunca como number');
    assert.ok(!funcao.texto.includes(MOTIVO));
    assert.equal(textos(consultas).at(0), 'BEGIN');
    assert.equal(textos(consultas).at(-1), 'COMMIT');
    semSelectAsterisco(consultas);
  });

  for (const [nome, linha, recusa] of [
    ['parâmetro desconhecido', undefined, 'alvo_inexistente'],
    [
      'parâmetro sensível pelo caminho direto',
      { sensivel: true, igual: false },
      'caminho_incorreto',
    ],
    ['valor igual ao vigente', { sensivel: false, igual: true }, 'nada_a_alterar'],
  ] as const) {
    test(`${nome}: recusa sem chamar a função, com ROLLBACK`, async () => {
      const { banco, consultas } = poolFalso(
        linha === undefined ? [] : [['WHERE chave = $2::text', [linha]]],
      );
      const resultado = await banco.alterarParametro(ENTRADA);
      assert.deepEqual(resultado, { ok: false, recusa });
      assert.ok(!textos(consultas).some((t) => t.includes('alterar_parametro(')));
      assert.equal(textos(consultas).at(-1), 'ROLLBACK');
    });
  }
});

describe('solicitarAlteracao', () => {
  test('parâmetro comum por pedido: caminho_incorreto, sem chamar a função', async () => {
    const { banco, consultas } = poolFalso([
      ['WHERE chave = $2::text', [{ sensivel: false, igual: false }]],
    ]);
    const resultado = await banco.solicitarAlteracao(ENTRADA);
    assert.deepEqual(resultado, { ok: false, recusa: 'caminho_incorreto' });
    assert.ok(!textos(consultas).some((t) => t.includes('solicitar_alteracao_parametro(')));
  });

  test('sensível: chama a função com o valor em texto e lê o pedido por ler_parametro_alteracao', async () => {
    const { banco, consultas } = poolFalso([
      ['WHERE chave = $2::text', [{ sensivel: true, igual: false }]],
      ['solicitar_alteracao_parametro(', [{ id: PEDIDO }]],
      [
        'FROM ler_parametro_alteracao(',
        [
          {
            parametro_chave: 'limite_variacao_reajuste',
            valor_novo: '25.5',
            valor_na_criacao: '20',
            situacao: 'solicitado',
          },
        ],
      ],
    ]);
    const resultado = await banco.solicitarAlteracao({
      ...ENTRADA,
      chave: 'limite_variacao_reajuste',
      valor: '25.5',
    });
    assert.deepEqual(resultado, {
      ok: true,
      valor: {
        id: PEDIDO,
        chave: 'limite_variacao_reajuste',
        valorNovo: '25.5',
        valorNaCriacao: '20',
        situacao: 'solicitado',
      },
    });
    const funcao = consultas.find((c) => c.texto.includes('solicitar_alteracao_parametro('));
    assert.ok(funcao !== undefined);
    assert.equal(funcao.valores[2], '25.5');
    assert.ok(
      !textos(consultas).some((t) => /FROM (parametro_alteracao|vw_parametro_alteracao)\b/.test(t)),
      'pela função (0022), nunca pela tabela nem pela visão',
    );
    semSelectAsterisco(consultas);
  });
});

describe('decisões', () => {
  test('aprovação: compara o valor pedido com o vigente no SQL e lê o gravado de ler_parametro_valor', async () => {
    const { banco, consultas } = poolFalso([
      ['FROM ler_parametro_alteracao(', [{ situacao: 'solicitado', igual: false }]],
      ['aprovar_alteracao_parametro(', [{ id: VALOR_ID }]],
      ['FROM ler_parametro_valor(', GRAVADO],
    ]);
    const resultado = await banco.aprovarAlteracao({ ator: ATOR, id: PEDIDO, motivo: MOTIVO });
    assert.ok(resultado.ok);
    assert.equal(resultado.valor.id, PEDIDO);
    assert.equal(resultado.valor.valorId, VALOR_ID);
    const pre = consultas.find((c) => c.texto.includes('FROM ler_parametro_alteracao('));
    assert.ok(pre !== undefined);
    assert.match(pre.texto, /a\.valor_novo = v\.valor/);
    assert.match(pre.texto, /LEFT JOIN ler_parametros\(\$1::uuid\) v/);
    assert.deepEqual(pre.valores, [ATOR, PEDIDO]);
    assert.ok(
      consultas.every((c) => c.via === 'conexao'),
      'tudo na mesma transação',
    );
    semSelectAsterisco(consultas);
  });

  for (const [nome, linha, recusa] of [
    ['pedido inexistente', undefined, 'alvo_inexistente'],
    ['pedido já decidido', { situacao: 'rejeitado', igual: false }, 'ja_decidido'],
    ['valor pedido já é o vigente', { situacao: 'solicitado', igual: true }, 'nada_a_alterar'],
  ] as const) {
    test(`aprovação, ${nome}: ${recusa}`, async () => {
      const { banco, consultas } = poolFalso(
        linha === undefined ? [] : [['FROM ler_parametro_alteracao(', [linha]]],
      );
      const resultado = await banco.aprovarAlteracao({ ator: ATOR, id: PEDIDO, motivo: MOTIVO });
      assert.deepEqual(resultado, { ok: false, recusa });
      assert.ok(!textos(consultas).some((t) => t.includes('aprovar_alteracao_parametro(')));
    });
  }

  test('rejeitar e cancelar: ja_decidido sem chamar a função', async () => {
    for (const metodo of ['rejeitarAlteracao', 'cancelarAlteracao'] as const) {
      const { banco, consultas } = poolFalso([
        ['FROM ler_parametro_alteracao(', [{ situacao: 'cancelado', igual: false }]],
      ]);
      const resultado = await banco[metodo]({ ator: ATOR, id: PEDIDO, motivo: MOTIVO });
      assert.deepEqual(resultado, { ok: false, recusa: 'ja_decidido' }, metodo);
      assert.ok(!textos(consultas).some((t) => t.includes('_alteracao_parametro($1')), metodo);
    }
  });
});

describe('leituras', () => {
  test('lista: numeric como texto, caminho derivado do catálogo e pedidoEmAberto booleano', async () => {
    const { banco, consultas } = poolFalso([
      [
        'pedido_em_aberto',
        [
          {
            chave: 'alerta_documento_dias',
            descricao: 'Fictícia',
            tipo: 'dias',
            minimo: '1',
            maximo: '180',
            sensivel: false,
            valor: '30',
            vigente_desde: INICIO,
            pedido_em_aberto: false,
          },
        ],
      ],
    ]);
    const lista = await banco.listarParametros(ATOR);
    assert.deepEqual(lista, [
      {
        chave: 'alerta_documento_dias',
        descricao: 'Fictícia',
        tipo: 'dias',
        minimo: '1',
        maximo: '180',
        sensivel: false,
        caminho: 'direto',
        valor: '30',
        vigenteDesde: INICIO.toISOString(),
        pedidoEmAberto: false,
      },
    ]);
    const [consulta] = consultas;
    assert.ok(consulta !== undefined);
    assert.match(consulta.texto, /valor::text AS valor/);
    assert.match(consulta.texto, /FROM ler_parametros\(\$1::uuid\)/);
    assert.deepEqual(consulta.valores, [ATOR]);
    semSelectAsterisco(consultas);
  });

  test('histórico de chave desconhecida: o 22023 da função vira undefined (404 na rota)', async () => {
    const { banco, consultas } = poolFalso([], [['ler_parametro_historico(', '22023']]);
    assert.equal(
      await banco.historicoParametro(ATOR, 'nao_existe', { pagina: 1, limite: 20 }),
      undefined,
    );
    assert.equal(consultas.length, 1);
  });

  test('histórico: outro erro da função não é engolido (SC016 continua erro)', async () => {
    const { banco } = poolFalso([], [['ler_parametro_historico(', 'SC016']]);
    await assert.rejects(
      banco.historicoParametro(ATOR, 'alerta_documento_dias', { pagina: 1, limite: 20 }),
    );
  });

  test('histórico além do fim: itens vazios e o total da contagem', async () => {
    const { banco, consultas } = poolFalso([
      ['ler_parametro_historico(', [{ total: 3, id: null }]],
    ]);
    const historico = await banco.historicoParametro(ATOR, 'alerta_documento_dias', {
      pagina: 2,
      limite: 5,
    });
    assert.deepEqual(historico, { pagina: 2, limite: 5, total: 3, itens: [] });
    semSelectAsterisco(consultas);
  });

  test('pedidos: filtros como parâmetros, colunas listadas', async () => {
    const { banco, consultas } = poolFalso([
      ['ler_parametro_alteracoes(', [{ total: 0, id: null }]],
    ]);
    await banco.listarAlteracoes(ATOR, {
      pagina: 1,
      limite: 20,
      chave: 'limite_variacao_reajuste',
    });
    const [consulta] = consultas;
    assert.ok(consulta !== undefined);
    assert.deepEqual(consulta.valores, [ATOR, 20, 0, null, 'limite_variacao_reajuste', null, null]);
    assert.ok(!consulta.texto.includes('limite_variacao_reajuste'));
    semSelectAsterisco(consultas);
  });
});
