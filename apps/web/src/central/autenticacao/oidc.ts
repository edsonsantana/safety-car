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
/** OTP recente das ações ★ (a API exige auth_time de até 600 s). */
export const MAX_AGE_CODIGO_S = 600;

/**
 * Resultado da confirmação do código (step-up) por popup:
 * - confirmado: token novo, da MESMA conta (sub igual ao da sessão);
 * - outra_conta: o popup voltou com outro sub; a sessão local deve ser descartada;
 * - bloqueado: o navegador não abriu a janela;
 * - cancelado: o operador cancelou (ou passou o tempo-limite);
 * - falhou: qualquer outra falha do Keycloak ou do retorno.
 */
export type ResultadoCodigo =
  | { resultado: 'confirmado'; token: string }
  | { resultado: 'outra_conta' | 'bloqueado' | 'cancelado' | 'falhou' };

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
    // O popup do step-up volta à MESMA página da renovação (já registrada no realm): ela só
    // repassa a URL à janela que abriu o popup (postMessage ou BroadcastChannel).
    popup_redirect_uri: `${origem}${CAMINHO_RENOVACAO}`,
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
  /**
   * Step-up por POPUP (max_age=600, acr_values=otp). O window.open acontece de forma SÍNCRONA
   * dentro desta chamada (sem await antes): chame direto do clique, para o navegador não
   * bloquear. O código volta à janela que abriu o popup, que troca pelo token (PKCE); o token
   * fica só na memória desta janela.
   */
  confirmarCodigo: (sinal: AbortSignal) => Promise<ResultadoCodigo>;
  /** Alternativa por redirect (popup bloqueado): sai da página e volta ao destino. */
  confirmarCodigoNestaJanela: (destino: string) => Promise<void>;
  /** Descarta a sessão local (token em memória), sem ir ao Keycloak. */
  descartarSessaoLocal: () => Promise<void>;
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
  // Conta (sub) da sessão desta janela, para conferir o retorno do popup do step-up.
  let subSessao: string | undefined;
  // Popup do step-up pendente: o userLoaded que ele dispara NÃO é publicado (a conta ainda não
  // foi conferida). O token só chega ao provedor pelo resultado, depois da comparação.
  let popupPendente = false;
  // Conta trocada no popup: o id_token DELA, só em memória e só para o "Sair" (id_token_hint).
  // Sem a dica, o Keycloak pede confirmação e a outra conta pode ficar logada no navegador.
  let idTokenParaSair: string | undefined;
  const lembrar = (usuario: User | null | undefined) => {
    if (usuario) subSessao = usuario.profile.sub;
    return usuario;
  };

  return {
    restaurar() {
      restauracao ??= gerenciador.signinSilent().then(
        (usuario) => lembrar(usuario)?.access_token,
        () => undefined,
      );
      return restauracao;
    },

    concluirEntrada() {
      conclusao ??= gerenciador.signinRedirectCallback().then((usuario) => {
        lembrar(usuario);
        return { token: usuario.access_token, destino: destinoDoEstado(usuario) };
      });
      return conclusao;
    },

    entrar(destino) {
      return gerenciador.signinRedirect({ state: { destino: destinoSeguroCentral(destino) } });
    },

    async sair() {
      const dica = idTokenParaSair;
      idTokenParaSair = undefined;
      try {
        await gerenciador.signoutRedirect(dica === undefined ? undefined : { id_token_hint: dica });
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

    confirmarCodigo(sinal) {
      // A conta é lida ANTES (o popup dispara userLoaded com o usuário novo).
      const anterior = subSessao;
      popupPendente = true;
      // Sem await antes: o signinPopup abre a janela de forma síncrona.
      return gerenciador
        .signinPopup({
          max_age: MAX_AGE_CODIGO_S,
          acr_values: ACR_CENTRAL,
          popupSignal: sinal,
        })
        .then(
          (usuario): ResultadoCodigo => {
            if (anterior === undefined || usuario.profile.sub !== anterior) {
              idTokenParaSair = usuario.id_token;
              return { resultado: 'outra_conta' };
            }
            return { resultado: 'confirmado', token: usuario.access_token };
          },
          (erro: unknown): ResultadoCodigo => {
            if (sinal.aborted) return { resultado: 'cancelado' };
            const mensagem = erro instanceof Error ? erro.message : '';
            // window.open devolveu nulo: o oidc-client-ts falha ao navegar a janela.
            if (/disposed window|blocked/i.test(mensagem)) return { resultado: 'bloqueado' };
            if (/closed/i.test(mensagem)) return { resultado: 'cancelado' };
            return { resultado: 'falhou' };
          },
        )
        .finally(() => {
          popupPendente = false;
        });
    },

    confirmarCodigoNestaJanela(destino) {
      return gerenciador.signinRedirect({
        max_age: MAX_AGE_CODIGO_S,
        acr_values: ACR_CENTRAL,
        state: { destino: destinoSeguroCentral(destino) },
      });
    },

    async descartarSessaoLocal() {
      subSessao = undefined;
      await gerenciador.removeUser();
    },

    aoMudarToken(aviso) {
      const carregado = (usuario: User) => {
        // O usuário do popup ainda não foi conferido: quem publica é o resultado.
        if (popupPendente) return;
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
