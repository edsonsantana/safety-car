// Rotas de escrita da Central (etapa 5): ordem das checagens, OTP recente, tipo e formato do
// corpo, tradução das recusas e dos SQLSTATE, e o motivo fora do log.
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
  ID_CONCESSAO_FALSA,
  ID_REVOGACAO_FALSA,
  montarAppCentral,
  tokenCentral,
  uuidTeste,
} from '../../apoio-central.ts';

const SUB_ADMIN = uuidTeste(0xa1);
const ATOR_ADMIN = uuidTeste(0xa2);
const SUB_SEM = uuidTeste(0xa3);
const ATOR_SEM = uuidTeste(0xa4);
const ALVO = uuidTeste(0xa5);
/** Texto que não pode aparecer no log em hipótese nenhuma. */
const MOTIVO = 'MOTIVO-QUE-NAO-PODE-IR-PARA-O-LOG';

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
        SUB_ADMIN,
        { ator: ATOR_ADMIN, permissoes: [{ codigo: 'conceder_permissao', sensivel: true }] },
      ],
      [
        SUB_SEM,
        { ator: ATOR_SEM, permissoes: [{ codigo: 'aprovar_reajuste_taxa', sensivel: true }] },
      ],
    ]),
  );
  const montado = montarAppCentral({ chaves, banco, agora: () => agora });
  apps.push(montado.app);
  return { ...montado, banco, agora };
}

type Metodo = 'POST' | 'PUT';

interface Chamada {
  metodo?: Metodo;
  url: string;
  sub?: string;
  /** Idade do auth_time em segundos (padrão 10); null remove a claim. */
  idadeOtp?: number | null;
  corpo?: string | undefined;
  tipo?: string | undefined;
}

async function chamar(
  { app, agora }: { app: FastifyInstance; agora: number },
  { metodo = 'POST', url, sub = SUB_ADMIN, idadeOtp = 10, corpo, tipo }: Chamada,
) {
  const segundos = Math.floor(agora / 1000);
  const token = await tokenCentral(
    chaves,
    sub,
    { auth_time: idadeOtp === null ? undefined : segundos - idadeOtp },
    agora,
  );
  const headers: Record<string, string> = { authorization: `Bearer ${token}` };
  if (tipo !== undefined) headers['content-type'] = tipo;
  return app.inject({
    method: metodo,
    url,
    headers,
    ...(corpo === undefined ? {} : { payload: corpo }),
  });
}

const json = (valor: unknown) => ({ corpo: JSON.stringify(valor), tipo: 'application/json' });

/** As seis escritas, cada uma com um corpo válido. */
const ROTAS: { nome: string; metodo: Metodo; url: string; corpo: Record<string, unknown> }[] = [
  {
    nome: 'concederPermissao',
    metodo: 'POST',
    url: `/central/usuarios/${ALVO}/permissoes`,
    corpo: { codigo: 'aprovar_reajuste_taxa', motivo: MOTIVO },
  },
  {
    nome: 'revogarPermissao',
    metodo: 'POST',
    url: `/central/usuarios/${ALVO}/permissoes/aprovar_reajuste_taxa/revogacao`,
    corpo: { motivo: MOTIVO },
  },
  {
    nome: 'definirOperadorAtivo',
    metodo: 'POST',
    url: `/central/usuarios/${ALVO}/desativacao`,
    corpo: { motivo: MOTIVO },
  },
  {
    nome: 'definirOperadorAtivo',
    metodo: 'POST',
    url: `/central/usuarios/${ALVO}/ativacao`,
    corpo: { motivo: MOTIVO },
  },
  {
    nome: 'definirStatusUsuario',
    metodo: 'PUT',
    url: `/central/usuarios/${ALVO}/status`,
    corpo: { status: 'suspenso', motivo: MOTIVO },
  },
  {
    nome: 'cadastrarOperador',
    metodo: 'POST',
    url: `/central/usuarios/${ALVO}/operador`,
    corpo: { motivo: MOTIVO },
  },
];

describe('ordem das checagens', () => {
  test('sem conceder_permissao: 403 uniforme, mesmo com OTP vencido e corpo inválido', async () => {
    const montado = montar();
    for (const rota of ROTAS) {
      for (const idadeOtp of [10, 4000]) {
        const resposta = await chamar(montado, {
          metodo: rota.metodo,
          url: rota.url,
          sub: SUB_SEM,
          idadeOtp,
          corpo: '{isto não é json',
          tipo: 'text/plain',
        });
        assert.equal(resposta.statusCode, 403, `${rota.url} (otp ${String(idadeOtp)} s)`);
        assert.deepEqual(corpoErro(resposta), {
          codigo: 'acesso_negado',
          mensagem: 'Acesso negado.',
        });
      }
    }
    assert.deepEqual(montado.banco.escritas, []);
  });

  test('com a permissão e OTP vencido: 401 otp_recente_exigido antes do tipo e do corpo', async () => {
    const montado = montar();
    for (const rota of ROTAS) {
      const resposta = await chamar(montado, {
        metodo: rota.metodo,
        url: rota.url,
        idadeOtp: 601,
        corpo: '{isto não é json',
        tipo: 'text/plain',
      });
      assert.equal(resposta.statusCode, 401, rota.url);
      assert.equal(corpoErro(resposta).codigo, 'otp_recente_exigido');
      assert.equal(
        resposta.headers['www-authenticate'],
        'Bearer realm="safetycar", error="insufficient_user_authentication", acr_values="otp", max_age=600',
      );
      assert.equal(resposta.headers['cache-control'], 'no-store');
    }
    assert.deepEqual(montado.banco.escritas, []);
  });

  test('OTP de exatamente 600 s ainda vale; auth_time ausente: 401 segundo_fator_exigido', async () => {
    const montado = montar();
    const [rota] = ROTAS;
    assert.ok(rota !== undefined);
    const noLimite = await chamar(montado, { url: rota.url, idadeOtp: 600, ...json(rota.corpo) });
    assert.equal(noLimite.statusCode, 201);
    const semAuthTime = await chamar(montado, {
      url: rota.url,
      idadeOtp: null,
      ...json(rota.corpo),
    });
    assert.equal(semAuthTime.statusCode, 401);
    assert.equal(corpoErro(semAuthTime).codigo, 'segundo_fator_exigido');
    assert.equal(montado.banco.escritas.length, 1);
  });

  test('o ator vem do token: um "ator" no corpo é campo desconhecido (400)', async () => {
    const montado = montar();
    const resposta = await chamar(montado, {
      url: `/central/usuarios/${ALVO}/permissoes`,
      ...json({ codigo: 'aprovar_reajuste_taxa', motivo: MOTIVO, ator: ATOR_SEM }),
    });
    assert.equal(resposta.statusCode, 400);
    assert.deepEqual(montado.banco.escritas, []);
  });
});

describe('sucesso', () => {
  test('cada rota chama a escrita certa, com o ator do token, e responde no-store', async () => {
    const montado = montar();
    const esperado: Record<string, [number, unknown]> = {
      permissoes: [201, { concessaoId: ID_CONCESSAO_FALSA, codigo: 'aprovar_reajuste_taxa' }],
      revogacao: [201, { revogacaoId: ID_REVOGACAO_FALSA, codigo: 'aprovar_reajuste_taxa' }],
      desativacao: [204, undefined],
      ativacao: [204, undefined],
      status: [204, undefined],
      operador: [201, { id: ALVO }],
    };
    for (const rota of ROTAS) {
      const resposta = await chamar(montado, {
        metodo: rota.metodo,
        url: rota.url,
        ...json(rota.corpo),
      });
      const final = rota.url.split('/').at(-1) ?? '';
      const [status, corpo] = esperado[final] ?? [0, undefined];
      assert.equal(resposta.statusCode, status, rota.url);
      if (corpo === undefined) assert.equal(resposta.body, '');
      else assert.deepEqual(resposta.json(), corpo);
      assert.equal(resposta.headers['cache-control'], 'no-store');
      assert.ok(!/exemplo\.invalid|keycloak|token/i.test(resposta.body));
    }
    assert.deepEqual(
      montado.banco.escritas.map((e) => [e.nome, e.entrada.ator]),
      ROTAS.map((r) => [r.nome, ATOR_ADMIN]),
    );
    assert.deepEqual(
      montado.banco.escritas
        .filter((e) => e.nome === 'definirOperadorAtivo')
        .map((e) => e.entrada.ativo),
      [false, true],
    );
  });

  test('id em maiúsculas é normalizado; motivo chega aparado', async () => {
    const montado = montar();
    const resposta = await chamar(montado, {
      url: `/central/usuarios/${ALVO.toUpperCase()}/ativacao`,
      ...json({ motivo: `   ${MOTIVO}\n  ` }),
    });
    assert.equal(resposta.statusCode, 204);
    assert.deepEqual(montado.banco.escritas[0]?.entrada, {
      ator: ATOR_ADMIN,
      operador: ALVO,
      ativo: true,
      motivo: MOTIVO,
    });
  });
});

describe('tipo do corpo (415) e formato (400)', () => {
  const url = `/central/usuarios/${ALVO}/ativacao`;

  test('só application/json (com charset utf-8 opcional)', async () => {
    const montado = montar();
    const corpo = JSON.stringify({ motivo: MOTIVO });
    for (const tipo of [
      'text/plain',
      'application/x-www-form-urlencoded',
      'application/json-patch+json',
      'application/json; charset=latin1',
      'multipart/form-data; boundary=x',
    ]) {
      const resposta = await chamar(montado, { url, corpo, tipo });
      assert.equal(resposta.statusCode, 415, tipo);
      assert.equal(corpoErro(resposta).codigo, 'tipo_nao_suportado');
    }
    const semTipo = await chamar(montado, { url });
    assert.equal(semTipo.statusCode, 415, 'sem corpo e sem content-type');
    for (const tipo of ['application/json; charset=utf-8', 'Application/JSON; charset="UTF-8"']) {
      assert.equal((await chamar(montado, { url, corpo, tipo })).statusCode, 204, tipo);
    }
  });

  test('JSON malformado, vazio, não objeto, campo extra e __proto__: 400 sem escrita', async () => {
    const montado = montar();
    for (const corpo of [
      `{"motivo": "${MOTIVO}"`,
      '',
      'null',
      `["${MOTIVO}"]`,
      JSON.stringify({ motivo: MOTIVO, extra: 1 }),
      `{"motivo": "${MOTIVO}", "__proto__": {"ativo": false}}`,
    ]) {
      const resposta = await chamar(montado, { url, corpo, tipo: 'application/json' });
      assert.equal(resposta.statusCode, 400, corpo);
      assert.deepEqual(corpoErro(resposta), {
        codigo: 'requisicao_invalida',
        mensagem: 'Requisição inválida.',
      });
    }
    assert.deepEqual(montado.banco.escritas, []);
  });

  test('motivo: de 10 a 500 caracteres Unicode depois do trim, sem controle', async () => {
    const montado = montar();
    const casos: [string, number][] = [
      ['123456789', 400],
      ['   123456789   ', 400],
      ['1234567890', 204],
      ['🚗'.repeat(10), 204], // 10 caracteres, 20 unidades UTF-16
      ['🚗'.repeat(9), 400],
      ['ç'.repeat(500), 204],
      ['🚗'.repeat(500), 204], // 500 caracteres, 1000 unidades UTF-16
      ['🚗'.repeat(501), 400],
      [`${'a'.repeat(500)}   `, 204],
      ['linha um\nlinha dois', 204],
      ['com tab\tno meio', 400],
      ['com nulo\u0000no meio', 400],
      ['com sino\u0007no meio', 400],
      ['com C1\u0085no meio', 400],
      ['surrogate \ud800 solto', 400],
    ];
    for (const [motivo, status] of casos) {
      const resposta = await chamar(montado, { url, ...json({ motivo }) });
      assert.equal(resposta.statusCode, status, JSON.stringify(motivo).slice(0, 40));
    }
    for (const motivo of [123, null, ['a'.repeat(20)]]) {
      const resposta = await chamar(montado, { url, ...json({ motivo }) });
      assert.equal(resposta.statusCode, 400, String(motivo));
    }
  });

  test('parâmetros e campos inválidos: id, código e status', async () => {
    const montado = montar();
    const casos: { metodo?: Metodo; url: string; corpo: unknown }[] = [
      { url: '/central/usuarios/nao-e-uuid/ativacao', corpo: { motivo: MOTIVO } },
      {
        url: `/central/usuarios/${ALVO}/permissoes`,
        corpo: { codigo: 'Conceder-Permissao', motivo: MOTIVO },
      },
      { url: `/central/usuarios/${ALVO}/permissoes`, corpo: { motivo: MOTIVO } },
      {
        url: `/central/usuarios/${ALVO}/permissoes/CONCEDER/revogacao`,
        corpo: { motivo: MOTIVO },
      },
      {
        metodo: 'PUT',
        url: `/central/usuarios/${ALVO}/status`,
        corpo: { status: 'excluido', motivo: MOTIVO },
      },
      { metodo: 'PUT', url: `/central/usuarios/${ALVO}/status`, corpo: { motivo: MOTIVO } },
    ];
    for (const caso of casos) {
      const resposta = await chamar(montado, {
        url: caso.url,
        ...(caso.metodo === undefined ? {} : { metodo: caso.metodo }),
        ...json(caso.corpo),
      });
      assert.equal(resposta.statusCode, 400, caso.url);
    }
    assert.deepEqual(montado.banco.escritas, []);
  });

  test('corpo acima de 8 KiB: 413 (barrado antes de ler o token)', async () => {
    const montado = montar();
    const resposta = await chamar(montado, {
      url,
      ...json({ motivo: 'a'.repeat(9000) }),
    });
    assert.equal(resposta.statusCode, 413);
    assert.deepEqual(montado.banco.escritas, []);
  });
});

describe('recusas e SQLSTATE', () => {
  const casos: {
    rota: number;
    /** Recusa das pré-checagens ou, com erro: true, o SQLSTATE da função. */
    resposta: string;
    erro?: boolean;
    status: number;
    codigo: string;
  }[] = [
    { rota: 0, resposta: 'alvo_inexistente', status: 404, codigo: 'nao_encontrado' },
    { rota: 0, resposta: 'operador_inativo', status: 409, codigo: 'operador_inativo' },
    { rota: 0, resposta: 'permissao_inexistente', status: 422, codigo: 'dados_invalidos' },
    { rota: 0, resposta: 'SC017', erro: true, status: 403, codigo: 'acao_sobre_si_mesmo' },
    { rota: 0, resposta: 'SC018', erro: true, status: 409, codigo: 'permissao_em_conflito' },
    { rota: 0, resposta: 'SC016', erro: true, status: 403, codigo: 'acesso_negado' },
    { rota: 0, resposta: '22023', erro: true, status: 422, codigo: 'dados_invalidos' },
    { rota: 1, resposta: 'alvo_inexistente', status: 404, codigo: 'nao_encontrado' },
    { rota: 1, resposta: 'permissao_inexistente', status: 404, codigo: 'nao_encontrado' },
    { rota: 1, resposta: 'SC018', erro: true, status: 409, codigo: 'permissao_em_conflito' },
    { rota: 1, resposta: 'SC023', erro: true, status: 409, codigo: 'ultimo_titular' },
    { rota: 2, resposta: 'situacao_ja_aplicada', status: 409, codigo: 'situacao_ja_aplicada' },
    { rota: 2, resposta: 'alvo_inexistente', status: 404, codigo: 'nao_encontrado' },
    { rota: 2, resposta: 'SC017', erro: true, status: 403, codigo: 'acao_sobre_si_mesmo' },
    { rota: 2, resposta: 'SC023', erro: true, status: 409, codigo: 'ultimo_titular' },
    { rota: 4, resposta: 'alvo_inexistente', status: 404, codigo: 'nao_encontrado' },
    { rota: 4, resposta: '22023', erro: true, status: 409, codigo: 'situacao_ja_aplicada' },
    { rota: 4, resposta: 'SC023', erro: true, status: 409, codigo: 'ultimo_titular' },
    { rota: 5, resposta: 'ja_e_operador', status: 409, codigo: 'ja_e_operador' },
    { rota: 5, resposta: 'SC001', erro: true, status: 404, codigo: 'nao_encontrado' },
    { rota: 5, resposta: '23505', erro: true, status: 409, codigo: 'ja_e_operador' },
    { rota: 5, resposta: 'conexao', erro: true, status: 503, codigo: 'servico_indisponivel' },
  ];

  for (const caso of casos) {
    const rota = ROTAS[caso.rota];
    assert.ok(rota !== undefined);
    test(`${rota.metodo} ${rota.url.replace(ALVO, ':id')}: ${caso.resposta} → ${String(caso.status)}`, async () => {
      const montado = montar();
      montado.banco.respostasEscrita.set(
        rota.nome,
        caso.erro === true
          ? new ErroFuncaoBanco(`funcao_de_${rota.nome}`, caso.resposta)
          : (caso.resposta as Recusa),
      );
      const resposta = await chamar(montado, {
        metodo: rota.metodo,
        url: rota.url,
        ...json(rota.corpo),
      });
      assert.equal(resposta.statusCode, caso.status);
      assert.equal(corpoErro(resposta).codigo, caso.codigo);
      assert.equal(resposta.headers['cache-control'], 'no-store');
      if (caso.erro === true) {
        const registro = montado.log
          .registros()
          .find((r) => r.sqlstate === caso.resposta && r.funcao === `funcao_de_${rota.nome}`);
        assert.ok(registro !== undefined, 'função e SQLSTATE no log');
      }
    });
  }
});

describe('o motivo nunca vai para o log', () => {
  test('nem no sucesso, nem na recusa, nem no erro do banco, nem no JSON malformado', async () => {
    const montado = montar();
    const url = `/central/usuarios/${ALVO}/permissoes`;
    const corpo = { codigo: 'aprovar_reajuste_taxa', motivo: MOTIVO };
    assert.equal((await chamar(montado, { url, ...json(corpo) })).statusCode, 201);

    montado.banco.respostasEscrita.set('concederPermissao', 'operador_inativo');
    assert.equal((await chamar(montado, { url, ...json(corpo) })).statusCode, 409);

    montado.banco.respostasEscrita.set('concederPermissao', new ErroFuncaoBanco('x', 'XX000'));
    assert.equal((await chamar(montado, { url, ...json(corpo) })).statusCode, 500);

    const malformado = await chamar(montado, {
      url,
      corpo: `{"motivo": "${MOTIVO}", `,
      tipo: 'application/json',
    });
    assert.equal(malformado.statusCode, 400);
    const tipoErrado = await chamar(montado, { url, corpo: MOTIVO, tipo: 'text/plain' });
    assert.equal(tipoErrado.statusCode, 415);

    assert.ok(montado.log.linhas.length > 0, 'o log foi capturado');
    assert.ok(!montado.log.texto.includes(MOTIVO), 'o motivo apareceu no log');
    assert.ok(!montado.log.texto.includes(ATOR_ADMIN) && !montado.log.texto.includes(SUB_ADMIN));
  });
});
