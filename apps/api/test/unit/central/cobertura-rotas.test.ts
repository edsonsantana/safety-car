// Toda rota /central/* passa pela sessão da Central e, salvo as listadas abaixo como "só sessão",
// por uma verificação de permissão. As rotas vêm do próprio Fastify (hook onRoute), não de uma
// lista mantida à mão: uma rota nova sem permissão faz este teste falhar.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import type { FastifyInstance } from 'fastify';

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
 */
const ESCRITA_SEM_OTP = new Set(['POST /central/sessao', 'POST /central/reajustes/simulacao']);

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
            { codigo: 'analisar_cadastros', sensivel: false },
          ],
        },
      ],
    ]),
  );
  const { app } = montarAppCentral({ chaves, banco });
  apps.push(app);
  const rotas: RotaRegistrada[] = [];
  // Antes do ready: o hook vale para as rotas que o plugin da Central registrar ao carregar.
  app.addHook('onRoute', (opcoes) => {
    const metodos = Array.isArray(opcoes.method) ? opcoes.method : [opcoes.method];
    for (const metodo of metodos) rotas.push({ metodo, url: opcoes.url });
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
  ]) {
    assert.ok(chaves.has(esperada), `rota não encontrada: ${esperada}`);
  }
  for (const soSessao of SO_SESSAO) {
    assert.ok(chaves.has(soSessao), `a lista SO_SESSAO cita uma rota que não existe: ${soSessao}`);
  }
  for (const semOtp of ESCRITA_SEM_OTP) {
    assert.ok(chaves.has(semOtp), `ESCRITA_SEM_OTP cita uma rota que não existe: ${semOtp}`);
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
