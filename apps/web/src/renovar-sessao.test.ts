import { afterEach, expect, test, vi } from 'vitest';

// A página /renovar-sessao.html (iframe oculto da renovação silenciosa) serve aos dois clients,
// safetycar-web e safetycar-central: ela só repassa a URL de retorno do Keycloak para a janela
// do app (postMessage para a própria origem). Quem troca o código pelo token é o gerenciador da
// janela que abriu o iframe, com o client dele. Valores fictícios.

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

test('repassa a URL de retorno à janela-pai, sem depender do client', async () => {
  window.history.replaceState(null, '', '/renovar-sessao.html?code=ficticio&state=ficticio');
  const postMessage = vi.spyOn(window, 'postMessage').mockImplementation(() => undefined);

  await import('./renovar-sessao.ts');

  await vi.waitFor(() => {
    expect(postMessage).toHaveBeenCalledOnce();
  });
  expect(postMessage).toHaveBeenCalledWith(
    {
      source: 'oidc-client',
      url: `${window.location.origin}/renovar-sessao.html?code=ficticio&state=ficticio`,
      keepOpen: false,
    },
    window.location.origin,
  );
});
