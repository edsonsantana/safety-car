// Definição da primeira tarifa pela Central (etapa 6b): esquemas e tetos do lote, conversão para
// o jsonb do banco, permissões por rota, OTP recente nas escritas e não nas simulações, tradução
// das recusas (SC017, 404, 409) e textos livres fora do log. Banco falso; valores fictícios.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import type { FastifyInstance } from 'fastify';

import {
  type ItemDefinicao,
  itensParaBanco,
  MAXIMO_ITENS_DEFINICAO,
  MAXIMO_REGRAS_DEFINICAO,
  type Regiao,
  regrasNoPiorCaso,
} from '../../../src/central/definicao.ts';
import { ErroFuncaoBanco } from '../../../src/central/erros.ts';
import type { Recusa } from '../../../src/central/escritas.ts';
import { criarLimites, type Limites } from '../../../src/central/limite.ts';
import {
  esquemaPedidoDefinicao,
  esquemaSimulacaoDefinicao,
} from '../../../src/central/rotas/esquemas.ts';
import {
  BancoCentralFalso,
  type Chaves,
  corpoErro,
  gerarChaves,
  ID_DEFINICAO_FALSA,
  montarAppCentral,
  tokenCentral,
  uuidTeste,
} from '../../apoio-central.ts';

const SUB_SOLICITA = uuidTeste(0xd01);
const SUB_APROVA = uuidTeste(0xd02);
const SUB_CONCEDE = uuidTeste(0xd03);
/** As duas permissões de parâmetro, nenhuma de reajuste: não lê as regiões. */
const SUB_PARAMETROS = uuidTeste(0xd04);
const ATOR_SOLICITA = uuidTeste(0xd11);
const ATOR_APROVA = uuidTeste(0xd12);
const LOTE = uuidTeste(0xd21);
const MOTIVO = 'MOTIVO-DA-DEFINICAO-FORA-DO-LOG';

const ITEM: ItemDefinicao = {
  tipoParceiro: 'guincho',
  servico: 'reboque',
  componente: 'base',
  valor: 15000,
  nacional: true,
};

let chaves: Chaves;
const apps: FastifyInstance[] = [];
before(async () => {
  chaves = await gerarChaves();
});
after(async () => {
  await Promise.all(apps.map((app) => app.close()));
});

/** Regiões fictícias no formato de ler_regioes (0024). */
const REGIOES: Regiao[] = [
  { codigo: 'norte', nome: 'Norte (fictícia)', ufs: ['AC', 'AM'] },
  { codigo: 'sul', nome: 'Sul (fictícia)', ufs: ['PR', 'RS', 'SC'] },
];

function montar(limites?: (agora: number) => Limites) {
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
        { ator: ATOR_APROVA, permissoes: [{ codigo: 'aprovar_reajuste_taxa', sensivel: true }] },
      ],
      [
        SUB_CONCEDE,
        { ator: uuidTeste(0xd13), permissoes: [{ codigo: 'conceder_permissao', sensivel: true }] },
      ],
      [
        SUB_PARAMETROS,
        {
          ator: uuidTeste(0xd14),
          permissoes: [
            { codigo: 'administrar_parametros', sensivel: true },
            { codigo: 'aprovar_alteracao_parametro', sensivel: true },
          ],
        },
      ],
    ]),
  );
  banco.regioes = REGIOES;
  const montado = montarAppCentral({
    chaves,
    banco,
    agora: () => agora,
    ...(limites === undefined ? {} : { limites: limites(agora) }),
  });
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

const itens = (n: number, item: Partial<ItemDefinicao> = {}): ItemDefinicao[] =>
  Array.from({ length: n }, () => ({ ...ITEM, ...item }));

describe('itens da definição: formato, alvo, unidade e valor sem float', () => {
  const valido = (item: unknown) => esquemaSimulacaoDefinicao.safeParse({ itens: [item] }).success;

  test('aceita os três alvos e a unidade implícita ou explícita', () => {
    assert.ok(valido(ITEM));
    assert.ok(valido({ ...ITEM, nacional: undefined, uf: 'SP' }));
    assert.ok(valido({ ...ITEM, nacional: undefined, regiao: 'nordeste' }));
    assert.ok(valido({ ...ITEM, unidade: 'centavos' }));
    assert.ok(valido({ ...ITEM, componente: 'por_km', valor: 350 }));
    assert.ok(
      valido({ ...ITEM, componente: 'cancelamento', unidade: 'pontos_base', valor: 10000 }),
    );
    assert.ok(valido({ ...ITEM, valor: 0 }), 'valor 0 é definido, não "a definir"');
    assert.ok(valido({ ...ITEM, valor: 1_000_000_000_000 }));
  });

  const recusados: [string, unknown][] = [
    ['sem alvo', { ...ITEM, nacional: undefined }],
    ['dois alvos', { ...ITEM, uf: 'SP' }],
    ['nacional false', { ...ITEM, nacional: false }],
    ['uf minúscula', { ...ITEM, nacional: undefined, uf: 'sp' }],
    ['valor decimal', { ...ITEM, valor: 10.5 }],
    ['valor negativo', { ...ITEM, valor: -1 }],
    ['valor acima de 10^12', { ...ITEM, valor: 1_000_000_000_001 }],
    ['valor em texto', { ...ITEM, valor: '15000' }],
    ['valor infinito (1e400 no JSON)', { ...ITEM, valor: Infinity }],
    ['unidade errada para o componente', { ...ITEM, unidade: 'pontos_base' }],
    ['cancelamento sem unidade', { ...ITEM, componente: 'cancelamento' }],
    ['pontos-base acima de 10000', { ...ITEM, componente: 'comissao_plataforma', valor: 10001 }],
    ['componente desconhecido', { ...ITEM, componente: 'taxa_extra' }],
    ['chave do banco (snake_case)', { ...ITEM, tipoParceiro: undefined, tipo_parceiro: 'guincho' }],
    ['chave desconhecida', { ...ITEM, observacao: 'x' }],
  ];
  for (const [nome, item] of recusados) {
    test(`recusa: ${nome}`, () => {
      assert.equal(valido(item), false);
    });
  }

  test('o JSON com 1e400 vira Infinity e é recusado', () => {
    const corpo = JSON.parse(
      '{"itens":[{"tipoParceiro":"guincho","servico":"reboque","componente":"base","valor":1e400,"nacional":true}]}',
    ) as unknown;
    assert.equal(esquemaSimulacaoDefinicao.safeParse(corpo).success, false);
  });
});

describe('tetos do lote: 100 itens e 500 regras no pior caso', () => {
  test('regrasNoPiorCaso: 1 por uf ou nacional, 9 por região', () => {
    assert.equal(regrasNoPiorCaso([ITEM, { ...ITEM, nacional: undefined, uf: 'SP' }]), 2);
    assert.equal(regrasNoPiorCaso([{ ...ITEM, nacional: undefined, regiao: 'sul' }]), 9);
  });

  test('100 itens com uf passam; 101 não', () => {
    assert.equal(MAXIMO_ITENS_DEFINICAO, 100);
    const uf = { nacional: undefined, uf: 'SP' };
    assert.ok(esquemaSimulacaoDefinicao.safeParse({ itens: itens(100, uf) }).success);
    assert.equal(esquemaSimulacaoDefinicao.safeParse({ itens: itens(101, uf) }).success, false);
    assert.equal(esquemaSimulacaoDefinicao.safeParse({ itens: [] }).success, false);
  });

  test('55 regiões (495 regras) passam; 56 (504) não; a mistura conta o pior caso', () => {
    assert.equal(MAXIMO_REGRAS_DEFINICAO, 500);
    const regiao = { nacional: undefined, regiao: 'nordeste' };
    assert.ok(esquemaSimulacaoDefinicao.safeParse({ itens: itens(55, regiao) }).success);
    assert.equal(esquemaSimulacaoDefinicao.safeParse({ itens: itens(56, regiao) }).success, false);
    // 55 regiões (495) + 5 nacionais = 500: passa; + 6 = 501: não.
    const mistura = (n: number) => [...itens(55, regiao), ...itens(n)];
    assert.ok(esquemaSimulacaoDefinicao.safeParse({ itens: mistura(5) }).success);
    assert.equal(esquemaSimulacaoDefinicao.safeParse({ itens: mistura(6) }).success, false);
  });

  test('os mesmos tetos valem no pedido', () => {
    const regiao = { nacional: undefined, regiao: 'nordeste' };
    assert.equal(
      esquemaPedidoDefinicao.safeParse({ itens: itens(56, regiao), motivo: MOTIVO }).success,
      false,
    );
    assert.equal(
      esquemaPedidoDefinicao.safeParse({ itens: itens(101), motivo: MOTIVO }).success,
      false,
    );
  });
});

describe('jsonb do banco: o único ponto de conversão camelCase → snake_case', () => {
  test('chaves do banco, alvo único, unidade só quando informada e valor inteiro literal', () => {
    const json = itensParaBanco([
      ITEM,
      { ...ITEM, nacional: undefined, uf: 'SP', componente: 'por_km', valor: 350 },
      {
        ...ITEM,
        nacional: undefined,
        regiao: 'nordeste',
        componente: 'cancelamento',
        unidade: 'pontos_base',
        valor: 1000,
      },
    ]);
    assert.equal(
      json,
      '[' +
        '{"tipo_parceiro":"guincho","servico":"reboque","componente":"base","valor":15000,"nacional":true},' +
        '{"tipo_parceiro":"guincho","servico":"reboque","componente":"por_km","valor":350,"uf":"SP"},' +
        '{"tipo_parceiro":"guincho","servico":"reboque","componente":"cancelamento","unidade":"pontos_base","valor":1000,"regiao":"nordeste"}' +
        ']',
    );
  });

  test('valores grandes saem só com dígitos (sem ponto nem expoente)', () => {
    const json = itensParaBanco([{ ...ITEM, valor: 1_000_000_000_000 }]);
    assert.match(json, /"valor":1000000000000[,}]/);
    assert.ok(!/"valor":[^,}]*[.eE]/.test(json));
  });

  test('valor que não é inteiro seguro nunca chega ao banco', () => {
    assert.throws(() => itensParaBanco([{ ...ITEM, valor: 1.5 }]));
    assert.throws(() => itensParaBanco([{ ...ITEM, valor: 2 ** 53 }]));
  });
});

describe('POST /central/definicoes (★ solicitar_reajuste_taxa)', () => {
  test('201 com id, situação e itens; o ator vem do token e o motivo, aparado', async () => {
    const montado = montar();
    const resposta = await chamar(montado, {
      url: '/central/definicoes',
      sub: SUB_SOLICITA,
      corpo: { itens: [ITEM], motivo: `  ${MOTIVO}  ` },
    });
    assert.equal(resposta.statusCode, 201);
    assert.deepEqual(resposta.json(), { id: ID_DEFINICAO_FALSA, situacao: 'solicitado', itens: 1 });
    const escrita = montado.banco.escritas.at(-1);
    assert.ok(escrita !== undefined);
    assert.equal(escrita.nome, 'solicitarDefinicao');
    assert.equal(escrita.entrada.ator, ATOR_SOLICITA);
    assert.equal(escrita.entrada.motivo, MOTIVO);
    assert.ok(!montado.log.texto.includes(MOTIVO), 'o motivo não vai para o log');
  });

  test('sem solicitar_reajuste_taxa: 403 (quem só aprova não pede)', async () => {
    const montado = montar();
    for (const sub of [SUB_APROVA, SUB_CONCEDE]) {
      const resposta = await chamar(montado, {
        url: '/central/definicoes',
        sub,
        corpo: { itens: [ITEM], motivo: MOTIVO },
      });
      assert.equal(resposta.statusCode, 403);
    }
    assert.deepEqual(montado.banco.escritas, []);
  });

  test('OTP vencido: 401 otp_recente_exigido; tipo errado: 415; lote inválido: 400', async () => {
    const montado = montar();
    const vencido = await chamar(montado, {
      url: '/central/definicoes',
      sub: SUB_SOLICITA,
      corpo: { itens: [ITEM], motivo: MOTIVO },
      idadeOtp: 601,
    });
    assert.equal(vencido.statusCode, 401);
    assert.equal(corpoErro(vencido).codigo, 'otp_recente_exigido');
    const tipo = await chamar(montado, {
      url: '/central/definicoes',
      sub: SUB_SOLICITA,
      corpo: { itens: [ITEM], motivo: MOTIVO },
      tipo: 'text/plain',
    });
    assert.equal(tipo.statusCode, 415);
    for (const corpo of [
      { itens: [{ ...ITEM, valor: 10.5 }], motivo: MOTIVO },
      { itens: [ITEM], motivo: 'curto' },
      { itens: itens(101), motivo: MOTIVO },
      { itens: [ITEM] },
    ]) {
      const resposta = await chamar(montado, {
        url: '/central/definicoes',
        sub: SUB_SOLICITA,
        corpo,
      });
      assert.equal(resposta.statusCode, 400);
    }
    assert.deepEqual(montado.banco.escritas, []);
  });

  for (const [sqlstate, status, codigo] of [
    ['22023', 422, 'dados_invalidos'],
    ['SC024', 409, 'pedido_em_aberto'],
    ['SC028', 409, 'regra_ja_definida'],
    ['SC021', 409, 'regra_futura'],
  ] as const) {
    test(`${sqlstate} do banco: ${String(status)} ${codigo}, sem o motivo no log`, async () => {
      const montado = montar();
      montado.banco.falhaDefinicao = new ErroFuncaoBanco('solicitar_definicao_taxa', sqlstate);
      const resposta = await chamar(montado, {
        url: '/central/definicoes',
        sub: SUB_SOLICITA,
        corpo: { itens: [ITEM], motivo: MOTIVO },
      });
      assert.equal(resposta.statusCode, status);
      assert.equal(corpoErro(resposta).codigo, codigo);
      assert.ok(!montado.log.texto.includes(MOTIVO));
      assert.match(montado.log.texto, /solicitar_definicao_taxa/);
    });
  }
});

describe('decisões (★): aprovar e rejeitar com aprovar_reajuste_taxa; cancelar com qualquer das duas', () => {
  const corpo = { motivo: MOTIVO };

  test('aprovação: 200 com as regras; rejeição e cancelamento: 204', async () => {
    const montado = montar();
    const aprovacao = await chamar(montado, {
      url: `/central/definicoes/${LOTE}/aprovacao`,
      sub: SUB_APROVA,
      corpo,
    });
    assert.equal(aprovacao.statusCode, 200);
    assert.deepEqual(aprovacao.json(), {
      id: LOTE,
      regrasAfetadas: 1,
      inicioEfetivo: '2026-12-01T12:00:00.000Z',
      regras: [],
    });
    const rejeicao = await chamar(montado, {
      url: `/central/definicoes/${LOTE}/rejeicao`,
      sub: SUB_APROVA,
      corpo,
    });
    assert.equal(rejeicao.statusCode, 204);
    for (const sub of [SUB_SOLICITA, SUB_APROVA]) {
      const cancelamento = await chamar(montado, {
        url: `/central/definicoes/${LOTE}/cancelamento`,
        sub,
        corpo,
      });
      assert.equal(cancelamento.statusCode, 204);
    }
    assert.ok(!montado.log.texto.includes(MOTIVO));
  });

  test('quem só solicita não aprova nem rejeita (403); quem só concede não cancela (403)', async () => {
    const montado = montar();
    for (const acao of ['aprovacao', 'rejeicao']) {
      const resposta = await chamar(montado, {
        url: `/central/definicoes/${LOTE}/${acao}`,
        sub: SUB_SOLICITA,
        corpo,
      });
      assert.equal(resposta.statusCode, 403, acao);
    }
    const cancelamento = await chamar(montado, {
      url: `/central/definicoes/${LOTE}/cancelamento`,
      sub: SUB_CONCEDE,
      corpo,
    });
    assert.equal(cancelamento.statusCode, 403);
    assert.deepEqual(montado.banco.escritas, []);
  });

  const recusas: [string, string, Recusa | Error, number, string][] = [
    ['aprovacao', 'aprovarDefinicao', 'alvo_inexistente', 404, 'nao_encontrado'],
    ['aprovacao', 'aprovarDefinicao', 'ja_decidido', 409, 'ja_decidido'],
    ['rejeicao', 'rejeitarDefinicao', 'alvo_inexistente', 404, 'nao_encontrado'],
    ['cancelamento', 'cancelarDefinicao', 'ja_decidido', 409, 'ja_decidido'],
    // Quem pediu nunca decide: SC017 do banco, sempre recusado.
    [
      'aprovacao',
      'aprovarDefinicao',
      new ErroFuncaoBanco('aprovar_definicao_taxa', 'SC017'),
      403,
      'acao_sobre_si_mesmo',
    ],
    [
      'rejeicao',
      'rejeitarDefinicao',
      new ErroFuncaoBanco('rejeitar_definicao_taxa', 'SC017'),
      403,
      'acao_sobre_si_mesmo',
    ],
    [
      'aprovacao',
      'aprovarDefinicao',
      new ErroFuncaoBanco('aprovar_definicao_taxa', 'SC028'),
      409,
      'regra_ja_definida',
    ],
  ];
  for (const [acao, metodo, resposta, status, codigo] of recusas) {
    const nome =
      typeof resposta === 'string'
        ? resposta
        : resposta instanceof ErroFuncaoBanco
          ? resposta.sqlstate
          : resposta.name;
    test(`${acao}: ${nome} → ${String(status)} ${codigo}`, async () => {
      const montado = montar();
      montado.banco.respostasEscrita.set(metodo, resposta);
      const sub = acao === 'cancelamento' ? SUB_SOLICITA : SUB_APROVA;
      const r = await chamar(montado, { url: `/central/definicoes/${LOTE}/${acao}`, sub, corpo });
      assert.equal(r.statusCode, status);
      assert.equal(corpoErro(r).codigo, codigo);
      assert.ok(!montado.log.texto.includes(MOTIVO));
    });
  }
});

describe('simulações e leituras: sem OTP recente, com solicitar ou aprovar', () => {
  test('simulação por itens com OTP de 1 dia: 200; sem permissão: 403', async () => {
    const montado = montar();
    for (const sub of [SUB_SOLICITA, SUB_APROVA]) {
      const resposta = await chamar(montado, {
        url: '/central/definicoes/simulacao',
        sub,
        corpo: { itens: [ITEM] },
        idadeOtp: 86_400,
      });
      assert.equal(resposta.statusCode, 200);
      assert.deepEqual(resposta.json(), { itens: [] });
    }
    const negado = await chamar(montado, {
      url: '/central/definicoes/simulacao',
      sub: SUB_CONCEDE,
      corpo: { itens: [ITEM] },
    });
    assert.equal(negado.statusCode, 403);
    assert.deepEqual(montado.banco.escritas, [], 'simular não é escrita');
  });

  test('simulação de lote: 22023 (lote inexistente) vira 404', async () => {
    const montado = montar();
    montado.banco.falhaDefinicao = new ErroFuncaoBanco('simular_definicao_taxa', '22023');
    const resposta = await chamar(montado, {
      metodo: 'GET',
      url: `/central/definicoes/${LOTE}/simulacao`,
      sub: SUB_APROVA,
      idadeOtp: 86_400,
    });
    assert.equal(resposta.statusCode, 404);
  });

  test('lista e detalhe: 200 e 404; quem só concede: 403', async () => {
    const montado = montar();
    const lista = await chamar(montado, {
      metodo: 'GET',
      url: '/central/definicoes?situacao=aprovado',
      sub: SUB_SOLICITA,
      idadeOtp: 86_400,
    });
    assert.equal(lista.statusCode, 200);
    assert.deepEqual(lista.json(), { pagina: 1, limite: 20, total: 0, itens: [] });
    const detalhe = await chamar(montado, {
      metodo: 'GET',
      url: `/central/definicoes/${LOTE}`,
      sub: SUB_APROVA,
    });
    assert.equal(detalhe.statusCode, 404);
    const negado = await chamar(montado, {
      metodo: 'GET',
      url: '/central/definicoes',
      sub: SUB_CONCEDE,
    });
    assert.equal(negado.statusCode, 403);
    const filtroRuim = await chamar(montado, {
      metodo: 'GET',
      url: '/central/definicoes?situacao=recusado',
      sub: SUB_SOLICITA,
    });
    assert.equal(filtroRuim.statusCode, 400);
  });
});

describe('GET /central/regioes (0024): solicitar OU aprovar reajuste, sem OTP recente', () => {
  test('200 com {itens: [{codigo, nome, ufs}]} para quem pede ou aprova, mesmo com OTP antigo', async () => {
    const montado = montar();
    for (const [sub, ator] of [
      [SUB_SOLICITA, ATOR_SOLICITA],
      [SUB_APROVA, ATOR_APROVA],
    ] as const) {
      const resposta = await chamar(montado, {
        metodo: 'GET',
        url: '/central/regioes',
        sub,
        idadeOtp: 86_400,
      });
      assert.equal(resposta.statusCode, 200);
      assert.equal(resposta.headers['cache-control'], 'no-store');
      assert.deepEqual(resposta.json(), { itens: REGIOES });
      assert.equal(montado.banco.atoresLeitura.at(-1), ator, 'o ator vem do token');
    }
  });

  test('403 uniforme para quem não pede nem aprova reajuste, sem consultar o banco', async () => {
    const montado = montar();
    for (const sub of [SUB_CONCEDE, SUB_PARAMETROS]) {
      const resposta = await chamar(montado, { metodo: 'GET', url: '/central/regioes', sub });
      assert.equal(resposta.statusCode, 403);
      assert.deepEqual(corpoErro(resposta), {
        codigo: 'acesso_negado',
        mensagem: 'Acesso negado.',
      });
    }
    assert.deepEqual(montado.banco.leituras, []);
  });

  test('falha do banco: SC016 → 403; outra falha → 500, sem detalhe', async () => {
    const montado = montar();
    montado.banco.falhaLeitura = new ErroFuncaoBanco('ler_regioes', 'SC016');
    const negado = await chamar(montado, {
      metodo: 'GET',
      url: '/central/regioes',
      sub: SUB_SOLICITA,
    });
    assert.equal(negado.statusCode, 403);
    assert.equal(corpoErro(negado).codigo, 'acesso_negado');
    montado.banco.falhaLeitura = new ErroFuncaoBanco('ler_regioes', '42883');
    const falha = await chamar(montado, {
      metodo: 'GET',
      url: '/central/regioes',
      sub: SUB_SOLICITA,
    });
    assert.equal(falha.statusCode, 500);
  });

  test('consome o limite de LEITURA, não o de escrita', async () => {
    const montado = montar((agora) =>
      criarLimites(() => agora, {
        leituraPorMinuto: 2,
        escritaPorMinuto: 100,
        falhasPorMinuto: 100,
      }),
    );
    const status: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      status.push(
        (await chamar(montado, { metodo: 'GET', url: '/central/regioes', sub: SUB_SOLICITA }))
          .statusCode,
      );
    }
    assert.deepEqual(status, [200, 200, 429]);
  });
});
