// Roda no fim do "npm run build" (node:test, sem dependências):
// - a página /componentes, só de desenvolvimento, não foi para o dist/;
// - o dist/ não tem sourcemap, .env, arquivo embutido como data:, script ou estilo inline, nem
//   nome de variável que não seja VITE_* (os nomes vêm do .env.example; o .env NUNCA é lido);
// - os cabeçalhos de segurança servidos de verdade pelo `vite preview`, por caminho.
//   As asserções sobre a CSP não imprimem valores (as origens vêm das variáveis).
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { basename, join } from 'node:path';
import { test } from 'node:test';

const raiz = join(import.meta.dirname, '..');
const dist = join(raiz, 'dist');
const arquivos = readdirSync(dist, { recursive: true, withFileTypes: true })
  .filter((a) => a.isFile())
  .map((a) => join(a.parentPath, a.name));
const doTipo = (...extensoes) =>
  arquivos.filter((a) => extensoes.some((extensao) => a.endsWith(extensao)));
const ler = (arquivo) => readFileSync(arquivo, 'utf8');

test('o dist/ existe e tem o index.html', () => {
  assert.ok(arquivos.some((a) => a.endsWith('index.html')));
});

test('o dist/ tem a página da renovação silenciosa e o logo', () => {
  assert.ok(arquivos.some((a) => a.endsWith('renovar-sessao.html')));
  assert.ok(arquivos.some((a) => a.endsWith('logo-icone.png')));
});

test('a página /componentes não está no dist/', () => {
  for (const arquivo of arquivos) {
    assert.doesNotMatch(arquivo, /Componentes/, `arquivo da página de demonstração: ${arquivo}`);
    if (/\.(js|html|css)$/.test(arquivo)) {
      assert.ok(
        !ler(arquivo).includes('Demonstração dos componentes-base'),
        `texto da página de demonstração em ${arquivo}`,
      );
    }
  }
});

test('sem sourcemap público', () => {
  assert.deepEqual(doTipo('.map'), [], 'arquivo .map no dist/');
  for (const arquivo of doTipo('.js', '.css')) {
    assert.ok(
      !ler(arquivo).includes('sourceMappingURL'),
      `sourceMappingURL em ${basename(arquivo)}`,
    );
  }
});

test('nenhum arquivo .env no dist/', () => {
  for (const arquivo of arquivos) {
    assert.ok(
      !/^\.env/.test(basename(arquivo)),
      `arquivo de ambiente no dist/: ${basename(arquivo)}`,
    );
  }
});

test('nada embutido como data: (a CSP não libera data:)', () => {
  for (const arquivo of doTipo('.css')) {
    assert.ok(!/url\(\s*["']?data:/i.test(ler(arquivo)), `url(data:) em ${basename(arquivo)}`);
  }
  for (const arquivo of doTipo('.html')) {
    assert.ok(!/=\s*["']data:/i.test(ler(arquivo)), `atributo data: em ${basename(arquivo)}`);
  }
  for (const arquivo of doTipo('.js')) {
    assert.ok(
      !/["'`]data:(image|font|application|text)\//i.test(ler(arquivo)),
      `URL data: em ${basename(arquivo)}`,
    );
  }
});

test('HTML sem script inline, sem <style>, sem style= e sem on…=', () => {
  for (const arquivo of doTipo('.html')) {
    const html = ler(arquivo);
    const nome = basename(arquivo);
    for (const script of html.match(/<script\b[^>]*>/gi) ?? []) {
      assert.match(script, /\bsrc=/i, `script inline em ${nome}`);
    }
    assert.ok(
      !/<script\b[^>]*>\s*\S/i.test(html.replace(/<script\b[^>]*\bsrc=[^>]*>\s*<\/script>/gi, '')),
      `conteúdo de script inline em ${nome}`,
    );
    assert.ok(!/<style\b/i.test(html), `<style> em ${nome}`);
    assert.ok(!/\sstyle\s*=/i.test(html), `atributo style em ${nome}`);
    assert.ok(!/\son[a-z]+\s*=/i.test(html), `atributo de evento em ${nome}`);
  }
});

test('só variáveis VITE_* no bundle (nomes do .env.example; o .env não é lido)', () => {
  const nomes = ler(join(raiz, '..', '..', '.env.example'))
    .split(/\r?\n/)
    .map((linha) => /^([A-Z][A-Z0-9_]*)=/.exec(linha)?.[1])
    .filter((nome) => nome !== undefined);
  const proibidos = nomes.filter((nome) => !nome.startsWith('VITE_'));
  assert.ok(proibidos.length > 10, 'nomes do .env.example lidos');
  for (const arquivo of doTipo('.js', '.html', '.css')) {
    const conteudo = ler(arquivo);
    for (const nome of proibidos) {
      // Limite de palavra: KEYCLOAK_CLIENT_ID é parte de VITE_KEYCLOAK_CLIENT_ID.
      const achou = new RegExp(`(?<![A-Z0-9_])${nome}(?![A-Z0-9_])`).test(conteudo);
      assert.ok(!achou, `variável ${nome} no bundle ${basename(arquivo)}`);
    }
  }
});

test('o Zod (formulários da Central) fica só no pacote da Central, carregado sob demanda', () => {
  const marca = /_zod|\$ZodType|\$ZodCheck/;
  const comZod = doTipo('.js')
    .filter((arquivo) => marca.test(ler(arquivo)))
    .map((arquivo) => basename(arquivo));
  assert.ok(comZod.length > 0, 'o Zod deveria estar em algum pacote');
  for (const nome of comZod) {
    assert.match(nome, /^AreaCentral-/, `Zod fora do pacote da Central: ${nome}`);
  }
});

/** Porta livre do sistema (fechada antes de o preview usá-la). */
function portaLivre() {
  return new Promise((resolver, rejeitar) => {
    const servidor = createServer();
    servidor.once('error', rejeitar);
    servidor.listen(0, '127.0.0.1', () => {
      const { port } = servidor.address();
      servidor.close(() => {
        resolver(port);
      });
    });
  });
}

/** CSP em mapa diretiva → valores. */
const analisarCsp = (csp) =>
  new Map(
    (csp ?? '').split(';').map((parte) => {
      const [nome, ...valores] = parte.trim().split(/\s+/);
      return [nome, valores];
    }),
  );
const ORIGEM = /^https?:\/\/[^/\s]+$/;

test(
  'cabeçalhos de segurança servidos pelo vite preview, por caminho',
  { timeout: 60_000 },
  async () => {
    const { preview } = await import('vite');
    const porta = await portaLivre();
    // Silencioso: o preview não imprime URLs nem configuração.
    const servidor = await preview({
      root: raiz,
      logLevel: 'silent',
      preview: { port: porta, strictPort: true, open: false },
    });
    try {
      const base = `http://127.0.0.1:${String(porta)}`;
      const assetJs = basename(doTipo('.js').find((a) => a.includes('principal')) ?? '');
      const buscar = (caminho) =>
        fetch(`${base}${caminho}`, { signal: AbortSignal.timeout(5000), redirect: 'manual' });

      const casos = [
        ['/', 'app'],
        ['/central', 'app'],
        ['/central/entrando?code=ficticio&state=ficticio', 'app'],
        ['/renovar-sessao.html', 'renovacao'],
        [`/assets/${assetJs}`, 'app'],
      ];
      for (const [caminho, pagina] of casos) {
        const resposta = await buscar(caminho);
        const rotulo = caminho.split('?')[0];
        assert.equal(resposta.status, 200, `status de ${rotulo}`);
        const h = resposta.headers;
        const csp = analisarCsp(h.get('content-security-policy'));

        assert.deepEqual(csp.get('default-src'), ["'self'"], `default-src em ${rotulo}`);
        assert.deepEqual(csp.get('script-src'), ["'self'"], `script-src em ${rotulo}`);
        assert.deepEqual(csp.get('style-src'), ["'self'"], `style-src em ${rotulo}`);
        assert.deepEqual(csp.get('object-src'), ["'none'"], `object-src em ${rotulo}`);
        assert.deepEqual(
          csp.get('frame-ancestors'),
          [pagina === 'renovacao' ? "'self'" : "'none'"],
          `frame-ancestors em ${rotulo}`,
        );
        // Origens vindas das variáveis: conferidas sem imprimir.
        const conexoes = csp.get('connect-src') ?? [];
        const quadros = csp.get('frame-src') ?? [];
        const externasConexao = conexoes.filter((v) => v !== "'self'");
        const externasQuadro = quadros.filter((v) => v !== "'self'");
        assert.ok(conexoes.includes("'self'"), `connect-src sem 'self' em ${rotulo}`);
        assert.ok(
          externasConexao.length >= 1 && externasConexao.every((v) => ORIGEM.test(v)),
          `connect-src deve ter só origens (o Keycloak e, se absoluta, a API) em ${rotulo}`,
        );
        assert.ok(
          quadros.includes("'self'") &&
            externasQuadro.length === 1 &&
            externasConexao.includes(externasQuadro[0]),
          `frame-src deve ser 'self' e a origem do Keycloak em ${rotulo}`,
        );
        assert.ok(
          !(h.get('content-security-policy') ?? '').includes('unsafe-'),
          `unsafe-* na CSP de ${rotulo}`,
        );

        assert.equal(h.get('x-content-type-options'), 'nosniff', rotulo);
        assert.equal(h.get('referrer-policy'), 'no-referrer', rotulo);
        assert.equal(h.get('cross-origin-opener-policy'), 'same-origin-allow-popups', rotulo);
        assert.equal(h.get('cross-origin-resource-policy'), 'same-origin', rotulo);
        assert.match(h.get('permissions-policy') ?? '', /geolocation=\(self\)/, rotulo);
        assert.equal(
          h.get('x-frame-options'),
          pagina === 'renovacao' ? 'SAMEORIGIN' : 'DENY',
          rotulo,
        );
        assert.equal(h.get('server'), null, `cabeçalho Server em ${rotulo}`);
        await resposta.arrayBuffer();
      }
    } finally {
      await servidor.close();
    }
  },
);
