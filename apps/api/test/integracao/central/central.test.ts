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
import { UFS_POR_REGIAO_PIOR_CASO } from '../../../src/central/definicao.ts';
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
// Dois dígitos desde a 6a (operadores 10 e 11): 1 → …0a0a01, 10 → …0a0a10.
const id = (n: number) => `00000000-0000-4000-8000-0000000a0a${String(n).padStart(2, '0')}`;
const sub = (n: number) => `00000000-0000-4000-8000-0000000a0b${String(n).padStart(2, '0')}`;
const ADMIN = 1;
const SEM_PERMISSAO = 2;
const SUSPENSO = 3;
const SEM_OPERADOR = 4;
const SO_SOLICITA = 5;
const SO_APROVA = 6;
const REVOGADO = 7;
/** Alvo das escritas (etapa 5): operador ativo sem permissão; os testes o devolvem a isso. */
const ALVO = 8;
/** Central ativo sem cadastro de operador: alvo do cadastro (etapa 5, irreversível). */
const ALVO_CADASTRO = 9;
/** Segundo aprovador de reajuste (6a). */
const APROVA_2 = 10;
/** Pede e aprova reajuste (6a): prova a recusa de autoaprovação. */
const PEDE_E_APROVA = 11;
/** Só administrar_parametros: altera, pede e cancela; não decide (6c, 0024). */
const PARAMETROS_PEDE = 12;
/** Só aprovar_alteracao_parametro: aprova e rejeita; não altera, não pede nem cancela (0024). */
const PARAMETROS_APROVA = 13;
/** Sub que não existe na semente. */
const SUB_DESCONHECIDO = '00000000-0000-4000-8000-0000000a0bff';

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
  await Promise.all([poolCentral?.end(), poolApp?.end(), poolMigrator?.end()]);
});

let poolMigrator: pg.Pool | undefined;
/**
 * Pool do migrator, para as CONFERÊNCIAS dos testes (auditoria, tabelas e visões). Desde a 0022,
 * a Central lê só pelas funções ler_*, e a 0023 tira dela o SELECT direto: os testes não podem
 * conferir o banco pelo pool da Central. Obrigatório (testar_api_central.sh exige a senha).
 */
function migrator(): pg.Pool {
  const senha = process.env.SAFETYCAR_MIGRATOR_PASSWORD;
  if (senha === undefined || senha === '') {
    throw new Error('SAFETYCAR_MIGRATOR_PASSWORD ausente no .env (obrigatória desde a 0022)');
  }
  poolMigrator ??= criarPool({ ...config.banco, usuario: 'safetycar_migrator', senha });
  return poolMigrator;
}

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

  test('as leituras ler_* conferem a permissão no banco: SC016 real, sem a mensagem', async () => {
    const erro = await banco.listarOperadores(id(SO_SOLICITA), { pagina: 1, limite: 20 }).then(
      () => assert.fail('quem só solicita reajuste não lê os operadores'),
      (e: unknown) => e,
    );
    assert.ok(erro instanceof ErroFuncaoBanco);
    assert.equal(erro.funcao, 'ler_operadores');
    assert.equal(erro.sqlstate, 'SC016');
    assert.ok(!erro.message.includes(id(SO_SOLICITA)), 'sem o UUID da mensagem do banco');
    await assert.rejects(
      pools().app.query('SELECT * FROM ler_reajustes($1::uuid, 20, 0, NULL, NULL, NULL)', [
        id(ADMIN),
      ]),
      (e: unknown) => (e as { code?: string }).code === '42501',
      'o app não executa as leituras da Central',
    );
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
    assert.equal(await banco.atorPorSub(sub(ALVO)), id(ALVO));
    assert.equal(await banco.atorPorSub(sub(ALVO_CADASTRO)), undefined, 'ainda não é operador');
    assert.equal(await banco.atorPorSub(SUB_DESCONHECIDO), undefined);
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
    const corpoAdmin = admin.json<Record<string, unknown>>();
    // operadorId é o usuario.id do ator, e é o único campo novo (sem sub, e-mail nem nome).
    assert.deepEqual(Object.keys(corpoAdmin).sort(), ['operadorId', 'otp', 'permissoes']);
    assert.equal(corpoAdmin.operadorId, id(ADMIN));
    assert.ok(!admin.body.includes(sub(ADMIN)) && !admin.body.includes('@'));
    assert.deepEqual(corpoAdmin.permissoes, [{ codigo: 'conceder_permissao', sensivel: true }]);
    const semPermissao = await app.inject({
      method: 'GET',
      url: '/central/eu',
      headers: await bearer(SEM_PERMISSAO),
    });
    assert.deepEqual(semPermissao.json<{ permissoes: unknown }>().permissoes, []);
    assert.equal(semPermissao.json<{ operadorId: unknown }>().operadorId, id(SEM_PERMISSAO));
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
    const { rows } = await migrator().query<{ ultimo: Date | null }>(
      'SELECT ultimo_acesso_em AS ultimo FROM vw_operador_central WHERE usuario_id = $1',
      [id(ADMIN)],
    );
    assert.ok(rows[0]?.ultimo instanceof Date, 'vw_operador_central mostra o último acesso');
    assert.ok(!log.texto.includes(sub(ADMIN)) && !log.texto.includes(id(ADMIN)));
  });

  test('o acesso entrou uma única vez na auditoria (conferido como migrator)', async () => {
    const { rows } = await migrator().query<{ total: string }>(
      `SELECT count(*) AS total FROM auditoria
        WHERE acao = 'central_acesso' AND entidade_id = $1 AND papel_bd = 'safetycar_central'`,
      [id(ADMIN)],
    );
    assert.equal(rows[0]?.total, '1');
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
        'aprovar_alteracao_parametro',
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
    const todos = resposta.json<PaginaJson<{ id: string; email: string; status: string }>>();
    // Etapa 5: a semente ganhou o operador 08 (alvo das escritas); o 09 só vira operador nas
    // escritas, que rodam depois destas leituras. Etapa 6a: mais os operadores 10 e 11.
    // Etapa 6c: mais os operadores 12 (administrar_parametros) e 13 (aprovar_alteracao_parametro).
    assert.equal(todos.total, 11, 'operadores 01, 02, 03, 05, 06, 07, 08, 10, 11, 12 e 13');
    assert.deepEqual(
      todos.itens.map((o) => o.id).sort(),
      [
        ADMIN,
        SEM_PERMISSAO,
        SUSPENSO,
        SO_SOLICITA,
        SO_APROVA,
        REVOGADO,
        ALVO,
        APROVA_2,
        PEDE_E_APROVA,
        PARAMETROS_PEDE,
        PARAMETROS_APROVA,
      ]
        .map(id)
        .sort(),
    );
    // 0022 (pendência 23): e-mail e status do usuário, só com conceder_permissao; nunca no log.
    const suspenso = todos.itens.find((o) => o.id === id(SUSPENSO));
    assert.deepEqual(
      [suspenso?.email, suspenso?.status],
      ['api-central-03@exemplo.invalid', 'suspenso'],
      'o operador suspenso aparece com o status do usuário',
    );
    assert.ok(
      todos.itens.every((o) => o.email.endsWith('@exemplo.invalid')),
      'todo operador vem com e-mail',
    );
    assert.ok(!log.texto.includes(sub(ADMIN)), 'sub fora do log');
    assert.ok(
      !log.texto.includes('exemplo.invalid') && !log.texto.includes('@'),
      'e-mail fora do log',
    );

    // Páginas de 2: juntas reproduzem a lista completa, na mesma ordem, sem repetir nem pular.
    const paginas: string[] = [];
    for (let pagina = 1; pagina <= 6; pagina += 1) {
      const parte = (await get(`/central/usuarios?limite=2&pagina=${String(pagina)}`, ADMIN))
        .resposta;
      paginas.push(...parte.json<PaginaJson<{ id: string }>>().itens.map((o) => o.id));
    }
    assert.deepEqual(
      paginas,
      todos.itens.map((o) => o.id),
    );

    // Além do fim (inclusive no teto de 10000): itens vazios, mas o total verdadeiro.
    for (const pagina of [7, 10000]) {
      const alem = (await get(`/central/usuarios?limite=2&pagina=${String(pagina)}`, ADMIN))
        .resposta;
      assert.deepEqual(alem.json(), { pagina, limite: 2, total: 11, itens: [] });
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
    assert.ok(!/motivo|TESTE/i.test(resposta.body), 'sem motivos de concessão nem de revogação');
    assert.equal(
      resposta.json<{ email: string }>().email,
      'api-central-07@exemplo.invalid',
      'o detalhe traz o e-mail do usuário (0022, conceder_permissao)',
    );

    const inexistente = (await get('/central/usuarios/00000000-0000-4000-8000-0000000a0aff', ADMIN))
      .resposta;
    assert.equal(inexistente.statusCode, 404);
    assert.equal(corpoErro(inexistente).codigo, 'nao_encontrado');
    // Usuário central que não é operador não aparece nas visões da Central: também 404.
    const naoOperador = (await get(`/central/usuarios/${id(SEM_OPERADOR)}`, ADMIN)).resposta;
    assert.equal(naoOperador.statusCode, 404);
    assert.equal((await get('/central/usuarios/nao-e-uuid', ADMIN)).resposta.statusCode, 400);
  });

  test('GET /central/usuarios/sem-operador: centrais que ainda não são operadores', async () => {
    const { resposta, log } = await get('/central/usuarios/sem-operador', ADMIN);
    assert.equal(resposta.statusCode, 200);
    assert.equal(resposta.headers['cache-control'], 'no-store');
    const lista = resposta.json<PaginaJson<{ id: string; email: string; status: string }>>();
    // O 04 e o 09 (o 09 só vira operador nas escritas da etapa 5, que rodam depois).
    assert.deepEqual(
      lista.itens.map((u) => [u.id, u.email, u.status]).sort(),
      [
        [id(SEM_OPERADOR), 'api-central-04@exemplo.invalid', 'ativo'],
        [id(ALVO_CADASTRO), 'api-central-09@exemplo.invalid', 'ativo'],
      ].sort(),
    );
    assert.equal(lista.total, 2);
    assert.ok(
      !log.texto.includes('exemplo.invalid') && !log.texto.includes('@'),
      'e-mail fora do log',
    );
    for (const n of [SO_SOLICITA, SEM_PERMISSAO, REVOGADO]) {
      const negado = (await get('/central/usuarios/sem-operador', n)).resposta;
      assert.equal(negado.statusCode, 403, `operador ${String(n)}`);
      assert.ok(!negado.body.includes('exemplo.invalid'));
    }
    const invalida = (await get('/central/usuarios/sem-operador?limite=101', ADMIN)).resposta;
    assert.equal(invalida.statusCode, 400);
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

// Escritas (etapa 5). Rodam DEPOIS das leituras (o node:test roda os testes deste arquivo em
// ordem) e devolvem o operador 08 ao estado da semente: ativo e sem permissão vigente. Só o
// cadastro do 09 como operador fica, por não ter volta, e é o último teste que muda estado.
describe('escritas da Central (etapa 5) com o banco real', () => {
  const MOTIVO = '[TESTE] motivo fictício da integração';
  /** Ids gravados pelas escritas, conferidos na auditoria no fim. */
  const gravados = { concessao: '', revogacao: '' };

  type Metodo = 'POST' | 'PUT';
  const escrever = async (
    n: number,
    metodo: Metodo,
    url: string,
    corpo: unknown,
    opcoes: { idadeOtp?: number; tipo?: string; bruto?: string } = {},
  ) => {
    const { app, log } = montar();
    const authTime = Math.floor(Date.now() / 1000) - (opcoes.idadeOtp ?? 5);
    const token = await tokenCentral(chaves, sub(n), { auth_time: authTime });
    const resposta = await app.inject({
      method: metodo,
      url,
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': opcoes.tipo ?? 'application/json',
      },
      payload: opcoes.bruto ?? JSON.stringify(corpo),
    });
    assert.ok(!log.texto.includes(MOTIVO), `o motivo foi para o log (${url})`);
    assert.ok(!log.texto.includes('exemplo.invalid'), 'e-mail no log');
    assert.equal(resposta.headers['cache-control'], 'no-store');
    return resposta;
  };

  const usuario = (n: number | string) => `/central/usuarios/${typeof n === 'number' ? id(n) : n}`;
  const ID_INEXISTENTE = '00000000-0000-4000-8000-0000000a0aff';

  /** Todas as escritas, com corpo válido, sobre o alvo 08 (e o 09 no cadastro). */
  const TODAS: [Metodo, string, unknown][] = [
    ['POST', `${usuario(ALVO)}/permissoes`, { codigo: 'aprovar_reajuste_taxa', motivo: MOTIVO }],
    ['POST', `${usuario(ALVO)}/permissoes/conceder_permissao/revogacao`, { motivo: MOTIVO }],
    ['POST', `${usuario(ALVO)}/desativacao`, { motivo: MOTIVO }],
    ['POST', `${usuario(ALVO)}/ativacao`, { motivo: MOTIVO }],
    ['PUT', `${usuario(ALVO)}/status`, { status: 'suspenso', motivo: MOTIVO }],
    ['POST', `${usuario(ALVO_CADASTRO)}/operador`, { motivo: MOTIVO }],
  ];

  /** Situação do 08 pelo papel da Central: ator, operador ativo e permissões vigentes. */
  const situacaoAlvo = async () => {
    const { rows } = await migrator().query<{ ativo: boolean }>(
      'SELECT ativo FROM operador_central WHERE usuario_id = $1',
      [id(ALVO)],
    );
    const vigentes = await migrator().query<{ codigo: string }>(
      `SELECT permissao_codigo AS codigo FROM vw_operador_permissao
        WHERE operador_id = $1 AND vigente ORDER BY 1`,
      [id(ALVO)],
    );
    return {
      ator: await banco.atorPorSub(sub(ALVO)),
      ativo: rows[0]?.ativo,
      vigentes: vigentes.rows.map((r) => r.codigo),
    };
  };
  const SITUACAO_INICIAL = { ator: id(ALVO), ativo: true, vigentes: [] };

  const erro = (resposta: { body: string }) => corpoErro(resposta).codigo;

  test('sem conceder_permissao (inclusive revogada): 403 em toda escrita, nada gravado', async () => {
    for (const n of [SEM_PERMISSAO, SO_APROVA, REVOGADO]) {
      for (const [metodo, url, corpo] of TODAS) {
        const resposta = await escrever(n, metodo, url, corpo);
        assert.equal(resposta.statusCode, 403, `operador ${String(n)} em ${metodo} ${url}`);
        assert.equal(erro(resposta), 'acesso_negado');
      }
    }
    assert.deepEqual(await situacaoAlvo(), SITUACAO_INICIAL);
    assert.equal(await banco.atorPorSub(sub(ALVO_CADASTRO)), undefined);
  });

  test('OTP vencido (auth_time de 601 s): 401 otp_recente_exigido com max_age, nada gravado', async () => {
    for (const [metodo, url, corpo] of TODAS) {
      const resposta = await escrever(ADMIN, metodo, url, corpo, { idadeOtp: 601 });
      assert.equal(resposta.statusCode, 401, `${metodo} ${url}`);
      assert.equal(erro(resposta), 'otp_recente_exigido');
      assert.match(String(resposta.headers['www-authenticate']), /max_age=600/);
    }
    assert.deepEqual(await situacaoAlvo(), SITUACAO_INICIAL);
    assert.equal(await banco.atorPorSub(sub(ALVO_CADASTRO)), undefined);
  });

  test('415 e 400 antes de tocar o banco', async () => {
    const url = `${usuario(ALVO)}/desativacao`;
    const texto = await escrever(ADMIN, 'POST', url, null, { tipo: 'text/plain', bruto: MOTIVO });
    assert.equal(texto.statusCode, 415);
    const malformado = await escrever(ADMIN, 'POST', url, null, {
      bruto: `{"motivo":"${MOTIVO}"`,
    });
    assert.equal(malformado.statusCode, 400);
    const curto = await escrever(ADMIN, 'POST', url, { motivo: '  curto  ' });
    assert.equal(curto.statusCode, 400);
    assert.deepEqual(await situacaoAlvo(), SITUACAO_INICIAL);
  });

  test('conceder permissão sensível e revogar: 201, efetiva, repetição 409 e estado devolvido', async () => {
    const conceder = () =>
      escrever(ADMIN, 'POST', `${usuario(ALVO)}/permissoes`, {
        codigo: 'aprovar_reajuste_taxa',
        motivo: MOTIVO,
      });
    const revogar = () =>
      escrever(ADMIN, 'POST', `${usuario(ALVO)}/permissoes/aprovar_reajuste_taxa/revogacao`, {
        motivo: MOTIVO,
      });

    const concedida = await conceder();
    assert.equal(concedida.statusCode, 201);
    const { concessaoId, codigo } = concedida.json<{ concessaoId: string; codigo: string }>();
    assert.equal(codigo, 'aprovar_reajuste_taxa');
    assert.match(concessaoId, /^[0-9a-f-]{36}$/);
    gravados.concessao = concessaoId;
    assert.equal(await banco.temPermissao(id(ALVO), 'aprovar_reajuste_taxa'), true);

    const repetida = await conceder();
    assert.equal(repetida.statusCode, 409);
    assert.equal(erro(repetida), 'permissao_em_conflito');

    const revogada = await revogar();
    assert.equal(revogada.statusCode, 201);
    const corpo = revogada.json<{ revogacaoId: string; codigo: string }>();
    assert.equal(corpo.codigo, 'aprovar_reajuste_taxa');
    gravados.revogacao = corpo.revogacaoId;
    assert.equal(await banco.temPermissao(id(ALVO), 'aprovar_reajuste_taxa'), false);

    const revogadaDeNovo = await revogar();
    assert.equal(revogadaDeNovo.statusCode, 409);
    assert.equal(erro(revogadaDeNovo), 'permissao_em_conflito');
    assert.deepEqual(await situacaoAlvo(), SITUACAO_INICIAL);
  });

  test('conceder: a si mesmo 403, alvo inexistente ou não operador 404, fora do catálogo 422', async () => {
    const corpo = { codigo: 'solicitar_reajuste_taxa', motivo: MOTIVO };
    const aSiMesmo = await escrever(ADMIN, 'POST', `${usuario(ADMIN)}/permissoes`, corpo);
    assert.equal(aSiMesmo.statusCode, 403);
    assert.equal(erro(aSiMesmo), 'acao_sobre_si_mesmo');
    for (const alvo of [ID_INEXISTENTE, id(SEM_OPERADOR), id(ALVO_CADASTRO)]) {
      const resposta = await escrever(ADMIN, 'POST', `${usuario(alvo)}/permissoes`, corpo);
      assert.equal(resposta.statusCode, 404, alvo);
      assert.equal(erro(resposta), 'nao_encontrado');
    }
    const foraDoCatalogo = await escrever(ADMIN, 'POST', `${usuario(ALVO)}/permissoes`, {
      codigo: 'nao_existe',
      motivo: MOTIVO,
    });
    assert.equal(foraDoCatalogo.statusCode, 422);
    assert.equal(await banco.temPermissao(id(ADMIN), 'solicitar_reajuste_taxa'), false);
    assert.deepEqual(await situacaoAlvo(), SITUACAO_INICIAL);
  });

  test('revogar: o que não existe 409, fora do catálogo 404, último titular 409', async () => {
    const revogar = (n: number | string, codigo: string) =>
      escrever(ADMIN, 'POST', `${usuario(n)}/permissoes/${codigo}/revogacao`, { motivo: MOTIVO });

    const naoTem = await revogar(ALVO, 'solicitar_reajuste_taxa');
    assert.equal(naoTem.statusCode, 409);
    assert.equal(erro(naoTem), 'permissao_em_conflito');
    assert.equal((await revogar(ALVO, 'nao_existe')).statusCode, 404);
    assert.equal((await revogar(ID_INEXISTENTE, 'conceder_permissao')).statusCode, 404);

    // O 01 é o único titular efetivo de conceder_permissao (o 07 teve a dele revogada).
    const ultimo = await revogar(ADMIN, 'conceder_permissao');
    assert.equal(ultimo.statusCode, 409);
    assert.equal(erro(ultimo), 'ultimo_titular');
    assert.equal(await banco.temPermissao(id(ADMIN), 'conceder_permissao'), true);
  });

  test('desativar e reativar o operador: 204, repetição 409, inativo não recebe permissão', async () => {
    const acao = (n: number | string, qual: 'desativacao' | 'ativacao') =>
      escrever(ADMIN, 'POST', `${usuario(n)}/${qual}`, { motivo: MOTIVO });

    assert.equal((await acao(ALVO, 'desativacao')).statusCode, 204);
    assert.equal(await banco.atorPorSub(sub(ALVO)), undefined, 'inativo perde a sessão');
    const deNovo = await acao(ALVO, 'desativacao');
    assert.equal(deNovo.statusCode, 409);
    assert.equal(erro(deNovo), 'situacao_ja_aplicada');

    const concessao = await escrever(ADMIN, 'POST', `${usuario(ALVO)}/permissoes`, {
      codigo: 'aprovar_reajuste_taxa',
      motivo: MOTIVO,
    });
    assert.equal(concessao.statusCode, 409);
    assert.equal(erro(concessao), 'operador_inativo');

    assert.equal((await acao(ALVO, 'ativacao')).statusCode, 204);
    assert.equal((await acao(ALVO, 'ativacao')).statusCode, 409);

    const aSiMesmo = await acao(ADMIN, 'desativacao');
    assert.equal(aSiMesmo.statusCode, 403);
    assert.equal(erro(aSiMesmo), 'acao_sobre_si_mesmo');
    assert.equal((await acao(ID_INEXISTENTE, 'ativacao')).statusCode, 404);
    assert.deepEqual(await situacaoAlvo(), SITUACAO_INICIAL);
  });

  test('status do usuário: suspenso, bloqueado e de volta a ativo; repetição 409', async () => {
    const status = (s: string, n = ALVO) =>
      escrever(ADMIN, 'PUT', `${usuario(n)}/status`, { status: s, motivo: MOTIVO });

    assert.equal((await status('suspenso')).statusCode, 204);
    assert.equal(await banco.atorPorSub(sub(ALVO)), undefined, 'suspenso perde a sessão');
    const repetido = await status('suspenso');
    assert.equal(repetido.statusCode, 409);
    assert.equal(erro(repetido), 'situacao_ja_aplicada');
    assert.equal((await status('bloqueado')).statusCode, 204);
    assert.equal((await status('ativo')).statusCode, 204);

    const aSiMesmo = await status('suspenso', ADMIN);
    assert.equal(aSiMesmo.statusCode, 403);
    assert.equal(erro(aSiMesmo), 'acao_sobre_si_mesmo');
    // Usuário central que não é operador: a Central não o enxerga (pendência 23).
    assert.equal((await status('suspenso', SEM_OPERADOR)).statusCode, 404);
    assert.deepEqual(await situacaoAlvo(), SITUACAO_INICIAL);
  });

  test('cadastro de operador (irreversível, por último): 201, repetição 409, inexistente 404', async () => {
    const cadastrar = (n: number | string) =>
      escrever(ADMIN, 'POST', `${usuario(n)}/operador`, { motivo: MOTIVO });

    const cadastrado = await cadastrar(ALVO_CADASTRO);
    assert.equal(cadastrado.statusCode, 201);
    assert.deepEqual(cadastrado.json(), { id: id(ALVO_CADASTRO) });
    assert.equal(await banco.atorPorSub(sub(ALVO_CADASTRO)), id(ALVO_CADASTRO));

    const deNovo = await cadastrar(ALVO_CADASTRO);
    assert.equal(deNovo.statusCode, 409);
    assert.equal(erro(deNovo), 'ja_e_operador');
    const inexistente = await cadastrar(ID_INEXISTENTE);
    assert.equal(inexistente.statusCode, 404);
    assert.equal(erro(inexistente), 'nao_encontrado');
  });

  test('auditoria: um evento central_* por ação, pela Central, sem e-mail (como migrator)', async () => {
    const pool = migrator();
    interface Evento {
      ator: string | null;
      papel: string;
      motivo: string | null;
      status: string | null;
    }
    const eventos = async (acao: string, entidadeId: string) =>
      (
        await pool.query<Evento>(
          `SELECT ator_usuario_id AS ator, papel_bd AS papel, depois ->> 'motivo' AS motivo,
                  depois ->> 'status' AS status
             FROM auditoria WHERE acao = $1 AND entidade_id = $2 ORDER BY criado_em, id`,
          [acao, entidadeId],
        )
      ).rows;
    const umaVez = async (acao: string, entidadeId: string) => {
      const linhas = await eventos(acao, entidadeId);
      assert.equal(linhas.length, 1, `${acao} em ${entidadeId}`);
      const [linha] = linhas;
      assert.ok(linha !== undefined);
      assert.equal(linha.ator, id(ADMIN), acao);
      assert.equal(linha.papel, 'safetycar_central', acao);
      assert.equal(linha.motivo, MOTIVO, acao);
    };

    assert.ok(gravados.concessao !== '' && gravados.revogacao !== '', 'as escritas rodaram antes');
    await umaVez('central_permissao_concedida', gravados.concessao);
    await umaVez('central_permissao_revogada', gravados.revogacao);
    // A linha automática do trigger (parametrizacao_insert) acompanha cada uma.
    assert.equal((await eventos('parametrizacao_insert', gravados.concessao)).length, 1);
    assert.equal((await eventos('parametrizacao_insert', gravados.revogacao)).length, 1);
    // As repetições recusadas (409) não gravaram nada.
    await umaVez('central_desativar_operador', id(ALVO));
    await umaVez('central_ativar_operador', id(ALVO));
    await umaVez('central_cadastrar_operador', id(ALVO_CADASTRO));
    assert.deepEqual(
      (await eventos('central_definir_status_usuario', id(ALVO))).map((e) => e.status),
      ['suspenso', 'bloqueado', 'ativo'],
    );
    // Nenhuma ação recusada (sobre si mesmo, último titular) deixou evento sobre o 01.
    for (const acao of [
      'central_permissao_concedida',
      'central_permissao_revogada',
      'central_desativar_operador',
      'central_definir_status_usuario',
    ]) {
      const sobreAdmin: pg.QueryResult = await pool.query(
        `SELECT 1 FROM auditoria
          WHERE acao = $1 AND (entidade_id = $2::uuid OR depois ->> 'operador_id' = $3::text)`,
        [acao, id(ADMIN), id(ADMIN)],
      );
      assert.equal(sobreAdmin.rowCount, 0, acao);
    }
    const comEmail = await pool.query<{ total: string }>(
      `SELECT count(*) AS total FROM auditoria a WHERE to_jsonb(a)::text ILIKE '%exemplo.invalid%'`,
      [],
    );
    assert.equal(comEmail.rows[0]?.total, '0');
  });
});

// Reajuste de taxa (etapa 6a). Roda DEPOIS das leituras e das escritas da etapa 5, sobre as
// regras fictícias de chaveiro × bateria (nacional 200,00 e RJ 300,00). Não decide o lote 3 da
// semente (em aberto, chaveiro × pneu): ele serve para provar a recusa de lote sobreposto.
describe('reajuste de taxa (etapa 6a) com o banco real', () => {
  const MOTIVO = '[TESTE] motivo fictício do reajuste';
  const EXCECAO = '[TESTE] exceção fictícia ao limite';
  const ESCOPO_BATERIA = {
    tiposParceiro: ['chaveiro'],
    servicos: ['bateria'],
    incluiNacional: true,
    componentes: ['base'],
    incluiPontosBase: false,
  };
  /** Lotes criados aqui, conferidos na auditoria no fim. */
  const lotes: { id: string; decisao: 'aprovado' | 'rejeitado' | 'cancelado' | null }[] = [];

  type Metodo = 'POST' | 'GET';
  const chamar = async (
    n: number,
    metodo: Metodo,
    url: string,
    corpo?: unknown,
    opcoes: { idadeOtp?: number; app?: FastifyInstance } = {},
  ) => {
    const montado = opcoes.app === undefined ? montar() : undefined;
    const app = opcoes.app ?? montado?.app;
    assert.ok(app !== undefined);
    const authTime = Math.floor(Date.now() / 1000) - (opcoes.idadeOtp ?? 5);
    const token = await tokenCentral(chaves, sub(n), { auth_time: authTime });
    const resposta = await app.inject({
      method: metodo,
      url,
      headers: {
        authorization: `Bearer ${token}`,
        ...(metodo === 'POST' ? { 'content-type': 'application/json' } : {}),
      },
      ...(metodo === 'POST' ? { payload: JSON.stringify(corpo ?? {}) } : {}),
    });
    if (montado !== undefined) {
      for (const texto of [MOTIVO, EXCECAO, 'exemplo.invalid']) {
        assert.ok(!montado.log.texto.includes(texto), `${texto} no log (${url})`);
      }
    }
    assert.equal(resposta.headers['cache-control'], 'no-store');
    return resposta;
  };
  const erro = (resposta: { body: string }) => corpoErro(resposta).codigo;
  const pedir = (n: number, percentualBp: number, extra: Record<string, unknown> = {}) =>
    chamar(n, 'POST', '/central/reajustes', {
      ...ESCOPO_BATERIA,
      percentualBp,
      motivo: MOTIVO,
      ...extra,
    });
  const decidir = (n: number, id: string, acao: 'aprovacao' | 'rejeicao' | 'cancelamento') =>
    chamar(n, 'POST', `/central/reajustes/${id}/${acao}`, { motivo: MOTIVO });

  const totalLotes = async () =>
    Number(
      (await migrator().query<{ n: string }>('SELECT count(*) AS n FROM reajuste_taxa', [])).rows[0]
        ?.n,
    );
  /** Valores vigentes de chaveiro × bateria: [nacional, RJ]. */
  const valoresBateria = async () =>
    (
      await migrator().query<{ valor: string }>(
        `SELECT valor FROM regra_taxa
          WHERE tipo_parceiro_codigo = 'chaveiro' AND servico_codigo = 'bateria'
            AND componente = 'base' AND fim_vigencia IS NULL
          ORDER BY uf NULLS FIRST`,
        [],
      )
    ).rows.map((r) => Number(r.valor));
  /** O lote 3 da semente, o único em aberto antes desta seção. */
  const loteAberto = async () => {
    const { rows } = await migrator().query<{ id: string }>(
      `SELECT id FROM vw_reajuste_taxa WHERE situacao = 'solicitado' ORDER BY solicitado_em LIMIT 1`,
      [],
    );
    assert.ok(rows[0] !== undefined, 'o lote 3 da semente está em aberto');
    return rows[0].id;
  };

  test('permissão de cada rota: 403 uniforme, nada gravado', async () => {
    const lote3 = await loteAberto();
    const antes = await totalLotes();
    const casos: [number, Metodo, string, unknown][] = [
      [
        ADMIN,
        'POST',
        '/central/reajustes',
        { ...ESCOPO_BATERIA, percentualBp: 500, motivo: MOTIVO },
      ],
      [ADMIN, 'POST', '/central/reajustes/simulacao', { ...ESCOPO_BATERIA, percentualBp: 500 }],
      [
        SO_APROVA,
        'POST',
        '/central/reajustes',
        { ...ESCOPO_BATERIA, percentualBp: 500, motivo: MOTIVO },
      ],
      [SO_SOLICITA, 'POST', `/central/reajustes/${lote3}/aprovacao`, { motivo: MOTIVO }],
      [SO_SOLICITA, 'POST', `/central/reajustes/${lote3}/rejeicao`, { motivo: MOTIVO }],
      [SEM_PERMISSAO, 'POST', `/central/reajustes/${lote3}/cancelamento`, { motivo: MOTIVO }],
      [SEM_PERMISSAO, 'GET', `/central/reajustes/${lote3}/simulacao`, undefined],
      [
        REVOGADO,
        'POST',
        '/central/reajustes',
        { ...ESCOPO_BATERIA, percentualBp: 500, motivo: MOTIVO },
      ],
    ];
    for (const [n, metodo, url, corpo] of casos) {
      const resposta = await chamar(n, metodo, url, corpo);
      assert.equal(resposta.statusCode, 403, `operador ${String(n)} em ${metodo} ${url}`);
      assert.equal(erro(resposta), 'acesso_negado');
    }
    assert.equal(await totalLotes(), antes);
    assert.equal(await loteAberto(), lote3, 'o lote 3 continua em aberto');
  });

  test('OTP vencido: 401 nas escritas; as simulações continuam liberadas', async () => {
    const lote3 = await loteAberto();
    const antes = await totalLotes();
    for (const [n, url, corpo] of [
      [SO_SOLICITA, '/central/reajustes', { ...ESCOPO_BATERIA, percentualBp: 500, motivo: MOTIVO }],
      [SO_APROVA, `/central/reajustes/${lote3}/aprovacao`, { motivo: MOTIVO }],
      [SO_APROVA, `/central/reajustes/${lote3}/rejeicao`, { motivo: MOTIVO }],
      [SO_SOLICITA, `/central/reajustes/${lote3}/cancelamento`, { motivo: MOTIVO }],
    ] as const) {
      const resposta = await chamar(n, 'POST', url, corpo, { idadeOtp: 601 });
      assert.equal(resposta.statusCode, 401, url);
      assert.equal(erro(resposta), 'otp_recente_exigido');
      assert.match(String(resposta.headers['www-authenticate']), /max_age=600/);
    }
    const simulacao = await chamar(
      SO_SOLICITA,
      'POST',
      '/central/reajustes/simulacao',
      { ...ESCOPO_BATERIA, percentualBp: 500 },
      { idadeOtp: 601 },
    );
    assert.equal(simulacao.statusCode, 200);
    assert.equal(await totalLotes(), antes);
  });

  test('simulações: valores atual e novo, limite vigente; nada gravado', async () => {
    const antes = await totalLotes();
    const porCorpo = await chamar(SO_APROVA, 'POST', '/central/reajustes/simulacao', {
      ...ESCOPO_BATERIA,
      percentualBp: 1000,
    });
    assert.equal(porCorpo.statusCode, 200);
    const simulacao = porCorpo.json<{
      limiteVariacaoBp: number;
      itens: {
        uf: string | null;
        valorAtual: number;
        valorNovo: number;
        problema: string | null;
      }[];
    }>();
    assert.equal(simulacao.limiteVariacaoBp, 2000);
    assert.deepEqual(
      simulacao.itens.map((i) => [i.uf, i.valorAtual, i.valorNovo, i.problema]),
      [
        [null, 20000, 22000, null],
        ['RJ', 30000, 33000, null],
      ],
    );

    // Lote 3 (-3% em chaveiro × pneu, que o lote 1 levou a 110,00 e 132,00).
    const lote3 = await loteAberto();
    const porLote = await chamar(SO_SOLICITA, 'GET', `/central/reajustes/${lote3}/simulacao`);
    assert.equal(porLote.statusCode, 200);
    assert.deepEqual(
      porLote
        .json<{ itens: { uf: string | null; valorAtual: number; valorNovo: number }[] }>()
        .itens.map((i) => [i.uf, i.valorAtual, i.valorNovo]),
      [
        [null, 11000, 10670],
        ['SP', 13200, 12804],
      ],
    );
    const inexistente = await chamar(
      SO_SOLICITA,
      'GET',
      '/central/reajustes/00000000-0000-4000-8000-0000000a0aff/simulacao',
    );
    assert.equal(inexistente.statusCode, 404);
    assert.equal(await totalLotes(), antes);
    assert.deepEqual(await valoresBateria(), [20000, 30000]);
  });

  test('pedido: recusas do banco (lote sobreposto, a definir, escopo vazio, UF inválida)', async () => {
    const antes = await totalLotes();
    const casos: [Record<string, unknown>, number, string][] = [
      [{ servicos: ['pneu'] }, 409, 'pedido_em_aberto'], // o lote 3 cobre chaveiro × pneu
      [{ tiposParceiro: ['mecanica'], servicos: ['pneu'] }, 409, 'valor_a_definir'], // carga 0012
      [{ servicos: ['guincho_leve'] }, 422, 'escopo_vazio'],
      [{ ufs: ['ZZ'], incluiNacional: false }, 422, 'dados_invalidos'],
    ];
    for (const [extra, status, codigo] of casos) {
      const resposta = await pedir(SO_SOLICITA, 500, extra);
      assert.equal(resposta.statusCode, status, JSON.stringify(extra));
      assert.equal(erro(resposta), codigo, JSON.stringify(extra));
    }
    assert.equal(await totalLotes(), antes);
  });

  test('limite de variação: acima de 20% sem exceção 422; com exceção 201; sobreposto 409', async () => {
    const semExcecao = await pedir(SO_SOLICITA, 2500);
    assert.equal(semExcecao.statusCode, 422);
    assert.equal(erro(semExcecao), 'motivo_excecao_exigido');

    const comExcecao = await pedir(SO_SOLICITA, 2500, { motivoExcecao: EXCECAO });
    assert.equal(comExcecao.statusCode, 201);
    const criado = comExcecao.json<{
      id: string;
      percentualBp: number;
      limiteBpNaCriacao: number;
      acimaDoLimite: boolean;
    }>();
    assert.deepEqual(
      { ...criado, id: undefined },
      { id: undefined, percentualBp: 2500, limiteBpNaCriacao: 2000, acimaDoLimite: true },
    );
    lotes.push({ id: criado.id, decisao: 'cancelado' });

    const sobreposto = await pedir(SO_SOLICITA, 500);
    assert.equal(sobreposto.statusCode, 409);
    assert.equal(erro(sobreposto), 'pedido_em_aberto');

    // O próprio solicitante cancela (só com solicitar_reajuste_taxa); repetir dá 409.
    assert.equal((await decidir(SO_SOLICITA, criado.id, 'cancelamento')).statusCode, 204);
    const deNovo = await decidir(SO_SOLICITA, criado.id, 'cancelamento');
    assert.equal(deNovo.statusCode, 409);
    assert.equal(erro(deNovo), 'ja_decidido');
    assert.deepEqual(await valoresBateria(), [20000, 30000]);
  });

  let loteAuto = '';
  test('autoaprovação: quem pediu não aprova nem rejeita (403), mesmo tendo aprovar', async () => {
    const pedido = await pedir(PEDE_E_APROVA, 1000);
    assert.equal(pedido.statusCode, 201);
    loteAuto = pedido.json<{ id: string }>().id;
    for (const acao of ['aprovacao', 'rejeicao'] as const) {
      const resposta = await decidir(PEDE_E_APROVA, loteAuto, acao);
      assert.equal(resposta.statusCode, 403, acao);
      assert.equal(erro(resposta), 'acao_sobre_si_mesmo');
    }
    // Quem só pede e não é o solicitante também não cancela o lote de outro (SC016).
    const alheio = await decidir(SO_SOLICITA, loteAuto, 'cancelamento');
    assert.equal(alheio.statusCode, 403);
    assert.equal(erro(alheio), 'acesso_negado');
    const { rows } = await migrator().query<{ situacao: string }>(
      'SELECT situacao FROM vw_reajuste_taxa WHERE id = $1',
      [loteAuto],
    );
    assert.equal(rows[0]?.situacao, 'solicitado');
    assert.deepEqual(await valoresBateria(), [20000, 30000]);
  });

  let aprovacao:
    | {
        regras: {
          regraId: string;
          regraOrigemId: string;
          uf: string | null;
          valorBase: number;
          valorNovo: number;
        }[];
        regrasAfetadas: number;
      }
    | undefined;
  test('concorrência: aprovação e rejeição do MESMO lote ao mesmo tempo; uma decisão só', async () => {
    assert.ok(loteAuto !== '');
    const { app } = montar();
    const [aprovou, rejeitou] = await Promise.all([
      chamar(
        SO_APROVA,
        'POST',
        `/central/reajustes/${loteAuto}/aprovacao`,
        { motivo: MOTIVO },
        { app },
      ),
      chamar(
        APROVA_2,
        'POST',
        `/central/reajustes/${loteAuto}/rejeicao`,
        { motivo: MOTIVO },
        { app },
      ),
    ]);
    const status = [aprovou.statusCode, rejeitou.statusCode];
    const venceuAprovacao = aprovou.statusCode === 200;
    assert.deepEqual(status, venceuAprovacao ? [200, 409] : [409, 204], String(status));
    assert.equal(erro(venceuAprovacao ? rejeitou : aprovou), 'ja_decidido');

    const decisoes = await migrator().query<{ situacao: string }>(
      'SELECT situacao FROM reajuste_taxa_decisao WHERE reajuste_id = $1',
      [loteAuto],
    );
    assert.deepEqual(
      decisoes.rows.map((d) => d.situacao),
      [venceuAprovacao ? 'aprovado' : 'rejeitado'],
    );
    lotes.push({ id: loteAuto, decisao: venceuAprovacao ? 'aprovado' : 'rejeitado' });
    assert.deepEqual(await valoresBateria(), venceuAprovacao ? [22000, 33000] : [20000, 30000]);
    if (venceuAprovacao) aprovacao = aprovou.json();
  });

  test('aprovação grava e devolve as regras afetadas: ids, origem, valor base e novo', async () => {
    if (aprovacao === undefined) {
      // A rejeição venceu a corrida: um lote novo, aprovado sem concorrência.
      const pedido = await pedir(SO_SOLICITA, 1000);
      assert.equal(pedido.statusCode, 201);
      const id = pedido.json<{ id: string }>().id;
      const resposta = await decidir(SO_APROVA, id, 'aprovacao');
      assert.equal(resposta.statusCode, 200);
      aprovacao = resposta.json();
      lotes.push({ id, decisao: 'aprovado' });
    }
    assert.ok(aprovacao !== undefined);
    assert.equal(aprovacao.regrasAfetadas, 2);
    assert.deepEqual(
      aprovacao.regras.map((r) => [r.uf, r.valorBase, r.valorNovo]),
      [
        [null, 20000, 22000],
        ['RJ', 30000, 33000],
      ],
    );
    // O que a resposta diz é o que está em regra_taxa: a regra nova aponta a substituída, que
    // foi encerrada (continua consultável por id e por data).
    for (const regra of aprovacao.regras) {
      const { rows } = await migrator().query<{
        valor: string;
        regra_origem_id: string;
        valor_origem: string;
        origem_encerrada: boolean;
      }>(
        `SELECT n.valor, n.regra_origem_id, o.valor AS valor_origem,
                (o.fim_vigencia IS NOT NULL) AS origem_encerrada
           FROM regra_taxa n JOIN regra_taxa o ON o.id = n.regra_origem_id
          WHERE n.id = $1`,
        [regra.regraId],
      );
      assert.deepEqual(rows[0], {
        valor: String(regra.valorNovo),
        regra_origem_id: regra.regraOrigemId,
        valor_origem: String(regra.valorBase),
        origem_encerrada: true,
      });
    }
    assert.deepEqual(await valoresBateria(), [22000, 33000]);
  });

  test('repetição e lote inexistente: 409 ja_decidido e 404, nas três decisões', async () => {
    const decidido = lotes.find((l) => l.decisao === 'aprovado');
    assert.ok(decidido !== undefined);
    for (const [n, acao] of [
      [APROVA_2, 'aprovacao'],
      [APROVA_2, 'rejeicao'],
      [SO_APROVA, 'cancelamento'],
    ] as const) {
      const repetida = await decidir(n, decidido.id, acao);
      assert.equal(repetida.statusCode, 409, acao);
      assert.equal(erro(repetida), 'ja_decidido');
      const inexistente = await decidir(n, '00000000-0000-4000-8000-0000000a0aff', acao);
      assert.equal(inexistente.statusCode, 404, acao);
    }
  });

  test('rejeição por outro aprovador e cancelamento por aprovador: valores intactos', async () => {
    const rejeitar = await pedir(SO_SOLICITA, -300);
    assert.equal(rejeitar.statusCode, 201);
    const idRejeitado = rejeitar.json<{ id: string }>().id;
    assert.equal((await decidir(APROVA_2, idRejeitado, 'rejeicao')).statusCode, 204);
    lotes.push({ id: idRejeitado, decisao: 'rejeitado' });

    const cancelar = await pedir(SO_SOLICITA, -300);
    assert.equal(cancelar.statusCode, 201);
    const idCancelado = cancelar.json<{ id: string }>().id;
    assert.equal((await decidir(SO_APROVA, idCancelado, 'cancelamento')).statusCode, 204);
    lotes.push({ id: idCancelado, decisao: 'cancelado' });
    assert.deepEqual(await valoresBateria(), [22000, 33000]);
  });

  test('auditoria: um evento por pedido e por decisão, pela Central, sem e-mail', async () => {
    const pool = migrator();
    const eventos = async (entidadeId: string) =>
      (
        await pool.query<{ acao: string; papel: string; motivo: string | null }>(
          `SELECT acao, papel_bd AS papel, depois ->> 'motivo' AS motivo
             FROM auditoria
            WHERE entidade = 'reajuste_taxa' AND entidade_id = $1 AND acao LIKE 'central\\_%'
            ORDER BY criado_em, id`,
          [entidadeId],
        )
      ).rows;
    assert.ok(lotes.length >= 4, 'os lotes desta seção foram registrados');
    for (const lote of lotes) {
      const linhas = await eventos(lote.id);
      assert.deepEqual(
        linhas.map((l) => l.acao),
        ['central_reajuste_solicitado', `central_reajuste_${String(lote.decisao)}`],
        lote.id,
      );
      for (const linha of linhas) {
        assert.equal(linha.papel, 'safetycar_central');
        assert.equal(linha.motivo, MOTIVO);
      }
    }
    const comEmail = await pool.query<{ total: string }>(
      `SELECT count(*) AS total FROM auditoria a WHERE to_jsonb(a)::text ILIKE '%exemplo.invalid%'`,
      [],
    );
    assert.equal(comEmail.rows[0]?.total, '0');
  });
});

describe('definição da primeira tarifa (etapa 6b) com o banco real', () => {
  const MOTIVO = '[TESTE] motivo fictício da definição';
  /** Lotes criados por esta seção, com a decisão esperada; conferidos na auditoria no fim. */
  const lotes: { id: string; decisao: 'aprovada' | 'rejeitada' | 'cancelada' }[] = [];

  type Metodo = 'POST' | 'GET';
  const chamar = async (
    n: number,
    metodo: Metodo,
    url: string,
    corpo?: unknown,
    opcoes: { idadeOtp?: number } = {},
  ) => {
    const { app, log } = montar();
    const authTime = Math.floor(Date.now() / 1000) - (opcoes.idadeOtp ?? 5);
    const token = await tokenCentral(chaves, sub(n), { auth_time: authTime });
    const resposta = await app.inject({
      method: metodo,
      url,
      headers: {
        authorization: `Bearer ${token}`,
        ...(metodo === 'POST' ? { 'content-type': 'application/json' } : {}),
      },
      ...(metodo === 'POST' ? { payload: JSON.stringify(corpo ?? {}) } : {}),
    });
    for (const texto of [MOTIVO, '[TESTE]', 'exemplo.invalid']) {
      assert.ok(!log.texto.includes(texto), `${texto} no log (${url})`);
    }
    assert.equal(resposta.headers['cache-control'], 'no-store');
    return resposta;
  };
  const erro = (resposta: { body: string }) => corpoErro(resposta).codigo;
  const pedir = (n: number, itens: unknown[]) =>
    chamar(n, 'POST', '/central/definicoes', { itens, motivo: MOTIVO });
  const decidir = (n: number, lote: string, acao: 'aprovacao' | 'rejeicao' | 'cancelamento') =>
    chamar(n, 'POST', `/central/definicoes/${lote}/${acao}`, { motivo: MOTIVO });
  const totalLotes = async () =>
    Number(
      (await migrator().query<{ n: string }>('SELECT count(*) AS n FROM vw_definicao_taxa', []))
        .rows[0]?.n,
    );
  /** Regras de um escopo: situação, valor, lote de origem e vigência. */
  const regrasDoEscopo = async (
    tipo: string,
    servico: string,
    componente: string,
    uf: string | null,
  ) =>
    (
      await migrator().query<{
        id: string;
        situacao: string;
        valor: string;
        definicao_id: string | null;
        inicio_vigencia: Date;
        fim_vigencia: Date | null;
      }>(
        `SELECT id, situacao, valor, definicao_id, inicio_vigencia, fim_vigencia FROM regra_taxa
          WHERE tipo_parceiro_codigo = $1 AND servico_codigo = $2 AND componente = $3
            AND uf IS NOT DISTINCT FROM $4::text ORDER BY inicio_vigencia, id`,
        [tipo, servico, componente, uf],
      )
    ).rows;

  interface LoteJson {
    id: string;
    situacao: string;
    itens: number;
    regrasAfetadas: number | null;
  }

  test('permissão de cada rota: 403 uniforme, nada gravado', async () => {
    const antes = await totalLotes();
    const item = {
      tipoParceiro: 'mecanica',
      servico: 'bateria',
      componente: 'base',
      valor: 100,
      uf: 'RJ',
    };
    const casos: [number, Metodo, string, unknown][] = [
      [SO_APROVA, 'POST', '/central/definicoes', { itens: [item], motivo: MOTIVO }],
      [SEM_PERMISSAO, 'POST', '/central/definicoes/simulacao', { itens: [item] }],
      [REVOGADO, 'POST', '/central/definicoes', { itens: [item], motivo: MOTIVO }],
      [ADMIN, 'GET', '/central/definicoes', undefined],
      [SO_SOLICITA, 'POST', `/central/definicoes/${id(1)}/aprovacao`, { motivo: MOTIVO }],
      [SO_SOLICITA, 'POST', `/central/definicoes/${id(1)}/rejeicao`, { motivo: MOTIVO }],
      [ADMIN, 'POST', `/central/definicoes/${id(1)}/cancelamento`, { motivo: MOTIVO }],
    ];
    for (const [n, metodo, url, corpo] of casos) {
      const resposta = await chamar(n, metodo, url, corpo);
      assert.equal(resposta.statusCode, 403, `${String(n)} ${metodo} ${url}`);
      assert.equal(erro(resposta), 'acesso_negado');
    }
    assert.equal(await totalLotes(), antes);
  });

  test('leituras: os quatro lotes da semente, do mais recente ao mais antigo, e o detalhe', async () => {
    const lista = await chamar(SO_SOLICITA, 'GET', '/central/definicoes', undefined, {
      idadeOtp: 86_400,
    });
    assert.equal(lista.statusCode, 200);
    const corpo = lista.json<{ total: number; itens: LoteJson[] }>();
    assert.equal(corpo.total, 4);
    assert.deepEqual(
      corpo.itens.map((l) => [l.situacao, l.itens, l.regrasAfetadas]),
      [
        ['solicitado', 3, null],
        ['cancelado', 1, null],
        ['rejeitado', 1, null],
        ['aprovado', 1, 1],
      ],
    );
    assert.ok(!/"motivo|"itensGravados"|"regras"/.test(lista.body), 'a lista não traz detalhes');

    const aprovados = await chamar(SO_APROVA, 'GET', '/central/definicoes?situacao=aprovado');
    const aprovado = aprovados.json<{ itens: LoteJson[] }>().itens.at(0);
    assert.ok(aprovado !== undefined);
    const detalhe = await chamar(SO_APROVA, 'GET', `/central/definicoes/${aprovado.id}`);
    assert.equal(detalhe.statusCode, 200);
    const d = detalhe.json<{
      motivo: string;
      motivoDecisao: string;
      solicitadoPor: string;
      decididoPor: string;
      itensGravados: { uf: string | null; valor: number }[];
      regras: { uf: string | null; valor: number; regraOrigemId: string | null }[];
    }>();
    assert.equal(d.motivo, '[TESTE] definição aprovada');
    assert.equal(d.motivoDecisao, '[TESTE] aprovada');
    assert.equal(d.solicitadoPor, id(SO_SOLICITA));
    assert.equal(d.decididoPor, id(SO_APROVA));
    assert.deepEqual(
      d.itensGravados.map((i) => [i.uf, i.valor]),
      [['PR', 8000]],
    );
    // PR não tinha regra própria: a regra foi CRIADA (sem regra de origem).
    assert.deepEqual(
      d.regras.map((r) => [r.uf, r.valor, r.regraOrigemId]),
      [['PR', 8000, null]],
    );

    const aberto = corpo.itens.at(0);
    assert.ok(aberto !== undefined);
    const regiao = await chamar(SO_SOLICITA, 'GET', `/central/definicoes/${aberto.id}`);
    const r = regiao.json<{ itensGravados: { uf: string; regiao: string }[]; regras: unknown[] }>();
    assert.deepEqual(
      r.itensGravados.map((i) => [i.uf, i.regiao]),
      [
        ['PR', 'sul'],
        ['RS', 'sul'],
        ['SC', 'sul'],
      ],
    );
    assert.deepEqual(r.regras, []);
    const inexistente = await chamar(SO_SOLICITA, 'GET', `/central/definicoes/${id(1)}`);
    assert.equal(inexistente.statusCode, 404);
  });

  test('simulações (sem OTP recente): criar, definir e já definida; lote inexistente é 404', async () => {
    const base = { tipoParceiro: 'mecanica', servico: 'combustivel' };
    const itens = [
      { ...base, componente: 'base', valor: 9000, uf: 'PR' },
      { ...base, componente: 'base', valor: 7000, nacional: true },
      { ...base, componente: 'minimo', valor: 1, uf: 'RS' },
    ];
    const resposta = await chamar(
      SO_APROVA,
      'POST',
      '/central/definicoes/simulacao',
      { itens },
      { idadeOtp: 86_400 },
    );
    assert.equal(resposta.statusCode, 200);
    const simulados = resposta.json<{
      itens: {
        uf: string | null;
        componente: string;
        acao: string;
        problema: string | null;
        situacaoAtual: string | null;
        valorNovo: number;
      }[];
    }>().itens;
    assert.deepEqual(
      simulados.map((s) => [s.uf, s.componente, s.acao, s.problema, s.situacaoAtual, s.valorNovo]),
      [
        [null, 'base', 'definir', null, 'a_definir', 7000],
        ['PR', 'base', 'definir', 'ja_definida', 'definido', 9000],
        ['RS', 'minimo', 'criar', null, null, 1],
      ],
    );

    const lista = await chamar(SO_SOLICITA, 'GET', '/central/definicoes?situacao=solicitado');
    const aberto = lista.json<{ itens: LoteJson[] }>().itens.at(-1);
    assert.ok(aberto !== undefined);
    const lote = await chamar(SO_SOLICITA, 'GET', `/central/definicoes/${aberto.id}/simulacao`);
    assert.equal(lote.statusCode, 200);
    assert.equal(lote.json<{ itens: unknown[] }>().itens.length, 3);
    const inexistente = await chamar(SO_SOLICITA, 'GET', `/central/definicoes/${id(1)}/simulacao`);
    assert.equal(inexistente.statusCode, 404);
  });

  test('pedir e aprovar: regra criada (RJ) e regra "a definir" substituída (nacional)', async () => {
    const bateria = { tipoParceiro: 'mecanica', servico: 'bateria' };
    const pedido = await pedir(SO_SOLICITA, [
      { ...bateria, componente: 'base', valor: 12345, uf: 'RJ' },
      { ...bateria, componente: 'minimo', valor: 5000, nacional: true },
    ]);
    assert.equal(pedido.statusCode, 201);
    const criado = pedido.json<{ id: string; situacao: string; itens: number }>();
    assert.equal(criado.situacao, 'solicitado');
    assert.equal(criado.itens, 2);
    const aDefinir = (await regrasDoEscopo('mecanica', 'bateria', 'minimo', null)).at(-1);
    assert.ok(aDefinir !== undefined);
    assert.equal(aDefinir.situacao, 'a_definir');

    // Quem tem as duas permissões e pede não decide o próprio lote (SC017, sempre).
    const proprio = await pedir(PEDE_E_APROVA, [
      { ...bateria, componente: 'minimo', valor: 1, uf: 'ES' },
    ]);
    assert.equal(proprio.statusCode, 201);
    const loteProprio = proprio.json<{ id: string }>().id;
    for (const acao of ['aprovacao', 'rejeicao'] as const) {
      const resposta = await decidir(PEDE_E_APROVA, loteProprio, acao);
      assert.equal(resposta.statusCode, 403, acao);
      assert.equal(erro(resposta), 'acao_sobre_si_mesmo');
    }
    assert.equal((await decidir(PEDE_E_APROVA, loteProprio, 'cancelamento')).statusCode, 204);
    lotes.push({ id: loteProprio, decisao: 'cancelada' });

    const aprovacao = await decidir(SO_APROVA, criado.id, 'aprovacao');
    assert.equal(aprovacao.statusCode, 200);
    const aprovado = aprovacao.json<{
      regrasAfetadas: number;
      inicioEfetivo: string;
      regras: {
        uf: string | null;
        componente: string;
        valor: number;
        regraOrigemId: string | null;
      }[];
    }>();
    assert.equal(aprovado.regrasAfetadas, 2);
    lotes.push({ id: criado.id, decisao: 'aprovada' });
    assert.deepEqual(
      aprovado.regras.map((r) => [r.uf, r.componente, r.valor, r.regraOrigemId]),
      [
        [null, 'minimo', 5000, aDefinir.id],
        ['RJ', 'base', 12345, null],
      ],
    );
    // A regra "a definir" foi encerrada no instante em que a definida começou.
    const nacional = await regrasDoEscopo('mecanica', 'bateria', 'minimo', null);
    const anterior = nacional.find((r) => r.id === aDefinir.id);
    const nova = nacional.find((r) => r.definicao_id === criado.id);
    assert.ok(anterior !== undefined && nova !== undefined);
    assert.equal(anterior.fim_vigencia?.toISOString(), aprovado.inicioEfetivo);
    assert.equal(nova.inicio_vigencia.toISOString(), aprovado.inicioEfetivo);
    assert.equal(nova.situacao, 'definido');

    const deNovo = await decidir(APROVA_2, criado.id, 'aprovacao');
    assert.equal(deNovo.statusCode, 409);
    assert.equal(erro(deNovo), 'ja_decidido');
  });

  test('recusas do banco: já definida (SC028), lote aberto (SC024) e itens inválidos (422)', async () => {
    const antes = await totalLotes();
    const jaDefinida = await pedir(SO_SOLICITA, [
      { tipoParceiro: 'mecanica', servico: 'bateria', componente: 'base', valor: 1, uf: 'RJ' },
    ]);
    assert.equal(jaDefinida.statusCode, 409);
    assert.equal(erro(jaDefinida), 'regra_ja_definida');
    // SC está no lote D4 da semente, em aberto (região sul, nao_comparecimento).
    const emAberto = await pedir(SO_SOLICITA, [
      {
        tipoParceiro: 'mecanica',
        servico: 'combustivel',
        componente: 'nao_comparecimento',
        valor: 1,
        uf: 'SC',
      },
    ]);
    assert.equal(emAberto.statusCode, 409);
    assert.equal(erro(emAberto), 'pedido_em_aberto');
    const leve = { tipoParceiro: 'guincho', servico: 'guincho_leve', componente: 'base' };
    for (const itens of [
      // Combinação fora da carga (combinação nova só por migração).
      [{ tipoParceiro: 'guincho', servico: 'pneu', componente: 'base', valor: 1, uf: 'ES' }],
      // A região sul inclui PR, repetido no segundo item: escopo duplicado.
      [
        { ...leve, valor: 1, regiao: 'sul' },
        { ...leve, valor: 2, uf: 'PR' },
      ],
      // Região que não existe no banco.
      [{ ...leve, valor: 1, regiao: 'oeste' }],
    ]) {
      const resposta = await pedir(SO_SOLICITA, itens);
      assert.equal(resposta.statusCode, 422, JSON.stringify(itens));
      assert.equal(erro(resposta), 'dados_invalidos');
    }
    assert.equal(await totalLotes(), antes, 'nenhum lote gravado');
  });

  test('rejeitar e cancelar; quem só solicita não cancela lote alheio', async () => {
    const leve = { tipoParceiro: 'guincho', servico: 'guincho_leve', uf: 'ES', valor: 1 };
    const pedido = await pedir(PEDE_E_APROVA, [{ ...leve, componente: 'base' }]);
    assert.equal(pedido.statusCode, 201);
    const lote = pedido.json<{ id: string }>().id;
    // 05 tem solicitar_reajuste_taxa (passa pela API), mas não pediu o lote nem aprova: SC016.
    const alheio = await decidir(SO_SOLICITA, lote, 'cancelamento');
    assert.equal(alheio.statusCode, 403);
    assert.equal(erro(alheio), 'acesso_negado');
    assert.equal((await decidir(APROVA_2, lote, 'rejeicao')).statusCode, 204);
    lotes.push({ id: lote, decisao: 'rejeitada' });
    const deNovo = await decidir(APROVA_2, lote, 'rejeicao');
    assert.equal(deNovo.statusCode, 409);
    assert.equal(erro(deNovo), 'ja_decidido');

    const outro = await pedir(SO_SOLICITA, [{ ...leve, componente: 'minimo' }]);
    assert.equal(outro.statusCode, 201);
    const outroId = outro.json<{ id: string }>().id;
    assert.equal((await decidir(SO_SOLICITA, outroId, 'cancelamento')).statusCode, 204);
    lotes.push({ id: outroId, decisao: 'cancelada' });
    const cancelado = await chamar(SO_SOLICITA, 'GET', `/central/definicoes/${outroId}`);
    assert.equal(cancelado.json<{ situacao: string }>().situacao, 'cancelado');
    const inexistente = await decidir(SO_APROVA, id(1), 'rejeicao');
    assert.equal(inexistente.statusCode, 404);
  });

  test('desempenho: aprovar um lote perto de 500 regras (55 itens, 469 regras)', async (t) => {
    // A API conta 9 UFs por região no pior caso: nenhuma região do banco pode passar disso.
    const maior = await migrator().query<{ n: number }>(
      'SELECT max(n)::int AS n FROM (SELECT count(*) AS n FROM regiao_uf GROUP BY regiao_codigo) x',
      [],
    );
    assert.equal(maior.rows[0]?.n, UFS_POR_REGIAO_PIOR_CASO);

    const combinacoes = [
      ['guincho', 'guincho_leve'],
      ['guincho', 'guincho_pesado'],
      ['mecanica', 'mecanica_movel'],
      ['mecanica', 'bateria'],
      ['mecanica', 'pneu'],
      ['mecanica', 'combustivel'],
      ['chaveiro', 'chaveiro'],
    ] as const;
    const componentes = [
      ['base', 10000],
      ['por_km', 300],
      ['minimo', 5000],
      ['cancelamento', 2000],
      ['nao_comparecimento', 1500],
      ['comissao_plataforma', 1500],
    ] as const;
    const todos = combinacoes.flatMap(([tipoParceiro, servico]) =>
      componentes.map(([componente, valor]) => ({
        tipoParceiro,
        servico,
        componente,
        valor,
        ...(componente === 'cancelamento' ? { unidade: 'centavos' } : {}),
      })),
    );
    // 42 no Nordeste (9 UFs = 378 regras) e 13 no Norte (7 UFs = 91): 55 itens e 469 regras;
    // no pior caso da API, 55 × 9 = 495, dentro do teto de 500.
    const itens = [
      ...todos.map((item) => ({ ...item, regiao: 'nordeste' })),
      ...todos.slice(0, 13).map((item) => ({ ...item, regiao: 'norte' })),
    ];
    const pedido = await pedir(SO_SOLICITA, itens);
    assert.equal(pedido.statusCode, 201, pedido.body);
    const criado = pedido.json<{ id: string; itens: number }>();
    assert.equal(criado.itens, 469);

    const inicio = performance.now();
    const aprovacao = await decidir(SO_APROVA, criado.id, 'aprovacao');
    const duracaoMs = performance.now() - inicio;
    assert.equal(aprovacao.statusCode, 200, aprovacao.body);
    assert.equal(aprovacao.json<{ regrasAfetadas: number }>().regrasAfetadas, 469);
    lotes.push({ id: criado.id, decisao: 'aprovada' });
    // Medida citada no relatório da etapa 6b; o teto foi escolhido para ficar abaixo de ~2 s.
    t.diagnostic(`aprovação de 469 regras: ${duracaoMs.toFixed(0)} ms`);
    assert.ok(duracaoMs < 2000, `aprovação levou ${duracaoMs.toFixed(0)} ms (> 2 s)`);
  });

  test('auditoria: um evento por pedido e por decisão, pela Central, sem e-mail', async () => {
    const pool = migrator();
    const eventos = async (entidadeId: string) =>
      (
        await pool.query<{ acao: string; papel: string; ator: string; motivo: string | null }>(
          `SELECT acao, papel_bd AS papel, ator_usuario_id AS ator, depois ->> 'motivo' AS motivo
             FROM auditoria
            WHERE entidade = 'definicao_taxa' AND entidade_id = $1 AND acao LIKE 'central\\_%'
            ORDER BY criado_em, id`,
          [entidadeId],
        )
      ).rows;
    assert.equal(lotes.length, 5, 'os lotes desta seção foram registrados');
    for (const lote of lotes) {
      const linhas = await eventos(lote.id);
      // Nomes da 0017 (linhas 464, 536, 565 e 593): central_definicao_taxa_<ação no feminino>.
      assert.deepEqual(
        linhas.map((l) => l.acao),
        ['central_definicao_taxa_solicitada', `central_definicao_taxa_${lote.decisao}`],
        lote.id,
      );
      for (const linha of linhas) {
        assert.equal(linha.papel, 'safetycar_central');
        assert.equal(linha.motivo, MOTIVO);
        // O ator é um operador da semente (ids de dois dígitos).
        assert.match(linha.ator, /^00000000-0000-4000-8000-0000000a0a\d{2}$/);
      }
    }
    // As recusas (403, 409, 422) não gravaram evento: só os lotes acima têm central_definicao_*.
    const lotesComEvento = await pool.query<{ total: string }>(
      `SELECT count(DISTINCT entidade_id) AS total FROM auditoria
        WHERE acao LIKE 'central\\_definicao\\_taxa\\_%' AND papel_bd = 'safetycar_central'`,
      [],
    );
    assert.equal(lotesComEvento.rows[0]?.total, String(lotes.length));
    const comEmail = await pool.query<{ total: string }>(
      `SELECT count(*) AS total FROM auditoria a WHERE to_jsonb(a)::text ILIKE '%exemplo.invalid%'`,
      [],
    );
    assert.equal(comEmail.rows[0]?.total, '0');
  });
});

describe('parâmetros (etapa 6c) com o banco real', () => {
  const MOTIVO = '[TESTE] motivo fictício do parâmetro';
  const REFERENCIA = '[TESTE] referência do alinhamento';
  /** Alterações diretas (id do valor gravado) e pedidos desta seção, para a auditoria. */
  const diretas: string[] = [];
  const pedidos: { id: string; situacao: 'aprovado' | 'rejeitado' | 'cancelado' }[] = [];

  type Metodo = 'POST' | 'GET' | 'PUT';
  const chamar = async (
    n: number,
    metodo: Metodo,
    url: string,
    corpo?: unknown,
    bruto?: string,
  ) => {
    const { app, log } = montar();
    const token = await tokenCentral(chaves, sub(n));
    const resposta = await app.inject({
      method: metodo,
      url,
      headers: {
        authorization: `Bearer ${token}`,
        ...(metodo === 'GET' ? {} : { 'content-type': 'application/json' }),
      },
      ...(metodo === 'GET' ? {} : { payload: bruto ?? JSON.stringify(corpo ?? {}) }),
    });
    for (const texto of [MOTIVO, REFERENCIA, '[TESTE]', 'exemplo.invalid']) {
      assert.ok(!log.texto.includes(texto), `${texto} no log (${url})`);
    }
    assert.equal(resposta.headers['cache-control'], 'no-store');
    return resposta;
  };
  const erro = (resposta: { body: string }) => corpoErro(resposta).codigo;
  const alterar = (n: number, chave: string, valor: unknown) =>
    chamar(n, 'PUT', `/central/parametros/${chave}`, {
      valor,
      motivo: MOTIVO,
      referenciaAlinhamento: REFERENCIA,
    });
  const pedir = (n: number, chave: string, valor: unknown) =>
    chamar(n, 'POST', '/central/parametro-alteracoes', { chave, valor, motivo: MOTIVO });
  const decidir = (n: number, id: string, acao: 'aprovacao' | 'rejeicao' | 'cancelamento') =>
    chamar(n, 'POST', `/central/parametro-alteracoes/${id}/${acao}`, { motivo: MOTIVO });

  interface ParametroJson {
    chave: string;
    tipo: string;
    minimo: string;
    maximo: string;
    sensivel: boolean;
    caminho: string;
    valor: string | null;
    pedidoEmAberto: boolean;
  }
  const parametro = async (chave: string) => {
    const resposta = await chamar(PARAMETROS_PEDE, 'GET', '/central/parametros');
    const item = resposta.json<{ itens: ParametroJson[] }>().itens.find((p) => p.chave === chave);
    assert.ok(item !== undefined, chave);
    return item;
  };
  /** Total de linhas de histórico e de pedidos (para provar que uma recusa não gravou nada). */
  const totais = async () => {
    const { rows } = await migrator().query<{ valores: string; pedidos: string }>(
      `SELECT (SELECT count(*) FROM parametro_valor) AS valores,
              (SELECT count(*) FROM parametro_alteracao) AS pedidos`,
      [],
    );
    return rows[0];
  };

  test('permissões: lista para parâmetros, solicitar ou aprovar reajuste; o resto, só parâmetros', async () => {
    const antes = await totais();
    for (const n of [PARAMETROS_PEDE, PARAMETROS_APROVA, SO_SOLICITA, SO_APROVA]) {
      assert.equal((await chamar(n, 'GET', '/central/parametros')).statusCode, 200, String(n));
    }
    for (const n of [ADMIN, SEM_PERMISSAO]) {
      assert.equal((await chamar(n, 'GET', '/central/parametros')).statusCode, 403, String(n));
    }
    const casos: [Metodo, string, unknown][] = [
      ['GET', '/central/parametros/alerta_documento_dias/historico', undefined],
      ['GET', '/central/parametro-alteracoes', undefined],
      ['GET', `/central/parametro-alteracoes/${id(1)}`, undefined],
      ['PUT', '/central/parametros/alerta_documento_dias', { valor: '50', motivo: MOTIVO }],
      [
        'POST',
        '/central/parametro-alteracoes',
        { chave: 'limite_variacao_reajuste', valor: '25', motivo: MOTIVO },
      ],
      ['POST', `/central/parametro-alteracoes/${id(1)}/aprovacao`, { motivo: MOTIVO }],
      ['POST', `/central/parametro-alteracoes/${id(1)}/rejeicao`, { motivo: MOTIVO }],
      ['POST', `/central/parametro-alteracoes/${id(1)}/cancelamento`, { motivo: MOTIVO }],
    ];
    for (const n of [SO_SOLICITA, SO_APROVA, ADMIN]) {
      for (const [metodo, url, corpo] of casos) {
        const resposta = await chamar(n, metodo, url, corpo);
        assert.equal(resposta.statusCode, 403, `${String(n)} ${metodo} ${url}`);
        assert.equal(erro(resposta), 'acesso_negado');
      }
    }
    // 0024: a decisão é de aprovar_alteracao_parametro. O 12 (só administra) não decide; o 13
    // (só decide) não altera, não pede nem cancela. Mesmo 403 uniforme da pré-conferência.
    const [ler1, ler2, ler3, alterar1, pedir1, aprovar1, rejeitar1, cancelar1] = casos;
    for (const [n, negados] of [
      [PARAMETROS_PEDE, [aprovar1, rejeitar1]],
      [PARAMETROS_APROVA, [alterar1, pedir1, cancelar1]],
    ] as const) {
      for (const caso of negados) {
        assert.ok(caso !== undefined);
        const [metodo, url, corpo] = caso;
        const resposta = await chamar(n, metodo, url, corpo);
        assert.equal(resposta.statusCode, 403, `${String(n)} ${metodo} ${url}`);
        assert.equal(erro(resposta), 'acesso_negado');
      }
    }
    // Quem só decide lê o histórico, os pedidos e o detalhe (este não existe: 404).
    for (const [caso, status] of [
      [ler1, 200],
      [ler2, 200],
      [ler3, 404],
    ] as const) {
      assert.ok(caso !== undefined);
      const resposta = await chamar(PARAMETROS_APROVA, caso[0], caso[1]);
      assert.equal(resposta.statusCode, status, caso[1]);
    }
    assert.deepEqual(await totais(), antes, 'nada gravado');
  });

  test('leituras: catálogo com valores em texto, histórico com motivo e pedidos da semente', async () => {
    const lista = await chamar(SO_SOLICITA, 'GET', '/central/parametros');
    const itens = lista.json<{ itens: ParametroJson[] }>().itens;
    assert.deepEqual(
      itens.map((p) => [p.chave, p.tipo, p.minimo, p.maximo, p.caminho, p.valor, p.pedidoEmAberto]),
      [
        ['alerta_documento_dias', 'dias', '1', '180', 'direto', '45', false],
        ['limite_variacao_reajuste', 'percentual', '1', '50', 'pedido', '20', false],
      ],
    );
    assert.ok(!/"pedidoId"|"alteracaoId"/.test(lista.body), 'sem o id do pedido na lista');

    const historico = await chamar(
      PARAMETROS_APROVA,
      'GET',
      '/central/parametros/alerta_documento_dias/historico',
    );
    assert.equal(historico.statusCode, 200);
    const versoes = historico.json<{
      total: number;
      itens: {
        valor: string;
        origem: string;
        motivo: string;
        referenciaAlinhamento: string | null;
        alteradoPor: string | null;
        inicioVigencia: string;
        fimVigencia: string | null;
      }[];
    }>();
    assert.equal(versoes.total, 2);
    const [atual, carga] = versoes.itens;
    assert.ok(atual !== undefined && carga !== undefined);
    assert.deepEqual(
      [atual.valor, atual.origem, atual.motivo, atual.referenciaAlinhamento, atual.alteradoPor],
      [
        '45',
        'central_direta',
        '[TESTE] alerta mais cedo',
        '[TESTE] referência fictícia',
        id(PARAMETROS_PEDE),
      ],
    );
    assert.equal(atual.fimVigencia, null);
    assert.deepEqual([carga.valor, carga.origem, carga.alteradoPor], ['30', 'migracao', null]);
    assert.equal(carga.fimVigencia, atual.inicioVigencia, 'a carga terminou quando o 45 começou');

    const lista2 = await chamar(PARAMETROS_PEDE, 'GET', '/central/parametro-alteracoes');
    const pedidosSemente = lista2.json<{
      total: number;
      itens: { id: string; situacao: string; valorNovo: string; valorNaCriacao: string | null }[];
    }>();
    assert.equal(pedidosSemente.total, 2);
    assert.deepEqual(
      pedidosSemente.itens.map((p) => [p.situacao, p.valorNovo, p.valorNaCriacao]),
      [
        ['cancelado', '15', '20'],
        ['rejeitado', '30', '20'],
      ],
    );
    const rejeitado = pedidosSemente.itens.at(1);
    assert.ok(rejeitado !== undefined);
    const detalhe = await chamar(
      PARAMETROS_PEDE,
      'GET',
      `/central/parametro-alteracoes/${rejeitado.id}`,
    );
    const d = detalhe.json<{ motivo: string; motivoDecisao: string; decididoPor: string }>();
    assert.equal(d.motivo, '[TESTE] pedido rejeitado');
    assert.equal(d.motivoDecisao, '[TESTE] rejeitado');
    assert.equal(d.decididoPor, id(PARAMETROS_APROVA));
    const filtrado = await chamar(
      PARAMETROS_PEDE,
      'GET',
      '/central/parametro-alteracoes?situacao=rejeitado&chave=limite_variacao_reajuste',
    );
    assert.equal(filtrado.json<{ total: number }>().total, 1);

    const desconhecida = await chamar(
      PARAMETROS_PEDE,
      'GET',
      '/central/parametros/nao_existe/historico',
    );
    assert.equal(desconhecida.statusCode, 404);
    const formato = await chamar(
      PARAMETROS_PEDE,
      'GET',
      '/central/parametros/Nao-Existe/historico',
    );
    assert.equal(formato.statusCode, 400);
    const semPedido = await chamar(
      PARAMETROS_PEDE,
      'GET',
      `/central/parametro-alteracoes/${id(1)}`,
    );
    assert.equal(semPedido.statusCode, 404);
  });

  test('alteração direta (parâmetro comum): valor gravado, numeric comparado no banco, recusas', async () => {
    const antes = await totais();
    const resposta = await alterar(PARAMETROS_PEDE, 'alerta_documento_dias', '60');
    assert.equal(resposta.statusCode, 200);
    const gravado = resposta.json<{ valor: string; valorAnterior: string; valorId: string }>();
    assert.deepEqual([gravado.valor, gravado.valorAnterior], ['60', '45']);
    diretas.push(gravado.valorId);
    assert.equal((await parametro('alerta_documento_dias')).valor, '60');

    // "60.0" é o mesmo numeric que 60: comparado no SQL, não em JS.
    const igual = await alterar(PARAMETROS_PEDE, 'alerta_documento_dias', '60.0');
    assert.equal(igual.statusCode, 422);
    assert.equal(erro(igual), 'nada_a_alterar');
    for (const valor of ['181', '0', '1.5', '-1']) {
      const fora = await alterar(PARAMETROS_PEDE, 'alerta_documento_dias', valor);
      assert.equal(fora.statusCode, 422, valor);
      assert.equal(erro(fora), 'valor_fora_da_faixa');
    }
    const sensivel = await alterar(PARAMETROS_PEDE, 'limite_variacao_reajuste', '25');
    assert.equal(sensivel.statusCode, 409);
    assert.equal(erro(sensivel), 'caminho_incorreto');
    const desconhecida = await alterar(PARAMETROS_PEDE, 'nao_existe', '1');
    assert.equal(desconhecida.statusCode, 404);
    const fracao = await chamar(
      PARAMETROS_PEDE,
      'PUT',
      '/central/parametros/alerta_documento_dias',
      undefined,
      `{"valor":60.5,"motivo":"${MOTIVO}"}`,
    );
    assert.equal(fracao.statusCode, 400, 'número JSON com fração é float');
    assert.deepEqual(await totais(), { ...antes, valores: String(Number(antes?.valores) + 1) });

    // O número 1e2 do JSON vira 100 no JSON.parse: é aceito como o inteiro 100.
    const notacao = await chamar(
      PARAMETROS_PEDE,
      'PUT',
      '/central/parametros/alerta_documento_dias',
      undefined,
      `{"valor":1e2,"motivo":"${MOTIVO}"}`,
    );
    assert.equal(notacao.statusCode, 200);
    const cem = notacao.json<{ valor: string; valorId: string }>();
    assert.equal(cem.valor, '100');
    diretas.push(cem.valorId);
  });

  test('pedido (parâmetro sensível): quem pede não decide; aprovado por outro, vale na hora', async () => {
    const pedido = await pedir(PARAMETROS_PEDE, 'limite_variacao_reajuste', '25.5');
    assert.equal(pedido.statusCode, 201);
    const criado = pedido.json<{ id: string; valorNovo: string; valorNaCriacao: string }>();
    assert.deepEqual([criado.valorNovo, criado.valorNaCriacao], ['25.5', '20']);
    assert.equal((await parametro('limite_variacao_reajuste')).pedidoEmAberto, true);

    // 0024: quem pede (só administrar_parametros) não decide nem o próprio pedido: 403 uniforme
    // da pré-conferência, antes de o banco recusar com SC017 (coberto nos testes do banco, 29).
    for (const acao of ['aprovacao', 'rejeicao'] as const) {
      const proprio = await decidir(PARAMETROS_PEDE, criado.id, acao);
      assert.equal(proprio.statusCode, 403, acao);
      assert.equal(erro(proprio), 'acesso_negado');
    }
    // Quem só decide não pede (nem com o pedido em aberto) nem cancela.
    const doAprovador = await pedir(PARAMETROS_APROVA, 'limite_variacao_reajuste', '30');
    assert.equal(doAprovador.statusCode, 403);
    assert.equal(erro(doAprovador), 'acesso_negado');
    const cancelaAprovador = await decidir(PARAMETROS_APROVA, criado.id, 'cancelamento');
    assert.equal(cancelaAprovador.statusCode, 403);
    assert.equal(erro(cancelaAprovador), 'acesso_negado');
    const segundo = await pedir(PARAMETROS_PEDE, 'limite_variacao_reajuste', '30');
    assert.equal(segundo.statusCode, 409);
    assert.equal(erro(segundo), 'pedido_em_aberto');
    const comum = await pedir(PARAMETROS_PEDE, 'alerta_documento_dias', '90');
    assert.equal(comum.statusCode, 409);
    assert.equal(erro(comum), 'caminho_incorreto');

    const aprovacao = await decidir(PARAMETROS_APROVA, criado.id, 'aprovacao');
    assert.equal(aprovacao.statusCode, 200);
    const aprovado = aprovacao.json<{
      valor: string;
      valorAnterior: string;
      inicioVigencia: string;
    }>();
    assert.deepEqual([aprovado.valor, aprovado.valorAnterior], ['25.5', '20']);
    pedidos.push({ id: criado.id, situacao: 'aprovado' });
    const depois = await parametro('limite_variacao_reajuste');
    assert.deepEqual([depois.valor, depois.pedidoEmAberto], ['25.5', false]);
    const deNovo = await decidir(PARAMETROS_APROVA, criado.id, 'aprovacao');
    assert.equal(deNovo.statusCode, 409);
    assert.equal(erro(deNovo), 'ja_decidido');
  });

  test('pedido: valor igual (numeric) e fora da faixa recusados sem gravar', async () => {
    const antes = await totais();
    const igual = await pedir(PARAMETROS_PEDE, 'limite_variacao_reajuste', '25.50');
    assert.equal(igual.statusCode, 422);
    assert.equal(erro(igual), 'nada_a_alterar');
    for (const valor of ['51', '0.5', '20.555']) {
      const fora = await pedir(PARAMETROS_PEDE, 'limite_variacao_reajuste', valor);
      assert.equal(fora.statusCode, 422, valor);
      assert.equal(erro(fora), 'valor_fora_da_faixa');
    }
    assert.deepEqual(await totais(), antes);
  });

  test('rejeitar e cancelar; e o limite volta a 20 por um pedido aprovado', async () => {
    const rejeitar = (await pedir(PARAMETROS_PEDE, 'limite_variacao_reajuste', '22')).json<{
      id: string;
    }>().id;
    assert.equal((await decidir(PARAMETROS_APROVA, rejeitar, 'rejeicao')).statusCode, 204);
    pedidos.push({ id: rejeitar, situacao: 'rejeitado' });
    const deNovo = await decidir(PARAMETROS_APROVA, rejeitar, 'rejeicao');
    assert.equal(deNovo.statusCode, 409);
    assert.equal(erro(deNovo), 'ja_decidido');

    const cancelar = (await pedir(PARAMETROS_PEDE, 'limite_variacao_reajuste', '22')).json<{
      id: string;
    }>().id;
    // O 13 (só decide) não cancela; o 12, que pediu e administra, cancela.
    assert.equal((await decidir(PARAMETROS_APROVA, cancelar, 'cancelamento')).statusCode, 403);
    assert.equal((await decidir(PARAMETROS_PEDE, cancelar, 'cancelamento')).statusCode, 204);
    pedidos.push({ id: cancelar, situacao: 'cancelado' });
    assert.equal((await decidir(PARAMETROS_PEDE, id(1), 'cancelamento')).statusCode, 404);

    const volta = (await pedir(PARAMETROS_PEDE, 'limite_variacao_reajuste', 20)).json<{
      id: string;
    }>().id;
    assert.equal((await decidir(PARAMETROS_APROVA, volta, 'aprovacao')).statusCode, 200);
    pedidos.push({ id: volta, situacao: 'aprovado' });
    assert.equal((await parametro('limite_variacao_reajuste')).valor, '20');
  });

  test('auditoria: um evento por alteração direta, pedido e decisão, pela Central, sem e-mail', async () => {
    const pool = migrator();
    const eventos = async (entidade: string, entidadeId: string) =>
      (
        await pool.query<{
          acao: string;
          papel: string;
          motivo: string | null;
          situacao: string | null;
        }>(
          `SELECT acao, papel_bd AS papel, depois ->> 'motivo' AS motivo, depois ->> 'situacao' AS situacao
             FROM auditoria
            WHERE entidade = $1 AND entidade_id = $2 AND acao LIKE 'central\\_%'
            ORDER BY criado_em, id`,
          [entidade, entidadeId],
        )
      ).rows;
    // Nomes da 0018 (linhas 315, 349, 385, 414 e 442).
    assert.equal(diretas.length, 2);
    for (const valorId of diretas) {
      const linhas = await eventos('parametro_valor', valorId);
      assert.deepEqual(
        linhas.map((l) => [l.acao, l.papel, l.motivo]),
        [['central_parametro_alterado', 'safetycar_central', MOTIVO]],
      );
    }
    assert.equal(pedidos.length, 4);
    for (const pedido of pedidos) {
      const linhas = await eventos('parametro_alteracao', pedido.id);
      assert.deepEqual(
        linhas.map((l) => [l.acao, l.situacao]),
        [
          ['central_parametro_solicitado', null],
          ['central_parametro_decidido', pedido.situacao],
        ],
        pedido.id,
      );
      for (const linha of linhas) {
        assert.equal(linha.papel, 'safetycar_central');
        assert.equal(linha.motivo, MOTIVO);
      }
    }
    // Só as ações desta seção (2 diretas e 4 pedidos) gravaram eventos da Central: as recusas não.
    const daCentral = await pool.query<{ total: string }>(
      `SELECT count(*) AS total FROM auditoria
        WHERE acao LIKE 'central\\_parametro\\_%' AND papel_bd = 'safetycar_central'`,
      [],
    );
    assert.equal(daCentral.rows[0]?.total, String(diretas.length + pedidos.length * 2));
    const comEmail = await pool.query<{ total: string }>(
      `SELECT count(*) AS total FROM auditoria a WHERE to_jsonb(a)::text ILIKE '%exemplo.invalid%'`,
      [],
    );
    assert.equal(comEmail.rows[0]?.total, '0');
  });
});

describe('regiões (0024) com o banco real', () => {
  const get = async (n: number) => {
    const { app, log } = montar();
    // OTP antigo: a leitura não exige OTP recente.
    const token = await tokenCentral(chaves, sub(n), {
      auth_time: Math.floor(Date.now() / 1000) - 86_400,
    });
    const resposta = await app.inject({
      method: 'GET',
      url: '/central/regioes',
      headers: { authorization: `Bearer ${token}` },
    });
    assert.ok(!log.texto.includes(sub(n)) && !log.texto.includes(id(n)), 'sub e ator fora do log');
    assert.equal(resposta.headers['cache-control'], 'no-store');
    return resposta;
  };

  test('GET /central/regioes: as 5 regiões do IBGE com as UFs, para quem pede ou aprova reajuste', async () => {
    const esperado = {
      itens: [
        { codigo: 'centro_oeste', nome: 'Centro-Oeste', ufs: ['DF', 'GO', 'MS', 'MT'] },
        {
          codigo: 'nordeste',
          nome: 'Nordeste',
          ufs: ['AL', 'BA', 'CE', 'MA', 'PB', 'PE', 'PI', 'RN', 'SE'],
        },
        { codigo: 'norte', nome: 'Norte', ufs: ['AC', 'AM', 'AP', 'PA', 'RO', 'RR', 'TO'] },
        { codigo: 'sudeste', nome: 'Sudeste', ufs: ['ES', 'MG', 'RJ', 'SP'] },
        { codigo: 'sul', nome: 'Sul', ufs: ['PR', 'RS', 'SC'] },
      ],
    };
    for (const n of [SO_SOLICITA, SO_APROVA, PEDE_E_APROVA]) {
      const resposta = await get(n);
      assert.equal(resposta.statusCode, 200, String(n));
      assert.deepEqual(resposta.json(), esperado, String(n));
    }
    const ufs = esperado.itens.flatMap((r) => r.ufs);
    assert.equal(new Set(ufs).size, 27, 'as 27 UFs, cada uma numa região só');
    assert.ok(
      esperado.itens.every((r) => r.ufs.length <= UFS_POR_REGIAO_PIOR_CASO),
      'nenhuma região passa do pior caso usado nos tetos da definição',
    );
  });

  test('403 uniforme para quem não pede nem aprova reajuste (12, 13, administrador e sem permissão)', async () => {
    for (const n of [PARAMETROS_PEDE, PARAMETROS_APROVA, ADMIN, SEM_PERMISSAO]) {
      const resposta = await get(n);
      assert.equal(resposta.statusCode, 403, String(n));
      assert.deepEqual(corpoErro(resposta), {
        codigo: 'acesso_negado',
        mensagem: 'Acesso negado.',
      });
    }
  });

  test('ler_regioes confere a permissão no banco (SC016) e o app não a executa (42501)', async () => {
    const erro = await banco.listarRegioes(id(PARAMETROS_PEDE)).then(
      () => assert.fail('quem só administra parâmetros não lê as regiões'),
      (e: unknown) => e,
    );
    assert.ok(erro instanceof ErroFuncaoBanco);
    assert.deepEqual([erro.funcao, erro.sqlstate], ['ler_regioes', 'SC016']);
    await assert.rejects(
      pools().app.query('SELECT codigo FROM ler_regioes($1::uuid)', [id(SO_SOLICITA)]),
      (e: unknown) => (e as { code?: string }).code === '42501',
    );
  });
});
