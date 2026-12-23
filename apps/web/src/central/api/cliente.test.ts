import { describe, expect, test, vi } from 'vitest';
import {
  CATALOGO_FICTICIO,
  corpoErroFicticio,
  EU_FICTICIO,
  OPERADOR_FICTICIO,
  PAGINA_OPERADORES_FICTICIA,
  PARAMETROS_FICTICIOS,
  PEDIDO_PARAMETRO_FICTICIO,
  REAJUSTE_APROVADO_DETALHE_FICTICIO,
  REAJUSTE_FICTICIO,
  paginaSemOperadorFicticia,
  REGIOES_FICTICIAS,
  SIMULACAO_FICTICIA,
  TOKEN_FICTICIO,
  uuidFicticio,
  VERSAO_PARAMETRO_FICTICIA,
} from '../../testes/central.ts';
import { criarClienteCentral, type OpcoesClienteCentral } from './cliente.ts';
import { mensagemDoErro } from './erros.ts';

interface Resposta {
  status: number;
  corpo?: unknown;
  tipo?: string;
  cabecalhos?: Record<string, string>;
}

const JSON_UTF8 = 'application/json; charset=utf-8';

function resposta({ status, corpo, tipo = JSON_UTF8, cabecalhos = {} }: Resposta): Response {
  const texto =
    corpo === undefined ? null : typeof corpo === 'string' ? corpo : JSON.stringify(corpo);
  return new Response(texto, { status, headers: { 'content-type': tipo, ...cabecalhos } });
}

/** fetch falso que responde, em ordem, às respostas dadas (a última se repete). */
function fetchFalso(...respostas: Resposta[]) {
  let i = 0;
  return vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(() => {
    const atual = respostas[Math.min(i, respostas.length - 1)];
    i += 1;
    if (atual === undefined) throw new Error('sem resposta configurada');
    return Promise.resolve(resposta(atual));
  });
}

function cliente(buscar: ReturnType<typeof vi.fn>, opcoes: Partial<OpcoesClienteCentral> = {}) {
  return criarClienteCentral({
    obterToken: () => TOKEN_FICTICIO,
    fetch: buscar as unknown as typeof fetch,
    ...opcoes,
  });
}

const urlDe = (buscar: ReturnType<typeof vi.fn>, chamada = 0) =>
  (buscar.mock.calls[chamada] as [string, RequestInit])[0];
const initDe = (buscar: ReturnType<typeof vi.fn>, chamada = 0) =>
  (buscar.mock.calls[chamada] as [string, RequestInit])[1];

describe('requisição', () => {
  test('GET em /api/central/eu com Bearer, sem cache, sem cookies e sem seguir redirecionamento', async () => {
    const buscar = fetchFalso({ status: 200, corpo: EU_FICTICIO });
    await cliente(buscar).eu();
    expect(urlDe(buscar)).toBe('/api/central/eu');
    const init = initDe(buscar);
    expect(init).toMatchObject({
      method: 'GET',
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      headers: { accept: 'application/json', authorization: `Bearer ${TOKEN_FICTICIO}` },
    });
  });

  test('base configurável, sem barra dupla', async () => {
    const buscar = fetchFalso({ status: 200, corpo: { itens: [] } });
    await cliente(buscar, { base: 'https://api.exemplo.invalid/' }).permissoes();
    expect(urlDe(buscar)).toBe('https://api.exemplo.invalid/central/permissoes');
  });

  test('sem token: sem_sessao, sem chamar a API', async () => {
    const buscar = fetchFalso({ status: 200, corpo: EU_FICTICIO });
    const r = await cliente(buscar, { obterToken: () => undefined }).eu();
    expect(r).toEqual({ ok: false, erro: { status: null, codigo: 'sem_sessao' } });
    expect(buscar).not.toHaveBeenCalled();
  });
});

describe('respostas 200', () => {
  test('cada leitura devolve o dado conferido', async () => {
    expect(await cliente(fetchFalso({ status: 200, corpo: EU_FICTICIO })).eu()).toEqual({
      ok: true,
      valor: EU_FICTICIO,
    });
    expect(
      await cliente(
        fetchFalso({ status: 200, corpo: { itens: EU_FICTICIO.permissoes } }),
      ).permissoes(),
    ).toEqual({ ok: true, valor: EU_FICTICIO.permissoes });
    expect(await cliente(fetchFalso({ status: 200, corpo: CATALOGO_FICTICIO })).catalogo()).toEqual(
      {
        ok: true,
        valor: CATALOGO_FICTICIO.itens,
      },
    );
    expect(
      await cliente(fetchFalso({ status: 200, corpo: OPERADOR_FICTICIO })).operador(
        OPERADOR_FICTICIO.id,
      ),
    ).toEqual({ ok: true, valor: OPERADOR_FICTICIO });
  });

  test.each([
    ['formato errado', { status: 200, corpo: { permissoes: 'todas' } }],
    [
      'HTML (index.html do Vite num caminho errado)',
      { status: 200, corpo: '<!doctype html>', tipo: 'text/html' },
    ],
    ['JSON quebrado', { status: 200, corpo: '{"permissoes":', tipo: JSON_UTF8 }],
    ['204 sem corpo', { status: 204 }],
    [
      'sem operadorId (API anterior à etapa 7-0)',
      { status: 200, corpo: { permissoes: EU_FICTICIO.permissoes, otp: EU_FICTICIO.otp } },
    ],
  ])('%s: resposta_invalida', async (_nome, r: Resposta) => {
    const resultado = await cliente(fetchFalso(r)).eu();
    expect(resultado.ok).toBe(false);
    if (!resultado.ok) expect(resultado.erro.codigo).toBe('resposta_invalida');
  });
});

describe('erros da API', () => {
  test('403: só status e código; a mensagem da API não chega à tela', async () => {
    const buscar = fetchFalso({
      status: 403,
      corpo: corpoErroFicticio('acesso_negado', 'TEXTO-DA-API-QUE-NAO-PODE-APARECER'),
    });
    const r = await cliente(buscar).eu();
    expect(r).toEqual({ ok: false, erro: { status: 403, codigo: 'acesso_negado' } });
    if (!r.ok) expect(mensagemDoErro(r.erro)).not.toContain('TEXTO-DA-API');
  });

  test.each([
    [
      'código com espaço e texto livre',
      corpoErroFicticio('acesso negado: operador x@exemplo.invalid'),
    ],
    ['código não texto', { erro: { codigo: 403 } }],
    ['sem envelope', { codigo: 'acesso_negado' }],
    ['código longo demais', corpoErroFicticio(`a${'b'.repeat(64)}`)],
  ])('%s: codigo desconhecido', async (_nome, corpo) => {
    const r = await cliente(fetchFalso({ status: 409, corpo })).eu();
    expect(r).toEqual({ ok: false, erro: { status: 409, codigo: 'desconhecido' } });
  });

  test('erro sem JSON (proxy, 502): codigo desconhecido com o status', async () => {
    const r = await cliente(
      fetchFalso({ status: 502, corpo: 'Bad Gateway', tipo: 'text/plain' }),
    ).eu();
    expect(r).toEqual({ ok: false, erro: { status: 502, codigo: 'desconhecido' } });
  });

  test.each([
    ['30', 30],
    [' 7 ', 7],
    ['999999', 3600],
    ['Wed, 02 Dec 2026 12:00:00 GMT', undefined],
    ['-1', undefined],
  ])('429 com retry-after %j', async (valor, espera) => {
    const r = await cliente(
      fetchFalso({
        status: 429,
        corpo: corpoErroFicticio('limite_excedido'),
        cabecalhos: { 'retry-after': valor },
      }),
    ).eu();
    expect(r).toEqual({
      ok: false,
      erro: {
        status: 429,
        codigo: 'limite_excedido',
        ...(espera === undefined ? {} : { esperaSegundos: espera }),
      },
    });
  });
});

describe('401 e renovação do token', () => {
  test.each(['token_invalido', 'nao_autenticado'])(
    '%s: renova uma vez e repete com o token novo',
    async (codigo) => {
      const buscar = fetchFalso(
        { status: 401, corpo: corpoErroFicticio(codigo) },
        { status: 200, corpo: EU_FICTICIO },
      );
      const renovarToken = vi.fn(() => Promise.resolve('token-ficticio-renovado'));
      const r = await cliente(buscar, { renovarToken }).eu();
      expect(r).toEqual({ ok: true, valor: EU_FICTICIO });
      expect(renovarToken).toHaveBeenCalledTimes(1);
      expect(initDe(buscar, 1).headers).toMatchObject({
        authorization: 'Bearer token-ficticio-renovado',
      });
    },
  );

  test('401 de novo depois de renovar: não renova outra vez', async () => {
    const buscar = fetchFalso({ status: 401, corpo: corpoErroFicticio('token_invalido') });
    const renovarToken = vi.fn(() => Promise.resolve('token-ficticio-renovado'));
    const r = await cliente(buscar, { renovarToken }).eu();
    expect(r).toEqual({ ok: false, erro: { status: 401, codigo: 'token_invalido' } });
    expect(renovarToken).toHaveBeenCalledTimes(1);
    expect(buscar).toHaveBeenCalledTimes(2);
  });

  test('renovação sem token novo: devolve o 401 original', async () => {
    const buscar = fetchFalso({ status: 401, corpo: corpoErroFicticio('token_invalido') });
    const renovarToken = vi.fn(() => Promise.resolve(undefined));
    const r = await cliente(buscar, { renovarToken }).eu();
    expect(r).toEqual({ ok: false, erro: { status: 401, codigo: 'token_invalido' } });
    expect(buscar).toHaveBeenCalledTimes(1);
  });

  test.each(['otp_recente_exigido', 'segundo_fator_exigido'])(
    '%s: não renova (exige nova autenticação; a tela decide)',
    async (codigo) => {
      const buscar = fetchFalso({ status: 401, corpo: corpoErroFicticio(codigo) });
      const renovarToken = vi.fn(() => Promise.resolve('token-ficticio-renovado'));
      const r = await cliente(buscar, { renovarToken }).eu();
      expect(r).toEqual({ ok: false, erro: { status: 401, codigo } });
      expect(renovarToken).not.toHaveBeenCalled();
    },
  );
});

describe('rede, tempo e cancelamento', () => {
  test('falha de rede: rede', async () => {
    const buscar = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));
    expect(await cliente(buscar).eu()).toEqual({
      ok: false,
      erro: { status: null, codigo: 'rede' },
    });
  });

  /** fetch que só termina quando o sinal aborta. */
  const pendurado = vi.fn(
    (_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolver, rejeitar) => {
        init?.signal?.addEventListener('abort', () => {
          rejeitar(new DOMException('abortado', 'AbortError'));
        });
      }),
  );

  test('tempo esgotado: tempo_esgotado', async () => {
    const r = await cliente(pendurado, { tempoLimiteMs: 20 }).eu();
    expect(r).toEqual({ ok: false, erro: { status: null, codigo: 'tempo_esgotado' } });
  });

  test('cancelamento de quem chamou é relançado (a tela ignora)', async () => {
    const controle = new AbortController();
    const promessa = cliente(pendurado).eu(controle.signal);
    controle.abort();
    await expect(promessa).rejects.toThrow();
  });
});

describe('operadores', () => {
  test('lista com pagina e limite na query', async () => {
    const buscar = fetchFalso({ status: 200, corpo: PAGINA_OPERADORES_FICTICIA });
    const r = await cliente(buscar).operadores({ pagina: 1, limite: 20 });
    expect(urlDe(buscar)).toBe('/api/central/usuarios?pagina=1&limite=20');
    expect(r).toEqual({ ok: true, valor: PAGINA_OPERADORES_FICTICIA });
  });

  test('página devolvida diferente da pedida: resposta_invalida', async () => {
    const buscar = fetchFalso({ status: 200, corpo: { ...PAGINA_OPERADORES_FICTICIA, pagina: 2 } });
    const r = await cliente(buscar).operadores({ pagina: 1, limite: 20 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erro.codigo).toBe('resposta_invalida');
  });

  test.each([
    { pagina: 0, limite: 20 },
    { pagina: 10_001, limite: 20 },
    { pagina: 1, limite: 0 },
    { pagina: 1, limite: 101 },
    { pagina: 1.5, limite: 20 },
    { pagina: Number.NaN, limite: 20 },
  ])('paginação fora da faixa (%j): requisicao_invalida, sem chamar a API', async (paginacao) => {
    const buscar = fetchFalso({ status: 200, corpo: PAGINA_OPERADORES_FICTICIA });
    const r = await cliente(buscar).operadores(paginacao);
    expect(r).toEqual({ ok: false, erro: { status: null, codigo: 'requisicao_invalida' } });
    expect(buscar).not.toHaveBeenCalled();
  });

  test('detalhe: id em minúsculas no caminho', async () => {
    const buscar = fetchFalso({ status: 200, corpo: OPERADOR_FICTICIO });
    await cliente(buscar).operador(OPERADOR_FICTICIO.id.toUpperCase());
    expect(urlDe(buscar)).toBe(`/api/central/usuarios/${OPERADOR_FICTICIO.id}`);
  });

  test.each([
    '../eu',
    'sem-operador',
    'operador-a@exemplo.invalid',
    `${uuidFicticio(1)}?x=1`,
    `${uuidFicticio(1)}/permissoes`,
    '',
  ])('id que não é UUID (%j): nao_encontrado, sem chamar a API', async (id) => {
    const buscar = fetchFalso({ status: 200, corpo: OPERADOR_FICTICIO });
    const r = await cliente(buscar).operador(id);
    expect(r).toEqual({ ok: false, erro: { status: null, codigo: 'nao_encontrado' } });
    expect(buscar).not.toHaveBeenCalled();
  });

  test('404 da API no detalhe', async () => {
    const r = await cliente(
      fetchFalso({ status: 404, corpo: corpoErroFicticio('nao_encontrado') }),
    ).operador(uuidFicticio(0xff));
    expect(r).toEqual({ ok: false, erro: { status: 404, codigo: 'nao_encontrado' } });
  });
});

describe('registrarSessao (POST /central/sessao)', () => {
  test('POST sem corpo, com Bearer; 204 é sucesso', async () => {
    const buscar = fetchFalso({ status: 204 });
    const r = await cliente(buscar).registrarSessao();
    expect(r).toEqual({ ok: true, valor: undefined });
    expect(urlDe(buscar)).toBe('/api/central/sessao');
    const init = initDe(buscar);
    expect(init).toMatchObject({
      method: 'POST',
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      headers: { authorization: `Bearer ${TOKEN_FICTICIO}` },
    });
    expect(init.body).toBeUndefined();
    expect(init.headers).not.toHaveProperty('content-type');
  });

  test('200 com corpo não é a resposta esperada: resposta_invalida', async () => {
    const r = await cliente(fetchFalso({ status: 200, corpo: EU_FICTICIO })).registrarSessao();
    expect(r).toEqual({ ok: false, erro: { status: 200, codigo: 'resposta_invalida' } });
  });

  test('403 e 401 de token (com renovação) como nas leituras', async () => {
    const r403 = await cliente(
      fetchFalso({ status: 403, corpo: corpoErroFicticio('acesso_negado') }),
    ).registrarSessao();
    expect(r403).toEqual({ ok: false, erro: { status: 403, codigo: 'acesso_negado' } });

    const buscar = fetchFalso(
      { status: 401, corpo: corpoErroFicticio('token_invalido') },
      { status: 204 },
    );
    const renovarToken = vi.fn(() => Promise.resolve('token-ficticio-renovado'));
    expect(await cliente(buscar, { renovarToken }).registrarSessao()).toEqual({
      ok: true,
      valor: undefined,
    });
    expect(initDe(buscar, 1).method).toBe('POST');
  });
});

describe('concederPermissao (★ POST /central/usuarios/:id/permissoes)', () => {
  const ALVO = uuidFicticio(0xa2);
  const PEDIDO = { codigo: 'analisar_cadastros', motivo: 'Motivo fictício de teste' };
  const CRIADA = { concessaoId: uuidFicticio(0xc1), codigo: 'analisar_cadastros' };

  test('POST com JSON no corpo, Bearer e content-type; o motivo nunca na URL', async () => {
    const buscar = fetchFalso({ status: 201, corpo: CRIADA });
    const r = await cliente(buscar).concederPermissao(ALVO.toUpperCase(), PEDIDO);
    expect(r).toEqual({ ok: true, valor: CRIADA });
    expect(urlDe(buscar)).toBe(`/api/central/usuarios/${ALVO}/permissoes`);
    expect(urlDe(buscar)).not.toContain('Motivo');
    const init = initDe(buscar);
    expect(init).toMatchObject({
      method: 'POST',
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        authorization: `Bearer ${TOKEN_FICTICIO}`,
      },
    });
    expect(JSON.parse(init.body as string)).toEqual(PEDIDO);
  });

  test.each([
    ['concessaoId que não é UUID', { concessaoId: 'abc', codigo: 'analisar_cadastros' }],
    [
      'código diferente do enviado',
      { concessaoId: uuidFicticio(0xc1), codigo: 'conceder_permissao' },
    ],
    ['sem concessaoId', { codigo: 'analisar_cadastros' }],
  ])('201 com %s: resposta_invalida', async (_nome, corpo) => {
    const r = await cliente(fetchFalso({ status: 201, corpo })).concederPermissao(ALVO, PEDIDO);
    expect(r).toEqual({ ok: false, erro: { status: 201, codigo: 'resposta_invalida' } });
  });

  test('200 (em vez de 201): resposta_invalida', async () => {
    const r = await cliente(fetchFalso({ status: 200, corpo: CRIADA })).concederPermissao(
      ALVO,
      PEDIDO,
    );
    expect(r).toEqual({ ok: false, erro: { status: 200, codigo: 'resposta_invalida' } });
  });

  test('401 otp_recente_exigido volta para a tela, SEM renovar o token', async () => {
    const buscar = fetchFalso({ status: 401, corpo: corpoErroFicticio('otp_recente_exigido') });
    const renovarToken = vi.fn(() => Promise.resolve('token-ficticio-renovado'));
    const r = await cliente(buscar, { renovarToken }).concederPermissao(ALVO, PEDIDO);
    expect(r).toEqual({ ok: false, erro: { status: 401, codigo: 'otp_recente_exigido' } });
    expect(renovarToken).not.toHaveBeenCalled();
    expect(buscar).toHaveBeenCalledOnce();
  });

  test.each([
    [409, 'permissao_em_conflito'],
    [409, 'operador_inativo'],
    [403, 'acao_sobre_si_mesmo'],
    [422, 'dados_invalidos'],
    [404, 'nao_encontrado'],
  ])('%i %s: status e código; a mensagem da API não chega', async (status, codigo) => {
    const r = await cliente(
      fetchFalso({ status, corpo: corpoErroFicticio(codigo, 'TEXTO-DA-API') }),
    ).concederPermissao(ALVO, PEDIDO);
    expect(r).toEqual({ ok: false, erro: { status, codigo } });
  });

  test('id que não é UUID ou código fora do formato: sem chamar a API', async () => {
    const buscar = fetchFalso({ status: 201, corpo: CRIADA });
    expect(await cliente(buscar).concederPermissao('../eu', PEDIDO)).toEqual({
      ok: false,
      erro: { status: null, codigo: 'nao_encontrado' },
    });
    expect(
      await cliente(buscar).concederPermissao(ALVO, { ...PEDIDO, codigo: 'Fora Do Formato' }),
    ).toEqual({ ok: false, erro: { status: null, codigo: 'requisicao_invalida' } });
    expect(buscar).not.toHaveBeenCalled();
  });
});

describe('revogarPermissao (★ POST /central/usuarios/:id/permissoes/:codigo/revogacao)', () => {
  const ALVO = uuidFicticio(0xa2);
  const MOTIVO = 'Motivo fictício de teste da revogação';
  const CRIADA = { revogacaoId: uuidFicticio(0xd1), codigo: 'analisar_cadastros' };

  test('POST com o motivo só no corpo; código e id (minúsculo) no caminho', async () => {
    const buscar = fetchFalso({ status: 201, corpo: CRIADA });
    const r = await cliente(buscar).revogarPermissao(ALVO.toUpperCase(), 'analisar_cadastros', {
      motivo: MOTIVO,
    });
    expect(r).toEqual({ ok: true, valor: CRIADA });
    expect(urlDe(buscar)).toBe(
      `/api/central/usuarios/${ALVO}/permissoes/analisar_cadastros/revogacao`,
    );
    expect(urlDe(buscar)).not.toContain('Motivo');
    const init = initDe(buscar);
    expect(init).toMatchObject({
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN_FICTICIO}` },
    });
    expect(JSON.parse(init.body as string)).toEqual({ motivo: MOTIVO });
  });

  test.each([
    ['revogacaoId que não é UUID', { revogacaoId: 'abc', codigo: 'analisar_cadastros' }],
    ['código diferente do enviado', { revogacaoId: uuidFicticio(0xd1), codigo: 'outro' }],
    ['sem revogacaoId', { codigo: 'analisar_cadastros' }],
  ])('201 com %s: resposta_invalida', async (_nome, corpo) => {
    const r = await cliente(fetchFalso({ status: 201, corpo })).revogarPermissao(
      ALVO,
      'analisar_cadastros',
      { motivo: MOTIVO },
    );
    expect(r).toEqual({ ok: false, erro: { status: 201, codigo: 'resposta_invalida' } });
  });

  test.each([
    [409, 'ultimo_titular'],
    [409, 'permissao_em_conflito'],
    [404, 'nao_encontrado'],
    [401, 'otp_recente_exigido'],
  ])('%i %s: status e código (a mensagem da API não chega)', async (status, codigo) => {
    const r = await cliente(
      fetchFalso({ status, corpo: corpoErroFicticio(codigo, 'TEXTO-DA-API') }),
    ).revogarPermissao(ALVO, 'analisar_cadastros', { motivo: MOTIVO });
    expect(r).toEqual({ ok: false, erro: { status, codigo } });
  });

  test('id que não é UUID ou código fora do formato: sem chamar a API', async () => {
    const buscar = fetchFalso({ status: 201, corpo: CRIADA });
    expect(
      await cliente(buscar).revogarPermissao('../eu', 'analisar_cadastros', { motivo: MOTIVO }),
    ).toEqual({ ok: false, erro: { status: null, codigo: 'nao_encontrado' } });
    expect(await cliente(buscar).revogarPermissao(ALVO, '../x', { motivo: MOTIVO })).toEqual({
      ok: false,
      erro: { status: null, codigo: 'requisicao_invalida' },
    });
    expect(buscar).not.toHaveBeenCalled();
  });
});

describe('definirOperadorAtivo (★ POST /central/usuarios/:id/desativacao e /ativacao)', () => {
  const ALVO = uuidFicticio(0xa2);
  const MOTIVO = 'Motivo fictício de teste da situação';

  test.each([
    [false, 'desativacao'],
    [true, 'ativacao'],
  ])('ativo=%s → /%s, 204 sem corpo; o motivo só no corpo', async (ativo, caminho) => {
    const buscar = fetchFalso({ status: 204 });
    const r = await cliente(buscar).definirOperadorAtivo(ALVO, ativo, { motivo: MOTIVO });
    expect(r).toEqual({ ok: true, valor: undefined });
    expect(urlDe(buscar)).toBe(`/api/central/usuarios/${ALVO}/${caminho}`);
    expect(JSON.parse(initDe(buscar).body as string)).toEqual({ motivo: MOTIVO });
  });

  test.each([
    ['200 com corpo', { status: 200, corpo: {} }],
    ['201', { status: 201, corpo: {} }],
  ])('%s (em vez de 204): resposta_invalida', async (_nome, r: Resposta) => {
    const resultado = await cliente(fetchFalso(r)).definirOperadorAtivo(ALVO, false, {
      motivo: MOTIVO,
    });
    expect(resultado.ok).toBe(false);
    if (!resultado.ok) expect(resultado.erro.codigo).toBe('resposta_invalida');
  });

  test.each([
    [409, 'situacao_ja_aplicada'],
    [409, 'ultimo_titular'],
    [403, 'acao_sobre_si_mesmo'],
  ])('%i %s: status e código', async (status, codigo) => {
    const r = await cliente(
      fetchFalso({ status, corpo: corpoErroFicticio(codigo, 'TEXTO-DA-API') }),
    ).definirOperadorAtivo(ALVO, false, { motivo: MOTIVO });
    expect(r).toEqual({ ok: false, erro: { status, codigo } });
  });

  test('id que não é UUID: sem chamar a API', async () => {
    const buscar = fetchFalso({ status: 204 });
    expect(await cliente(buscar).definirOperadorAtivo('x', true, { motivo: MOTIVO })).toEqual({
      ok: false,
      erro: { status: null, codigo: 'nao_encontrado' },
    });
    expect(buscar).not.toHaveBeenCalled();
  });
});

describe('usuariosSemOperador (GET /central/usuarios/sem-operador)', () => {
  test('pagina e limite na query; itens conferidos', async () => {
    const PAGINA = paginaSemOperadorFicticia(1, 2);
    const buscar = fetchFalso({ status: 200, corpo: PAGINA });
    const r = await cliente(buscar).usuariosSemOperador({ pagina: 1, limite: 20 });
    expect(urlDe(buscar)).toBe('/api/central/usuarios/sem-operador?pagina=1&limite=20');
    expect(initDe(buscar).method).toBe('GET');
    expect(r).toEqual({ ok: true, valor: PAGINA });
  });

  test('página devolvida diferente da pedida, ou item fora do formato: resposta_invalida', async () => {
    const PAGINA = paginaSemOperadorFicticia(1, 2);
    for (const corpo of [
      { ...PAGINA, pagina: 2 },
      { ...PAGINA, itens: [{ ...PAGINA.itens[0], status: 'outro' }] },
    ]) {
      const r = await cliente(fetchFalso({ status: 200, corpo })).usuariosSemOperador({
        pagina: 1,
        limite: 20,
      });
      expect(r).toEqual({ ok: false, erro: { status: 200, codigo: 'resposta_invalida' } });
    }
  });

  test('paginação fora da faixa: requisicao_invalida, sem chamar a API', async () => {
    const buscar = fetchFalso({ status: 200, corpo: {} });
    const r = await cliente(buscar).usuariosSemOperador({ pagina: 0, limite: 20 });
    expect(r).toEqual({ ok: false, erro: { status: null, codigo: 'requisicao_invalida' } });
    expect(buscar).not.toHaveBeenCalled();
  });
});

describe('definirStatusUsuario (★ PUT /central/usuarios/:id/status)', () => {
  const ALVO = uuidFicticio(0xa2);
  const MOTIVO = 'Motivo fictício de teste do status';

  test('PUT com status e motivo só no corpo; 204 sem corpo', async () => {
    const buscar = fetchFalso({ status: 204 });
    const r = await cliente(buscar).definirStatusUsuario(ALVO.toUpperCase(), {
      status: 'suspenso',
      motivo: MOTIVO,
    });
    expect(r).toEqual({ ok: true, valor: undefined });
    expect(urlDe(buscar)).toBe(`/api/central/usuarios/${ALVO}/status`);
    const init = initDe(buscar);
    expect(init).toMatchObject({
      method: 'PUT',
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN_FICTICIO}` },
    });
    expect(JSON.parse(init.body as string)).toEqual({ status: 'suspenso', motivo: MOTIVO });
  });

  test('200 (em vez de 204): resposta_invalida', async () => {
    const r = await cliente(fetchFalso({ status: 200, corpo: {} })).definirStatusUsuario(ALVO, {
      status: 'ativo',
      motivo: MOTIVO,
    });
    expect(r).toEqual({ ok: false, erro: { status: 200, codigo: 'resposta_invalida' } });
  });

  test.each([
    [409, 'situacao_ja_aplicada'],
    [409, 'ultimo_titular'],
    [403, 'acao_sobre_si_mesmo'],
    [404, 'nao_encontrado'],
    [401, 'otp_recente_exigido'],
  ])('%i %s: status e código (a mensagem da API não chega)', async (status, codigo) => {
    const r = await cliente(
      fetchFalso({ status, corpo: corpoErroFicticio(codigo, 'TEXTO-DA-API') }),
    ).definirStatusUsuario(ALVO, { status: 'bloqueado', motivo: MOTIVO });
    expect(r).toEqual({ ok: false, erro: { status, codigo } });
  });

  test('id que não é UUID ou status fora dos três: sem chamar a API', async () => {
    const buscar = fetchFalso({ status: 204 });
    expect(
      await cliente(buscar).definirStatusUsuario('../eu', { status: 'ativo', motivo: MOTIVO }),
    ).toEqual({ ok: false, erro: { status: null, codigo: 'nao_encontrado' } });
    expect(
      await cliente(buscar).definirStatusUsuario(ALVO, {
        status: 'excluido' as 'ativo',
        motivo: MOTIVO,
      }),
    ).toEqual({ ok: false, erro: { status: null, codigo: 'requisicao_invalida' } });
    expect(buscar).not.toHaveBeenCalled();
  });
});

describe('cadastrarOperador (★ POST /central/usuarios/:id/operador)', () => {
  const ALVO = uuidFicticio(0xe201);
  const MOTIVO = 'Motivo fictício de teste do cadastro';

  test('POST com o motivo só no corpo; 201 com o mesmo id', async () => {
    const buscar = fetchFalso({ status: 201, corpo: { id: ALVO } });
    const r = await cliente(buscar).cadastrarOperador(ALVO.toUpperCase(), { motivo: MOTIVO });
    expect(r).toEqual({ ok: true, valor: { id: ALVO } });
    expect(urlDe(buscar)).toBe(`/api/central/usuarios/${ALVO}/operador`);
    expect(initDe(buscar)).toMatchObject({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
    });
    expect(JSON.parse(initDe(buscar).body as string)).toEqual({ motivo: MOTIVO });
  });

  test.each([
    ['201 com outro id', { status: 201, corpo: { id: uuidFicticio(0xe202) } }],
    ['201 sem id', { status: 201, corpo: {} }],
    ['204', { status: 204 }],
  ])('%s: resposta_invalida', async (_nome, resposta: Resposta) => {
    const r = await cliente(fetchFalso(resposta)).cadastrarOperador(ALVO, { motivo: MOTIVO });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erro.codigo).toBe('resposta_invalida');
  });

  test.each([
    [409, 'ja_e_operador'],
    [404, 'nao_encontrado'],
    [401, 'otp_recente_exigido'],
  ])('%i %s: status e código', async (status, codigo) => {
    const r = await cliente(
      fetchFalso({ status, corpo: corpoErroFicticio(codigo, 'TEXTO-DA-API') }),
    ).cadastrarOperador(ALVO, { motivo: MOTIVO });
    expect(r).toEqual({ ok: false, erro: { status, codigo } });
  });

  test('id que não é UUID: sem chamar a API', async () => {
    const buscar = fetchFalso({ status: 201, corpo: { id: ALVO } });
    expect(await cliente(buscar).cadastrarOperador('sem-operador', { motivo: MOTIVO })).toEqual({
      ok: false,
      erro: { status: null, codigo: 'nao_encontrado' },
    });
    expect(buscar).not.toHaveBeenCalled();
  });
});

describe('parâmetros: leituras (etapa 8a)', () => {
  test('GET /central/parametros: o valor chega como TEXTO', async () => {
    const buscar = fetchFalso({ status: 200, corpo: PARAMETROS_FICTICIOS });
    const r = await cliente(buscar).parametros();
    expect(urlDe(buscar)).toBe('/api/central/parametros');
    expect(r).toEqual({ ok: true, valor: PARAMETROS_FICTICIOS.itens });
  });

  test('valor como number na resposta (JSON 20.5): resposta_invalida', async () => {
    const [comum, sensivel] = PARAMETROS_FICTICIOS.itens;
    const corpo = `{"itens":[${JSON.stringify(comum)},${JSON.stringify({ ...sensivel, valor: 'X' }).replace('"X"', '20.5')}]}`;
    const r = await cliente(fetchFalso({ status: 200, corpo })).parametros();
    expect(r).toEqual({ ok: false, erro: { status: 200, codigo: 'resposta_invalida' } });
  });

  test('histórico: chave e paginação no caminho', async () => {
    const pagina = { pagina: 1, limite: 20, total: 1, itens: [VERSAO_PARAMETRO_FICTICIA] };
    const buscar = fetchFalso({ status: 200, corpo: pagina });
    const r = await cliente(buscar).historicoParametro('alerta_documento_dias', {
      pagina: 1,
      limite: 20,
    });
    expect(urlDe(buscar)).toBe(
      '/api/central/parametros/alerta_documento_dias/historico?pagina=1&limite=20',
    );
    expect(r).toEqual({ ok: true, valor: pagina });
  });

  test.each(['../eu', 'Chave', '', 'a/b'])(
    'histórico com chave fora do formato (%j): sem chamar a API',
    async (chave) => {
      const buscar = fetchFalso({ status: 200, corpo: {} });
      expect(await cliente(buscar).historicoParametro(chave, { pagina: 1, limite: 20 })).toEqual({
        ok: false,
        erro: { status: null, codigo: 'nao_encontrado' },
      });
      expect(buscar).not.toHaveBeenCalled();
    },
  );

  test('pedidos: filtros na query, só os informados', async () => {
    const pagina = { pagina: 2, limite: 10, total: 11, itens: [PEDIDO_PARAMETRO_FICTICIO] };
    const buscar = fetchFalso({ status: 200, corpo: pagina });
    const r = await cliente(buscar).alteracoesParametro({
      pagina: 2,
      limite: 10,
      situacao: 'solicitado',
      chave: 'limite_variacao_reajuste',
      de: '2026-12-01T00:00:00.000Z',
      ate: '2026-12-02T00:00:00.000Z',
    });
    expect(r).toEqual({ ok: true, valor: pagina });
    const url = new URL(urlDe(buscar), 'http://teste.invalid');
    expect(url.pathname).toBe('/api/central/parametro-alteracoes');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      pagina: '2',
      limite: '10',
      situacao: 'solicitado',
      chave: 'limite_variacao_reajuste',
      de: '2026-12-01T00:00:00.000Z',
      ate: '2026-12-02T00:00:00.000Z',
    });

    const sem = fetchFalso({ status: 200, corpo: { ...pagina, pagina: 1, limite: 20 } });
    await cliente(sem).alteracoesParametro({ pagina: 1, limite: 20 });
    expect(urlDe(sem)).toBe('/api/central/parametro-alteracoes?pagina=1&limite=20');
  });

  test.each([
    ['situação desconhecida', { situacao: 'pendente' }],
    ['chave fora do formato', { chave: 'x&y=1' }],
    ['de sem fuso', { de: '2026-12-01T00:00:00' }],
    ['período invertido', { de: '2026-12-02T00:00:00Z', ate: '2026-12-01T00:00:00Z' }],
    ['página fora da faixa', { pagina: 0 }],
  ])('pedidos com %s: requisicao_invalida, sem chamar a API', async (_nome, extra) => {
    const buscar = fetchFalso({ status: 200, corpo: {} });
    const filtro = { pagina: 1, limite: 20, ...extra } as Parameters<
      ReturnType<typeof cliente>['alteracoesParametro']
    >[0];
    expect(await cliente(buscar).alteracoesParametro(filtro)).toEqual({
      ok: false,
      erro: { status: null, codigo: 'requisicao_invalida' },
    });
    expect(buscar).not.toHaveBeenCalled();
  });

  test('detalhe do pedido: id em minúsculas; não UUID não chama a API', async () => {
    const detalhe = {
      ...PEDIDO_PARAMETRO_FICTICIO,
      motivo: 'Motivo fictício do pedido',
      referenciaAlinhamento: null,
      motivoDecisao: null,
    };
    const buscar = fetchFalso({ status: 200, corpo: detalhe });
    const r = await cliente(buscar).alteracaoParametro(detalhe.id.toUpperCase());
    expect(urlDe(buscar)).toBe(`/api/central/parametro-alteracoes/${detalhe.id}`);
    expect(r).toEqual({ ok: true, valor: detalhe });
    const nada = fetchFalso({ status: 200, corpo: detalhe });
    expect((await cliente(nada).alteracaoParametro('../parametros')).ok).toBe(false);
    expect(nada).not.toHaveBeenCalled();
  });
});

describe('parâmetros: escritas ★ (etapa 8a)', () => {
  const MOTIVO = 'Motivo fictício de teste do parâmetro';
  const ID = uuidFicticio(0x9b01);
  const TROCA = {
    chave: 'alerta_documento_dias',
    valor: '45',
    valorAnterior: '30',
    inicioVigencia: '2026-12-01T12:00:00.000Z',
    valorId: uuidFicticio(0x9a02),
  };

  test('alterar (comum): PUT, valor como TEXTO no JSON, 200 com o que foi gravado', async () => {
    const buscar = fetchFalso({ status: 200, corpo: TROCA });
    const r = await cliente(buscar).alterarParametro('alerta_documento_dias', {
      valor: '45',
      motivo: MOTIVO,
    });
    expect(r).toEqual({ ok: true, valor: TROCA });
    expect(urlDe(buscar)).toBe('/api/central/parametros/alerta_documento_dias');
    const init = initDe(buscar);
    expect(init).toMatchObject({
      method: 'PUT',
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN_FICTICIO}` },
    });
    // O texto JSON leva "45" entre aspas: nunca um number.
    expect(init.body).toBe(JSON.stringify({ valor: '45', motivo: MOTIVO }));
    expect(urlDe(buscar)).not.toContain('Motivo');
  });

  test('referência de alinhamento só vai quando informada', async () => {
    const buscar = fetchFalso({ status: 200, corpo: TROCA });
    await cliente(buscar).alterarParametro('alerta_documento_dias', {
      valor: '45',
      motivo: MOTIVO,
      referenciaAlinhamento: 'Referência fictícia',
    });
    expect(JSON.parse(initDe(buscar).body as string)).toEqual({
      valor: '45',
      motivo: MOTIVO,
      referenciaAlinhamento: 'Referência fictícia',
    });
  });

  test.each([
    ['201 (em vez de 200)', { status: 201, corpo: TROCA }],
    ['204', { status: 204 }],
    ['outra chave', { status: 200, corpo: { ...TROCA, chave: 'limite_variacao_reajuste' } }],
    ['valor como number', { status: 200, corpo: { ...TROCA, valor: 45 } }],
  ])('alterar: %s → resposta_invalida', async (_nome, resposta: Resposta) => {
    const r = await cliente(fetchFalso(resposta)).alterarParametro('alerta_documento_dias', {
      valor: '45',
      motivo: MOTIVO,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erro.codigo).toBe('resposta_invalida');
  });

  test.each(['45,5', '1e2', '', ' 45', '1234567890', '1.1234567', '0x10'])(
    'valor fora do formato (%j): requisicao_invalida, sem chamar a API',
    async (valor) => {
      const buscar = fetchFalso({ status: 200, corpo: TROCA });
      for (const r of [
        await cliente(buscar).alterarParametro('alerta_documento_dias', { valor, motivo: MOTIVO }),
        await cliente(buscar).solicitarAlteracaoParametro('limite_variacao_reajuste', {
          valor,
          motivo: MOTIVO,
        }),
      ]) {
        expect(r).toEqual({ ok: false, erro: { status: null, codigo: 'requisicao_invalida' } });
      }
      expect(buscar).not.toHaveBeenCalled();
    },
  );

  test('valor como number (por engano de tipo): recusado sem chamar a API', async () => {
    const buscar = fetchFalso({ status: 200, corpo: TROCA });
    const r = await cliente(buscar).alterarParametro('alerta_documento_dias', {
      valor: 45 as unknown as string,
      motivo: MOTIVO,
    });
    expect(r).toEqual({ ok: false, erro: { status: null, codigo: 'requisicao_invalida' } });
    expect(buscar).not.toHaveBeenCalled();
  });

  test('pedir (sensível): POST com a chave no corpo; 201 "solicitado"', async () => {
    const criado = {
      id: ID,
      chave: 'limite_variacao_reajuste',
      valorNovo: '25',
      valorNaCriacao: '20.50',
      situacao: 'solicitado',
    };
    const buscar = fetchFalso({ status: 201, corpo: criado });
    const r = await cliente(buscar).solicitarAlteracaoParametro('limite_variacao_reajuste', {
      valor: '25',
      motivo: MOTIVO,
    });
    expect(r).toEqual({ ok: true, valor: criado });
    expect(urlDe(buscar)).toBe('/api/central/parametro-alteracoes');
    expect(initDe(buscar).method).toBe('POST');
    expect(initDe(buscar).body).toBe(
      JSON.stringify({ chave: 'limite_variacao_reajuste', valor: '25', motivo: MOTIVO }),
    );
    expect(
      (
        await cliente(fetchFalso({ status: 200, corpo: criado })).solicitarAlteracaoParametro(
          'limite_variacao_reajuste',
          { valor: '25', motivo: MOTIVO },
        )
      ).ok,
    ).toBe(false);
  });

  test('aprovar: 200 COM corpo (aceite próprio); 204 ou 201 é resposta inválida', async () => {
    const aprovado = { ...TROCA, chave: 'limite_variacao_reajuste', id: ID };
    const buscar = fetchFalso({ status: 200, corpo: aprovado });
    const r = await cliente(buscar).aprovarAlteracaoParametro(ID.toUpperCase(), {
      motivo: MOTIVO,
    });
    expect(r).toEqual({ ok: true, valor: aprovado });
    expect(urlDe(buscar)).toBe(`/api/central/parametro-alteracoes/${ID}/aprovacao`);
    expect(JSON.parse(initDe(buscar).body as string)).toEqual({ motivo: MOTIVO });
    for (const resposta of [
      { status: 204 },
      { status: 201, corpo: aprovado },
      { status: 200, corpo: { ...aprovado, id: uuidFicticio(0x9b09) } },
      { status: 200, corpo: {} },
    ] as Resposta[]) {
      const outra = await cliente(fetchFalso(resposta)).aprovarAlteracaoParametro(ID, {
        motivo: MOTIVO,
      });
      expect(outra.ok).toBe(false);
      if (!outra.ok) expect(outra.erro.codigo).toBe('resposta_invalida');
    }
  });

  test.each([
    ['rejeicao', 'rejeicao'],
    ['cancelamento', 'cancelamento'],
  ] as const)('encerrar por %s: POST …/%s, só 204', async (como, segmento) => {
    const buscar = fetchFalso({ status: 204 });
    const r = await cliente(buscar).encerrarAlteracaoParametro(ID, como, { motivo: MOTIVO });
    expect(r).toEqual({ ok: true, valor: undefined });
    expect(urlDe(buscar)).toBe(`/api/central/parametro-alteracoes/${ID}/${segmento}`);
    expect(JSON.parse(initDe(buscar).body as string)).toEqual({ motivo: MOTIVO });
    const com200 = await cliente(fetchFalso({ status: 200, corpo: {} })).encerrarAlteracaoParametro(
      ID,
      como,
      { motivo: MOTIVO },
    );
    expect(com200.ok).toBe(false);
  });

  test('encerrar com segmento desconhecido ou id que não é UUID: sem chamar a API', async () => {
    const buscar = fetchFalso({ status: 204 });
    expect(
      await cliente(buscar).encerrarAlteracaoParametro(ID, 'aprovacao' as 'rejeicao', {
        motivo: MOTIVO,
      }),
    ).toEqual({ ok: false, erro: { status: null, codigo: 'requisicao_invalida' } });
    expect(
      await cliente(buscar).encerrarAlteracaoParametro('x', 'rejeicao', { motivo: MOTIVO }),
    ).toEqual({ ok: false, erro: { status: null, codigo: 'nao_encontrado' } });
    expect(await cliente(buscar).alterarParametro('../eu', { valor: '1', motivo: MOTIVO })).toEqual(
      { ok: false, erro: { status: null, codigo: 'nao_encontrado' } },
    );
    expect(buscar).not.toHaveBeenCalled();
  });

  test.each([
    [409, 'pedido_em_aberto'],
    [409, 'caminho_incorreto'],
    [409, 'ja_decidido'],
    [422, 'valor_fora_da_faixa'],
    [422, 'nada_a_alterar'],
    [403, 'acao_sobre_si_mesmo'],
    [401, 'otp_recente_exigido'],
  ])('%i %s: status e código; a mensagem da API não chega', async (status, codigo) => {
    const r = await cliente(
      fetchFalso({ status, corpo: corpoErroFicticio(codigo, 'TEXTO-DA-API') }),
    ).solicitarAlteracaoParametro('limite_variacao_reajuste', { valor: '25', motivo: MOTIVO });
    expect(r).toEqual({ ok: false, erro: { status, codigo } });
  });
});

describe('reajustes (GET /central/reajustes, etapa 9-1)', () => {
  test('filtros na query, só os informados; o percentual chega em pontos-base inteiros', async () => {
    const pagina = { pagina: 2, limite: 20, total: 21, itens: [REAJUSTE_FICTICIO] };
    const buscar = fetchFalso({ status: 200, corpo: pagina });
    const r = await cliente(buscar).reajustes({
      pagina: 2,
      limite: 20,
      situacao: 'solicitado',
      de: '2026-12-01T00:00:00.000Z',
      ate: '2026-12-02T00:00:00.000Z',
    });
    expect(r).toEqual({ ok: true, valor: pagina });
    const url = new URL(urlDe(buscar), 'http://teste.invalid');
    expect(url.pathname).toBe('/api/central/reajustes');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      pagina: '2',
      limite: '20',
      situacao: 'solicitado',
      de: '2026-12-01T00:00:00.000Z',
      ate: '2026-12-02T00:00:00.000Z',
    });
    expect(initDe(buscar).method).toBe('GET');

    const sem = fetchFalso({ status: 200, corpo: { ...pagina, pagina: 1 } });
    await cliente(sem).reajustes({ pagina: 1, limite: 20 });
    expect(urlDe(sem)).toBe('/api/central/reajustes?pagina=1&limite=20');
  });

  test.each([
    ['situação desconhecida', { situacao: 'aguardando' }],
    ['de sem fuso', { de: '2026-12-01T00:00:00' }],
    ['ate fora do formato', { ate: 'amanhã' }],
    ['período invertido', { de: '2026-12-02T00:00:00Z', ate: '2026-12-01T00:00:00Z' }],
    ['período vazio', { de: '2026-12-01T00:00:00Z', ate: '2026-12-01T00:00:00Z' }],
    ['página fora da faixa', { pagina: 0 }],
    ['limite acima de 100', { limite: 101 }],
  ])('%s: requisicao_invalida, sem chamar a API', async (_nome, extra) => {
    const buscar = fetchFalso({ status: 200, corpo: {} });
    const filtro = { pagina: 1, limite: 20, ...extra } as Parameters<
      ReturnType<typeof cliente>['reajustes']
    >[0];
    expect(await cliente(buscar).reajustes(filtro)).toEqual({
      ok: false,
      erro: { status: null, codigo: 'requisicao_invalida' },
    });
    expect(buscar).not.toHaveBeenCalled();
  });

  test('resposta de outra página ou com percentual fracionário: resposta_invalida', async () => {
    const outra = { pagina: 3, limite: 20, total: 50, itens: [] };
    expect(
      await cliente(fetchFalso({ status: 200, corpo: outra })).reajustes({ pagina: 2, limite: 20 }),
    ).toEqual({ ok: false, erro: { status: 200, codigo: 'resposta_invalida' } });
    const fracao = {
      pagina: 1,
      limite: 20,
      total: 1,
      itens: [{ ...REAJUSTE_FICTICIO, percentualBp: 1000.5 }],
    };
    expect(
      await cliente(fetchFalso({ status: 200, corpo: fracao })).reajustes({
        pagina: 1,
        limite: 20,
      }),
    ).toEqual({ ok: false, erro: { status: 200, codigo: 'resposta_invalida' } });
  });

  test('403 da API: o código, e o texto do catálogo (nunca o da API)', async () => {
    const buscar = fetchFalso({
      status: 403,
      corpo: corpoErroFicticio('acesso_negado', 'Texto da API.'),
    });
    const r = await cliente(buscar).reajustes({ pagina: 1, limite: 20 });
    expect(r).toEqual({ ok: false, erro: { status: 403, codigo: 'acesso_negado' } });
    if (!r.ok) expect(mensagemDoErro(r.erro)).not.toContain('Texto da API');
  });
});

describe('reajuste (GET /central/reajustes/:id, etapa 9-2a)', () => {
  const DETALHE = {
    ...REAJUSTE_FICTICIO,
    motivo: 'Motivo fictício do pedido',
    motivoExcecao: null,
    indiceReferencia: null,
    limiteBpNaCriacao: 2000,
    motivoDecisao: null,
    regras: [],
  };

  test('id em minúsculas no caminho; 200 conferido pela guarda', async () => {
    const buscar = fetchFalso({ status: 200, corpo: DETALHE });
    const r = await cliente(buscar).reajuste(DETALHE.id.toUpperCase());
    expect(urlDe(buscar)).toBe(`/api/central/reajustes/${DETALHE.id}`);
    expect(initDe(buscar).method).toBe('GET');
    expect(r).toEqual({ ok: true, valor: DETALHE });
  });

  test.each(['../reajustes', '', 'x', `${uuidFicticio(1)}/simulacao`])(
    'id fora do formato (%j): nao_encontrado, sem chamar a API',
    async (id) => {
      const buscar = fetchFalso({ status: 200, corpo: DETALHE });
      expect(await cliente(buscar).reajuste(id)).toEqual({
        ok: false,
        erro: { status: null, codigo: 'nao_encontrado' },
      });
      expect(buscar).not.toHaveBeenCalled();
    },
  );

  test('404 da API: o código; resposta fora do formato: resposta_invalida', async () => {
    expect(
      await cliente(
        fetchFalso({ status: 404, corpo: corpoErroFicticio('nao_encontrado') }),
      ).reajuste(DETALHE.id),
    ).toEqual({ ok: false, erro: { status: 404, codigo: 'nao_encontrado' } });
    expect(
      await cliente(fetchFalso({ status: 200, corpo: { ...DETALHE, motivo: null } })).reajuste(
        DETALHE.id,
      ),
    ).toEqual({ ok: false, erro: { status: 200, codigo: 'resposta_invalida' } });
    // 204 numa leitura não vale.
    expect(await cliente(fetchFalso({ status: 204 })).reajuste(DETALHE.id)).toEqual({
      ok: false,
      erro: { status: 204, codigo: 'resposta_invalida' },
    });
  });
});

describe('simularLote (GET /central/reajustes/:id/simulacao, etapa 9-2b)', () => {
  const ID = REAJUSTE_FICTICIO.id;

  test('GET com o id em minúsculas, sem corpo; 200 conferido pela guarda', async () => {
    const buscar = fetchFalso({ status: 200, corpo: SIMULACAO_FICTICIA });
    const r = await cliente(buscar).simularLote(ID.toUpperCase());
    expect(urlDe(buscar)).toBe(`/api/central/reajustes/${ID}/simulacao`);
    expect(initDe(buscar).method).toBe('GET');
    expect(initDe(buscar).body).toBeUndefined();
    expect(r).toEqual({ ok: true, valor: SIMULACAO_FICTICIA });
  });

  test('cancelada pelo sinal: a promessa é rejeitada (não vira erro da tela)', async () => {
    const buscar = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolver, rejeitar) => {
          init?.signal?.addEventListener('abort', () => {
            rejeitar(new DOMException('cancelada', 'AbortError'));
          });
        }),
    );
    const controle = new AbortController();
    const promessa = cliente(buscar).simularLote(ID, controle.signal);
    controle.abort();
    await expect(promessa).rejects.toThrow();
  });

  test.each(['../reajustes', '', 'x', `${uuidFicticio(1)}/simulacao`, `${uuidFicticio(1)}?a=1`])(
    'id fora do formato (%j): nao_encontrado, sem chamar a API',
    async (id) => {
      const buscar = fetchFalso({ status: 200, corpo: SIMULACAO_FICTICIA });
      expect(await cliente(buscar).simularLote(id)).toEqual({
        ok: false,
        erro: { status: null, codigo: 'nao_encontrado' },
      });
      expect(buscar).not.toHaveBeenCalled();
    },
  );

  test('404 e 403 da API: o código; fora do formato: resposta_invalida', async () => {
    expect(
      await cliente(
        fetchFalso({ status: 404, corpo: corpoErroFicticio('nao_encontrado') }),
      ).simularLote(ID),
    ).toEqual({ ok: false, erro: { status: 404, codigo: 'nao_encontrado' } });
    const negado = await cliente(
      fetchFalso({ status: 403, corpo: corpoErroFicticio('acesso_negado', 'Texto da API.') }),
    ).simularLote(ID);
    expect(negado).toEqual({ ok: false, erro: { status: 403, codigo: 'acesso_negado' } });
    if (!negado.ok) expect(mensagemDoErro(negado.erro)).not.toContain('Texto da API');
    const item = { ...SIMULACAO_FICTICIA.itens[0], problema: 'desconhecido' };
    expect(
      await cliente(
        fetchFalso({ status: 200, corpo: { limiteVariacaoBp: 2000, itens: [item] } }),
      ).simularLote(ID),
    ).toEqual({ ok: false, erro: { status: 200, codigo: 'resposta_invalida' } });
  });
});

describe('simularReajuste (POST /central/reajustes/simulacao, etapa 9-3a)', () => {
  const CORPO = {
    percentualBp: 550,
    incluiNacional: true,
    componentes: ['base', 'por_km'],
    incluiPontosBase: false,
  } as const;

  test('POST com o corpo exato (chave ausente = "todos", sem null); 200 pela guarda', async () => {
    const buscar = fetchFalso({ status: 200, corpo: SIMULACAO_FICTICIA });
    const r = await cliente(buscar).simularReajuste({
      ...CORPO,
      componentes: [...CORPO.componentes],
    });
    expect(urlDe(buscar)).toBe('/api/central/reajustes/simulacao');
    expect(initDe(buscar).method).toBe('POST');
    expect(new Headers(initDe(buscar).headers).get('content-type')).toBe('application/json');
    expect(JSON.parse(initDe(buscar).body as string)).toEqual(CORPO);
    expect(initDe(buscar).body as string).not.toContain('null');
    expect(r).toEqual({ ok: true, valor: SIMULACAO_FICTICIA });
  });

  test('listas escolhidas vão como vieram; chave extra do objeto não vai', async () => {
    const buscar = fetchFalso({ status: 200, corpo: SIMULACAO_FICTICIA });
    const corpo = {
      ...CORPO,
      componentes: [...CORPO.componentes],
      tiposParceiro: ['mecanica'],
      servicos: ['bateria'],
      ufs: ['SP'],
      regioes: ['sul'],
      extra: 'não vai',
    };
    await cliente(buscar).simularReajuste(corpo);
    expect(Object.keys(JSON.parse(initDe(buscar).body as string) as object)).toEqual([
      'percentualBp',
      'tiposParceiro',
      'servicos',
      'ufs',
      'regioes',
      'incluiNacional',
      'componentes',
      'incluiPontosBase',
    ]);
  });

  test.each([
    ['percentual zero', { percentualBp: 0 }],
    ['percentual com fração', { percentualBp: 5.5 }],
    ['percentual acima de 5000', { percentualBp: 5001 }],
    ['componentes vazios', { componentes: [] }],
    ['lista vazia', { ufs: [] }],
    ['lista nula', { servicos: null }],
  ])('%s: requisicao_invalida, sem chamar a API', async (_nome, troca) => {
    const buscar = fetchFalso({ status: 200, corpo: SIMULACAO_FICTICIA });
    const corpo = {
      ...CORPO,
      componentes: [...CORPO.componentes],
      ...troca,
    } as unknown as Parameters<ReturnType<typeof cliente>['simularReajuste']>[0];
    expect(await cliente(buscar).simularReajuste(corpo)).toEqual({
      ok: false,
      erro: { status: null, codigo: 'requisicao_invalida' },
    });
    expect(buscar).not.toHaveBeenCalled();
  });

  test('422 (escopo inválido no banco), 429 e resposta fora do formato', async () => {
    const corpo = { ...CORPO, componentes: [...CORPO.componentes] };
    expect(
      await cliente(
        fetchFalso({ status: 422, corpo: corpoErroFicticio('dados_invalidos', 'Texto da API.') }),
      ).simularReajuste(corpo),
    ).toEqual({ ok: false, erro: { status: 422, codigo: 'dados_invalidos' } });
    expect(
      await cliente(
        fetchFalso({
          status: 429,
          corpo: corpoErroFicticio('limite_excedido'),
          cabecalhos: { 'retry-after': '7' },
        }),
      ).simularReajuste(corpo),
    ).toEqual({ ok: false, erro: { status: 429, codigo: 'limite_excedido', esperaSegundos: 7 } });
    expect(
      await cliente(fetchFalso({ status: 200, corpo: { itens: [] } })).simularReajuste(corpo),
    ).toEqual({ ok: false, erro: { status: 200, codigo: 'resposta_invalida' } });
    // 201 numa simulação não vale.
    expect(
      await cliente(fetchFalso({ status: 201, corpo: SIMULACAO_FICTICIA })).simularReajuste(corpo),
    ).toEqual({ ok: false, erro: { status: 201, codigo: 'resposta_invalida' } });
  });
});

describe('regioes (GET /central/regioes, etapa 9-3a)', () => {
  test('GET; 200 conferido pela guarda; fora do formato: resposta_invalida', async () => {
    const buscar = fetchFalso({ status: 200, corpo: { itens: REGIOES_FICTICIAS } });
    expect(await cliente(buscar).regioes()).toEqual({ ok: true, valor: REGIOES_FICTICIAS });
    expect(urlDe(buscar)).toBe('/api/central/regioes');
    expect(initDe(buscar).method).toBe('GET');
    expect(await cliente(fetchFalso({ status: 200, corpo: REGIOES_FICTICIAS })).regioes()).toEqual({
      ok: false,
      erro: { status: 200, codigo: 'resposta_invalida' },
    });
  });
});

describe('pedirReajuste (★ POST /central/reajustes, etapa 9-3b)', () => {
  const ESCOPO = {
    percentualBp: 550,
    incluiNacional: true,
    componentes: ['base', 'por_km'] as ('base' | 'por_km')[],
    incluiPontosBase: false,
  };
  const MOTIVO = 'Motivo fictício do pedido';
  const CRIADO = {
    id: uuidFicticio(0x9c09),
    percentualBp: 550,
    limiteBpNaCriacao: 2000,
    acimaDoLimite: false,
  };
  const corpoEnviado = (buscar: ReturnType<typeof vi.fn>) =>
    JSON.parse(initDe(buscar).body as string) as Record<string, unknown>;

  test('POST com o escopo e o motivo aparado; sem exceção nem índice: chaves ausentes; 201', async () => {
    const buscar = fetchFalso({ status: 201, corpo: CRIADO });
    const r = await cliente(buscar).pedirReajuste({ ...ESCOPO, motivo: `  ${MOTIVO}\n ` });
    expect(urlDe(buscar)).toBe('/api/central/reajustes');
    expect(initDe(buscar).method).toBe('POST');
    expect(corpoEnviado(buscar)).toEqual({ ...ESCOPO, motivo: MOTIVO });
    expect(Object.keys(corpoEnviado(buscar))).toEqual([
      'percentualBp',
      'incluiNacional',
      'componentes',
      'incluiPontosBase',
      'motivo',
    ]);
    expect(r).toEqual({ ok: true, valor: CRIADO });
  });

  test('exceção e índice aparados; listas do escopo como vieram; chave extra não vai', async () => {
    const buscar = fetchFalso({
      status: 201,
      corpo: { ...CRIADO, percentualBp: 3000, acimaDoLimite: true },
    });
    const pedido = {
      ...ESCOPO,
      percentualBp: 3000,
      tiposParceiro: ['guincho'],
      regioes: ['sul'],
      motivo: MOTIVO,
      motivoExcecao: '  Exceção fictícia do pedido  ',
      indiceReferencia: '  IPCA de 12 meses ',
      extra: 'não vai',
    };
    const r = await cliente(buscar).pedirReajuste(pedido);
    expect(corpoEnviado(buscar)).toEqual({
      percentualBp: 3000,
      tiposParceiro: ['guincho'],
      regioes: ['sul'],
      incluiNacional: true,
      componentes: ['base', 'por_km'],
      incluiPontosBase: false,
      motivo: MOTIVO,
      motivoExcecao: 'Exceção fictícia do pedido',
      indiceReferencia: 'IPCA de 12 meses',
    });
    expect(r.ok).toBe(true);
  });

  test.each([
    ['motivo curto', { motivo: 'curto' }],
    ['motivo com controle', { motivo: 'Motivo fictício\u0007 do pedido' }],
    ['motivo com UTF-16 malformado', { motivo: 'Motivo fictício \uD800 do pedido' }],
    ['motivo longo (501 code points)', { motivo: '😀'.repeat(501) }],
    ['exceção vazia', { motivoExcecao: '   ' }],
    ['exceção curta', { motivoExcecao: 'curta' }],
    ['índice vazio (a chave deve sair)', { indiceReferencia: '  ' }],
    ['índice com quebra de linha', { indiceReferencia: 'IPCA\n12 meses' }],
    ['índice longo', { indiceReferencia: 'x'.repeat(101) }],
    ['percentual zero', { percentualBp: 0 }],
    ['lista vazia', { ufs: [] }],
  ])('%s: requisicao_invalida, sem chamar a API', async (_nome, troca) => {
    const buscar = fetchFalso({ status: 201, corpo: CRIADO });
    const corpo = { ...ESCOPO, motivo: MOTIVO, ...troca } as Parameters<
      ReturnType<typeof cliente>['pedirReajuste']
    >[0];
    expect(await cliente(buscar).pedirReajuste(corpo)).toEqual({
      ok: false,
      erro: { status: null, codigo: 'requisicao_invalida' },
    });
    expect(buscar).not.toHaveBeenCalled();
  });

  test('só o 201 com o lote conferido vale (200, ou percentual diferente: resposta inválida)', async () => {
    const pedido = { ...ESCOPO, motivo: MOTIVO };
    expect(await cliente(fetchFalso({ status: 200, corpo: CRIADO })).pedirReajuste(pedido)).toEqual(
      { ok: false, erro: { status: 200, codigo: 'resposta_invalida' } },
    );
    expect(
      await cliente(
        fetchFalso({ status: 201, corpo: { ...CRIADO, percentualBp: 551 } }),
      ).pedirReajuste(pedido),
    ).toEqual({ ok: false, erro: { status: 201, codigo: 'resposta_invalida' } });
  });

  test.each([
    [401, 'otp_recente_exigido'],
    [403, 'acesso_negado'],
    [409, 'pedido_em_aberto'],
    [409, 'valor_a_definir'],
    [409, 'regra_futura'],
    [422, 'escopo_vazio'],
    [422, 'nada_a_alterar'],
    [422, 'motivo_excecao_exigido'],
    [422, 'dados_invalidos'],
  ])('%i %s: o código da API, nunca a mensagem', async (status, codigo) => {
    const buscar = fetchFalso({ status, corpo: corpoErroFicticio(codigo, 'Texto da API.') });
    expect(await cliente(buscar).pedirReajuste({ ...ESCOPO, motivo: MOTIVO })).toEqual({
      ok: false,
      erro: { status, codigo },
    });
  });
});

describe('decisão do lote (★ aprovação, rejeição e cancelamento, etapa 9-4a)', () => {
  const ID = REAJUSTE_FICTICIO.id;
  const MOTIVO = 'Motivo fictício da decisão';
  const APROVADO = {
    id: ID,
    regrasAfetadas: 2,
    inicioEfetivo: '2026-12-01T11:00:00.000Z',
    regras: REAJUSTE_APROVADO_DETALHE_FICTICIO.regras,
  };
  const corpoEnviado = (buscar: ReturnType<typeof vi.fn>) =>
    JSON.parse(initDe(buscar).body as string) as Record<string, unknown>;

  test('aprovar: POST com o id em minúsculas e só o motivo, aparado; 200 conferido', async () => {
    const buscar = fetchFalso({ status: 200, corpo: { ...APROVADO, id: ID.toUpperCase() } });
    const r = await cliente(buscar).aprovarReajuste(ID.toUpperCase(), {
      motivo: `  ${MOTIVO}\n `,
      extra: 'não vai',
    } as { motivo: string });
    expect(urlDe(buscar)).toBe(`/api/central/reajustes/${ID}/aprovacao`);
    expect(initDe(buscar).method).toBe('POST');
    expect(corpoEnviado(buscar)).toEqual({ motivo: MOTIVO });
    expect(r).toEqual({ ok: true, valor: APROVADO });
  });

  test.each([
    ['rejeicao', 'rejeicao'],
    ['cancelamento', 'cancelamento'],
  ] as const)('%s: POST …/%s com o motivo aparado; só o 204 vale', async (como, segmento) => {
    const buscar = fetchFalso({ status: 204 });
    const r = await cliente(buscar).encerrarReajuste(ID.toUpperCase(), como, {
      motivo: `\t${MOTIVO}  `,
    });
    expect(urlDe(buscar)).toBe(`/api/central/reajustes/${ID}/${segmento}`);
    expect(initDe(buscar).method).toBe('POST');
    expect(corpoEnviado(buscar)).toEqual({ motivo: MOTIVO });
    expect(r).toEqual({ ok: true, valor: undefined });
    // 200 (com ou sem corpo) e 201 não valem: resposta inválida.
    for (const status of [200, 201]) {
      expect(
        await cliente(fetchFalso({ status, corpo: {} })).encerrarReajuste(ID, como, {
          motivo: MOTIVO,
        }),
      ).toEqual({ ok: false, erro: { status, codigo: 'resposta_invalida' } });
    }
  });

  test('aprovar: só o 200 com o lote conferido vale (204, 201, outro id ou regra inválida: resposta inválida)', async () => {
    const aprovar = (r: { status: number; corpo?: unknown }) =>
      cliente(fetchFalso(r)).aprovarReajuste(ID, { motivo: MOTIVO });
    expect(await aprovar({ status: 204 })).toEqual({
      ok: false,
      erro: { status: 204, codigo: 'resposta_invalida' },
    });
    expect(await aprovar({ status: 201, corpo: APROVADO })).toEqual({
      ok: false,
      erro: { status: 201, codigo: 'resposta_invalida' },
    });
    expect(await aprovar({ status: 200, corpo: { ...APROVADO, id: uuidFicticio(2) } })).toEqual({
      ok: false,
      erro: { status: 200, codigo: 'resposta_invalida' },
    });
    expect(
      await aprovar({ status: 200, corpo: { ...APROVADO, regras: [{ regraId: 'x' }] } }),
    ).toEqual({ ok: false, erro: { status: 200, codigo: 'resposta_invalida' } });
  });

  test.each([
    ['motivo curto', 'curto'],
    ['motivo só com espaços', '          '],
    ['motivo com controle', 'Motivo fictício\u0007 da decisão'],
    ['motivo com UTF-16 malformado', 'Motivo fictício \uD800 da decisão'],
    ['motivo longo (501 code points)', '😀'.repeat(501)],
  ])('%s: requisicao_invalida nas três, sem chamar a API', async (_nome, motivo) => {
    const buscar = fetchFalso({ status: 204 });
    const c = cliente(buscar);
    const invalida = { ok: false, erro: { status: null, codigo: 'requisicao_invalida' } };
    expect(await c.aprovarReajuste(ID, { motivo })).toEqual(invalida);
    expect(await c.encerrarReajuste(ID, 'rejeicao', { motivo })).toEqual(invalida);
    expect(await c.encerrarReajuste(ID, 'cancelamento', { motivo })).toEqual(invalida);
    expect(buscar).not.toHaveBeenCalled();
  });

  test('defesa antes da rede: id fora do formato (nao_encontrado) e segmento desconhecido', async () => {
    const buscar = fetchFalso({ status: 204 });
    const c = cliente(buscar);
    for (const id of ['../reajustes', '', 'x', `${ID}/aprovacao`]) {
      const naoEncontrado = { ok: false, erro: { status: null, codigo: 'nao_encontrado' } };
      expect(await c.aprovarReajuste(id, { motivo: MOTIVO })).toEqual(naoEncontrado);
      expect(await c.encerrarReajuste(id, 'cancelamento', { motivo: MOTIVO })).toEqual(
        naoEncontrado,
      );
    }
    expect(await c.encerrarReajuste(ID, 'aprovacao' as 'rejeicao', { motivo: MOTIVO })).toEqual({
      ok: false,
      erro: { status: null, codigo: 'requisicao_invalida' },
    });
    expect(buscar).not.toHaveBeenCalled();
  });

  test.each([
    [401, 'otp_recente_exigido'],
    [403, 'acesso_negado'],
    [403, 'acao_sobre_si_mesmo'],
    [404, 'nao_encontrado'],
    [409, 'ja_decidido'],
    [409, 'valor_a_definir'],
    [409, 'regra_futura'],
    [409, 'tente_novamente'],
    [422, 'escopo_vazio'],
    [422, 'nada_a_alterar'],
    [422, 'dados_invalidos'],
  ])('%i %s: o código da API, nunca a mensagem', async (status, codigo) => {
    const buscar = fetchFalso({ status, corpo: corpoErroFicticio(codigo, 'Texto da API.') });
    expect(await cliente(buscar).aprovarReajuste(ID, { motivo: MOTIVO })).toEqual({
      ok: false,
      erro: { status, codigo },
    });
  });
});
