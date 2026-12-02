// Toda rota /central/* passa pela sessão da Central e, salvo as listadas abaixo como "só sessão",
// por uma verificação de permissão. As rotas vêm do próprio Fastify (hook onRoute), não de uma
// lista mantida à mão: uma rota nova sem permissão faz este teste falhar.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import type { FastifyInstance } from 'fastify';

import { criarLimites } from '../../../src/central/limite.ts';

import {
  BancoCentralFalso,
  type Chaves,
  gerarChaves,
  montarAppCentral,
  tokenCentral,
  uuidTeste,
} from '../../apoio-central.ts';

/**
 * Rotas que exigem SÓ a sessão da Central (token, acr, ator), sem permissão específica.
 * Acrescentar uma rota aqui é decisão de revisão, não de implementação.
 */
const SO_SESSAO = new Set([
  'GET /central/eu',
  'POST /central/sessao',
  'GET /central/permissoes',
  'GET /central/permissoes/catalogo',
]);

/**
 * Rotas que não são GET e NÃO exigem OTP recente. Toda outra rota que não seja GET é ação
 * sensível (★): sem permissão, 403; com a permissão e auth_time antigo, 401 otp_recente_exigido.
 * Acrescentar uma rota aqui também é decisão de revisão.
 * - POST /central/sessao: registra o último acesso; só sessão.
 * - POST /central/reajustes/simulacao: só leitura (função STABLE), POST por levar corpo. Exige
 *   solicitar_reajuste_taxa ou aprovar_reajuste_taxa (403 sem elas) e consome o limite de
 *   leitura, não o de escrita (etapa 6a).
 * - POST /central/definicoes/simulacao: idem, para a definição da primeira tarifa (etapa 6b).
 */
const ESCRITA_SEM_OTP = new Set([
  'POST /central/sessao',
  'POST /central/reajustes/simulacao',
  'POST /central/definicoes/simulacao',
]);

/**
 * Únicas rotas com corpo de até 32 KiB (lote de definição, etapa 6b). Todas as outras ficam no
 * limite de 8 KiB do módulo. Acrescentar uma rota aqui também é decisão de revisão.
 */
const CORPO_32_KIB = new Set(['POST /central/definicoes', 'POST /central/definicoes/simulacao']);

const SUB_SEM_PERMISSAO = uuidTeste(0x5a1);
const SUB_TODAS = uuidTeste(0x5a2);

let chaves: Chaves;
const apps: FastifyInstance[] = [];
before(async () => {
  chaves = await gerarChaves();
});
after(async () => {
  await Promise.all(apps.map((app) => app.close()));
});

interface RotaRegistrada {
  metodo: string;
  url: string;
  /** config.limiteCentral declarado na rota, se houver. */
  limiteCentral: unknown;
}

/** App da Central com o registro de todas as rotas que o Fastify montar. */
async function montarComRotas() {
  const banco = new BancoCentralFalso(
    new Map([
      [SUB_SEM_PERMISSAO, { ator: uuidTeste(0x5b1), permissoes: [] }],
      [
        SUB_TODAS,
        {
          ator: uuidTeste(0x5b2),
          permissoes: [
            { codigo: 'conceder_permissao', sensivel: true },
            { codigo: 'solicitar_reajuste_taxa', sensivel: false },
            { codigo: 'aprovar_reajuste_taxa', sensivel: true },
            { codigo: 'administrar_parametros', sensivel: true },
            { codigo: 'aprovar_alteracao_parametro', sensivel: true },
            { codigo: 'analisar_cadastros', sensivel: false },
          ],
        },
      ],
    ]),
  );
  // Limites folgados: este teste faz dezenas de chamadas negadas (401/403) seguidas, e o limite
  // por IP (30 por minuto) as transformaria em 429. Os limites têm testes próprios.
  const limites = criarLimites(Date.now, {
    leituraPorMinuto: 10_000,
    escritaPorMinuto: 10_000,
    falhasPorMinuto: 10_000,
  });
  const { app } = montarAppCentral({ chaves, banco, limites });
  apps.push(app);
  const rotas: RotaRegistrada[] = [];
  // Antes do ready: o hook vale para as rotas que o plugin da Central registrar ao carregar.
  app.addHook('onRoute', (opcoes) => {
    const metodos = Array.isArray(opcoes.method) ? opcoes.method : [opcoes.method];
    const config = opcoes.config as { limiteCentral?: unknown } | undefined;
    for (const metodo of metodos) {
      rotas.push({ metodo, url: opcoes.url, limiteCentral: config?.limiteCentral });
    }
  });
  await app.ready();
  const daCentral = rotas.filter((r) => r.url.startsWith('/central/') && r.metodo !== 'HEAD');
  return { app, banco, rotas: daCentral };
}

/** Caminho concreto: parâmetros (:id) viram um UUID válido que não existe. */
const concreto = (url: string) => url.replace(/:[A-Za-z]+/g, uuidTeste(0xddd));

async function chamar(
  app: FastifyInstance,
  rota: RotaRegistrada,
  sub?: string,
  idadeOtpSegundos = 0,
) {
  const headers: Record<string, string> = {};
  if (sub !== undefined) {
    const authTime = Math.floor(Date.now() / 1000) - idadeOtpSegundos;
    headers.authorization = `Bearer ${await tokenCentral(chaves, sub, { auth_time: authTime })}`;
  }
  return app.inject({
    method: rota.metodo as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    url: concreto(rota.url),
    headers,
  });
}

test('as rotas da Central foram encontradas (o registro funciona)', async () => {
  const { rotas } = await montarComRotas();
  const chaves = new Set(rotas.map((r) => `${r.metodo} ${r.url}`));
  for (const esperada of [
    'GET /central/eu',
    'GET /central/usuarios',
    'GET /central/usuarios/:id',
    'GET /central/usuarios/sem-operador',
    'GET /central/reajustes',
    'GET /central/reajustes/:id',
    'POST /central/usuarios/:id/permissoes',
    'POST /central/usuarios/:id/permissoes/:codigo/revogacao',
    'POST /central/usuarios/:id/desativacao',
    'POST /central/usuarios/:id/ativacao',
    'PUT /central/usuarios/:id/status',
    'POST /central/usuarios/:id/operador',
    'POST /central/reajustes',
    'POST /central/reajustes/simulacao',
    'GET /central/reajustes/:id/simulacao',
    'POST /central/reajustes/:id/aprovacao',
    'POST /central/reajustes/:id/rejeicao',
    'POST /central/reajustes/:id/cancelamento',
    'GET /central/definicoes',
    'GET /central/definicoes/:id',
    'POST /central/definicoes',
    'POST /central/definicoes/simulacao',
    'GET /central/definicoes/:id/simulacao',
    'POST /central/definicoes/:id/aprovacao',
    'POST /central/definicoes/:id/rejeicao',
    'POST /central/definicoes/:id/cancelamento',
    'GET /central/parametros',
    'GET /central/parametros/:chave/historico',
    'GET /central/parametro-alteracoes',
    'GET /central/parametro-alteracoes/:id',
    'PUT /central/parametros/:chave',
    'POST /central/parametro-alteracoes',
    'POST /central/parametro-alteracoes/:id/aprovacao',
    'POST /central/parametro-alteracoes/:id/rejeicao',
    'POST /central/parametro-alteracoes/:id/cancelamento',
    'GET /central/regioes',
  ]) {
    assert.ok(chaves.has(esperada), `rota não encontrada: ${esperada}`);
  }
  for (const soSessao of SO_SESSAO) {
    assert.ok(chaves.has(soSessao), `a lista SO_SESSAO cita uma rota que não existe: ${soSessao}`);
  }
  for (const semOtp of ESCRITA_SEM_OTP) {
    assert.ok(chaves.has(semOtp), `ESCRITA_SEM_OTP cita uma rota que não existe: ${semOtp}`);
  }
  for (const grande of CORPO_32_KIB) {
    assert.ok(chaves.has(grande), `CORPO_32_KIB cita uma rota que não existe: ${grande}`);
  }
});

test('fora do GET, só rotas de ESCRITA_SEM_OTP podem declarar limiteCentral "leitura"', async () => {
  const { rotas } = await montarComRotas();
  const declaradas = rotas.filter((r) => r.metodo !== 'GET' && r.limiteCentral === 'leitura');
  assert.ok(declaradas.length >= 2, 'as simulações declaram o limite de leitura');
  for (const rota of declaradas) {
    const chave = `${rota.metodo} ${rota.url}`;
    assert.ok(
      ESCRITA_SEM_OTP.has(chave),
      `${chave} declara o limite de leitura sem estar em ESCRITA_SEM_OTP (escaparia das 20 escritas por minuto)`,
    );
  }
  // O valor só pode ser um dos dois limites que existem.
  for (const rota of rotas) {
    assert.ok(
      rota.limiteCentral === undefined ||
        rota.limiteCentral === 'leitura' ||
        rota.limiteCentral === 'escrita',
      `${rota.metodo} ${rota.url}: limiteCentral desconhecido`,
    );
  }
});

test('parâmetros (6c): todas as escritas são ★; nenhuma rota declara limiteCentral', async () => {
  const { rotas } = await montarComRotas();
  const deParametros = rotas.filter(
    (r) =>
      r.url.startsWith('/central/parametros') || r.url.startsWith('/central/parametro-alteracoes'),
  );
  assert.equal(deParametros.length, 9, 'as 9 rotas de parâmetros');
  for (const rota of deParametros) {
    const chave = `${rota.metodo} ${rota.url}`;
    assert.equal(rota.limiteCentral, undefined, `${chave} não deve declarar limiteCentral`);
    assert.ok(!ESCRITA_SEM_OTP.has(chave), `${chave} não pode ficar sem OTP`);
    assert.ok(!CORPO_32_KIB.has(chave), `${chave} fica nos 8 KiB`);
  }
  // A 6c não mexe nas listas de exceção: continuam as mesmas rotas da 6b.
  assert.deepEqual([...ESCRITA_SEM_OTP].sort(), [
    'POST /central/definicoes/simulacao',
    'POST /central/reajustes/simulacao',
    'POST /central/sessao',
  ]);
  assert.deepEqual([...CORPO_32_KIB].sort(), [
    'POST /central/definicoes',
    'POST /central/definicoes/simulacao',
  ]);
});

test('regiões (0024): só GET, sem limiteCentral declarado, fora de SO_SESSAO', async () => {
  const { rotas } = await montarComRotas();
  const deRegioes = rotas.filter((r) => r.url.startsWith('/central/regioes'));
  assert.deepEqual(
    deRegioes.map((r) => [r.metodo, r.url, r.limiteCentral]),
    [['GET', '/central/regioes', undefined]],
    'uma rota GET, no limite de leitura do método',
  );
  assert.ok(!SO_SESSAO.has('GET /central/regioes'), 'exige permissão');
});

/** Corpo JSON de `bytes` bytes (ASCII), válido como JSON. */
const corpoDe = (bytes: number) => {
  const envelope = '{"preenchimento":""}';
  return `{"preenchimento":"${'a'.repeat(bytes - envelope.length)}"}`;
};

test('corpo de 20 KiB: passa só nas rotas de CORPO_32_KIB; nas outras, 413', async () => {
  const { app, rotas } = await montarComRotas();
  const comCorpo = rotas.filter((r) => r.metodo !== 'GET');
  const corpo = corpoDe(20 * 1024);
  assert.equal(Buffer.byteLength(corpo), 20 * 1024);
  for (const rota of comCorpo) {
    const chave = `${rota.metodo} ${rota.url}`;
    const resposta = await app.inject({
      method: rota.metodo as 'POST' | 'PUT',
      url: concreto(rota.url),
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${await tokenCentral(chaves, SUB_TODAS)}`,
      },
      payload: corpo,
    });
    if (CORPO_32_KIB.has(chave)) {
      assert.notEqual(resposta.statusCode, 413, `${chave} deveria aceitar 20 KiB`);
      // Chegou ao handler: o corpo de preenchimento não é um lote válido.
      assert.equal(resposta.statusCode, 400, chave);
    } else {
      assert.equal(resposta.statusCode, 413, `${chave} deveria recusar 20 KiB`);
    }
  }
});

test('acima de 32 KiB, 413 também nas rotas de CORPO_32_KIB', async () => {
  const { app } = await montarComRotas();
  for (const chave of CORPO_32_KIB) {
    const [metodo, url] = chave.split(' ') as ['POST', string];
    const resposta = await app.inject({
      method: metodo,
      url,
      headers: { 'content-type': 'application/json' },
      payload: corpoDe(32 * 1024 + 1),
    });
    assert.equal(resposta.statusCode, 413, chave);
  }
});

test('toda escrita ★ falha sem permissão (403) e sem OTP recente (401), sem escrever', async () => {
  const { app, banco, rotas } = await montarComRotas();
  const sensiveis = rotas.filter(
    (r) => r.metodo !== 'GET' && !ESCRITA_SEM_OTP.has(`${r.metodo} ${r.url}`),
  );
  assert.ok(sensiveis.length >= 6, 'as escritas ★ foram encontradas');
  for (const rota of sensiveis) {
    const chave = `${rota.metodo} ${rota.url}`;
    for (const idade of [0, 601]) {
      const semPermissao = await chamar(app, rota, SUB_SEM_PERMISSAO, idade);
      assert.equal(semPermissao.statusCode, 403, `${chave} sem permissão (otp ${String(idade)} s)`);
    }
    const otpVencido = await chamar(app, rota, SUB_TODAS, 601);
    assert.equal(otpVencido.statusCode, 401, `${chave} com OTP vencido`);
    assert.equal(
      (JSON.parse(otpVencido.body) as { erro: { codigo: string } }).erro.codigo,
      'otp_recente_exigido',
      chave,
    );
  }
  assert.deepEqual(banco.escritas, [], 'nenhuma escrita chegou ao banco');
});

test('as exceções de OTP que não são só sessão continuam exigindo permissão', async () => {
  const { app, rotas } = await montarComRotas();
  const excecoes = rotas.filter(
    (r) => ESCRITA_SEM_OTP.has(`${r.metodo} ${r.url}`) && !SO_SESSAO.has(`${r.metodo} ${r.url}`),
  );
  assert.ok(excecoes.length >= 1, 'a simulação foi encontrada');
  for (const rota of excecoes) {
    const chave = `${rota.metodo} ${rota.url}`;
    assert.equal((await chamar(app, rota, SUB_SEM_PERMISSAO)).statusCode, 403, chave);
    // Com a permissão e OTP vencido, não é 401: a exceção vale.
    assert.notEqual((await chamar(app, rota, SUB_TODAS, 601)).statusCode, 401, chave);
  }
});

test('toda rota /central/* exige a sessão: sem token, 401', async () => {
  const { app, rotas } = await montarComRotas();
  for (const rota of rotas) {
    const resposta = await chamar(app, rota);
    assert.equal(resposta.statusCode, 401, `${rota.metodo} ${rota.url} sem token`);
  }
});

test('toda rota fora de SO_SESSAO exige permissão: operador sem nenhuma recebe 403', async () => {
  const { app, banco, rotas } = await montarComRotas();
  for (const rota of rotas) {
    const chave = `${rota.metodo} ${rota.url}`;
    const resposta = await chamar(app, rota, SUB_SEM_PERMISSAO);
    if (SO_SESSAO.has(chave)) {
      assert.notEqual(resposta.statusCode, 403, `${chave} é só sessão e não deveria dar 403`);
    } else {
      assert.equal(resposta.statusCode, 403, `${chave} não verificou permissão`);
    }
  }
  // Nenhuma leitura protegida chegou ao banco com o operador sem permissão.
  for (const leitura of [
    'listarOperadores',
    'operador',
    'listarReajustes',
    'reajuste',
    'simularReajuste',
    'simularLote',
    'listarRegioes',
  ]) {
    assert.ok(!banco.leituras.includes(leitura), `${leitura} foi consultada sem permissão`);
  }
  assert.deepEqual(banco.escritas, [], 'nenhuma escrita com o operador sem permissão');
});

test('com todas as permissões, nenhuma rota responde 403 (a verificação não barra tudo)', async () => {
  const { app, rotas } = await montarComRotas();
  for (const rota of rotas) {
    const resposta = await chamar(app, rota, SUB_TODAS);
    assert.notEqual(resposta.statusCode, 403, `${rota.metodo} ${rota.url}`);
    assert.notEqual(resposta.statusCode, 401, `${rota.metodo} ${rota.url}`);
  }
});
