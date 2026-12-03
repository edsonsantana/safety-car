import { afterEach, beforeEach, expect, test, vi } from 'vitest';

// A página /renovar-sessao.html serve aos dois clients (safetycar-web e safetycar-central) e a
// dois fluxos: a renovação silenciosa (iframe) e a confirmação do código por popup (step-up).
// Ela só repassa a URL de retorno; quem troca o código pelo token é a janela que a abriu, com o
// client e o verificador PKCE dela. Valores fictícios.

const RETORNO = '/renovar-sessao.html?code=codigo-ficticio&state=estado-ficticio';
const mensagem = () => ({
  source: 'oidc-client',
  url: `${window.location.origin}${RETORNO}`,
  keepOpen: false,
});

const originais = {
  parent: Object.getOwnPropertyDescriptor(window, 'parent'),
  opener: Object.getOwnPropertyDescriptor(window, 'opener'),
};

function definir(nome: 'parent' | 'opener', valor: unknown) {
  Object.defineProperty(window, nome, { configurable: true, get: () => valor });
}

beforeEach(() => {
  vi.resetModules();
  window.history.replaceState(null, '', RETORNO);
});

afterEach(() => {
  window.history.replaceState(null, '', '/');
  for (const nome of ['parent', 'opener'] as const) {
    const descritor = originais[nome];
    if (descritor) Object.defineProperty(window, nome, descritor);
  }
});

test('iframe (renovação silenciosa): repassa a URL à janela-pai, sem depender do client', async () => {
  const pai = { postMessage: vi.fn() };
  definir('parent', pai);
  await import('./renovar-sessao.ts');
  await vi.waitFor(() => {
    expect(pai.postMessage).toHaveBeenCalledOnce();
  });
  expect(pai.postMessage).toHaveBeenCalledWith(mensagem(), window.location.origin);
});

test('popup (step-up) com opener: repassa a URL à janela que abriu o popup', async () => {
  const quemAbriu = { postMessage: vi.fn() };
  definir('opener', quemAbriu);
  await import('./renovar-sessao.ts');
  await vi.waitFor(() => {
    expect(quemAbriu.postMessage).toHaveBeenCalledOnce();
  });
  expect(quemAbriu.postMessage).toHaveBeenCalledWith(mensagem(), window.location.origin);
});

test('popup sem opener (isolado pelo COOP): avisa pelo BroadcastChannel do state e fecha', async () => {
  definir('opener', null);
  const canais: string[] = [];
  const enviadas: unknown[] = [];
  vi.spyOn(BroadcastChannel.prototype, 'postMessage').mockImplementation(function (
    this: BroadcastChannel,
    dados: unknown,
  ) {
    canais.push(this.name);
    enviadas.push(dados);
  });
  const fechar = vi.spyOn(window, 'close').mockImplementation(() => undefined);
  await import('./renovar-sessao.ts');
  await vi.waitFor(() => {
    expect(enviadas).toHaveLength(1);
  });
  expect(canais).toEqual(['oidc-client-popup-estado-ficticio']);
  expect(enviadas[0]).toEqual(mensagem());
  expect(fechar).toHaveBeenCalledOnce();
});
