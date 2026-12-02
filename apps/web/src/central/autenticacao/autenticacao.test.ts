import { describe, expect, test } from 'vitest';
import { opcoesOidc } from '../../autenticacao/oidc.ts';
import { lerConfigKeycloak } from '../../autenticacao/config.ts';
import { EU_FICTICIO } from '../../testes/central.ts';
import { acessoDoEu } from './acesso.ts';
import { CLIENT_CENTRAL_PADRAO, lerConfigCentral } from './config.ts';
import { destinoSeguroCentral, opcoesOidcCentral } from './oidc.ts';

const ORIGEM = 'http://localhost:5173';

describe('lerConfigCentral', () => {
  test('padrão: client safetycar-central, com o endereço e o realm do app', () => {
    expect(lerConfigCentral({})).toEqual({
      url: 'http://localhost:8180',
      realm: 'safetycar-dev',
      clientId: CLIENT_CENTRAL_PADRAO,
    });
  });

  test('VITE_KEYCLOAK_CENTRAL_CLIENT_ID e os do app (porta de outro ambiente)', () => {
    expect(
      lerConfigCentral({
        VITE_KEYCLOAK_URL: 'http://localhost:8080/',
        VITE_KEYCLOAK_REALM: 'outro-realm',
        VITE_KEYCLOAK_CENTRAL_CLIENT_ID: ' central-de-teste ',
      }),
    ).toEqual({ url: 'http://localhost:8080', realm: 'outro-realm', clientId: 'central-de-teste' });
  });

  test('variável vazia: o padrão', () => {
    expect(lerConfigCentral({ VITE_KEYCLOAK_CENTRAL_CLIENT_ID: '  ' }).clientId).toBe(
      CLIENT_CENTRAL_PADRAO,
    );
  });
});

describe('opcoesOidcCentral', () => {
  const opcoes = opcoesOidcCentral(lerConfigCentral({}), ORIGEM);

  test('client e URIs registrados no realm para o safetycar-central', () => {
    expect(opcoes).toMatchObject({
      authority: 'http://localhost:8180/realms/safetycar-dev',
      client_id: 'safetycar-central',
      redirect_uri: `${ORIGEM}/central/entrando`,
      silent_redirect_uri: `${ORIGEM}/renovar-sessao.html`,
      post_logout_redirect_uri: `${ORIGEM}/central`,
      response_type: 'code',
      scope: 'openid',
      automaticSilentRenew: true,
      monitorSession: false,
      loadUserInfo: false,
    });
  });

  test('acr "otp" em todo pedido (inclusive o silencioso)', () => {
    expect(opcoes.acr_values).toBe('otp');
  });

  test('a mesma página de renovação do app, que serve aos dois clients', () => {
    const app = opcoesOidc(lerConfigKeycloak({}), ORIGEM);
    expect(opcoes.silent_redirect_uri).toBe(app.silent_redirect_uri);
    expect(opcoes.client_id).not.toBe(app.client_id);
  });

  test('tokens em memória; state com prefixo próprio, diferente do app', () => {
    // Os stores são instâncias; o prefixo fica no campo interno do WebStorageStateStore.
    const prefixo = (store: unknown) =>
      (store as { _prefix?: string } | undefined)?._prefix ?? 'sem prefixo';
    const app = opcoesOidc(lerConfigKeycloak({}), ORIGEM);
    expect(prefixo(opcoes.stateStore)).toBe('safetycar.central.oidc.');
    expect(prefixo(opcoes.stateStore)).not.toBe(prefixo(app.stateStore));
    const store = (opcoes.userStore as unknown as { _store?: unknown })._store;
    expect(store).not.toBe(window.localStorage);
    expect(store).not.toBe(window.sessionStorage);
  });
});

describe('destinoSeguroCentral', () => {
  test.each([
    ['/central', '/central'],
    ['/central/operadores', '/central/operadores'],
    ['/central/operadores?pagina=2', '/central/operadores?pagina=2'],
    ['/central?x=1', '/central?x=1'],
    ['/central/entrando', '/central'],
    ['/central/entrando?code=x', '/central'],
    ['/tomador', '/central'],
    ['/', '/central'],
    ['/centralx', '/central'],
    ['//exemplo.invalid/central', '/central'],
    ['/\\exemplo.invalid', '/central'],
    ['https://exemplo.invalid/central', '/central'],
    [undefined, '/central'],
    [42, '/central'],
  ])('%j → %s', (destino, esperado) => {
    expect(destinoSeguroCentral(destino)).toBe(esperado);
  });
});

describe('acessoDoEu', () => {
  const agora = new Date('2026-12-02T12:00:00.000Z');

  test('200: liberado, com o /eu e o momento da verificação', () => {
    expect(acessoDoEu({ ok: true, valor: EU_FICTICIO }, agora)).toEqual({
      tipo: 'liberado',
      eu: EU_FICTICIO,
      verificadoEm: agora,
    });
  });

  test.each([
    [{ status: 403, codigo: 'acesso_negado' }, { tipo: 'restrito' }],
    [{ status: 403, codigo: 'desconhecido' }, { tipo: 'restrito' }],
    [{ status: 401, codigo: 'segundo_fator_exigido' }, { tipo: 'segundo_fator' }],
    [{ status: 401, codigo: 'token_invalido' }, { tipo: 'anonimo' }],
    [{ status: null, codigo: 'sem_sessao' }, { tipo: 'anonimo' }],
  ])('%j → %j', (erro, esperado) => {
    expect(acessoDoEu({ ok: false, erro }, agora)).toEqual(esperado);
  });

  test.each([
    { status: 503, codigo: 'servico_indisponivel' },
    { status: null, codigo: 'rede' },
    { status: 200, codigo: 'resposta_invalida' },
    { status: 429, codigo: 'limite_excedido', esperaSegundos: 10 },
  ])('%j → indisponível, com o erro (para o texto do catálogo)', (erro) => {
    expect(acessoDoEu({ ok: false, erro }, agora)).toEqual({ tipo: 'indisponivel', erro });
  });
});
