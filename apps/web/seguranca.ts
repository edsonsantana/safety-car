// Segurança do navegador (etapa 5 do frontend da Central): a ÚNICA fonte da CSP e dos demais
// cabeçalhos do app. O vite.config.ts aplica estes cabeçalhos no `vite dev` e no `vite preview`
// (plugin abaixo); o exemplo de produção (docs/producao/nginx-safetycar-web.conf.exemplo) é
// escrito a partir daqui. Testes: scripts/seguranca.test.js (npm run lint) e
// scripts/verificar-dist.test.js (npm run build, com o preview no ar).
//
// Só origens vindas das variáveis VITE_* (públicas); nenhuma origem de produção fixa no código.
import type { Plugin } from 'vite';

/** Página servida: o app inteiro, ou a página da renovação silenciosa (aberta em iframe). */
export type PaginaCsp = 'app' | 'renovacao';
/** build = o que vai para produção e para o `vite preview`; dev = só o `vite dev` (HMR). */
export type ModoCsp = 'build' | 'dev';

export const CAMINHO_RENOVACAO = '/renovar-sessao.html';

/** WebSocket do HMR do `vite dev` (porta fixa 5173, como as redirect URIs do realm). */
export const ORIGENS_HMR = ['ws://localhost:5173', 'ws://127.0.0.1:5173'] as const;

/** Padrão do Keycloak no dev e nos testes (o mesmo de src/autenticacao/config.ts). */
const KEYCLOAK_PADRAO_DEV = 'http://localhost:8180';

export interface OrigensCsp {
  /** Origem do Keycloak (esquema://host:porta). */
  keycloak: string;
  /** Origem da API quando VITE_API_BASE é absoluta; null quando é relativa (mesma origem). */
  api: string | null;
}

export class ErroConfiguracaoSeguranca extends Error {
  override name = 'ErroConfiguracaoSeguranca';
}

type Ambiente = Partial<Record<string, string | undefined>>;

const texto = (valor: string | undefined) => (valor ?? '').trim();

/**
 * Origem de uma URL http(s) absoluta. A mensagem de erro cita só o NOME da variável, nunca o
 * valor (que pode vir do .env).
 */
export function origemDeUrl(valor: string, nome: string, { semCaminho = false } = {}): string {
  let url: URL;
  try {
    url = new URL(valor);
  } catch {
    throw new ErroConfiguracaoSeguranca(`${nome} precisa ser uma URL http(s) absoluta`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ErroConfiguracaoSeguranca(`${nome} precisa usar http ou https`);
  }
  if (url.username !== '' || url.password !== '') {
    throw new ErroConfiguracaoSeguranca(`${nome} não pode ter usuário nem senha`);
  }
  if (semCaminho && (url.pathname !== '/' || url.search !== '' || url.hash !== '')) {
    throw new ErroConfiguracaoSeguranca(`${nome} deve ser só a origem, sem caminho (sem /realms)`);
  }
  return url.origin;
}

function origemDaApi(base: string): string | null {
  if (base === '' || base.startsWith('/')) {
    if (base.startsWith('//')) {
      throw new ErroConfiguracaoSeguranca('VITE_API_BASE relativa não pode começar com //');
    }
    return null;
  }
  return origemDeUrl(base, 'VITE_API_BASE');
}

/**
 * Variáveis exigidas no BUILD (e no preview, que serve o build). Aceita o ambiente do processo e
 * o .env: o vite.config.ts passa o resultado do loadEnv, que já junta os dois. Falta ou formato
 * errado: erro com os NOMES das variáveis, sem valores.
 */
export function validarAmbienteBuild(ambiente: Ambiente): OrigensCsp {
  const faltando = ['VITE_KEYCLOAK_URL', 'VITE_KEYCLOAK_REALM'].filter(
    (nome) => texto(ambiente[nome]) === '',
  );
  if (faltando.length > 0) {
    throw new ErroConfiguracaoSeguranca(
      `variáveis obrigatórias no build ausentes: ${faltando.join(', ')} (no .env ou no ambiente do processo)`,
    );
  }
  return {
    keycloak: origemDeUrl(texto(ambiente.VITE_KEYCLOAK_URL), 'VITE_KEYCLOAK_URL', {
      semCaminho: true,
    }),
    api: origemDaApi(texto(ambiente.VITE_API_BASE)),
  };
}

/** Dev e testes: os mesmos padrões do código, sem exigir nada; formato errado continua erro. */
export function origensDev(ambiente: Ambiente): OrigensCsp {
  const keycloak = texto(ambiente.VITE_KEYCLOAK_URL) || KEYCLOAK_PADRAO_DEV;
  return {
    keycloak: origemDeUrl(keycloak.replace(/\/+$/, ''), 'VITE_KEYCLOAK_URL', { semCaminho: true }),
    api: origemDaApi(texto(ambiente.VITE_API_BASE)),
  };
}

/** Diretivas da CSP, na ordem em que vão para o cabeçalho. */
export function diretivasCsp(
  origens: OrigensCsp,
  pagina: PaginaCsp,
  modo: ModoCsp,
): [string, string[]][] {
  const dev = modo === 'dev';
  const conexoes = ["'self'", origens.keycloak, ...(origens.api ? [origens.api] : [])];
  return [
    ['default-src', ["'self'"]],
    // Dev: o preâmbulo do React Refresh é inline. Nunca 'unsafe-eval', nem no dev.
    ['script-src', dev ? ["'self'", "'unsafe-inline'"] : ["'self'"]],
    // Dev: o CSS entra como <style> injetado. No build, só arquivos (o React e o oidc-client-ts
    // mexem em estilo por CSSOM, que a CSP não bloqueia).
    ['style-src', dev ? ["'self'", "'unsafe-inline'"] : ["'self'"]],
    ['img-src', ["'self'"]],
    ['font-src', ["'self'"]],
    ['connect-src', dev ? [...conexoes, ...ORIGENS_HMR] : conexoes],
    // O iframe da renovação vai ao Keycloak e volta para /renovar-sessao.html (nossa origem).
    ['frame-src', ["'self'", origens.keycloak]],
    // Só por cabeçalho (não funciona em <meta>). A renovação é enquadrada pela própria origem.
    ['frame-ancestors', pagina === 'renovacao' ? ["'self'"] : ["'none'"]],
    ['object-src', ["'none'"]],
    ['base-uri', ["'self'"]],
    // O app não posta formulário; login e saída são navegações GET ao Keycloak.
    ['form-action', ["'self'"]],
  ];
}

export function montarCsp(origens: OrigensCsp, pagina: PaginaCsp, modo: ModoCsp): string {
  return diretivasCsp(origens, pagina, modo)
    .map(([nome, valores]) => `${nome} ${valores.join(' ')}`)
    .join('; ');
}

/**
 * Permissões do navegador: tudo fechado, menos a geolocalização da própria origem (tomador e
 * parceiro vão precisar dela; decidido).
 */
export const PERMISSIONS_POLICY = [
  'camera=()',
  'microphone=()',
  'payment=()',
  'usb=()',
  'serial=()',
  'bluetooth=()',
  'hid=()',
  'geolocation=(self)',
].join(', ');

/** Todos os cabeçalhos de segurança de uma página. */
export function cabecalhosSeguranca(
  origens: OrigensCsp,
  pagina: PaginaCsp,
  modo: ModoCsp,
): Record<string, string> {
  return {
    'Content-Security-Policy': montarCsp(origens, pagina, modo),
    'X-Content-Type-Options': 'nosniff',
    // Nenhuma requisição leva a URL atual (o ?code= e o state do retorno do login não vazam).
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': PERMISSIONS_POLICY,
    // "allow-popups": o step-up por popup (etapa 6) precisa do opener.
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    'Cross-Origin-Resource-Policy': 'same-origin',
    // Reforço para navegadores antigos, coerente com o frame-ancestors.
    'X-Frame-Options': pagina === 'renovacao' ? 'SAMEORIGIN' : 'DENY',
  };
}

/** Qual página a URL pede (a query e o hash não contam). */
export function paginaDoCaminho(url: string | undefined): PaginaCsp {
  const caminho = (url ?? '/').split(/[?#]/)[0];
  return caminho === CAMINHO_RENOVACAO ? 'renovacao' : 'app';
}

// O mínimo de requisição e resposta que o plugin usa (sem depender de @types/node).
interface Requisicao {
  url?: string;
}
interface Resposta {
  setHeader: (nome: string, valor: string) => unknown;
}
type Middleware = (req: Requisicao, res: Resposta, seguir: () => void) => void;
interface ServidorComMiddlewares {
  middlewares: { use: (middleware: Middleware) => unknown };
}

function middleware(origens: OrigensCsp, modo: ModoCsp): Middleware {
  return (req, res, seguir) => {
    const cabecalhos = cabecalhosSeguranca(origens, paginaDoCaminho(req.url), modo);
    for (const [nome, valor] of Object.entries(cabecalhos)) res.setHeader(nome, valor);
    seguir();
  };
}

/**
 * Plugin do Vite: cabeçalhos por caminho (o preview.headers do Vite é igual para tudo, e a
 * /renovar-sessao.html precisa de frame-ancestors 'self').
 * - `vite dev`: variante dev (frouxa só no script inline, no <style> e no WebSocket do HMR);
 * - `vite preview`: a do build, a mesma de produção.
 */
export function pluginCabecalhosSeguranca(origens: {
  dev: () => OrigensCsp;
  build: () => OrigensCsp;
}): Plugin {
  return {
    name: 'safetycar-cabecalhos-seguranca',
    configureServer(servidor) {
      (servidor as unknown as ServidorComMiddlewares).middlewares.use(
        middleware(origens.dev(), 'dev'),
      );
    },
    configurePreviewServer(servidor) {
      (servidor as unknown as ServidorComMiddlewares).middlewares.use(
        middleware(origens.build(), 'build'),
      );
    },
  };
}
