// Integração da Central contra o banco DESCARTÁVEL safetycar_api_teste, com as funções reais.
// Rode só pelo script: bash db/scripts/testar_api_central.sh (recria o banco, carrega a semente
// fictícia e o apaga no fim). Tokens assinados com chaves locais (sem Keycloak).
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import type { FastifyInstance } from 'fastify';
import type pg from 'pg';

import { criarPool } from '../../../src/banco.ts';
import {
  type BancoCentral,
  criarBancoCentral,
  criarPoolCentral,
  verificarPapelCentral,
} from '../../../src/central/banco.ts';
import { ErroFuncaoBanco } from '../../../src/central/erros.ts';
import { carregarConfig, type Config } from '../../../src/config.ts';
import { serializarErro } from '../../../src/log.ts';
import {
  type Chaves,
  corpoErro,
  gerarChaves,
  montarAppCentral,
  tokenCentral,
} from '../../apoio-central.ts';

const BANCO_ESPERADO = 'safetycar_api_teste';

// Mesmos valores da semente (apps/api/test/integracao/central/semente.sql).
const id = (n: number) => `00000000-0000-4000-8000-0000000a0a0${String(n)}`;
const sub = (n: number) => `00000000-0000-4000-8000-0000000a0b0${String(n)}`;
const ADMIN = 1;
const SEM_PERMISSAO = 2;
const SUSPENSO = 3;
const SEM_OPERADOR = 4;
const SO_SOLICITA = 5;
const SO_APROVA = 6;
const REVOGADO = 7;

let config: Config;
let poolCentral: pg.Pool | undefined;
let poolApp: pg.Pool | undefined;
let banco: BancoCentral;
let chaves: Chaves;
const apps: FastifyInstance[] = [];

before(async () => {
  if (process.env.API_DB_NOME !== BANCO_ESPERADO) {
    throw new Error(
      `Teste da Central só roda no banco descartável ${BANCO_ESPERADO} ` +
        '(use: bash db/scripts/testar_api_central.sh).',
    );
  }
  config = carregarConfig();
  assert.equal(config.banco.nome, BANCO_ESPERADO);
  poolCentral = criarPoolCentral(config.central.banco);
  poolApp = criarPool(config.banco);
  banco = criarBancoCentral(poolCentral);
  chaves = await gerarChaves();
});

after(async () => {
  await Promise.all(apps.map((app) => app.close()));
  await Promise.all([poolCentral?.end(), poolApp?.end()]);
});

/** Pools criados no before (que recusa rodar fora do banco descartável). */
function pools(): { central: pg.Pool; app: pg.Pool } {
  if (poolCentral === undefined || poolApp === undefined) throw new Error('pools não criados');
  return { central: poolCentral, app: poolApp };
}

function montar() {
  const montado = montarAppCentral({ chaves, banco });
  apps.push(montado.app);
  return montado;
}

const bearer = async (n: number) => ({
  authorization: `Bearer ${await tokenCentral(chaves, sub(n))}`,
});

describe('papel e funções do banco da Central', () => {
  test('o pool da Central é o safetycar_central e já executa ator_central', async () => {
    assert.equal(await verificarPapelCentral(pools().central), 'safetycar_central');
  });

  test('o pool do app não executa ator_central (42501)', async () => {
    await assert.rejects(
      pools().app.query('SELECT ator_central($1::uuid)', [sub(ADMIN)]),
      (erro: unknown) => (erro as { code?: string }).code === '42501',
    );
  });

  test('ator_central: id só do operador ativo; NULL nos outros casos', async () => {
    assert.equal(await banco.atorPorSub(sub(ADMIN)), id(ADMIN));
    assert.equal(await banco.atorPorSub(sub(SEM_PERMISSAO)), id(SEM_PERMISSAO));
    assert.equal(await banco.atorPorSub(sub(SUSPENSO)), undefined);
    assert.equal(await banco.atorPorSub(sub(SEM_OPERADOR)), undefined);
    assert.equal(await banco.atorPorSub('00000000-0000-4000-8000-0000000a0b09'), undefined);
  });

  test('operador_tem_permissao e permissões vigentes', async () => {
    assert.equal(await banco.temPermissao(id(ADMIN), 'conceder_permissao'), true);
    assert.equal(await banco.temPermissao(id(SEM_PERMISSAO), 'conceder_permissao'), false);
    assert.deepEqual(await banco.permissoesVigentes(id(ADMIN)), [
      { codigo: 'conceder_permissao', sensivel: true },
    ]);
    assert.deepEqual(await banco.permissoesVigentes(id(SEM_PERMISSAO)), []);
  });

  test('SC016 real vira ErroFuncaoBanco sem a mensagem do banco (que traz o UUID)', async () => {
    const erro = await banco.registrarAcesso(id(SUSPENSO)).then(
      () => assert.fail('o usuário suspenso não registra acesso'),
      (e: unknown) => e,
    );
    assert.ok(erro instanceof ErroFuncaoBanco);
    assert.equal(erro.funcao, 'registrar_acesso_central');
    assert.equal(erro.sqlstate, 'SC016');
    assert.ok(!JSON.stringify(serializarErro(erro)).includes(id(SUSPENSO)));
  });

  test('sub fora do formato: 22P02 do banco, também sem mensagem', async () => {
    const erro = await banco.atorPorSub('nao-e-uuid').catch((e: unknown) => e);
    assert.ok(erro instanceof ErroFuncaoBanco);
    assert.equal(erro.sqlstate, '22P02');
  });
});

describe('rotas da Central com o banco real', () => {
  test('GET /central/eu: permissões do administrador; operador sem permissão recebe lista vazia', async () => {
    const { app } = montar();
    const admin = await app.inject({
      method: 'GET',
      url: '/central/eu',
      headers: await bearer(ADMIN),
    });
    assert.equal(admin.statusCode, 200);
    assert.deepEqual(admin.json<{ permissoes: unknown }>().permissoes, [
      { codigo: 'conceder_permissao', sensivel: true },
    ]);
    const semPermissao = await app.inject({
      method: 'GET',
      url: '/central/eu',
      headers: await bearer(SEM_PERMISSAO),
    });
    assert.deepEqual(semPermissao.json<{ permissoes: unknown }>().permissoes, []);
  });

  test('suspenso e sem cadastro de operador: o mesmo 403', async () => {
    const { app } = montar();
    const respostas = await Promise.all(
      [SUSPENSO, SEM_OPERADOR].map(async (n) =>
        app.inject({ method: 'GET', url: '/central/eu', headers: await bearer(n) }),
      ),
    );
    for (const resposta of respostas) {
      assert.equal(resposta.statusCode, 403);
      assert.deepEqual(corpoErro(resposta), {
        codigo: 'acesso_negado',
        mensagem: 'Acesso negado.',
      });
    }
  });

  test('POST /central/sessao grava o último acesso uma vez por login', async () => {
    const { app, log } = montar();
    const headers = await bearer(ADMIN);
    for (let i = 0; i < 2; i += 1) {
      assert.equal(
        (await app.inject({ method: 'POST', url: '/central/sessao', headers })).statusCode,
        204,
      );
    }
    const { rows } = await pools().central.query<{ ultimo: Date | null }>(
      'SELECT ultimo_acesso_em AS ultimo FROM vw_operador_central WHERE usuario_id = $1',
      [id(ADMIN)],
    );
    assert.ok(rows[0]?.ultimo instanceof Date, 'vw_operador_central mostra o último acesso');
    assert.ok(!log.texto.includes(sub(ADMIN)) && !log.texto.includes(id(ADMIN)));
  });

  test('o acesso entrou uma única vez na auditoria (conferido como migrator)', async (t) => {
    const senha = process.env.SAFETYCAR_MIGRATOR_PASSWORD;
    if (senha === undefined || senha === '') {
      t.skip('SAFETYCAR_MIGRATOR_PASSWORD ausente no .env');
      return;
    }
    const poolMigrator = criarPool({ ...config.banco, usuario: 'safetycar_migrator', senha });
    try {
      const { rows } = await poolMigrator.query<{ total: string }>(
        `SELECT count(*) AS total FROM auditoria
          WHERE acao = 'central_acesso' AND entidade_id = $1 AND papel_bd = 'safetycar_central'`,
        [id(ADMIN)],
      );
      assert.equal(rows[0]?.total, '1');
    } finally {
      await poolMigrator.end();
    }
  });
});

describe('leituras da Central (etapa 4) com o banco real', () => {
  const get = async (url: string, n: number, claims = {}) => {
    const { app, log } = montar();
    const token = await tokenCentral(chaves, sub(n), claims);
    const resposta = await app.inject({
      method: 'GET',
      url,
      headers: { authorization: `Bearer ${token}` },
    });
    return { resposta, log };
  };

  interface PaginaJson<T> {
    pagina: number;
    limite: number;
    total: number;
    itens: T[];
  }

  const semVariaveis = (h: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(h).filter(([k]) => k !== 'x-request-id' && k !== 'date'));

  test('catálogo e permissões do próprio ator (só sessão)', async () => {
    const catalogo = (await get('/central/permissoes/catalogo', SEM_PERMISSAO)).resposta;
    assert.equal(catalogo.statusCode, 200);
    const itens = catalogo.json<{ itens: { codigo: string; sensivel: boolean }[] }>().itens;
    assert.deepEqual(
      itens.map((p) => p.codigo),
      [
        'administrar_parametros',
        'analisar_cadastros',
        'aprovar_reajuste_taxa',
        'conceder_permissao',
        'solicitar_reajuste_taxa',
      ],
    );
    assert.equal(itens.find((p) => p.codigo === 'conceder_permissao')?.sensivel, true);

    const minhas = (await get('/central/permissoes', SO_SOLICITA)).resposta;
    assert.deepEqual(minhas.json(), {
      itens: [{ codigo: 'solicitar_reajuste_taxa', sensivel: false }],
    });
    const revogado = (await get('/central/permissoes', REVOGADO)).resposta;
    assert.deepEqual(revogado.json(), { itens: [] }, 'permissão revogada não é efetiva');
  });

  test('GET /central/usuarios: ordem estável, total e páginas nos limites', async () => {
    const { resposta, log } = await get('/central/usuarios?limite=100', ADMIN);
    assert.equal(resposta.statusCode, 200);
    assert.equal(resposta.headers['cache-control'], 'no-store');
    const todos = resposta.json<PaginaJson<{ id: string }>>();
    assert.equal(todos.total, 6, 'operadores 01, 02, 03, 05, 06 e 07');
    assert.deepEqual(
      todos.itens.map((o) => o.id).sort(),
      [ADMIN, SEM_PERMISSAO, SUSPENSO, SO_SOLICITA, SO_APROVA, REVOGADO].map(id).sort(),
    );
    assert.ok(!resposta.body.includes('exemplo.invalid'), 'sem e-mail');
    assert.ok(!log.texto.includes(sub(ADMIN)) && !log.texto.includes('exemplo.invalid'));

    // Páginas de 2: juntas reproduzem a lista completa, na mesma ordem, sem repetir nem pular.
    const paginas: string[] = [];
    for (let pagina = 1; pagina <= 3; pagina += 1) {
      const parte = (await get(`/central/usuarios?limite=2&pagina=${String(pagina)}`, ADMIN))
        .resposta;
      paginas.push(...parte.json<PaginaJson<{ id: string }>>().itens.map((o) => o.id));
    }
    assert.deepEqual(
      paginas,
      todos.itens.map((o) => o.id),
    );

    // Além do fim (inclusive no teto de 10000): itens vazios, mas o total verdadeiro.
    for (const pagina of [4, 10000]) {
      const alem = (await get(`/central/usuarios?limite=2&pagina=${String(pagina)}`, ADMIN))
        .resposta;
      assert.deepEqual(alem.json(), { pagina, limite: 2, total: 6, itens: [] });
    }
    for (const query of ['limite=101', 'pagina=10001', 'pagina=0']) {
      const invalida = (await get(`/central/usuarios?${query}`, ADMIN)).resposta;
      assert.equal(invalida.statusCode, 400, query);
    }
  });

  test('GET /central/usuarios/:id: concessões revogadas, sem motivos nem e-mail', async () => {
    const { resposta } = await get(`/central/usuarios/${id(REVOGADO)}`, ADMIN);
    assert.equal(resposta.statusCode, 200);
    const operador = resposta.json<{
      id: string;
      permissoes: {
        vigente: boolean;
        efetiva: boolean;
        revogadaEm: string | null;
        revogadaPor: string | null;
      }[];
    }>();
    assert.equal(operador.id, id(REVOGADO));
    assert.equal(operador.permissoes.length, 2);
    for (const p of operador.permissoes) {
      assert.equal(p.vigente, false);
      assert.equal(p.efetiva, false);
      assert.ok(p.revogadaEm !== null);
      assert.equal(p.revogadaPor, id(ADMIN));
    }
    assert.ok(!/motivo|TESTE|exemplo\.invalid/i.test(resposta.body), 'sem motivos nem e-mail');

    const inexistente = (await get('/central/usuarios/00000000-0000-4000-8000-0000000a0aff', ADMIN))
      .resposta;
    assert.equal(inexistente.statusCode, 404);
    assert.equal(corpoErro(inexistente).codigo, 'nao_encontrado');
    // Usuário central que não é operador não aparece nas visões da Central: também 404.
    const naoOperador = (await get(`/central/usuarios/${id(SEM_OPERADOR)}`, ADMIN)).resposta;
    assert.equal(naoOperador.statusCode, 404);
    assert.equal((await get('/central/usuarios/nao-e-uuid', ADMIN)).resposta.statusCode, 400);
  });

  test('sem conceder_permissao, inclusive revogada: 403 em /usuarios e /usuarios/:id', async () => {
    for (const n of [SO_SOLICITA, SO_APROVA, SEM_PERMISSAO, REVOGADO]) {
      for (const url of ['/central/usuarios', `/central/usuarios/${id(ADMIN)}`]) {
        const { resposta } = await get(url, n);
        assert.equal(resposta.statusCode, 403, `operador ${String(n)} em ${url}`);
        assert.deepEqual(corpoErro(resposta), {
          codigo: 'acesso_negado',
          mensagem: 'Acesso negado.',
        });
      }
    }
  });

  test('403 igual para não-operador, suspenso, sem permissão e permissão revogada', async () => {
    const respostas = await Promise.all(
      [SEM_OPERADOR, SUSPENSO, SO_SOLICITA, REVOGADO].map(
        async (n) => (await get('/central/usuarios', n)).resposta,
      ),
    );
    const primeira = respostas.at(0);
    assert.ok(primeira !== undefined);
    for (const resposta of respostas) {
      assert.equal(resposta.statusCode, 403);
      assert.equal(resposta.body, primeira.body);
      assert.deepEqual(semVariaveis(resposta.headers), semVariaveis(primeira.headers));
    }
  });

  test('GET /central/reajustes: os três lotes, do mais recente ao mais antigo, e filtros', async () => {
    for (const n of [SO_SOLICITA, SO_APROVA]) {
      const { resposta } = await get('/central/reajustes', n);
      assert.equal(resposta.statusCode, 200, `operador ${String(n)}`);
      const lista =
        resposta.json<
          PaginaJson<{ situacao: string; percentualBp: number; regrasAfetadas: number | null }>
        >();
      assert.equal(lista.total, 3);
      assert.deepEqual(
        lista.itens.map((r) => [r.situacao, r.percentualBp, r.regrasAfetadas]),
        [
          ['solicitado', -300, null],
          ['cancelado', 500, null],
          ['aprovado', 1000, 2],
        ],
      );
      assert.ok(!/"motivo|"regras"/.test(resposta.body), 'a lista não traz motivos nem regras');
    }
    const aprovados = (await get('/central/reajustes?situacao=aprovado', SO_APROVA)).resposta;
    assert.equal(aprovados.json<PaginaJson<unknown>>().total, 1);
    const futuro = encodeURIComponent(new Date(Date.now() + 86_400_000).toISOString());
    const nenhum = (await get(`/central/reajustes?de=${futuro}`, SO_APROVA)).resposta;
    assert.deepEqual(nenhum.json(), { pagina: 1, limite: 20, total: 0, itens: [] });
    const alem = (await get('/central/reajustes?pagina=2&limite=3', SO_APROVA)).resposta;
    assert.deepEqual(alem.json(), { pagina: 2, limite: 3, total: 3, itens: [] });
  });

  test('GET /central/reajustes/:id: motivos e regras com valor base e valor novo', async () => {
    const lista = (await get('/central/reajustes?situacao=aprovado', SO_SOLICITA)).resposta.json<
      PaginaJson<{ id: string }>
    >();
    const idAprovado = lista.itens.at(0)?.id;
    assert.ok(idAprovado !== undefined);
    const { resposta } = await get(`/central/reajustes/${idAprovado}`, SO_APROVA);
    assert.equal(resposta.statusCode, 200);
    const detalhe = resposta.json<{
      motivo: string;
      motivoDecisao: string | null;
      solicitadoPor: string;
      decididoPor: string | null;
      regras: { uf: string | null; valorBase: number; valorNovo: number }[];
    }>();
    assert.equal(detalhe.motivo, '[TESTE] lote aprovado');
    assert.equal(detalhe.motivoDecisao, '[TESTE] aprovado');
    assert.equal(detalhe.solicitadoPor, id(SO_SOLICITA));
    assert.equal(detalhe.decididoPor, id(SO_APROVA));
    assert.deepEqual(
      detalhe.regras.map((r) => [r.uf, r.valorBase, r.valorNovo]),
      [
        [null, 10000, 11000],
        ['SP', 12000, 13200],
      ],
    );
    const inexistente = (
      await get('/central/reajustes/00000000-0000-4000-8000-0000000a0aff', SO_APROVA)
    ).resposta;
    assert.equal(inexistente.statusCode, 404);
  });

  test('reajustes sem solicitar nem aprovar (inclusive revogada): 403', async () => {
    for (const n of [ADMIN, SEM_PERMISSAO, REVOGADO]) {
      const { resposta } = await get('/central/reajustes', n);
      assert.equal(resposta.statusCode, 403, `operador ${String(n)}`);
    }
  });

  test('sem token, acr errado e azp do app: 401 nas leituras', async () => {
    const { app } = montar();
    assert.equal((await app.inject({ method: 'GET', url: '/central/usuarios' })).statusCode, 401);
    const acr = (await get('/central/usuarios', ADMIN, { acr: '1' })).resposta;
    assert.equal(acr.statusCode, 401);
    const azp = (await get('/central/usuarios', ADMIN, { azp: 'safetycar-web' })).resposta;
    assert.equal(azp.statusCode, 401);
  });
});
