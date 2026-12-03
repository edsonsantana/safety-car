import { UserManager } from 'oidc-client-ts';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { uuidFicticio } from '../../testes/central.ts';
import { criarServicoOidcCentral, opcoesOidcCentral } from './oidc.ts';

// Serviço OIDC da Central com o UserManager REAL; o Keycloak é simulado (fetch e window.open).
// Subs e tokens fictícios.

const CONFIG = {
  url: 'https://auth.exemplo.invalid',
  realm: 'realm-ficticio',
  clientId: 'cliente',
};
const ORIGEM = window.location.origin;
const SUB = uuidFicticio(0x5b1);
const OUTRO_SUB = uuidFicticio(0x5b2);

const usuario = (sub: string, token: string, idToken = `id-${token}`) =>
  ({
    profile: { sub },
    access_token: token,
    id_token: idToken,
    state: undefined,
  }) as unknown as Awaited<ReturnType<UserManager['signinPopup']>>;

afterEach(() => {
  vi.restoreAllMocks();
});

/** Serviço com uma sessão já restaurada (sub conhecido), como depois de um F5. */
async function servicoComSessao(sub = SUB) {
  vi.spyOn(UserManager.prototype, 'signinSilent').mockResolvedValue(usuario(sub, 'token-inicial'));
  const servico = criarServicoOidcCentral(CONFIG, ORIGEM);
  expect(await servico.restaurar()).toBe('token-inicial');
  return servico;
}

describe('opções', () => {
  test('o popup volta à página da renovação (já registrada no realm)', () => {
    expect(opcoesOidcCentral(CONFIG, ORIGEM).popup_redirect_uri).toBe(
      `${ORIGEM}/renovar-sessao.html`,
    );
  });
});

describe('confirmarCodigo (popup)', () => {
  test('chama o signinPopup de forma SÍNCRONA, com max_age=600, acr_values=otp e o sinal', async () => {
    const servico = await servicoComSessao();
    const popup = vi
      .spyOn(UserManager.prototype, 'signinPopup')
      .mockResolvedValue(usuario(SUB, 'token-novo'));
    const sinal = new AbortController().signal;
    const promessa = servico.confirmarCodigo(sinal);
    // Sem await: a chamada já aconteceu (o window.open fica dentro do clique).
    expect(popup).toHaveBeenCalledOnce();
    expect(popup).toHaveBeenCalledWith({ max_age: 600, acr_values: 'otp', popupSignal: sinal });
    expect(await promessa).toEqual({ resultado: 'confirmado', token: 'token-novo' });
  });

  test('outra conta no popup (sub diferente): outra_conta, sem token', async () => {
    const servico = await servicoComSessao();
    vi.spyOn(UserManager.prototype, 'signinPopup').mockResolvedValue(
      usuario(OUTRO_SUB, 'token-de-outra-conta'),
    );
    expect(await servico.confirmarCodigo(new AbortController().signal)).toEqual({
      resultado: 'outra_conta',
    });
  });

  test('sem sessão conhecida: também outra_conta (não dá para conferir)', async () => {
    const servico = criarServicoOidcCentral(CONFIG, ORIGEM);
    vi.spyOn(UserManager.prototype, 'signinPopup').mockResolvedValue(usuario(SUB, 'token'));
    expect((await servico.confirmarCodigo(new AbortController().signal)).resultado).toBe(
      'outra_conta',
    );
  });

  test('o window.open REAL acontece dentro da chamada; janela bloqueada (nula): bloqueado', async () => {
    const servico = await servicoComSessao();
    // Metadados fictícios do Keycloak (a biblioteca os lê antes de navegar o popup).
    vi.stubGlobal('fetch', () =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            issuer: `${CONFIG.url}/realms/${CONFIG.realm}`,
            authorization_endpoint: `${CONFIG.url}/realms/${CONFIG.realm}/protocol/openid-connect/auth`,
            token_endpoint: `${CONFIG.url}/realms/${CONFIG.realm}/protocol/openid-connect/token`,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    );
    const abrir = vi.spyOn(window, 'open').mockReturnValue(null);
    const promessa = servico.confirmarCodigo(new AbortController().signal);
    expect(abrir).toHaveBeenCalledOnce();
    expect(await promessa).toEqual({ resultado: 'bloqueado' });
  });

  test('cancelado pelo sinal (botão "Cancelar" ou tempo-limite): cancelado', async () => {
    const servico = await servicoComSessao();
    const controle = new AbortController();
    vi.spyOn(UserManager.prototype, 'signinPopup').mockImplementation(
      () =>
        new Promise((_resolver, rejeitar) => {
          controle.signal.addEventListener('abort', () => {
            rejeitar(new Error('Popup aborted'));
          });
        }),
    );
    const promessa = servico.confirmarCodigo(controle.signal);
    controle.abort();
    expect(await promessa).toEqual({ resultado: 'cancelado' });
  });

  test('outras falhas do Keycloak: falhou', async () => {
    const servico = await servicoComSessao();
    vi.spyOn(UserManager.prototype, 'signinPopup').mockRejectedValue(new Error('access_denied'));
    expect(await servico.confirmarCodigo(new AbortController().signal)).toEqual({
      resultado: 'falhou',
    });
  });
});

describe('confirmarCodigoNestaJanela (redirect) e descarte', () => {
  test('redirect com max_age=600, acr_values=otp e o destino (só /central…)', async () => {
    const servico = criarServicoOidcCentral(CONFIG, ORIGEM);
    const redirect = vi.spyOn(UserManager.prototype, 'signinRedirect').mockResolvedValue();
    const destino = `/central/operadores/${uuidFicticio(1)}?pagina=2&conceder=analisar_cadastros`;
    await servico.confirmarCodigoNestaJanela(destino);
    expect(redirect).toHaveBeenCalledWith({
      max_age: 600,
      acr_values: 'otp',
      state: { destino },
    });
    await servico.confirmarCodigoNestaJanela('https://exemplo.invalid/fora');
    expect(redirect).toHaveBeenLastCalledWith(
      expect.objectContaining({ state: { destino: '/central' } }),
    );
  });

  test('descartarSessaoLocal remove o usuário da memória e esquece a conta', async () => {
    const servico = await servicoComSessao();
    const remover = vi.spyOn(UserManager.prototype, 'removeUser').mockResolvedValue();
    await servico.descartarSessaoLocal();
    expect(remover).toHaveBeenCalledOnce();
    vi.spyOn(UserManager.prototype, 'signinPopup').mockResolvedValue(usuario(SUB, 'token'));
    expect((await servico.confirmarCodigo(new AbortController().signal)).resultado).toBe(
      'outra_conta',
    );
  });
});

describe('conta trocada no popup: o token só é publicado depois da comparação', () => {
  /** signinPopup que, como o real, dispara userLoaded ANTES de resolver. Guarda o gerenciador. */
  const usado: { gerenciador?: UserManager } = {};
  function popupQueCarrega(sub: string, token: string, idToken?: string) {
    return vi.spyOn(UserManager.prototype, 'signinPopup').mockImplementation(async function (
      this: UserManager,
    ) {
      usado.gerenciador = this;
      const novo = usuario(sub, token, idToken);
      await this.events.load(novo);
      return novo;
    });
  }

  test('outra conta: o userLoaded do popup NÃO chega ao aviso de token', async () => {
    const servico = await servicoComSessao();
    const aviso = vi.fn();
    servico.aoMudarToken(aviso);
    popupQueCarrega(OUTRO_SUB, 'token-de-outra-conta');
    expect((await servico.confirmarCodigo(new AbortController().signal)).resultado).toBe(
      'outra_conta',
    );
    expect(aviso).not.toHaveBeenCalledWith('token-de-outra-conta');
  });

  test('mesma conta: o token vem pelo resultado; o userLoaded do popup também não é publicado', async () => {
    const servico = await servicoComSessao();
    const aviso = vi.fn();
    servico.aoMudarToken(aviso);
    popupQueCarrega(SUB, 'token-novo');
    expect(await servico.confirmarCodigo(new AbortController().signal)).toEqual({
      resultado: 'confirmado',
      token: 'token-novo',
    });
    expect(aviso).not.toHaveBeenCalled();
  });

  test('depois do popup, um userLoaded comum (renovação) volta a ser publicado', async () => {
    const servico = await servicoComSessao();
    const aviso = vi.fn();
    servico.aoMudarToken(aviso);
    popupQueCarrega(SUB, 'token-novo');
    await servico.confirmarCodigo(new AbortController().signal);
    const gerenciador = usado.gerenciador;
    if (gerenciador === undefined) throw new Error('o popup simulado não rodou');
    await gerenciador.events.load(usuario(SUB, 'token-renovado'));
    expect(aviso).toHaveBeenCalledWith('token-renovado');
  });
});

describe('"Sair" depois da conta trocada', () => {
  test('usa o id_token da OUTRA conta como id_token_hint (o Keycloak encerra aquela sessão)', async () => {
    const servico = await servicoComSessao();
    vi.spyOn(UserManager.prototype, 'signinPopup').mockResolvedValue(
      usuario(OUTRO_SUB, 'token-de-outra-conta', 'id-token-ficticio-outra-conta'),
    );
    vi.spyOn(UserManager.prototype, 'removeUser').mockResolvedValue();
    const sair = vi.spyOn(UserManager.prototype, 'signoutRedirect').mockResolvedValue();
    await servico.confirmarCodigo(new AbortController().signal);
    await servico.descartarSessaoLocal();
    await servico.sair();
    expect(sair).toHaveBeenCalledWith({ id_token_hint: 'id-token-ficticio-outra-conta' });
    // A dica é usada uma vez só e esquecida.
    await servico.sair();
    expect(sair).toHaveBeenLastCalledWith(undefined);
  });

  test('saída comum: sem dica (o oidc-client-ts usa o id_token do usuário guardado)', async () => {
    const servico = await servicoComSessao();
    const sair = vi.spyOn(UserManager.prototype, 'signoutRedirect').mockResolvedValue();
    await servico.sair();
    expect(sair).toHaveBeenCalledWith(undefined);
  });
});
