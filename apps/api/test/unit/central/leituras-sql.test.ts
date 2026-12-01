// Camada SQL das leituras da Central, com um executor falso: parâmetros sempre ligados (nunca
// interpolados), total correto além do fim da lista, conversão de bigint e erro sem mensagem.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import pg from 'pg';

import type { Executor } from '../../../src/central/banco.ts';
import { ErroFuncaoBanco } from '../../../src/central/erros.ts';
import { criarLeiturasCentral, inteiroSeguro } from '../../../src/central/leituras.ts';

interface Chamada {
  texto: string;
  valores: unknown[];
}

/** Primeiro elemento, que precisa existir. */
function primeiro<T>(lista: T[]): T {
  const item = lista.at(0);
  assert.ok(item !== undefined, 'lista vazia');
  return item;
}

function executorFalso(respostas: unknown[][]) {
  const chamadas: Chamada[] = [];
  const executor: Executor = {
    query<R extends pg.QueryResultRow>(texto: string, valores: unknown[]) {
      chamadas.push({ texto, valores });
      const rows = (respostas.shift() ?? []) as R[];
      return Promise.resolve({ rows } as pg.QueryResult<R>);
    },
  };
  return { executor, chamadas };
}

/** Ator fictício: as funções ler_* (0022) recebem o ator como $1. */
const ATOR = '00000000-0000-4000-8000-0000000000a1';

test('operadores: página além do fim devolve itens vazios e o total da contagem', async () => {
  // O LEFT JOIN traz uma linha só com o total quando a página está vazia.
  const { executor, chamadas } = executorFalso([
    [{ total: 25, usuario_id: null, ativo: null, criado_em: null, ultimo_acesso_em: null }],
  ]);
  const pagina = await criarLeiturasCentral(executor).listarOperadores(ATOR, {
    pagina: 3,
    limite: 20,
  });
  assert.deepEqual(pagina, { pagina: 3, limite: 20, total: 25, itens: [] });
  const chamada = primeiro(chamadas);
  assert.deepEqual(chamada.valores, [ATOR, 20, 40]);
  assert.match(chamada.texto, /FROM ler_operadores\(\$1::uuid, \$2::integer, \$3::integer\)/);
});

test('operadores: tabela vazia dá total 0', async () => {
  const { executor } = executorFalso([
    [{ total: 0, usuario_id: null, ativo: null, criado_em: null, ultimo_acesso_em: null }],
  ]);
  const pagina = await criarLeiturasCentral(executor).listarOperadores(ATOR, {
    pagina: 1,
    limite: 20,
  });
  assert.deepEqual(pagina, { pagina: 1, limite: 20, total: 0, itens: [] });
});

test('reajustes: filtros vão como parâmetros, nunca no texto do SQL', async () => {
  const { executor, chamadas } = executorFalso([[]]);
  const de = '2026-11-01T00:00:00Z';
  await criarLeiturasCentral(executor).listarReajustes(ATOR, {
    pagina: 2,
    limite: 10,
    situacao: 'aprovado',
    de,
    ate: undefined,
  });
  const chamada = primeiro(chamadas);
  assert.deepEqual(chamada.valores, [ATOR, 10, 10, 'aprovado', de, null]);
  assert.ok(!chamada.texto.includes('aprovado') && !chamada.texto.includes(de));
  // A ordenação (solicitado_em DESC, id DESC) fica na função do banco.
  assert.match(chamada.texto, /FROM ler_reajustes\(\$1::uuid, /);
});

test('detalhe do reajuste: bigint dos valores vira number; inexistente vira undefined', async () => {
  const data = new Date('2026-11-03T12:00:00Z');
  const { executor } = executorFalso([
    [
      {
        id: '00000000-0000-4000-8000-000000000201',
        situacao: 'aprovado',
        percentual_bp: 1000,
        tipos_parceiro: ['chaveiro'],
        servicos: ['pneu'],
        ufs: null,
        regioes: null,
        inclui_nacional: true,
        componentes: ['base'],
        inclui_pontos_base: false,
        solicitado_por: '00000000-0000-4000-8000-000000000101',
        solicitado_em: data,
        decidido_por: '00000000-0000-4000-8000-000000000102',
        decidido_em: data,
        inicio_efetivo: data,
        regras_afetadas: 1,
        motivo: '[TESTE]',
        motivo_excecao: null,
        indice_referencia: null,
        limite_bp_na_criacao: 2000,
        motivo_decisao: '[TESTE]',
      },
    ],
    [
      {
        regra_id: '00000000-0000-4000-8000-000000000301',
        regra_origem_id: '00000000-0000-4000-8000-000000000401',
        tipo_parceiro_codigo: 'chaveiro',
        servico_codigo: 'pneu',
        uf: null,
        componente: 'base',
        unidade: 'centavos',
        valor_base: '10000',
        valor_novo: '11000',
        inicio_vigencia: data,
      },
    ],
    [],
  ]);
  const leituras = criarLeiturasCentral(executor);
  const detalhe = await leituras.reajuste(ATOR, '00000000-0000-4000-8000-000000000201');
  assert.ok(detalhe !== undefined);
  assert.deepEqual(
    detalhe.regras.map((r) => [r.valorBase, r.valorNovo]),
    [[10000, 11000]],
  );
  assert.equal(detalhe.solicitadoEm, data.toISOString());
  assert.equal(await leituras.reajuste(ATOR, '00000000-0000-4000-8000-000000000999'), undefined);
});

test('inteiroSeguro recusa o que não cabe exatamente num number', () => {
  assert.equal(inteiroSeguro('9007199254740991'), Number.MAX_SAFE_INTEGER);
  assert.throws(() => inteiroSeguro('9007199254740993'));
  assert.throws(() => inteiroSeguro('1.5'));
});

test('erro do pg vira ErroFuncaoBanco só com a função e o SQLSTATE', async () => {
  const executor: Executor = {
    query() {
      const erro = new pg.DatabaseError(
        'mensagem com 00000000-0000-4000-8000-000000000001',
        0,
        'error',
      );
      erro.code = '57014';
      return Promise.reject(erro);
    },
  };
  await assert.rejects(criarLeiturasCentral(executor).catalogoPermissoes(ATOR), (erro: unknown) => {
    assert.ok(erro instanceof ErroFuncaoBanco);
    assert.equal(erro.funcao, 'ler_catalogo_permissoes');
    assert.equal(erro.sqlstate, '57014');
    assert.ok(!erro.message.includes('00000000'));
    return true;
  });
});
