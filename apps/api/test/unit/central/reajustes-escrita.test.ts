// Reajuste de taxa pela Central (etapa 6a): permissões por rota, OTP recente nas escritas e não
// nas simulações, percentual em pontos-base inteiros, tradução das recusas e textos fora do log.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import type { FastifyInstance } from 'fastify';

import { ErroFuncaoBanco } from '../../../src/central/erros.ts';
import type { Recusa } from '../../../src/central/escritas.ts';
import {
  BancoCentralFalso,
  type Chaves,
  corpoErro,
  gerarChaves,
  ID_REAJUSTE_FALSO,
  montarAppCentral,
  tokenCentral,
  uuidTeste,
} from '../../apoio-central.ts';

const SUB_SOLICITA = uuidTeste(0xb01);
const SUB_APROVA = uuidTeste(0xb02);
const SUB_CONCEDE = uuidTeste(0xb03);
const ATOR_SOLICITA = uuidTeste(0xb11);
const LOTE = uuidTeste(0xb21);
const MOTIVO = 'MOTIVO-DO-REAJUSTE-FORA-DO-LOG';
const EXCECAO = 'EXCECAO-DO-REAJUSTE-FORA-DO-LOG';
const INDICE = 'INDICE-FORA-DO-LOG';

let chaves: Chaves;
const apps: FastifyInstance[] = [];
before(async () => {
  chaves = await gerarChaves();
});
after(async () => {
  await Promise.all(apps.map((app) => app.close()));
});

function montar() {
  const agora = Date.now();
  const banco = new BancoCentralFalso(
    new Map([
      [
        SUB_SOLICITA,
        {
          ator: ATOR_SOLICITA,
          permissoes: [{ codigo: 'solicitar_reajuste_taxa', sensivel: false }],
        },
      ],
      [
        SUB_APROVA,
        {
          ator: uuidTeste(0xb12),
          permissoes: [{ codigo: 'aprovar_reajuste_taxa', sensivel: true }],
        },
      ],
      [
        SUB_CONCEDE,
        { ator: uuidTeste(0xb13), permissoes: [{ codigo: 'conceder_permissao', sensivel: true }] },
      ],
    ]),
  );
  const montado = montarAppCentral({ chaves, banco, agora: () => agora });
  apps.push(montado.app);
  return { ...montado, banco, agora };
}

type Montado = ReturnType<typeof montar>;

async function chamar(
  { app, agora }: Montado,
  opcoes: {
    metodo?: 'POST' | 'GET';
    url: string;
    sub: string;
    corpo?: unknown;
    idadeOtp?: number;
    tipo?: string;
    bruto?: string;
  },
) {
  const authTime = Math.floor(agora / 1000) - (opcoes.idadeOtp ?? 10);
  const token = await tokenCentral(chaves, opcoes.sub, { auth_time: authTime }, agora);
  const headers: Record<string, string> = { authorization: `Bearer ${token}` };
  const metodo = opcoes.metodo ?? 'POST';
  if (metodo === 'POST') headers['content-type'] = opcoes.tipo ?? 'application/json';
  return app.inject({
    method: metodo,
    url: opcoes.url,
    headers,
    ...(metodo === 'POST' ? { payload: opcoes.bruto ?? JSON.stringify(opcoes.corpo ?? {}) } : {}),
  });
}

const ESCOPO = {
  percentualBp: 1000,
  tiposParceiro: ['chaveiro'],
  servicos: ['bateria'],
  incluiNacional: true,
  componentes: ['base'],
  incluiPontosBase: false,
};
const PEDIDO = { ...ESCOPO, motivo: MOTIVO };
const DECISAO = { motivo: MOTIVO };

const URL = {
  pedido: '/central/reajustes',
  simulacao: '/central/reajustes/simulacao',
  simulacaoLote: `/central/reajustes/${LOTE}/simulacao`,
  aprovacao: `/central/reajustes/${LOTE}/aprovacao`,
  rejeicao: `/central/reajustes/${LOTE}/rejeicao`,
  cancelamento: `/central/reajustes/${LOTE}/cancelamento`,
};

describe('permissão de cada rota', () => {
  test('conceder_permissao não serve para nenhuma rota de reajuste: 403 uniforme', async () => {
    const montado = montar();
    for (const [metodo, url, corpo] of [
      ['POST', URL.pedido, PEDIDO],
      ['POST', URL.simulacao, ESCOPO],
      ['GET', URL.simulacaoLote, undefined],
      ['POST', URL.aprovacao, DECISAO],
      ['POST', URL.rejeicao, DECISAO],
      ['POST', URL.cancelamento, DECISAO],
    ] as const) {
      const resposta = await chamar(montado, { metodo, url, sub: SUB_CONCEDE, corpo });
      assert.equal(resposta.statusCode, 403, url);
      assert.equal(corpoErro(resposta).codigo, 'acesso_negado');
    }
    assert.deepEqual(montado.banco.escritas, []);
    assert.deepEqual(montado.banco.simulacoes, []);
  });

  test('pedir exige solicitar; aprovar e rejeitar exigem aprovar; cancelar aceita as duas', async () => {
    const montado = montar();
    const status = async (url: string, sub: string, corpo: unknown) =>
      (await chamar(montado, { url, sub, corpo })).statusCode;
    assert.equal(await status(URL.pedido, SUB_APROVA, PEDIDO), 403);
    assert.equal(await status(URL.aprovacao, SUB_SOLICITA, DECISAO), 403);
    assert.equal(await status(URL.rejeicao, SUB_SOLICITA, DECISAO), 403);
    assert.equal(await status(URL.pedido, SUB_SOLICITA, PEDIDO), 201);
    assert.equal(await status(URL.aprovacao, SUB_APROVA, DECISAO), 200);
    assert.equal(await status(URL.rejeicao, SUB_APROVA, DECISAO), 204);
    assert.equal(await status(URL.cancelamento, SUB_SOLICITA, DECISAO), 204);
    assert.equal(await status(URL.cancelamento, SUB_APROVA, DECISAO), 204);
    assert.equal(await status(URL.simulacao, SUB_SOLICITA, ESCOPO), 200);
    assert.equal(await status(URL.simulacao, SUB_APROVA, ESCOPO), 200);
  });
});

describe('OTP recente', () => {
  test('escritas: 401 otp_recente_exigido antes do tipo e do corpo', async () => {
    const montado = montar();
    for (const [url, sub] of [
      [URL.pedido, SUB_SOLICITA],
      [URL.aprovacao, SUB_APROVA],
      [URL.rejeicao, SUB_APROVA],
      [URL.cancelamento, SUB_SOLICITA],
    ] as const) {
      const resposta = await chamar(montado, {
        url,
        sub,
        idadeOtp: 601,
        tipo: 'text/plain',
        bruto: '{nao e json',
      });
      assert.equal(resposta.statusCode, 401, url);
      assert.equal(corpoErro(resposta).codigo, 'otp_recente_exigido');
      assert.match(String(resposta.headers['www-authenticate']), /max_age=600/);
    }
    assert.deepEqual(montado.banco.escritas, []);
  });

  test('simulações: liberadas com OTP vencido (só leitura)', async () => {
    const montado = montar();
    const porCorpo = await chamar(montado, {
      url: URL.simulacao,
      sub: SUB_SOLICITA,
      corpo: ESCOPO,
      idadeOtp: 4000,
    });
    assert.equal(porCorpo.statusCode, 200);
    assert.deepEqual(porCorpo.json(), { limiteVariacaoBp: 2000, itens: [] });
    const porLote = await chamar(montado, {
      metodo: 'GET',
      url: URL.simulacaoLote,
      sub: SUB_APROVA,
      idadeOtp: 4000,
    });
    assert.equal(porLote.statusCode, 200);
    assert.deepEqual(montado.banco.escritas, []);
  });
});

describe('pedido: entrada', () => {
  test('sucesso: 201, ator do token, listas ausentes viram nulas, textos aparados', async () => {
    const montado = montar();
    const resposta = await chamar(montado, {
      url: URL.pedido,
      sub: SUB_SOLICITA,
      corpo: {
        percentualBp: -2500,
        incluiNacional: false,
        componentes: ['base', 'por_km'],
        incluiPontosBase: false,
        motivo: `  ${MOTIVO}  `,
        motivoExcecao: EXCECAO,
        indiceReferencia: ` ${INDICE} `,
      },
    });
    assert.equal(resposta.statusCode, 201);
    assert.deepEqual(resposta.json(), {
      id: ID_REAJUSTE_FALSO,
      percentualBp: -2500,
      limiteBpNaCriacao: 2000,
      acimaDoLimite: true,
    });
    assert.deepEqual(montado.banco.escritas[0]?.entrada, {
      ator: ATOR_SOLICITA,
      percentualBp: -2500,
      tiposParceiro: null,
      servicos: null,
      ufs: null,
      regioes: null,
      incluiNacional: false,
      componentes: ['base', 'por_km'],
      incluiPontosBase: false,
      motivo: MOTIVO,
      motivoExcecao: EXCECAO,
      indiceReferencia: INDICE,
    });
  });

  test('percentualBp: inteiro de -5000 a 5000, diferente de 0; nunca fração nem texto', async () => {
    const montado = montar();
    for (const [valor, status] of [
      [5000, 201],
      [-5000, 201],
      [1, 201],
      [0, 400],
      [5001, 400],
      [-5001, 400],
      [10.5, 400],
      [0.01, 400],
      ['1000', 400],
      [1e20, 400],
      [null, 400],
    ] as const) {
      const resposta = await chamar(montado, {
        url: URL.pedido,
        sub: SUB_SOLICITA,
        corpo: { ...PEDIDO, percentualBp: valor },
      });
      assert.equal(resposta.statusCode, status, String(valor));
    }
    // Número inteiro grande demais, escrito à mão (fora do inteiro seguro do JavaScript).
    const enorme = await chamar(montado, {
      url: URL.pedido,
      sub: SUB_SOLICITA,
      bruto: JSON.stringify(PEDIDO).replace(
        '"percentualBp":1000',
        '"percentualBp":9007199254740993',
      ),
    });
    assert.equal(enorme.statusCode, 400);
  });

  test('escopo: listas vazias, repetidas ou com item inválido; campos extras', async () => {
    const montado = montar();
    for (const alteracao of [
      { tiposParceiro: [] },
      { servicos: ['bateria', 'bateria'] },
      { ufs: ['sp'] },
      { ufs: ['SPX'] },
      { regioes: ['Sudeste'] },
      { componentes: [] },
      { componentes: ['base', 'taxa'] },
      { incluiNacional: 'sim' },
      { incluiPontosBase: undefined },
      { tipo: 'valor' },
      { ator: uuidTeste(1) },
      { inicio: '2026-12-01T00:00:00Z' },
      { indiceReferencia: 'x'.repeat(101) },
      { indiceReferencia: 'com\nquebra' },
      { motivoExcecao: 'curto' },
      { motivo: undefined },
    ]) {
      const resposta = await chamar(montado, {
        url: URL.pedido,
        sub: SUB_SOLICITA,
        corpo: { ...PEDIDO, ...alteracao },
      });
      assert.equal(resposta.statusCode, 400, JSON.stringify(alteracao));
    }
    assert.deepEqual(montado.banco.escritas, []);
  });

  test('tipo do corpo: 415 nas escritas e na simulação por corpo', async () => {
    const montado = montar();
    for (const [url, sub] of [
      [URL.pedido, SUB_SOLICITA],
      [URL.simulacao, SUB_SOLICITA],
      [URL.aprovacao, SUB_APROVA],
    ] as const) {
      const resposta = await chamar(montado, {
        url,
        sub,
        tipo: 'text/plain',
        bruto: JSON.stringify(PEDIDO),
      });
      assert.equal(resposta.statusCode, 415, url);
    }
  });

  test('simulação: sem motivo; motivo é campo desconhecido (400)', async () => {
    const montado = montar();
    const resposta = await chamar(montado, {
      url: URL.simulacao,
      sub: SUB_SOLICITA,
      corpo: { ...ESCOPO, motivo: MOTIVO },
    });
    assert.equal(resposta.statusCode, 400);
    assert.deepEqual(montado.banco.simulacoes, []);
  });
});

describe('recusas e SQLSTATE', () => {
  const recusas: [string, Recusa, number, string][] = [
    ['aprovarReajuste', 'alvo_inexistente', 404, 'nao_encontrado'],
    ['aprovarReajuste', 'ja_decidido', 409, 'ja_decidido'],
    ['rejeitarReajuste', 'alvo_inexistente', 404, 'nao_encontrado'],
    ['rejeitarReajuste', 'ja_decidido', 409, 'ja_decidido'],
    ['cancelarReajuste', 'alvo_inexistente', 404, 'nao_encontrado'],
    ['cancelarReajuste', 'ja_decidido', 409, 'ja_decidido'],
  ];
  const urlDe: Record<string, string> = {
    aprovarReajuste: URL.aprovacao,
    rejeitarReajuste: URL.rejeicao,
    cancelarReajuste: URL.cancelamento,
  };
  for (const [nome, recusa, status, codigo] of recusas) {
    test(`${nome}: ${recusa} → ${String(status)}`, async () => {
      const montado = montar();
      montado.banco.respostasEscrita.set(nome, recusa);
      const resposta = await chamar(montado, {
        url: urlDe[nome] ?? '',
        sub: SUB_APROVA,
        corpo: DECISAO,
      });
      assert.equal(resposta.statusCode, status);
      assert.equal(corpoErro(resposta).codigo, codigo);
    });
  }

  const sqlstates: [string, string, number, string][] = [
    ['aprovarReajuste', 'SC017', 403, 'acao_sobre_si_mesmo'],
    ['aprovarReajuste', 'SC020', 409, 'ja_decidido'],
    ['aprovarReajuste', 'SC013', 409, 'valor_a_definir'],
    ['aprovarReajuste', 'SC022', 422, 'nada_a_alterar'],
    ['aprovarReajuste', '22023', 422, 'dados_invalidos'],
    ['aprovarReajuste', '55P03', 409, 'tente_novamente'],
    ['rejeitarReajuste', 'SC017', 403, 'acao_sobre_si_mesmo'],
    ['cancelarReajuste', 'SC016', 403, 'acesso_negado'],
  ];
  for (const [nome, sqlstate, status, codigo] of sqlstates) {
    test(`${nome}: ${sqlstate} → ${String(status)}`, async () => {
      const montado = montar();
      montado.banco.respostasEscrita.set(nome, new ErroFuncaoBanco(nome, sqlstate));
      const resposta = await chamar(montado, {
        url: urlDe[nome] ?? '',
        sub: SUB_APROVA,
        corpo: DECISAO,
      });
      assert.equal(resposta.statusCode, status);
      assert.equal(corpoErro(resposta).codigo, codigo);
    });
  }

  const pedido: [string, number, string][] = [
    ['SC025', 422, 'motivo_excecao_exigido'],
    ['SC024', 409, 'pedido_em_aberto'],
    ['SC013', 409, 'valor_a_definir'],
    ['SC019', 422, 'escopo_vazio'],
    ['SC021', 409, 'regra_futura'],
    ['SC022', 422, 'nada_a_alterar'],
    ['22023', 422, 'dados_invalidos'],
  ];
  for (const [sqlstate, status, codigo] of pedido) {
    test(`pedido: ${sqlstate} → ${String(status)}`, async () => {
      const montado = montar();
      montado.banco.falhaReajuste = new ErroFuncaoBanco('solicitar_reajuste_taxa', sqlstate);
      const resposta = await chamar(montado, { url: URL.pedido, sub: SUB_SOLICITA, corpo: PEDIDO });
      assert.equal(resposta.statusCode, status);
      assert.equal(corpoErro(resposta).codigo, codigo);
    });
  }

  test('simulação de lote: 22023 (lote inexistente) → 404; id inválido → 400', async () => {
    const montado = montar();
    montado.banco.falhaReajuste = new ErroFuncaoBanco('simular_reajuste_taxa', '22023');
    const inexistente = await chamar(montado, {
      metodo: 'GET',
      url: URL.simulacaoLote,
      sub: SUB_APROVA,
    });
    assert.equal(inexistente.statusCode, 404);
    const invalido = await chamar(montado, {
      metodo: 'GET',
      url: '/central/reajustes/nao-e-uuid/simulacao',
      sub: SUB_APROVA,
    });
    assert.equal(invalido.statusCode, 400);
  });

  test('simulação por corpo: 22023 (UF ou região inválida) → 422', async () => {
    const montado = montar();
    montado.banco.falhaReajuste = new ErroFuncaoBanco('simular_reajuste_taxa', '22023');
    const resposta = await chamar(montado, {
      url: URL.simulacao,
      sub: SUB_SOLICITA,
      corpo: ESCOPO,
    });
    assert.equal(resposta.statusCode, 422);
  });
});

describe('textos livres fora do log', () => {
  test('motivo, motivo da exceção e índice não aparecem no log, nem em sucesso nem em erro', async () => {
    const montado = montar();
    const corpo = { ...PEDIDO, motivoExcecao: EXCECAO, indiceReferencia: INDICE };
    assert.equal(
      (await chamar(montado, { url: URL.pedido, sub: SUB_SOLICITA, corpo })).statusCode,
      201,
    );
    montado.banco.falhaReajuste = new ErroFuncaoBanco('solicitar_reajuste_taxa', 'SC025');
    assert.equal(
      (await chamar(montado, { url: URL.pedido, sub: SUB_SOLICITA, corpo })).statusCode,
      422,
    );
    const malformado = await chamar(montado, {
      url: URL.pedido,
      sub: SUB_SOLICITA,
      bruto: `{"motivo":"${MOTIVO}","motivoExcecao":"${EXCECAO}"`,
    });
    assert.equal(malformado.statusCode, 400);
    assert.equal(
      (await chamar(montado, { url: URL.aprovacao, sub: SUB_APROVA, corpo: DECISAO })).statusCode,
      200,
    );
    for (const texto of [MOTIVO, EXCECAO, INDICE]) {
      assert.ok(!montado.log.texto.includes(texto), `${texto} foi para o log`);
    }
  });
});
