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
/** Pool do migrator, só para ler a auditoria; undefined sem a senha no .env. */
function migrator(): pg.Pool | undefined {
  const senha = process.env.SAFETYCAR_MIGRATOR_PASSWORD;
  if (senha === undefined || senha === '') return undefined;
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
    // Etapa 5: a semente ganhou o operador 08 (alvo das escritas); o 09 só vira operador nas
    // escritas, que rodam depois destas leituras. Etapa 6a: mais os operadores 10 e 11.
    assert.equal(todos.total, 9, 'operadores 01, 02, 03, 05, 06, 07, 08, 10 e 11');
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
      ]
        .map(id)
        .sort(),
    );
    assert.ok(!resposta.body.includes('exemplo.invalid'), 'sem e-mail');
    assert.ok(!log.texto.includes(sub(ADMIN)) && !log.texto.includes('exemplo.invalid'));

    // Páginas de 2: juntas reproduzem a lista completa, na mesma ordem, sem repetir nem pular.
    const paginas: string[] = [];
    for (let pagina = 1; pagina <= 5; pagina += 1) {
      const parte = (await get(`/central/usuarios?limite=2&pagina=${String(pagina)}`, ADMIN))
        .resposta;
      paginas.push(...parte.json<PaginaJson<{ id: string }>>().itens.map((o) => o.id));
    }
    assert.deepEqual(
      paginas,
      todos.itens.map((o) => o.id),
    );

    // Além do fim (inclusive no teto de 10000): itens vazios, mas o total verdadeiro.
    for (const pagina of [6, 10000]) {
      const alem = (await get(`/central/usuarios?limite=2&pagina=${String(pagina)}`, ADMIN))
        .resposta;
      assert.deepEqual(alem.json(), { pagina, limite: 2, total: 9, itens: [] });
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
    const { rows } = await pools().central.query<{ ativo: boolean }>(
      'SELECT ativo FROM operador_central WHERE usuario_id = $1',
      [id(ALVO)],
    );
    const vigentes = await pools().central.query<{ codigo: string }>(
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

  test('auditoria: um evento central_* por ação, pela Central, sem e-mail (como migrator)', async (t) => {
    const pool = migrator();
    if (pool === undefined) {
      t.skip('SAFETYCAR_MIGRATOR_PASSWORD ausente no .env');
      return;
    }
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
      (await pools().central.query<{ n: string }>('SELECT count(*) AS n FROM reajuste_taxa', []))
        .rows[0]?.n,
    );
  /** Valores vigentes de chaveiro × bateria: [nacional, RJ]. */
  const valoresBateria = async () =>
    (
      await pools().central.query<{ valor: string }>(
        `SELECT valor FROM regra_taxa
          WHERE tipo_parceiro_codigo = 'chaveiro' AND servico_codigo = 'bateria'
            AND componente = 'base' AND fim_vigencia IS NULL
          ORDER BY uf NULLS FIRST`,
        [],
      )
    ).rows.map((r) => Number(r.valor));
  /** O lote 3 da semente, o único em aberto antes desta seção. */
  const loteAberto = async () => {
    const { rows } = await pools().central.query<{ id: string }>(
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
    const { rows } = await pools().central.query<{ situacao: string }>(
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

    const decisoes = await pools().central.query<{ situacao: string }>(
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
      const { rows } = await pools().central.query<{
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

  test('auditoria: um evento por pedido e por decisão, pela Central, sem e-mail', async (t) => {
    const pool = migrator();
    if (pool === undefined) {
      t.skip('SAFETYCAR_MIGRATOR_PASSWORD ausente no .env');
      return;
    }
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
