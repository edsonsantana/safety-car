import {
  InMemoryWebStorage,
  type User,
  UserManager,
  type UserManagerSettings,
  WebStorageStateStore,
} from 'oidc-client-ts';
import { CAMINHO_RENOVACAO } from '../../autenticacao/oidc.ts';
import { destinoSeguro } from '../../autenticacao/tipos.ts';
import type { ConfigCentral } from './config.ts';

/** Início da Central e retorno do Keycloak (iguais às URIs do client safetycar-central). */
export const CAMINHO_CENTRAL = '/central';
export const CAMINHO_RETORNO_CENTRAL = '/central/entrando';
/** Nível exigido pela API em /central (KEYCLOAK_CENTRAL_ACR): senha + código do autenticador. */
export const ACR_CENTRAL = 'otp';

/**
 * Destino depois do login: só caminho interno DA CENTRAL. Qualquer outra coisa (outra área do
 * app, outro domínio, "//", "/\", o próprio retorno) vira /central.
 */
export function destinoSeguroCentral(destino: unknown): string {
  const seguro = destinoSeguro(destino);
  const daCentral =
    seguro === CAMINHO_CENTRAL ||
    seguro.startsWith(`${CAMINHO_CENTRAL}/`) ||
    seguro.startsWith(`${CAMINHO_CENTRAL}?`);
  if (!daCentral) return CAMINHO_CENTRAL;
  const caminho = seguro.split(/[?#]/)[0] ?? '';
  return caminho === CAMINHO_RETORNO_CENTRAL ? CAMINHO_CENTRAL : seguro;
}

/**
 * oidc-client-ts da Central: Authorization Code com PKCE S256, client público, sem segredo.
 * Igual ao do app, com três diferenças: o client, o acr "otp" explícito em todo pedido
 * (inclusive o silencioso) e o prefixo próprio do stateStore (os dois clients convivem na
 * mesma origem sem colidir).
 * - Tokens só em memória (InMemoryWebStorage): nunca localStorage nem sessionStorage.
 * - O sessionStorage guarda só state, nonce e verificador PKCE durante a ida ao Keycloak.
 * - /renovar-sessao.html serve aos dois clients: o callback silencioso só repassa a URL para a
 *   janela que o abriu, e quem troca o código é o gerenciador que pediu.
 */
export function opcoesOidcCentral(config: ConfigCentral, origem: string): UserManagerSettings {
  return {
    authority: `${config.url}/realms/${encodeURIComponent(config.realm)}`,
    client_id: config.clientId,
    redirect_uri: `${origem}${CAMINHO_RETORNO_CENTRAL}`,
    silent_redirect_uri: `${origem}${CAMINHO_RENOVACAO}`,
    post_logout_redirect_uri: `${origem}${CAMINHO_CENTRAL}`,
    response_type: 'code',
    scope: 'openid',
    acr_values: ACR_CENTRAL,
    ui_locales: 'pt-BR',
    userStore: new WebStorageStateStore({ store: new InMemoryWebStorage() }),
    stateStore: new WebStorageStateStore({
      store: window.sessionStorage,
      prefix: 'safetycar.central.oidc.',
    }),
    automaticSilentRenew: true,
    monitorSession: false,
    loadUserInfo: false,
    silentRequestTimeoutInSeconds: 5,
  };
}

/** Operações de autenticação da Central (os testes trocam por um falso). */
export interface ServicoAutenticacaoCentral {
  /** Recupera a sessão depois de um F5 (iframe, prompt=none). Token ou undefined. */
  restaurar: () => Promise<string | undefined>;
  /** Trata o retorno do Keycloak em /central/entrando: token e destino (já validado). */
  concluirEntrada: () => Promise<{ token: string; destino: string }>;
  entrar: (destino: string) => Promise<void>;
  /** Encerra a sessão no Keycloak (SSO inteiro, decidido) e volta para /central. */
  sair: () => Promise<void>;
  /** Renovação silenciosa sob demanda (refresh token ou iframe). Token novo ou undefined. */
  renovar: () => Promise<string | undefined>;
  /** Avisa quando o token muda (renovado, expirado ou removido). Devolve o cancelamento. */
  aoMudarToken: (aviso: (token: string | undefined) => void) => () => void;
}

function destinoDoEstado(usuario: User): string {
  const estado = usuario.state;
  const destino =
    typeof estado === 'object' && estado !== null && 'destino' in estado
      ? estado.destino
      : undefined;
  return destinoSeguroCentral(destino);
}

export function criarServicoOidcCentral(
  config: ConfigCentral,
  origem: string = window.location.origin,
): ServicoAutenticacaoCentral {
  const gerenciador = new UserManager(opcoesOidcCentral(config, origem));

  // StrictMode roda os efeitos duas vezes: cada ida e volta roda uma vez só.
  let restauracao: Promise<string | undefined> | undefined;
  let conclusao: Promise<{ token: string; destino: string }> | undefined;
  // Várias chamadas com 401 ao mesmo tempo dividem a mesma renovação.
  let renovacao: Promise<string | undefined> | undefined;

  return {
    restaurar() {
      restauracao ??= gerenciador.signinSilent().then(
        (usuario) => usuario?.access_token,
        () => undefined,
      );
      return restauracao;
    },

    concluirEntrada() {
      conclusao ??= gerenciador
        .signinRedirectCallback()
        .then((usuario) => ({ token: usuario.access_token, destino: destinoDoEstado(usuario) }));
      return conclusao;
    },

    entrar(destino) {
      return gerenciador.signinRedirect({ state: { destino: destinoSeguroCentral(destino) } });
    },

    async sair() {
      try {
        await gerenciador.signoutRedirect();
      } catch {
        await gerenciador.removeUser();
        window.location.assign(CAMINHO_CENTRAL);
      }
    },

    renovar() {
      renovacao ??= gerenciador
        .signinSilent()
        .then(
          (usuario) => usuario?.access_token,
          () => undefined,
        )
        .finally(() => {
          renovacao = undefined;
        });
      return renovacao;
    },

    aoMudarToken(aviso) {
      const carregado = (usuario: User) => {
        aviso(usuario.access_token);
      };
      const removido = () => {
        aviso(undefined);
      };
      const expirado = () => {
        void gerenciador.removeUser();
      };
      gerenciador.events.addUserLoaded(carregado);
      gerenciador.events.addUserUnloaded(removido);
      gerenciador.events.addAccessTokenExpired(expirado);
      return () => {
        gerenciador.events.removeUserLoaded(carregado);
        gerenciador.events.removeUserUnloaded(removido);
        gerenciador.events.removeAccessTokenExpired(expirado);
      };
    },
  };
}
