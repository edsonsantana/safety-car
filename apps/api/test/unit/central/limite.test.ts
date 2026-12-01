// Limite de requisições em memória (uma instância): janela fixa, por ator e por IP de falhas.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import type { FastifyInstance } from 'fastify';

import {
  criarLimites,
  criarPseudonimo,
  LimiteJanela,
  LIMITES_PADRAO,
} from '../../../src/central/limite.ts';
import {
  BancoCentralFalso,
  type Chaves,
  corpoErro,
  gerarChaves,
  montarAppCentral,
  tokenCentral,
  uuidTeste,
} from '../../apoio-central.ts';

describe('LimiteJanela', () => {
  test('conta até o máximo, recusa com a espera e reabre na janela seguinte', () => {
    let agora = 1_000_000;
    const limite = new LimiteJanela(3, 60_000, () => agora);
    assert.deepEqual([limite.consumir('a'), limite.consumir('a'), limite.consumir('a')], [0, 0, 0]);
    assert.equal(limite.consumir('a'), 60);
    agora += 45_500;
    assert.equal(limite.consumir('a'), 15);
    assert.equal(limite.consumir('b'), 0, 'cada chave conta à parte');
    agora += 14_500;
    assert.equal(limite.consumir('a'), 0, 'janela nova');
  });

  test('excedido só consulta, não conta', () => {
    const limite = new LimiteJanela(1, 60_000, () => 0);
    assert.equal(limite.excedido('a'), 0);
    assert.equal(limite.excedido('a'), 0);
    limite.consumir('a');
    assert.equal(limite.excedido('a'), 60);
  });

  test('número de chaves limitado: saem as vencidas e, se preciso, a mais antiga', () => {
    let agora = 0;
    const limite = new LimiteJanela(5, 1_000, () => agora, 3);
    for (const chave of ['a', 'b', 'c']) limite.consumir(chave);
    agora = 2_000;
    limite.consumir('d');
    assert.equal(limite.tamanho, 1, 'as três vencidas saíram');
    for (const chave of ['e', 'f']) limite.consumir(chave);
    limite.consumir('g');
    assert.equal(limite.tamanho, 3, 'a mais antiga saiu para caber a nova');
  });
});

describe('pseudônimo', () => {
  test('estável no processo e sem o valor original', () => {
    const p = criarPseudonimo();
    assert.equal(p('127.0.0.1'), p('127.0.0.1'));
    assert.notEqual(p('127.0.0.1'), p('127.0.0.2'));
    assert.ok(!p('127.0.0.1').includes('127.0.0.1'));
    assert.notEqual(criarPseudonimo()('127.0.0.1'), p('127.0.0.1'), 'chave nova a cada subida');
  });
});

describe('limites nas rotas', () => {
  const SUB = uuidTeste(0xf1);
  let chaves: Chaves;
  const apps: FastifyInstance[] = [];
  before(async () => {
    chaves = await gerarChaves();
  });
  after(async () => {
    await Promise.all(apps.map((app) => app.close()));
  });

  function montar(valores: {
    leituraPorMinuto: number;
    escritaPorMinuto: number;
    falhasPorMinuto: number;
  }) {
    const banco = new BancoCentralFalso(
      new Map([[SUB, { ator: uuidTeste(0xf2), permissoes: [] }]]),
    );
    const montado = montarAppCentral({ chaves, banco, limites: criarLimites(Date.now, valores) });
    apps.push(montado.app);
    return montado.app;
  }

  test('leitura por ator: passou do limite, 429 com retry-after', async () => {
    const app = montar({ leituraPorMinuto: 2, escritaPorMinuto: 10, falhasPorMinuto: 10 });
    const headers = { authorization: `Bearer ${await tokenCentral(chaves, SUB)}` };
    const status = [];
    for (let i = 0; i < 3; i += 1) {
      status.push((await app.inject({ method: 'GET', url: '/central/eu', headers })).statusCode);
    }
    assert.deepEqual(status, [200, 200, 429]);
    const recusada = await app.inject({ method: 'GET', url: '/central/eu', headers });
    assert.equal(corpoErro(recusada).codigo, 'limite_excedido');
    assert.match(String(recusada.headers['retry-after']), /^\d+$/);
  });

  test('escrita por ator tem limite próprio', async () => {
    const app = montar({ leituraPorMinuto: 10, escritaPorMinuto: 1, falhasPorMinuto: 10 });
    const headers = { authorization: `Bearer ${await tokenCentral(chaves, SUB)}` };
    assert.equal(
      (await app.inject({ method: 'POST', url: '/central/sessao', headers })).statusCode,
      204,
    );
    assert.equal(
      (await app.inject({ method: 'POST', url: '/central/sessao', headers })).statusCode,
      429,
    );
    assert.equal(
      (await app.inject({ method: 'GET', url: '/central/eu', headers })).statusCode,
      200,
    );
  });

  test('padrão de 20 escritas/min: POST e PUT em /central/usuarios; a 21ª recebe 429', async () => {
    assert.equal(LIMITES_PADRAO.escritaPorMinuto, 20);
    let agora = Date.now();
    const relogio = () => agora;
    const admin = uuidTeste(0xf3);
    const banco = new BancoCentralFalso(
      new Map([
        [
          admin,
          { ator: uuidTeste(0xf4), permissoes: [{ codigo: 'conceder_permissao', sensivel: true }] },
        ],
      ]),
    );
    // Valores padrão (LIMITES_PADRAO), só com o relógio controlado pelo teste.
    const montado = montarAppCentral({
      chaves,
      banco,
      agora: relogio,
      limites: criarLimites(relogio),
    });
    apps.push(montado.app);
    const headers = {
      authorization: `Bearer ${await tokenCentral(chaves, admin)}`,
      'content-type': 'application/json',
    };
    const alvo = `/central/usuarios/${uuidTeste(0xf5)}`;
    const motivo = 'Motivo fictício do teste de limite';
    // POST e PUT alternados, nas rotas de escrita da etapa 5.
    const escritas: { method: 'POST' | 'PUT'; url: string; payload: string }[] = [
      { method: 'POST', url: `${alvo}/ativacao`, payload: JSON.stringify({ motivo }) },
      {
        method: 'PUT',
        url: `${alvo}/status`,
        payload: JSON.stringify({ status: 'ativo', motivo }),
      },
    ];
    const escrever = (i: number) => {
      const escrita = escritas[i % escritas.length];
      assert.ok(escrita !== undefined);
      return montado.app.inject({ ...escrita, headers });
    };

    for (let i = 0; i < 20; i += 1) {
      assert.equal((await escrever(i)).statusCode, 204, `escrita ${String(i + 1)}`);
    }
    const vigesimaPrimeira = await escrever(20);
    assert.equal(vigesimaPrimeira.statusCode, 429);
    assert.equal(corpoErro(vigesimaPrimeira).codigo, 'limite_excedido');
    assert.match(String(vigesimaPrimeira.headers['retry-after']), /^\d+$/);
    assert.equal(vigesimaPrimeira.headers['cache-control'], 'no-store');
    assert.equal(banco.escritas.length, 20, 'a 21ª não chegou ao banco');
    assert.deepEqual([...new Set(banco.escritas.map((e) => e.nome))].sort(), [
      'definirOperadorAtivo',
      'definirStatusUsuario',
    ]);

    // O PUT também está barrado (o limite é por ator, não por rota) e a leitura continua livre.
    assert.equal((await escrever(1)).statusCode, 429);
    assert.equal(
      (await montado.app.inject({ method: 'GET', url: '/central/eu', headers })).statusCode,
      200,
    );

    // Janela seguinte: volta a escrever.
    agora += 60_000;
    assert.equal((await escrever(0)).statusCode, 204);
    assert.equal(banco.escritas.length, 21);
  });

  test('simulação (POST só de leitura) consome o limite de leitura, não o de escrita', async () => {
    const sub = uuidTeste(0xf6);
    const banco = new BancoCentralFalso(
      new Map([
        [
          sub,
          {
            ator: uuidTeste(0xf7),
            permissoes: [{ codigo: 'solicitar_reajuste_taxa', sensivel: false }],
          },
        ],
      ]),
    );
    const montado = montarAppCentral({
      chaves,
      banco,
      limites: criarLimites(Date.now, {
        leituraPorMinuto: 30,
        escritaPorMinuto: 2,
        falhasPorMinuto: 10,
      }),
    });
    apps.push(montado.app);
    const headers = {
      authorization: `Bearer ${await tokenCentral(chaves, sub)}`,
      'content-type': 'application/json',
    };
    const simular = () =>
      montado.app.inject({
        method: 'POST',
        url: '/central/reajustes/simulacao',
        headers,
        payload: JSON.stringify({
          percentualBp: 1000,
          incluiNacional: true,
          componentes: ['base'],
          incluiPontosBase: false,
        }),
      });
    // 25 simulações: bem acima das 2 escritas por minuto deste teste.
    for (let i = 0; i < 25; i += 1) assert.equal((await simular()).statusCode, 200, String(i));
    // As escritas continuam intactas: as duas passam, a terceira recebe 429.
    const sessao = () => montado.app.inject({ method: 'POST', url: '/central/sessao', headers });
    assert.deepEqual(
      [(await sessao()).statusCode, (await sessao()).statusCode, (await sessao()).statusCode],
      [204, 204, 429],
    );
    // E a simulação para no limite de LEITURA (30): mais 5 passam, a 31ª recebe 429.
    for (let i = 0; i < 5; i += 1) assert.equal((await simular()).statusCode, 200);
    assert.equal((await simular()).statusCode, 429);
  });

  test('falhas (401/403) por IP: atingido o limite, nem o token válido passa', async () => {
    const app = montar({ leituraPorMinuto: 10, escritaPorMinuto: 10, falhasPorMinuto: 2 });
    assert.equal((await app.inject({ method: 'GET', url: '/central/eu' })).statusCode, 401);
    const desconhecido = `Bearer ${await tokenCentral(chaves, uuidTeste(0xf9))}`;
    assert.equal(
      (
        await app.inject({
          method: 'GET',
          url: '/central/eu',
          headers: { authorization: desconhecido },
        })
      ).statusCode,
      403,
    );
    const valido = { authorization: `Bearer ${await tokenCentral(chaves, SUB)}` };
    const resposta = await app.inject({ method: 'GET', url: '/central/eu', headers: valido });
    assert.equal(resposta.statusCode, 429);
    assert.equal(resposta.headers['cache-control'], 'no-store');
  });
});
