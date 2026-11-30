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

async function chamar(app: FastifyInstance, rota: RotaRegistrada, sub?: string) {
  const headers: Record<string, string> = {};
  if (sub !== undefined) headers.authorization = `Bearer ${await tokenCentral(chaves, sub)}`;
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
  ]) {
    assert.ok(chaves.has(esperada), `rota não encontrada: ${esperada}`);
  }
  for (const soSessao of SO_SESSAO) {
    assert.ok(chaves.has(soSessao), `a lista SO_SESSAO cita uma rota que não existe: ${soSessao}`);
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
  for (const leitura of ['listarOperadores', 'operador', 'listarReajustes', 'reajuste']) {
    assert.ok(!banco.leituras.includes(leitura), `${leitura} foi consultada sem permissão`);
  }
});

test('com todas as permissões, nenhuma rota responde 403 (a verificação não barra tudo)', async () => {
  const { app, rotas } = await montarComRotas();
  for (const rota of rotas) {
    const resposta = await chamar(app, rota, SUB_TODAS);
    assert.notEqual(resposta.statusCode, 403, `${rota.metodo} ${rota.url}`);
    assert.notEqual(resposta.statusCode, 401, `${rota.metodo} ${rota.url}`);
  }
});
