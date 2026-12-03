// Página de retorno do Keycloak para os fluxos que NÃO trocam de página:
// - renovação silenciosa (iframe oculto, prompt=none), do app e da Central;
// - confirmação do código por popup (step-up da Central, etapa 6).
// Ela só repassa a URL de retorno à janela que a abriu (postMessage para a própria origem ou,
// se o popup perdeu o opener, BroadcastChannel); quem troca o código pelo token é o gerenciador
// daquela janela, com o client e o verificador PKCE dele. Nada é guardado aqui.
import { UserManager } from 'oidc-client-ts';
import { lerConfigKeycloak } from './autenticacao/config.ts';
import { opcoesOidc } from './autenticacao/oidc.ts';

const gerenciador = new UserManager(opcoesOidc(lerConfigKeycloak(), window.location.origin));

// No iframe, a janela-pai é outra; no popup, esta é a janela de topo.
const dentroDeIframe = window.parent !== window;

void (
  dentroDeIframe ? gerenciador.signinSilentCallback() : gerenciador.signinPopupCallback()
).catch(() => {
  // Nada a mostrar: a janela do app trata a falha (tempo esgotado, cancelamento).
});
