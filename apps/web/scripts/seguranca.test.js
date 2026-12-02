// CSP e cabeçalhos de segurança (seguranca.ts), sem navegador. Roda no npm run lint.
// Só valores fictícios (exemplo.invalid); nunca lê o .env.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import {
  cabecalhosSeguranca,
  CAMINHO_RENOVACAO,
  diretivasCsp,
  ErroConfiguracaoSeguranca,
  montarCsp,
  origemDeUrl,
  origensDev,
  ORIGENS_HMR,
  paginaDoCaminho,
  validarAmbienteBuild,
} from '../seguranca.ts';

const KEYCLOAK = 'https://auth.exemplo.invalid';
const ORIGENS = { keycloak: KEYCLOAK, api: null };
const ORIGENS_COM_API = { keycloak: KEYCLOAK, api: 'https://api.exemplo.invalid' };

/** CSP em mapa diretiva → valores. */
const analisar = (csp) =>
  new Map(
    csp.split(';').map((parte) => {
      const [nome, ...valores] = parte.trim().split(/\s+/);
      return [nome, valores];
    }),
  );

describe('CSP do build (produção e preview)', () => {
  const csp = analisar(montarCsp(ORIGENS, 'app', 'build'));

  test('diretivas exatas', () => {
    assert.deepEqual(Object.fromEntries(csp), {
      'default-src': ["'self'"],
      'script-src': ["'self'"],
      'style-src': ["'self'"],
      'img-src': ["'self'"],
      'font-src': ["'self'"],
      'connect-src': ["'self'", KEYCLOAK],
      'frame-src': ["'self'", KEYCLOAK],
      'frame-ancestors': ["'none'"],
      'object-src': ["'none'"],
      'base-uri': ["'self'"],
      'form-action': ["'self'"],
    });
  });

  test('script-src sem unsafe-inline, unsafe-eval, data:, http: nem *', () => {
    for (const pagina of ['app', 'renovacao']) {
      const script = analisar(montarCsp(ORIGENS_COM_API, pagina, 'build')).get('script-src');
      for (const proibido of [
        "'unsafe-inline'",
        "'unsafe-eval'",
        'data:',
        'http:',
        'https:',
        '*',
      ]) {
        assert.ok(!script.includes(proibido), `script-src do build com ${proibido}`);
      }
    }
  });

  test('nenhum curinga nem data: em diretiva alguma', () => {
    for (const [nome, valores] of csp) {
      for (const valor of valores) {
        assert.ok(!valor.includes('*'), `${nome} com curinga`);
        assert.notEqual(valor, 'data:', `${nome} com data:`);
        assert.notEqual(valor, "'unsafe-inline'", `${nome} com unsafe-inline`);
        assert.notEqual(valor, "'unsafe-eval'", `${nome} com unsafe-eval`);
      }
    }
  });

  test('a API entra no connect-src só quando VITE_API_BASE é absoluta', () => {
    const comApi = analisar(montarCsp(ORIGENS_COM_API, 'app', 'build'));
    assert.deepEqual(comApi.get('connect-src'), [
      "'self'",
      KEYCLOAK,
      'https://api.exemplo.invalid',
    ]);
    assert.deepEqual(comApi.get('frame-src'), ["'self'", KEYCLOAK], 'a API não vai ao frame-src');
  });

  test("frame-ancestors: 'none' no app, 'self' só na renovação", () => {
    assert.deepEqual(analisar(montarCsp(ORIGENS, 'app', 'build')).get('frame-ancestors'), [
      "'none'",
    ]);
    assert.deepEqual(analisar(montarCsp(ORIGENS, 'renovacao', 'build')).get('frame-ancestors'), [
      "'self'",
    ]);
    // Fora o frame-ancestors, as duas páginas têm a mesma CSP.
    const app = diretivasCsp(ORIGENS, 'app', 'build').filter(([n]) => n !== 'frame-ancestors');
    const renovacao = diretivasCsp(ORIGENS, 'renovacao', 'build').filter(
      ([n]) => n !== 'frame-ancestors',
    );
    assert.deepEqual(renovacao, app);
  });
});

describe('CSP do dev (só o vite dev)', () => {
  test('difere do build SÓ pelos três acréscimos do HMR', () => {
    const build = new Map(diretivasCsp(ORIGENS, 'app', 'build'));
    const dev = new Map(diretivasCsp(ORIGENS, 'app', 'dev'));
    assert.deepEqual([...dev.keys()], [...build.keys()]);
    const acrescimos = {
      'script-src': ["'unsafe-inline'"],
      'style-src': ["'unsafe-inline'"],
      'connect-src': [...ORIGENS_HMR],
    };
    for (const [nome, valores] of dev) {
      const extras = valores.filter((v) => !build.get(nome).includes(v));
      assert.deepEqual(extras, acrescimos[nome] ?? [], nome);
      for (const v of build.get(nome)) assert.ok(valores.includes(v), `${nome} perdeu ${v}`);
    }
  });

  test('nem o dev tem unsafe-eval', () => {
    assert.ok(!montarCsp(ORIGENS, 'app', 'dev').includes("'unsafe-eval'"));
  });
});

describe('demais cabeçalhos', () => {
  test('valores por página', () => {
    const app = cabecalhosSeguranca(ORIGENS, 'app', 'build');
    assert.equal(app['X-Content-Type-Options'], 'nosniff');
    assert.equal(app['Referrer-Policy'], 'no-referrer');
    assert.equal(app['Cross-Origin-Opener-Policy'], 'same-origin-allow-popups');
    assert.equal(app['Cross-Origin-Resource-Policy'], 'same-origin');
    assert.equal(app['X-Frame-Options'], 'DENY');
    assert.equal(
      cabecalhosSeguranca(ORIGENS, 'renovacao', 'build')['X-Frame-Options'],
      'SAMEORIGIN',
    );
    assert.ok(!('Cross-Origin-Embedder-Policy' in app), 'COEP quebraria o iframe do Keycloak');
    assert.ok(!('Server' in app));
  });

  test('Permissions-Policy: tudo fechado, menos a geolocalização da própria origem', () => {
    const politica = cabecalhosSeguranca(ORIGENS, 'app', 'build')['Permissions-Policy'];
    const itens = new Map(politica.split(',').map((p) => p.trim().split('=')));
    assert.equal(itens.get('geolocation'), '(self)');
    for (const [nome, valor] of itens) {
      if (nome !== 'geolocation') assert.equal(valor, '()', nome);
    }
    for (const recurso of ['camera', 'microphone', 'payment']) assert.ok(itens.has(recurso));
  });

  test('a página é escolhida só pelo caminho (query e hash não contam)', () => {
    assert.equal(paginaDoCaminho(CAMINHO_RENOVACAO), 'renovacao');
    assert.equal(paginaDoCaminho(`${CAMINHO_RENOVACAO}?code=ficticio&state=ficticio`), 'renovacao');
    for (const url of [
      '/',
      '/central',
      '/central/entrando?code=x',
      '/renovar-sessao.html.js',
      undefined,
    ]) {
      assert.equal(paginaDoCaminho(url), 'app', String(url));
    }
  });
});

describe('variáveis do build', () => {
  test('origens derivadas das variáveis (fictícias), reduzidas a esquema://host:porta', () => {
    assert.deepEqual(
      validarAmbienteBuild({
        VITE_KEYCLOAK_URL: 'https://auth.exemplo.invalid:8443/',
        VITE_KEYCLOAK_REALM: 'realm-ficticio',
        VITE_API_BASE: 'https://api.exemplo.invalid/v1',
      }),
      { keycloak: 'https://auth.exemplo.invalid:8443', api: 'https://api.exemplo.invalid' },
    );
    assert.deepEqual(
      validarAmbienteBuild({
        VITE_KEYCLOAK_URL: KEYCLOAK,
        VITE_KEYCLOAK_REALM: 'r',
        VITE_API_BASE: '/api',
      }),
      { keycloak: KEYCLOAK, api: null },
    );
  });

  test('falta de variável: erro com os NOMES, sem valores', () => {
    assert.throws(
      () => validarAmbienteBuild({ VITE_API_BASE: '/api-secreta-ficticia' }),
      (erro) =>
        erro instanceof ErroConfiguracaoSeguranca &&
        erro.message.includes('VITE_KEYCLOAK_URL') &&
        erro.message.includes('VITE_KEYCLOAK_REALM') &&
        !erro.message.includes('api-secreta-ficticia'),
    );
    assert.throws(
      () => validarAmbienteBuild({ VITE_KEYCLOAK_URL: '  ', VITE_KEYCLOAK_REALM: 'r' }),
      /VITE_KEYCLOAK_URL/,
    );
  });

  for (const [nome, valor] of [
    ['sem esquema', 'auth.exemplo.invalid'],
    ['esquema errado', 'ftp://auth.exemplo.invalid'],
    ['com /realms', 'https://auth.exemplo.invalid/realms/x'],
    ['com usuário', 'https://usuario-ficticio:senha-ficticia@auth.exemplo.invalid'],
    ['javascript:', 'javascript:alert(1)'],
  ]) {
    test(`VITE_KEYCLOAK_URL inválida (${nome}): erro sem o valor`, () => {
      assert.throws(
        () => validarAmbienteBuild({ VITE_KEYCLOAK_URL: valor, VITE_KEYCLOAK_REALM: 'r' }),
        (erro) =>
          erro instanceof ErroConfiguracaoSeguranca &&
          erro.message.includes('VITE_KEYCLOAK_URL') &&
          !erro.message.includes(valor) &&
          !erro.message.includes('senha-ficticia'),
      );
    });
  }

  test('VITE_API_BASE: relativa com // ou absoluta sem http(s) são recusadas', () => {
    for (const base of ['//api.exemplo.invalid', 'ftp://api.exemplo.invalid', 'api']) {
      assert.throws(
        () =>
          validarAmbienteBuild({
            VITE_KEYCLOAK_URL: KEYCLOAK,
            VITE_KEYCLOAK_REALM: 'r',
            VITE_API_BASE: base,
          }),
        /VITE_API_BASE/,
        base,
      );
    }
  });

  test('dev e testes: padrões do código, sem exigir nada', () => {
    assert.deepEqual(origensDev({}), { keycloak: 'http://localhost:8180', api: null });
    assert.deepEqual(origensDev({ VITE_KEYCLOAK_URL: 'http://localhost:8080/' }), {
      keycloak: 'http://localhost:8080',
      api: null,
    });
    assert.throws(() => origensDev({ VITE_KEYCLOAK_URL: 'nao-e-url' }), /VITE_KEYCLOAK_URL/);
  });

  test('origemDeUrl', () => {
    assert.equal(origemDeUrl('http://localhost:8180', 'X'), 'http://localhost:8180');
    assert.throws(() => origemDeUrl('/relativa', 'X'), /X precisa ser/);
  });
});

describe('exemplo de produção (docs/producao/nginx-safetycar-web.conf.exemplo)', () => {
  const exemplo = readFileSync(
    join(
      import.meta.dirname,
      '..',
      '..',
      '..',
      'docs',
      'producao',
      'nginx-safetycar-web.conf.exemplo',
    ),
    'utf8',
  );
  /** Blocos "location" do exemplo, com os add_header de cada um. */
  // Só "location" no início da linha (o comentário do exemplo também cita a palavra).
  const blocos = [...exemplo.matchAll(/^\s*location\s+([^{\n]+)\{([^}]*)\}/gm)].map(
    ([, alvo, corpo]) => ({
      alvo: alvo.trim(),
      cabecalhos: Object.fromEntries(
        [...corpo.matchAll(/add_header\s+([\w-]+)\s+"([^"]*)"\s+always;/g)].map(([, n, v]) => [
          n,
          v,
        ]),
      ),
    }),
  );
  const ORIGENS_EXEMPLO = { keycloak: 'https://auth.exemplo.invalid', api: null };

  for (const [alvo, pagina] of [
    ['/assets/', 'app'],
    ['= /renovar-sessao.html', 'renovacao'],
    ['/', 'app'],
  ]) {
    test(`location ${alvo}: os mesmos cabeçalhos do seguranca.ts (+ só o que é de produção)`, () => {
      const bloco = blocos.find((b) => b.alvo === alvo);
      assert.ok(bloco, `location ${alvo} no exemplo`);
      const esperados = cabecalhosSeguranca(ORIGENS_EXEMPLO, pagina, 'build');
      for (const [nome, valor] of Object.entries(esperados)) {
        const esperado =
          nome === 'Content-Security-Policy' ? `${valor}; upgrade-insecure-requests` : valor;
        assert.equal(bloco.cabecalhos[nome], esperado, `${nome} em ${alvo}`);
      }
      assert.match(bloco.cabecalhos['Strict-Transport-Security'] ?? '', /max-age=\d+/);
    });
  }

  test('cache: no-store nos HTML e longo em /assets; sem versão do servidor', () => {
    const cache = (alvo) => blocos.find((b) => b.alvo === alvo)?.cabecalhos['Cache-Control'];
    assert.equal(cache('/'), 'no-store');
    assert.equal(cache('= /renovar-sessao.html'), 'no-store');
    assert.match(cache('/assets/') ?? '', /max-age=31536000.*immutable/);
    assert.match(exemplo, /server_tokens off;/);
  });
});
