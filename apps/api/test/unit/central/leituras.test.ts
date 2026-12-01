// Leituras da Central (etapa 4): esquemas, permissões das rotas, paginação, 404 e erros do banco.
// Banco falso em memória; tokens assinados com chaves locais; ids 00000000-…, nada real.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import type { FastifyInstance } from 'fastify';

import { ErroFuncaoBanco } from '../../../src/central/erros.ts';
import type { OperadorDetalhe, ReajusteDetalhe } from '../../../src/central/leituras.ts';
import {
  esquemaFiltroReajustes,
  esquemaId,
  esquemaPaginacao,
} from '../../../src/central/rotas/esquemas.ts';
import {
  BancoCentralFalso,
  CATALOGO_FALSO,
  type Chaves,
  CLIENT_WEB,
  corpoErro,
  gerarChaves,
  montarAppCentral,
  tokenCentral,
  uuidTeste,
} from '../../apoio-central.ts';

// Operadores que fazem as requisições (sub → ator).
const SUB_ADMIN = uuidTeste(0xe1); // conceder_permissao
const SUB_SOLICITA = uuidTeste(0xe2); // solicitar_reajuste_taxa
const SUB_APROVA = uuidTeste(0xe3); // aprovar_reajuste_taxa
const SUB_NADA = uuidTeste(0xe4); // operador sem permissão
const SUB_DESCONHECIDO = uuidTeste(0xe9); // não é operador
const ATOR = (n: number) => uuidTeste(0xf00 + n);

let chaves: Chaves;
const apps: FastifyInstance[] = [];
before(async () => {
  chaves = await gerarChaves();
});
after(async () => {
  await Promise.all(apps.map((app) => app.close()));
});

/** 25 operadores cadastrados, criados um por minuto. */
function operadoresFicticios(): OperadorDetalhe[] {
  return Array.from({ length: 25 }, (_, i) => ({
    id: uuidTeste(0x100 + i),
    ativo: i % 5 !== 4,
    criadoEm: new Date(Date.UTC(2026, 10, 1, 12, i)).toISOString(),
    ultimoAcessoEm: null,
    email: `operador-${String(i)}@exemplo.invalid`,
    status: i === 7 ? ('suspenso' as const) : ('ativo' as const),
    permissoes: [
      {
        codigo: 'solicitar_reajuste_taxa',
        sensivel: false,
        vigente: true,
        efetiva: true,
        concedidaEm: new Date(Date.UTC(2026, 10, 1, 13, i)).toISOString(),
        concedidaPor: uuidTeste(0x100),
        revogadaEm: null,
        revogadaPor: null,
      },
    ],
  }));
}

function reajusteFicticio(
  n: number,
  situacao: ReajusteDetalhe['situacao'],
  dia: number,
): ReajusteDetalhe {
  return {
    id: uuidTeste(0x200 + n),
    situacao,
    percentualBp: 1000,
    escopo: {
      tiposParceiro: ['chaveiro'],
      servicos: ['pneu'],
      ufs: null,
      regioes: null,
      incluiNacional: true,
      componentes: ['base'],
      incluiPontosBase: false,
    },
    solicitadoPor: uuidTeste(0x101),
    solicitadoEm: new Date(Date.UTC(2026, 10, dia, 12)).toISOString(),
    decididoPor: situacao === 'solicitado' ? null : uuidTeste(0x102),
    decididoEm:
      situacao === 'solicitado' ? null : new Date(Date.UTC(2026, 10, dia, 13)).toISOString(),
    inicioEfetivo:
      situacao === 'aprovado' ? new Date(Date.UTC(2026, 10, dia, 13)).toISOString() : null,
    regrasAfetadas: situacao === 'aprovado' ? 1 : null,
    motivo: '[TESTE] reajuste fictício',
    motivoExcecao: null,
    indiceReferencia: 'índice fictício',
    limiteBpNaCriacao: 2000,
    motivoDecisao: situacao === 'solicitado' ? null : '[TESTE] decisão',
    regras:
      situacao === 'aprovado'
        ? [
            {
              regraId: uuidTeste(0x300 + n),
              regraOrigemId: uuidTeste(0x400 + n),
              tipoParceiro: 'chaveiro',
              servico: 'pneu',
              uf: null,
              componente: 'base',
              unidade: 'centavos',
              valorBase: 10000,
              valorNovo: 11000,
              inicioVigencia: new Date(Date.UTC(2026, 10, dia, 13)).toISOString(),
            },
          ]
        : [],
  };
}

function novoBanco() {
  const banco = new BancoCentralFalso(
    new Map([
      [
        SUB_ADMIN,
        { ator: ATOR(1), permissoes: [{ codigo: 'conceder_permissao', sensivel: true }] },
      ],
      [
        SUB_SOLICITA,
        { ator: ATOR(2), permissoes: [{ codigo: 'solicitar_reajuste_taxa', sensivel: false }] },
      ],
      [
        SUB_APROVA,
        { ator: ATOR(3), permissoes: [{ codigo: 'aprovar_reajuste_taxa', sensivel: true }] },
      ],
      [SUB_NADA, { ator: ATOR(4), permissoes: [] }],
    ]),
  );
  banco.operadoresCadastrados = operadoresFicticios();
  banco.reajustesCadastrados = [
    reajusteFicticio(1, 'aprovado', 3),
    reajusteFicticio(2, 'cancelado', 5),
    reajusteFicticio(3, 'solicitado', 7),
  ];
  return banco;
}

function montar(banco = novoBanco()) {
  const montado = montarAppCentral({ chaves, banco });
  apps.push(montado.app);
  return { ...montado, banco };
}

async function get(app: FastifyInstance, url: string, sub: string, claims = {}) {
  const token = await tokenCentral(chaves, sub, claims);
  return app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${token}` } });
}

describe('esquemas de entrada', () => {
  test('paginação: padrão 1 e 20; limites 1..10000 e 1..100', () => {
    assert.deepEqual(esquemaPaginacao.parse({}), { pagina: 1, limite: 20 });
    assert.deepEqual(esquemaPaginacao.parse({ pagina: '10000', limite: '100' }), {
      pagina: 10000,
      limite: 100,
    });
    assert.deepEqual(esquemaPaginacao.parse({ pagina: '1', limite: '1' }), {
      pagina: 1,
      limite: 1,
    });
  });

  const invalidos: [string, unknown][] = [
    ['página 0', { pagina: '0' }],
    ['página 10001', { pagina: '10001' }],
    ['limite 0', { limite: '0' }],
    ['limite 101', { limite: '101' }],
    ['decimal', { pagina: '1.5' }],
    ['negativo', { pagina: '-1' }],
    ['com espaço', { pagina: ' 5' }],
    ['notação científica', { limite: '1e2' }],
    ['vazio', { pagina: '' }],
    ['lista (?pagina=1&pagina=2)', { pagina: ['1', '2'] }],
    ['muitos dígitos', { pagina: '0000001' }],
    ['parâmetro desconhecido', { ordem: 'id' }],
  ];
  for (const [nome, entrada] of invalidos) {
    test(`paginação recusa: ${nome}`, () => {
      assert.equal(esquemaPaginacao.safeParse(entrada).success, false);
    });
  }

  test('id: UUID canônico, normalizado em minúsculas', () => {
    assert.deepEqual(esquemaId.parse({ id: '00000000-0000-4000-8000-00000000ABCD' }), {
      id: '00000000-0000-4000-8000-00000000abcd',
    });
    for (const id of [
      '1',
      'abc',
      '00000000-0000-4000-8000-0000000000',
      '{00000000-0000-4000-8000-000000000001}',
      "x' OR '1'='1",
    ]) {
      assert.equal(esquemaId.safeParse({ id }).success, false, id);
    }
  });

  test('filtro de reajustes: situação do catálogo e período [de, ate) com fuso', () => {
    assert.deepEqual(
      esquemaFiltroReajustes.parse({
        situacao: 'aprovado',
        de: '2026-11-01T00:00:00Z',
        ate: '2026-12-01T00:00:00-03:00',
      }),
      {
        pagina: 1,
        limite: 20,
        situacao: 'aprovado',
        de: '2026-11-01T00:00:00Z',
        ate: '2026-12-01T00:00:00-03:00',
      },
    );
    for (const entrada of [
      { situacao: 'recusado' },
      { situacao: 'APROVADO' },
      { de: '2026-11-01' },
      { de: '2026-11-01T00:00:00' },
      { de: '2026-11-02T00:00:00Z', ate: '2026-11-01T00:00:00Z' },
      { de: '2026-11-01T00:00:00Z', ate: '2026-11-01T00:00:00Z' },
    ]) {
      assert.equal(
        esquemaFiltroReajustes.safeParse(entrada).success,
        false,
        JSON.stringify(entrada),
      );
    }
  });
});

describe('GET /central/permissoes e /central/permissoes/catalogo (só sessão)', () => {
  test('as permissões efetivas do próprio ator', async () => {
    const { app } = montar();
    const resposta = await get(app, '/central/permissoes', SUB_SOLICITA);
    assert.equal(resposta.statusCode, 200);
    assert.equal(resposta.headers['cache-control'], 'no-store');
    assert.deepEqual(resposta.json(), {
      itens: [{ codigo: 'solicitar_reajuste_taxa', sensivel: false }],
    });
  });

  test('operador sem permissão: lista vazia, não 403', async () => {
    const { app } = montar();
    const resposta = await get(app, '/central/permissoes', SUB_NADA);
    assert.equal(resposta.statusCode, 200);
    assert.deepEqual(resposta.json(), { itens: [] });
  });

  test('catálogo completo, em ordem de código', async () => {
    const { app } = montar();
    const resposta = await get(app, '/central/permissoes/catalogo', SUB_NADA);
    assert.equal(resposta.statusCode, 200);
    assert.deepEqual(resposta.json(), { itens: CATALOGO_FALSO });
  });
});

describe('GET /central/usuarios (conceder_permissao)', () => {
  test('primeira página com o padrão de 20 e o total', async () => {
    const { app } = montar();
    const resposta = await get(app, '/central/usuarios', SUB_ADMIN);
    assert.equal(resposta.statusCode, 200);
    assert.equal(resposta.headers['cache-control'], 'no-store');
    const corpo = resposta.json<{
      pagina: number;
      limite: number;
      total: number;
      itens: { id: string }[];
    }>();
    assert.equal(corpo.pagina, 1);
    assert.equal(corpo.limite, 20);
    assert.equal(corpo.total, 25);
    assert.equal(corpo.itens.length, 20);
    const primeiro = corpo.itens.at(0);
    assert.ok(primeiro !== undefined);
    assert.equal(primeiro.id, uuidTeste(0x100));
    // 0022: e-mail e status do usuário, só nesta rota (conceder_permissao).
    assert.deepEqual(Object.keys(primeiro).sort(), [
      'ativo',
      'criadoEm',
      'email',
      'id',
      'status',
      'ultimoAcessoEm',
    ]);
  });

  test('última página parcial, limite 1 e limite 100', async () => {
    const { app } = montar();
    const ultima = (await get(app, '/central/usuarios?pagina=2', SUB_ADMIN)).json<{
      itens: unknown[];
      total: number;
    }>();
    assert.equal(ultima.itens.length, 5);
    assert.equal(ultima.total, 25);
    const um = (await get(app, '/central/usuarios?limite=1&pagina=25', SUB_ADMIN)).json<{
      itens: { id: string }[];
    }>();
    assert.deepEqual(
      um.itens.map((i) => i.id),
      [uuidTeste(0x100 + 24)],
    );
    const cem = (await get(app, '/central/usuarios?limite=100', SUB_ADMIN)).json<{
      itens: unknown[];
    }>();
    assert.equal(cem.itens.length, 25);
  });

  test('página além do fim (até 10000): itens vazios e o total verdadeiro', async () => {
    const { app } = montar();
    for (const pagina of [3, 10000]) {
      const resposta = await get(app, `/central/usuarios?pagina=${String(pagina)}`, SUB_ADMIN);
      assert.equal(resposta.statusCode, 200);
      assert.deepEqual(resposta.json(), { pagina, limite: 20, total: 25, itens: [] });
    }
  });

  for (const query of [
    'pagina=0',
    'pagina=10001',
    'limite=0',
    'limite=101',
    'pagina=x',
    'ordem=id',
  ]) {
    test(`?${query}: 400 requisicao_invalida, sem consultar a lista`, async () => {
      const { app, banco } = montar();
      const resposta = await get(app, `/central/usuarios?${query}`, SUB_ADMIN);
      assert.equal(resposta.statusCode, 400);
      assert.equal(resposta.headers['cache-control'], 'no-store');
      assert.deepEqual(corpoErro(resposta), {
        codigo: 'requisicao_invalida',
        mensagem: 'Requisição inválida.',
      });
      assert.ok(!banco.leituras.includes('listarOperadores'));
    });
  }

  for (const sub of [SUB_SOLICITA, SUB_APROVA, SUB_NADA]) {
    test(`ator sem conceder_permissao (${sub.slice(-2)}): 403 e nada é lido`, async () => {
      const { app, banco } = montar();
      const resposta = await get(app, '/central/usuarios', sub);
      assert.equal(resposta.statusCode, 403);
      assert.deepEqual(corpoErro(resposta), {
        codigo: 'acesso_negado',
        mensagem: 'Acesso negado.',
      });
      assert.deepEqual(banco.leituras, []);
    });
  }
});

describe('GET /central/usuarios/sem-operador (conceder_permissao, 0022)', () => {
  const usuarios = [
    {
      id: uuidTeste(0x501),
      email: 'sem-op-1@exemplo.invalid',
      status: 'ativo' as const,
      criadoEm: '2026-11-01T12:00:00.000Z',
    },
    {
      id: uuidTeste(0x502),
      email: 'sem-op-2@exemplo.invalid',
      status: 'suspenso' as const,
      criadoEm: '2026-11-02T12:00:00.000Z',
    },
  ];

  test('página com e-mail e status; o ator vai para a leitura; o e-mail fica fora do log', async () => {
    const banco = novoBanco();
    banco.usuariosSemOperador = usuarios;
    const { app, log } = montar(banco);
    const resposta = await get(app, '/central/usuarios/sem-operador', SUB_ADMIN);
    assert.equal(resposta.statusCode, 200);
    assert.equal(resposta.headers['cache-control'], 'no-store');
    assert.deepEqual(resposta.json(), { pagina: 1, limite: 20, total: 2, itens: usuarios });
    assert.deepEqual(banco.atoresLeitura, [ATOR(1)]);
    assert.ok(!log.texto.includes('exemplo.invalid') && !log.texto.includes('@'));
  });

  test('sem conceder_permissao: 403 e nada é lido; paginação fora da faixa: 400', async () => {
    for (const sub of [SUB_SOLICITA, SUB_APROVA, SUB_NADA]) {
      const banco = novoBanco();
      banco.usuariosSemOperador = usuarios;
      const { app } = montar(banco);
      const resposta = await get(app, '/central/usuarios/sem-operador', sub);
      assert.equal(resposta.statusCode, 403);
      assert.ok(!resposta.body.includes('exemplo.invalid'));
      assert.deepEqual(banco.leituras, []);
    }
    const { app } = montar();
    assert.equal(
      (await get(app, '/central/usuarios/sem-operador?limite=101', SUB_ADMIN)).statusCode,
      400,
    );
  });

  test('SC016 do banco (a função recusa mesmo com a pré-conferência): o mesmo 403', async () => {
    const banco = novoBanco();
    banco.falhaLeitura = new ErroFuncaoBanco('ler_usuarios_centrais_sem_operador', 'SC016');
    const { app } = montar(banco);
    const resposta = await get(app, '/central/usuarios/sem-operador', SUB_ADMIN);
    assert.equal(resposta.statusCode, 403);
    assert.deepEqual(corpoErro(resposta), { codigo: 'acesso_negado', mensagem: 'Acesso negado.' });
  });
});

describe('GET /central/usuarios/:id', () => {
  test('detalhe com o histórico de concessões, sem motivos', async () => {
    const { app } = montar();
    const resposta = await get(app, `/central/usuarios/${uuidTeste(0x103)}`, SUB_ADMIN);
    assert.equal(resposta.statusCode, 200);
    const corpo = resposta.json<OperadorDetalhe>();
    assert.equal(corpo.id, uuidTeste(0x103));
    assert.equal(corpo.permissoes.length, 1);
    assert.ok(!/motivo/i.test(resposta.body));
  });

  test('id em maiúsculas é normalizado', async () => {
    const { app } = montar();
    const resposta = await get(
      app,
      `/central/usuarios/${uuidTeste(0x103).toUpperCase()}`,
      SUB_ADMIN,
    );
    assert.equal(resposta.statusCode, 200);
  });

  test('id inexistente: 404 nao_encontrado com no-store', async () => {
    const { app } = montar();
    const resposta = await get(app, `/central/usuarios/${uuidTeste(0xfff)}`, SUB_ADMIN);
    assert.equal(resposta.statusCode, 404);
    assert.equal(resposta.headers['cache-control'], 'no-store');
    assert.deepEqual(corpoErro(resposta), {
      codigo: 'nao_encontrado',
      mensagem: 'Recurso não encontrado.',
    });
  });

  test('id fora do formato: 400; sem a permissão, o 403 vem antes (não revela nada)', async () => {
    const { app } = montar();
    assert.equal((await get(app, '/central/usuarios/abc', SUB_ADMIN)).statusCode, 400);
    for (const id of ['abc', uuidTeste(0x103), uuidTeste(0xfff)]) {
      assert.equal((await get(app, `/central/usuarios/${id}`, SUB_SOLICITA)).statusCode, 403, id);
    }
  });
});

describe('GET /central/reajustes (solicitar_reajuste_taxa ou aprovar_reajuste_taxa)', () => {
  for (const sub of [SUB_SOLICITA, SUB_APROVA]) {
    test(`liberado com uma das duas permissões (${sub.slice(-2)}), do mais recente ao mais antigo`, async () => {
      const { app } = montar();
      const resposta = await get(app, '/central/reajustes', sub);
      assert.equal(resposta.statusCode, 200);
      const corpo = resposta.json<{ total: number; itens: { id: string; situacao: string }[] }>();
      assert.equal(corpo.total, 3);
      assert.deepEqual(
        corpo.itens.map((r) => r.situacao),
        ['solicitado', 'cancelado', 'aprovado'],
      );
      assert.ok(
        !/"motivo|"regras"/.test(resposta.body),
        'a lista não traz motivos nem as regras reajustadas',
      );
    });
  }

  for (const sub of [SUB_ADMIN, SUB_NADA]) {
    test(`sem nenhuma das duas (${sub.slice(-2)}): 403 e nada é lido`, async () => {
      const { app, banco } = montar();
      const resposta = await get(app, '/central/reajustes', sub);
      assert.equal(resposta.statusCode, 403);
      assert.deepEqual(banco.leituras, []);
    });
  }

  test('filtros por situação e período [de, ate)', async () => {
    const { app } = montar();
    const aprovados = (await get(app, '/central/reajustes?situacao=aprovado', SUB_SOLICITA)).json<{
      itens: { situacao: string }[];
      total: number;
    }>();
    assert.equal(aprovados.total, 1);
    assert.equal(aprovados.itens[0]?.situacao, 'aprovado');
    // De 03/11 12h (incluso) a 07/11 12h (excluso): o aprovado e o cancelado.
    const periodo = (
      await get(
        app,
        '/central/reajustes?de=2026-11-03T12:00:00Z&ate=2026-11-07T12:00:00Z',
        SUB_SOLICITA,
      )
    ).json<{ itens: { situacao: string }[] }>();
    assert.deepEqual(
      periodo.itens.map((r) => r.situacao),
      ['cancelado', 'aprovado'],
    );
  });

  for (const query of [
    'situacao=recusado',
    'de=ontem',
    'de=2026-11-07T00:00:00Z&ate=2026-11-01T00:00:00Z',
    'limite=101',
    'pagina=10001',
  ]) {
    test(`?${query}: 400`, async () => {
      const { app } = montar();
      assert.equal((await get(app, `/central/reajustes?${query}`, SUB_APROVA)).statusCode, 400);
    });
  }

  test('página além do fim: itens vazios e o total verdadeiro', async () => {
    const { app } = montar();
    const resposta = await get(app, '/central/reajustes?pagina=2&limite=3', SUB_APROVA);
    assert.deepEqual(resposta.json(), { pagina: 2, limite: 3, total: 3, itens: [] });
  });
});

describe('GET /central/reajustes/:id', () => {
  test('detalhe com motivos e regras reajustadas', async () => {
    const { app } = montar();
    const resposta = await get(app, `/central/reajustes/${uuidTeste(0x201)}`, SUB_APROVA);
    assert.equal(resposta.statusCode, 200);
    const corpo = resposta.json<ReajusteDetalhe>();
    assert.equal(corpo.motivo, '[TESTE] reajuste fictício');
    assert.equal(corpo.motivoDecisao, '[TESTE] decisão');
    assert.deepEqual(
      corpo.regras.map((r) => [r.valorBase, r.valorNovo]),
      [[10000, 11000]],
    );
  });

  test('inexistente: 404; fora do formato: 400; sem permissão: 403 antes de tudo', async () => {
    const { app } = montar();
    assert.equal(
      (await get(app, `/central/reajustes/${uuidTeste(0xfff)}`, SUB_SOLICITA)).statusCode,
      404,
    );
    assert.equal((await get(app, '/central/reajustes/1', SUB_SOLICITA)).statusCode, 400);
    assert.equal((await get(app, '/central/reajustes/1', SUB_ADMIN)).statusCode, 403);
  });
});

describe('sessão, 403 uniforme e erros do banco nas leituras', () => {
  const rotas = [
    '/central/permissoes',
    '/central/permissoes/catalogo',
    '/central/usuarios',
    `/central/usuarios/${uuidTeste(0x103)}`,
    '/central/reajustes',
    `/central/reajustes/${uuidTeste(0x201)}`,
  ];

  for (const url of rotas) {
    test(`${url}: sem token, acr errado e azp do app recebem 401`, async () => {
      const { app, banco } = montar();
      const semToken = await app.inject({ method: 'GET', url });
      assert.equal(semToken.statusCode, 401);
      assert.equal(semToken.headers['cache-control'], 'no-store');
      const acrErrado = await get(app, url, SUB_ADMIN, { acr: '1' });
      assert.equal(acrErrado.statusCode, 401);
      assert.equal(corpoErro(acrErrado).codigo, 'segundo_fator_exigido');
      const azpErrado = await get(app, url, SUB_ADMIN, { azp: CLIENT_WEB });
      assert.equal(azpErrado.statusCode, 401);
      assert.equal(corpoErro(azpErrado).codigo, 'token_invalido');
      assert.deepEqual(banco.leituras, []);
    });
  }

  test('leitura não exige OTP recente: auth_time de 1 dia atrás é aceito', async () => {
    const { app } = montar();
    const authTime = Math.floor(Date.now() / 1000) - 86_400;
    const resposta = await get(app, '/central/reajustes', SUB_APROVA, { auth_time: authTime });
    assert.equal(resposta.statusCode, 200);
  });

  test('não-operador e operador sem a permissão: o mesmo 403, sem vazar nada', async () => {
    const { app } = montar();
    const naoOperador = await get(app, '/central/usuarios', SUB_DESCONHECIDO);
    const semPermissao = await get(app, '/central/usuarios', SUB_SOLICITA);
    assert.equal(naoOperador.statusCode, 403);
    assert.equal(semPermissao.statusCode, 403);
    assert.equal(semPermissao.body, naoOperador.body);
    const semVariaveis = (h: Record<string, unknown>) =>
      Object.fromEntries(Object.entries(h).filter(([k]) => k !== 'x-request-id' && k !== 'date'));
    assert.deepEqual(semVariaveis(semPermissao.headers), semVariaveis(naoOperador.headers));
  });

  test('falha do banco na leitura: resposta fixa; o log tem só função e SQLSTATE', async () => {
    const banco = novoBanco();
    banco.falhaLeitura = new ErroFuncaoBanco('vw_reajuste_taxa', '57014');
    const { app, log } = montar(banco);
    const id = uuidTeste(0x201);
    const resposta = await get(app, `/central/reajustes/${id}`, SUB_APROVA);
    assert.equal(resposta.statusCode, 503);
    assert.equal(resposta.headers['cache-control'], 'no-store');
    assert.deepEqual(corpoErro(resposta), {
      codigo: 'servico_indisponivel',
      mensagem: 'Serviço indisponível no momento.',
    });
    assert.match(log.texto, /vw_reajuste_taxa/);
    assert.ok(!log.texto.includes(id), 'o id pedido não vai para o log');
    assert.ok(!log.texto.includes(SUB_APROVA) && !log.texto.includes(ATOR(3)));
  });

  test('caminho inexistente sob /central: 404 com no-store', async () => {
    const { app } = montar();
    const resposta = await app.inject({ method: 'GET', url: '/central/nao-existe' });
    assert.equal(resposta.statusCode, 404);
    assert.equal(resposta.headers['cache-control'], 'no-store');
    assert.deepEqual(corpoErro(resposta), {
      codigo: 'nao_encontrado',
      mensagem: 'Recurso não encontrado.',
    });
  });
});
