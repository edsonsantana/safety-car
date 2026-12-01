// Parâmetros pela Central (etapa 6c): valor como texto decimal ou inteiro seguro (nunca float),
// permissões por rota, OTP recente nas escritas, pré-checagens (404, 409, 422), recusas do banco
// (SC017, SC024, SC026, SC027) e textos livres fora do log. Banco falso; valores fictícios.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import type { FastifyInstance } from 'fastify';

import { ErroFuncaoBanco } from '../../../src/central/erros.ts';
import type { Recusa } from '../../../src/central/escritas.ts';
import type { ParametroVigente } from '../../../src/central/parametros.ts';
import {
  esquemaAlteracaoDireta,
  esquemaChave,
  esquemaPedidoParametro,
} from '../../../src/central/rotas/esquemas.ts';
import {
  BancoCentralFalso,
  type Chaves,
  corpoErro,
  gerarChaves,
  ID_ALTERACAO_FALSA,
  ID_VALOR_FALSO,
  montarAppCentral,
  tokenCentral,
  uuidTeste,
} from '../../apoio-central.ts';

/** Nome da recusa ou do SQLSTATE, para o título do teste. */
const nomeDe = (resposta: Recusa | Error) =>
  typeof resposta === 'string'
    ? resposta
    : resposta instanceof ErroFuncaoBanco
      ? resposta.sqlstate
      : resposta.name;

const SUB_PARAMETROS = uuidTeste(0xe01);
const SUB_SOLICITA = uuidTeste(0xe02);
const SUB_APROVA = uuidTeste(0xe03);
const SUB_CONCEDE = uuidTeste(0xe04);
const ATOR_PARAMETROS = uuidTeste(0xe11);
const PEDIDO = uuidTeste(0xe21);
const MOTIVO = 'MOTIVO-DO-PARAMETRO-FORA-DO-LOG';
const REFERENCIA = 'REFERENCIA-FORA-DO-LOG';

const LIMITE: ParametroVigente = {
  chave: 'limite_variacao_reajuste',
  descricao: 'Variação máxima (fictícia)',
  tipo: 'percentual',
  minimo: '1',
  maximo: '50',
  sensivel: true,
  caminho: 'pedido',
  valor: '20',
  vigenteDesde: '2026-11-23T12:00:00.000Z',
  pedidoEmAberto: true,
};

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
        SUB_PARAMETROS,
        {
          ator: ATOR_PARAMETROS,
          permissoes: [{ codigo: 'administrar_parametros', sensivel: true }],
        },
      ],
      [
        SUB_SOLICITA,
        {
          ator: uuidTeste(0xe12),
          permissoes: [{ codigo: 'solicitar_reajuste_taxa', sensivel: false }],
        },
      ],
      [
        SUB_APROVA,
        {
          ator: uuidTeste(0xe13),
          permissoes: [{ codigo: 'aprovar_reajuste_taxa', sensivel: true }],
        },
      ],
      [
        SUB_CONCEDE,
        { ator: uuidTeste(0xe14), permissoes: [{ codigo: 'conceder_permissao', sensivel: true }] },
      ],
    ]),
  );
  banco.parametros = [LIMITE];
  const montado = montarAppCentral({ chaves, banco, agora: () => agora });
  apps.push(montado.app);
  return { ...montado, banco, agora };
}

type Montado = ReturnType<typeof montar>;

async function chamar(
  { app, agora }: Montado,
  opcoes: {
    metodo?: 'POST' | 'GET' | 'PUT';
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
  if (metodo !== 'GET') headers['content-type'] = opcoes.tipo ?? 'application/json';
  return app.inject({
    method: metodo,
    url: opcoes.url,
    headers,
    ...(metodo === 'GET' ? {} : { payload: opcoes.bruto ?? JSON.stringify(opcoes.corpo ?? {}) }),
  });
}

describe('valor do parâmetro: texto decimal ou inteiro seguro, nunca float', () => {
  const valorDe = (valor: unknown) => {
    const r = esquemaAlteracaoDireta.safeParse({ valor, motivo: MOTIVO });
    return r.success ? r.data.valor : undefined;
  };

  test('texto decimal passa como está; inteiro JSON vira texto', () => {
    for (const texto of ['20', '20.5', '12.25', '-1', '0', '123456789', '1.123456', '20.50']) {
      assert.equal(valorDe(texto), texto, texto);
    }
    assert.equal(valorDe(45), '45');
    assert.equal(valorDe(0), '0');
    assert.equal(valorDe(Number.MAX_SAFE_INTEGER), String(Number.MAX_SAFE_INTEGER));
  });

  test('o número 1e2 do JSON chega como 100 (JSON.parse) e é aceito como o inteiro 100', () => {
    const corpo = JSON.parse(`{"valor":1e2,"motivo":"${MOTIVO}"}`) as unknown;
    const r = esquemaAlteracaoDireta.safeParse(corpo);
    assert.ok(r.success);
    assert.equal(r.data.valor, '100');
  });

  const recusados: [string, unknown][] = [
    ['número JSON com fração', 20.5],
    ['número JSON acima do inteiro seguro', 2 ** 53],
    ['texto "1e2"', '1e2'],
    ['texto com 7 casas', '1.1234567'],
    ['texto com 10 dígitos', '1234567890'],
    ['texto com espaço', ' 20'],
    ['texto com vírgula', '20,5'],
    ['texto com sinal +', '+20'],
    ['texto vazio', ''],
    ['texto só com ponto', '20.'],
    ['nulo', null],
    ['booleano', true],
  ];
  for (const [nome, valor] of recusados) {
    test(`recusa: ${nome}`, () => {
      assert.equal(valorDe(valor), undefined);
    });
  }

  test('chave no formato do catálogo; referência curta e sem quebra de linha', () => {
    assert.ok(esquemaChave.safeParse({ chave: 'alerta_documento_dias' }).success);
    for (const chave of ['Alerta', '1chave', 'alerta-dias', '', 'x'.repeat(64)]) {
      assert.equal(esquemaChave.safeParse({ chave }).success, false, chave);
    }
    const pedido = (referenciaAlinhamento: string) =>
      esquemaPedidoParametro.safeParse({
        chave: 'limite_variacao_reajuste',
        valor: '25',
        motivo: MOTIVO,
        referenciaAlinhamento,
      }).success;
    assert.ok(pedido('Seção 15 do alinhamento'));
    assert.equal(pedido('linha 1\nlinha 2'), false);
    assert.equal(pedido('x'.repeat(201)), false);
  });
});

describe('GET /central/parametros: parâmetros, solicitar OU aprovar reajuste', () => {
  test('pedidoEmAberto booleano, sem o id do pedido; valores como texto', async () => {
    const montado = montar();
    for (const sub of [SUB_PARAMETROS, SUB_SOLICITA, SUB_APROVA]) {
      const resposta = await chamar(montado, {
        metodo: 'GET',
        url: '/central/parametros',
        sub,
        idadeOtp: 86_400,
      });
      assert.equal(resposta.statusCode, 200);
      assert.deepEqual(resposta.json(), { itens: [LIMITE] });
    }
    const negado = await chamar(montado, {
      metodo: 'GET',
      url: '/central/parametros',
      sub: SUB_CONCEDE,
    });
    assert.equal(negado.statusCode, 403);
  });

  test('histórico, pedidos e detalhe: só administrar_parametros', async () => {
    const montado = montar();
    montado.banco.historicos.set('limite_variacao_reajuste', []);
    for (const url of [
      '/central/parametros/limite_variacao_reajuste/historico',
      '/central/parametro-alteracoes',
      `/central/parametro-alteracoes/${PEDIDO}`,
    ]) {
      for (const sub of [SUB_SOLICITA, SUB_APROVA]) {
        const negado = await chamar(montado, { metodo: 'GET', url, sub });
        assert.equal(negado.statusCode, 403, url);
      }
    }
    const historico = await chamar(montado, {
      metodo: 'GET',
      url: '/central/parametros/limite_variacao_reajuste/historico',
      sub: SUB_PARAMETROS,
    });
    assert.deepEqual(historico.json(), { pagina: 1, limite: 20, total: 0, itens: [] });
    const desconhecida = await chamar(montado, {
      metodo: 'GET',
      url: '/central/parametros/nao_existe/historico',
      sub: SUB_PARAMETROS,
    });
    assert.equal(desconhecida.statusCode, 404);
    const formato = await chamar(montado, {
      metodo: 'GET',
      url: '/central/parametros/Nao-Existe/historico',
      sub: SUB_PARAMETROS,
    });
    assert.equal(formato.statusCode, 400);
    const pedido = await chamar(montado, {
      metodo: 'GET',
      url: `/central/parametro-alteracoes/${PEDIDO}`,
      sub: SUB_PARAMETROS,
    });
    assert.equal(pedido.statusCode, 404);
  });
});

describe('PUT /central/parametros/:chave (★ administrar_parametros, parâmetro comum)', () => {
  const url = '/central/parametros/alerta_documento_dias';

  test('200 com o valor gravado; valor vai como texto e o ator, do token', async () => {
    const montado = montar();
    const resposta = await chamar(montado, {
      metodo: 'PUT',
      url,
      sub: SUB_PARAMETROS,
      corpo: { valor: 45, motivo: `  ${MOTIVO}  `, referenciaAlinhamento: REFERENCIA },
    });
    assert.equal(resposta.statusCode, 200);
    assert.deepEqual(resposta.json(), {
      chave: 'alerta_documento_dias',
      valor: '45',
      valorAnterior: '30',
      inicioVigencia: '2026-12-01T12:00:00.000Z',
      valorId: ID_VALOR_FALSO,
    });
    const escrita = montado.banco.escritas.at(-1);
    assert.ok(escrita !== undefined);
    assert.deepEqual(escrita.entrada, {
      ator: ATOR_PARAMETROS,
      chave: 'alerta_documento_dias',
      valor: '45',
      motivo: MOTIVO,
      referenciaAlinhamento: REFERENCIA,
    });
    for (const texto of [MOTIVO, REFERENCIA]) {
      assert.ok(!montado.log.texto.includes(texto), `${texto} no log`);
    }
  });

  test('sem administrar_parametros: 403; OTP vencido: 401; tipo errado: 415; valor float: 400', async () => {
    const montado = montar();
    for (const sub of [SUB_SOLICITA, SUB_APROVA, SUB_CONCEDE]) {
      const r = await chamar(montado, {
        metodo: 'PUT',
        url,
        sub,
        corpo: { valor: '45', motivo: MOTIVO },
      });
      assert.equal(r.statusCode, 403);
    }
    const vencido = await chamar(montado, {
      metodo: 'PUT',
      url,
      sub: SUB_PARAMETROS,
      corpo: { valor: '45', motivo: MOTIVO },
      idadeOtp: 601,
    });
    assert.equal(vencido.statusCode, 401);
    assert.equal(corpoErro(vencido).codigo, 'otp_recente_exigido');
    const tipo = await chamar(montado, {
      metodo: 'PUT',
      url,
      sub: SUB_PARAMETROS,
      corpo: { valor: '45', motivo: MOTIVO },
      tipo: 'text/plain',
    });
    assert.equal(tipo.statusCode, 415);
    const fracao = await chamar(montado, {
      metodo: 'PUT',
      url,
      sub: SUB_PARAMETROS,
      bruto: `{"valor":45.5,"motivo":"${MOTIVO}"}`,
    });
    assert.equal(fracao.statusCode, 400);
    assert.deepEqual(montado.banco.escritas, []);
  });

  const recusas: [Recusa | Error, number, string][] = [
    ['alvo_inexistente', 404, 'nao_encontrado'],
    ['caminho_incorreto', 409, 'caminho_incorreto'],
    ['nada_a_alterar', 422, 'nada_a_alterar'],
    [new ErroFuncaoBanco('alterar_parametro', 'SC026'), 422, 'valor_fora_da_faixa'],
    [new ErroFuncaoBanco('alterar_parametro', 'SC027'), 409, 'caminho_incorreto'],
  ];
  for (const [resposta, status, codigo] of recusas) {
    const nome = nomeDe(resposta);
    test(`${nome} → ${String(status)} ${codigo}`, async () => {
      const montado = montar();
      montado.banco.respostasEscrita.set('alterarParametro', resposta);
      const r = await chamar(montado, {
        metodo: 'PUT',
        url,
        sub: SUB_PARAMETROS,
        corpo: { valor: '45', motivo: MOTIVO },
      });
      assert.equal(r.statusCode, status);
      assert.equal(corpoErro(r).codigo, codigo);
      assert.ok(!montado.log.texto.includes(MOTIVO));
    });
  }
});

describe('pedidos de alteração (★ administrar_parametros, parâmetro sensível)', () => {
  const corpo = { motivo: MOTIVO };

  test('pedir: 201; aprovar: 200 com o valor gravado; rejeitar e cancelar: 204', async () => {
    const montado = montar();
    const pedido = await chamar(montado, {
      url: '/central/parametro-alteracoes',
      sub: SUB_PARAMETROS,
      corpo: { chave: 'limite_variacao_reajuste', valor: '25.5', motivo: MOTIVO },
    });
    assert.equal(pedido.statusCode, 201);
    assert.deepEqual(pedido.json(), {
      id: ID_ALTERACAO_FALSA,
      chave: 'limite_variacao_reajuste',
      valorNovo: '25.5',
      valorNaCriacao: '20',
      situacao: 'solicitado',
    });
    const aprovacao = await chamar(montado, {
      url: `/central/parametro-alteracoes/${PEDIDO}/aprovacao`,
      sub: SUB_PARAMETROS,
      corpo,
    });
    assert.equal(aprovacao.statusCode, 200);
    assert.equal(aprovacao.json<{ valor: string }>().valor, '25');
    for (const acao of ['rejeicao', 'cancelamento']) {
      const r = await chamar(montado, {
        url: `/central/parametro-alteracoes/${PEDIDO}/${acao}`,
        sub: SUB_PARAMETROS,
        corpo,
      });
      assert.equal(r.statusCode, 204, acao);
    }
    assert.ok(!montado.log.texto.includes(MOTIVO));
  });

  test('quem só pede ou aprova reajuste não pede, decide nem cancela pedido de parâmetro', async () => {
    const montado = montar();
    for (const sub of [SUB_SOLICITA, SUB_APROVA]) {
      const pedido = await chamar(montado, {
        url: '/central/parametro-alteracoes',
        sub,
        corpo: { chave: 'limite_variacao_reajuste', valor: '25', motivo: MOTIVO },
      });
      assert.equal(pedido.statusCode, 403);
      for (const acao of ['aprovacao', 'rejeicao', 'cancelamento']) {
        const r = await chamar(montado, {
          url: `/central/parametro-alteracoes/${PEDIDO}/${acao}`,
          sub,
          corpo,
        });
        assert.equal(r.statusCode, 403, acao);
      }
    }
    assert.deepEqual(montado.banco.escritas, []);
  });

  const recusas: [string, string, Recusa | Error, number, string][] = [
    ['', 'solicitarAlteracao', 'caminho_incorreto', 409, 'caminho_incorreto'],
    ['', 'solicitarAlteracao', 'nada_a_alterar', 422, 'nada_a_alterar'],
    ['', 'solicitarAlteracao', 'alvo_inexistente', 404, 'nao_encontrado'],
    [
      '',
      'solicitarAlteracao',
      new ErroFuncaoBanco('solicitar_alteracao_parametro', 'SC024'),
      409,
      'pedido_em_aberto',
    ],
    [
      '',
      'solicitarAlteracao',
      new ErroFuncaoBanco('solicitar_alteracao_parametro', 'SC026'),
      422,
      'valor_fora_da_faixa',
    ],
    ['aprovacao', 'aprovarAlteracao', 'alvo_inexistente', 404, 'nao_encontrado'],
    ['aprovacao', 'aprovarAlteracao', 'ja_decidido', 409, 'ja_decidido'],
    ['aprovacao', 'aprovarAlteracao', 'nada_a_alterar', 422, 'nada_a_alterar'],
    [
      'aprovacao',
      'aprovarAlteracao',
      new ErroFuncaoBanco('aprovar_alteracao_parametro', 'SC017'),
      403,
      'acao_sobre_si_mesmo',
    ],
    [
      'rejeicao',
      'rejeitarAlteracao',
      new ErroFuncaoBanco('rejeitar_alteracao_parametro', 'SC017'),
      403,
      'acao_sobre_si_mesmo',
    ],
    ['cancelamento', 'cancelarAlteracao', 'ja_decidido', 409, 'ja_decidido'],
  ];
  for (const [acao, metodo, resposta, status, codigo] of recusas) {
    const nome = nomeDe(resposta);
    test(`${acao === '' ? 'pedido' : acao}: ${nome} → ${String(status)} ${codigo}`, async () => {
      const montado = montar();
      montado.banco.respostasEscrita.set(metodo, resposta);
      const r =
        acao === ''
          ? await chamar(montado, {
              url: '/central/parametro-alteracoes',
              sub: SUB_PARAMETROS,
              corpo: { chave: 'limite_variacao_reajuste', valor: '25', motivo: MOTIVO },
            })
          : await chamar(montado, {
              url: `/central/parametro-alteracoes/${PEDIDO}/${acao}`,
              sub: SUB_PARAMETROS,
              corpo,
            });
      assert.equal(r.statusCode, status);
      assert.equal(corpoErro(r).codigo, codigo);
      assert.ok(!montado.log.texto.includes(MOTIVO));
    });
  }
});
