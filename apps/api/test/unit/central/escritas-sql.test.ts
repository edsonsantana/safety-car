// Escritas da Central na camada de banco: transação única, pré-checagens antes da função,
// ROLLBACK em recusa e em erro, e o erro do pg reduzido a função + SQLSTATE.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import pg from 'pg';

import { type Conexao, criarBancoCentral, type PoolCentral } from '../../../src/central/banco.ts';
import { ErroFuncaoBanco } from '../../../src/central/erros.ts';
import { serializarErro } from '../../../src/log.ts';
import { uuidTeste } from '../../apoio-central.ts';

const ATOR = uuidTeste(0x1a);
const ALVO = uuidTeste(0x1b);
const MOTIVO = 'Motivo fictício do teste';

type Resposta = Record<string, unknown>[] | Error;

/**
 * Pool falso: cada consulta é registrada; a resposta é a da primeira regra cujo trecho aparece
 * no SQL (sem regra: nenhuma linha). Conta as conexões emprestadas e as devolvidas.
 */
function poolFalso(regras: [string, Resposta][] = []) {
  const consultas: { texto: string; valores: unknown[] }[] = [];
  const devolucoes: boolean[] = [];
  let emprestadas = 0;
  const query = (texto: string, valores: unknown[]) => {
    consultas.push({ texto, valores });
    const regra = regras.find(([trecho]) => texto.includes(trecho));
    const resposta = regra?.[1] ?? [];
    if (resposta instanceof Error) return Promise.reject(resposta);
    return Promise.resolve({ rows: resposta } as unknown as pg.QueryResult);
  };
  const pool: PoolCentral = {
    query: () => Promise.reject(new Error('as escritas não usam o pool fora da transação')),
    connect: () => {
      emprestadas += 1;
      const conexao: Conexao = {
        query: query as Conexao['query'],
        release: (descartar?: boolean) => {
          devolucoes.push(descartar === true);
        },
      };
      return Promise.resolve(conexao);
    },
  };
  return {
    banco: criarBancoCentral(pool),
    consultas,
    devolucoes,
    emprestadas: () => emprestadas,
    sql: () => consultas.map((c) => c.texto.split(/\s+/).slice(0, 2).join(' ')),
  };
}

function erroPg(code: string): pg.DatabaseError {
  const erro = new pg.DatabaseError(`operador ${ALVO} já tem a permissão vigente`, 0, 'error');
  erro.code = code;
  erro.where = `PL/pgSQL function permissao_concessao_validar() ${MOTIVO}`;
  return erro;
}

// Pré-checagens pelas funções da 0022: ler_operador e ler_catalogo_permissoes.
const ALVO_ATIVO: [string, Resposta] = ['FROM ler_operador(', [{ ativo: true }]];
const ALVO_INATIVO: [string, Resposta] = ['FROM ler_operador(', [{ ativo: false }]];
const PERMISSAO_EXISTE: [string, Resposta] = ['FROM ler_catalogo_permissoes(', [{ '?column?': 1 }]];

describe('concederPermissao', () => {
  test('sucesso: BEGIN, pré-checagens, função com o ator e o motivo, COMMIT e devolução', async () => {
    const pool = poolFalso([
      ALVO_ATIVO,
      PERMISSAO_EXISTE,
      ['conceder_permissao(', [{ id: uuidTeste(0xc1) }]],
    ]);
    const resultado = await pool.banco.concederPermissao({
      ator: ATOR,
      operador: ALVO,
      codigo: 'aprovar_reajuste_taxa',
      motivo: MOTIVO,
    });
    assert.deepEqual(resultado, { ok: true, valor: { concessaoId: uuidTeste(0xc1) } });
    assert.deepEqual(pool.sql(), [
      'BEGIN',
      'SELECT ativo',
      'SELECT 1',
      'SELECT conceder_permissao($1::uuid,',
      'COMMIT',
    ]);
    assert.deepEqual(pool.consultas[3]?.valores, [ATOR, ALVO, 'aprovar_reajuste_taxa', MOTIVO]);
    assert.equal(pool.emprestadas(), 1);
    assert.deepEqual(pool.devolucoes, [false]);
  });

  test('alvo inexistente, inativo ou permissão fora do catálogo: recusa, sem função, ROLLBACK', async () => {
    const casos: [[string, Resposta][], string][] = [
      [[], 'alvo_inexistente'],
      [[ALVO_INATIVO], 'operador_inativo'],
      [[ALVO_ATIVO], 'permissao_inexistente'],
    ];
    for (const [regras, recusa] of casos) {
      const pool = poolFalso(regras);
      const resultado = await pool.banco.concederPermissao({
        ator: ATOR,
        operador: ALVO,
        codigo: 'inexistente',
        motivo: MOTIVO,
      });
      assert.deepEqual(resultado, { ok: false, recusa });
      assert.ok(!pool.sql().some((s) => s.includes('conceder_permissao')), recusa);
      assert.equal(pool.sql().at(-1), 'ROLLBACK');
      assert.deepEqual(pool.devolucoes, [false]);
    }
  });

  test('erro da função: ROLLBACK, conexão devolvida e ErroFuncaoBanco sem mensagem', async () => {
    const pool = poolFalso([
      ALVO_ATIVO,
      PERMISSAO_EXISTE,
      ['conceder_permissao(', erroPg('SC018')],
    ]);
    const erro = await pool.banco
      .concederPermissao({ ator: ATOR, operador: ALVO, codigo: 'x', motivo: MOTIVO })
      .then(
        () => assert.fail('deveria falhar'),
        (e: unknown) => e,
      );
    assert.ok(erro instanceof ErroFuncaoBanco);
    assert.equal(erro.funcao, 'conceder_permissao');
    assert.equal(erro.sqlstate, 'SC018');
    const serializado = JSON.stringify(serializarErro(erro));
    assert.ok(!serializado.includes(ALVO) && !serializado.includes(MOTIVO));
    assert.equal(pool.sql().at(-1), 'ROLLBACK');
    assert.deepEqual(pool.devolucoes, [false]);
  });

  test('se o ROLLBACK também falha, a conexão é descartada', async () => {
    const pool = poolFalso([
      ALVO_ATIVO,
      PERMISSAO_EXISTE,
      ['conceder_permissao(', erroPg('57014')],
      ['ROLLBACK', new Error('conexão perdida')],
    ]);
    await assert.rejects(
      pool.banco.concederPermissao({ ator: ATOR, operador: ALVO, codigo: 'x', motivo: MOTIVO }),
      ErroFuncaoBanco,
    );
    assert.deepEqual(pool.devolucoes, [true]);
  });

  test('falha ao obter conexão: ErroFuncaoBanco "conexao" (503)', async () => {
    const banco = criarBancoCentral({
      query: () => Promise.reject(new Error('não usado')),
      connect: () => Promise.reject(new Error('timeout exceeded when trying to connect')),
    });
    const erro = await banco
      .concederPermissao({ ator: ATOR, operador: ALVO, codigo: 'x', motivo: MOTIVO })
      .catch((e: unknown) => e);
    assert.ok(erro instanceof ErroFuncaoBanco);
    assert.equal(erro.sqlstate, 'conexao');
  });
});

describe('revogarPermissao', () => {
  test('alvo inativo ainda pode ter a permissão revogada', async () => {
    const pool = poolFalso([
      ALVO_INATIVO,
      PERMISSAO_EXISTE,
      ['revogar_permissao(', [{ id: uuidTeste(0xd1) }]],
    ]);
    const resultado = await pool.banco.revogarPermissao({
      ator: ATOR,
      operador: ALVO,
      codigo: 'solicitar_reajuste_taxa',
      motivo: MOTIVO,
    });
    assert.deepEqual(resultado, { ok: true, valor: { revogacaoId: uuidTeste(0xd1) } });
    assert.equal(pool.sql().at(-1), 'COMMIT');
  });

  test('código fora do catálogo: recusa sem chamar a função', async () => {
    const pool = poolFalso([ALVO_ATIVO]);
    const resultado = await pool.banco.revogarPermissao({
      ator: ATOR,
      operador: ALVO,
      codigo: 'nao_existe',
      motivo: MOTIVO,
    });
    assert.deepEqual(resultado, { ok: false, recusa: 'permissao_inexistente' });
    assert.ok(!pool.sql().some((s) => s.includes('revogar_permissao')));
  });
});

describe('definirOperadorAtivo', () => {
  test('repetição (já na situação pedida): recusa sem chamar a função', async () => {
    const pool = poolFalso([ALVO_INATIVO]);
    const resultado = await pool.banco.definirOperadorAtivo({
      ator: ATOR,
      operador: ALVO,
      ativo: false,
      motivo: MOTIVO,
    });
    assert.deepEqual(resultado, { ok: false, recusa: 'situacao_ja_aplicada' });
    assert.ok(!pool.sql().some((s) => s.includes('definir_operador_ativo')));
  });

  test('sobre si mesmo: a decisão fica com a função (SC017), não com a pré-checagem', async () => {
    const pool = poolFalso([ALVO_ATIVO, ['definir_operador_ativo(', erroPg('SC017')]]);
    const erro = await pool.banco
      .definirOperadorAtivo({ ator: ATOR, operador: ATOR, ativo: true, motivo: MOTIVO })
      .catch((e: unknown) => e);
    assert.ok(erro instanceof ErroFuncaoBanco);
    assert.equal(erro.sqlstate, 'SC017');
  });

  test('mudança real: função com o booleano', async () => {
    const pool = poolFalso([ALVO_ATIVO]);
    const resultado = await pool.banco.definirOperadorAtivo({
      ator: ATOR,
      operador: ALVO,
      ativo: false,
      motivo: MOTIVO,
    });
    assert.deepEqual(resultado, { ok: true, valor: undefined });
    assert.deepEqual(pool.consultas[2]?.valores, [ATOR, ALVO, false, MOTIVO]);
  });
});

describe('definirStatusUsuario e cadastrarOperador', () => {
  test('status: só para operadores (não operador = recusa)', async () => {
    const pool = poolFalso();
    const resultado = await pool.banco.definirStatusUsuario({
      ator: ATOR,
      usuario: ALVO,
      status: 'suspenso',
      motivo: MOTIVO,
    });
    assert.deepEqual(resultado, { ok: false, recusa: 'alvo_inexistente' });
  });

  test('status: chama a função com o status pedido', async () => {
    const pool = poolFalso([ALVO_ATIVO]);
    await pool.banco.definirStatusUsuario({
      ator: ATOR,
      usuario: ALVO,
      status: 'bloqueado',
      motivo: MOTIVO,
    });
    assert.deepEqual(pool.consultas[2]?.valores, [ATOR, ALVO, 'bloqueado', MOTIVO]);
  });

  test('cadastro: quem já é operador é recusado antes da função', async () => {
    const pool = poolFalso([ALVO_ATIVO]);
    const resultado = await pool.banco.cadastrarOperador({
      ator: ATOR,
      usuario: ALVO,
      motivo: MOTIVO,
    });
    assert.deepEqual(resultado, { ok: false, recusa: 'ja_e_operador' });
    assert.ok(!pool.sql().some((s) => s.includes('cadastrar_operador')));
  });

  test('cadastro: usuário que não é operador chega à função', async () => {
    const pool = poolFalso();
    const resultado = await pool.banco.cadastrarOperador({
      ator: ATOR,
      usuario: ALVO,
      motivo: MOTIVO,
    });
    assert.deepEqual(resultado, { ok: true, valor: undefined });
    assert.deepEqual(pool.consultas[2]?.valores, [ATOR, ALVO, MOTIVO]);
  });
});
