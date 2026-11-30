#!/usr/bin/env node
// Confere as claims de autenticação de um token REAL do client safetycar-central.
//
// Uso (Node 24, sem dependências), na raiz do repositório:
//   node keycloak/scripts/verificar_token_central.mjs --abrir              # recomendado
//   node keycloak/scripts/verificar_token_central.mjs --abrir --max-age 0  # step-up
//   node keycloak/scripts/verificar_token_central.mjs                      # só imprime a URL
// Variáveis: KC (padrão http://localhost:8080) e REALM (padrão safetycar-dev).
//
// --abrir: abre o Chrome em janela anônima já na URL de login (chrome.exe chamado direto, sem
// shell), e não é preciso copiar nada: no Git Bash, Ctrl+C interrompe em vez de copiar. Sem
// Chrome nos lugares de sempre, imprime a URL como no modo normal.
//
// O que faz: gera o PKCE (S256) e um state aleatório, imprime a URL de login e sobe um receptor
// só em 127.0.0.1:5173, que atende apenas /central/entrando (o redirect URI do client). Lá confere
// o state, troca o code pelo token com o verifier e imprime SOMENTE azp, aud, acr, amr, auth_time,
// idade_s e os NOMES das claims presentes. Encerra depois de uma troca ou de 5 minutos.
//
// O receptor existe porque o code vale cerca de 1 minuto e serve uma vez: copiá-lo à mão da barra
// de endereço costuma estourar o prazo. Nunca são impressos o token, o code, o sub, o e-mail ou o
// nome. O servidor do Vite (porta 5173) precisa estar parado.

import { spawn } from 'node:child_process';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const KC = (process.env.KC ?? 'http://localhost:8080').replace(/\/+$/, '');
const REALM = process.env.REALM ?? 'safetycar-dev';
const CLIENT_ID = 'safetycar-central';
const HOST = '127.0.0.1';
const PORTA = 5173;
const CAMINHO = '/central/entrando';
const REDIRECT_URI = `http://localhost:${PORTA}${CAMINHO}`;
const PRAZO_MS = 5 * 60 * 1000;

const { values: opcoes } = parseArgs({
  options: { 'max-age': { type: 'string' }, abrir: { type: 'boolean', default: false } },
});
const maxAge = opcoes['max-age'];
if (maxAge !== undefined && !/^\d+$/.test(maxAge)) {
  console.error('--max-age precisa ser um número inteiro de segundos (ex.: --max-age 0).');
  process.exit(2);
}

const base = `${KC}/realms/${encodeURIComponent(REALM)}/protocol/openid-connect`;
const verificador = randomBytes(32).toString('base64url');
const desafio = createHash('sha256').update(verificador).digest('base64url');
const state = randomBytes(16).toString('base64url');

const parametros = new URLSearchParams({
  client_id: CLIENT_ID,
  response_type: 'code',
  scope: 'openid',
  redirect_uri: REDIRECT_URI,
  code_challenge: desafio,
  code_challenge_method: 'S256',
  state,
});
if (maxAge !== undefined) {
  parametros.set('max_age', maxAge);
  parametros.set('acr_values', 'otp');
}

let encerrado = false;
let trocando = false;
// Toda saída diz o motivo: sem isso, um fim inesperado parece "encerrou sozinho".
let motivo = 'fim inesperado: nada mais mantinha o processo vivo';
process.on('exit', (codigo) => {
  console.error(`Receptor encerrado (${motivo}; código ${codigo}).`);
});

/** @param {number} codigo @param {string} porque */
function encerrar(codigo, porque) {
  if (encerrado) return;
  encerrado = true;
  motivo = porque;
  clearTimeout(prazo);
  servidor.close();
  servidor.closeAllConnections();
  process.exitCode = codigo;
}

/**
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 * @param {string} texto
 */
function responder(res, status, texto) {
  res.writeHead(status, {
    'content-type': 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
  });
  res.end(texto);
}

/** @param {string | null} recebido */
function mesmoState(recebido) {
  if (typeof recebido !== 'string') return false;
  const a = Buffer.from(recebido);
  const b = Buffer.from(state);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Troca o code pelo token e devolve o payload do token de acesso (sem verificar assinatura).
 * @param {string} code
 * @returns {Promise<Record<string, unknown>>}
 */
async function trocarCodigo(code) {
  const resposta = await fetch(`${base}/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: CLIENT_ID,
      code,
      redirect_uri: REDIRECT_URI,
      code_verifier: verificador,
    }),
  });
  const corpo = await resposta.json().catch(() => ({}));
  if (!resposta.ok || typeof corpo.access_token !== 'string') {
    // error e error_description são textos do Keycloak, sem dados do usuário.
    throw new Error(
      `troca recusada (HTTP ${resposta.status}): ${corpo.error ?? '?'} ${corpo.error_description ?? ''}`.trim(),
    );
  }
  const partes = corpo.access_token.split('.');
  if (partes.length !== 3) throw new Error('o token de acesso não é um JWT');
  return JSON.parse(Buffer.from(partes[1], 'base64url').toString('utf8'));
}

/** @param {Record<string, unknown>} p */
function relatorio(p) {
  const agora = Math.floor(Date.now() / 1000);
  const authTime = typeof p.auth_time === 'number' ? p.auth_time : undefined;
  return {
    azp: p.azp,
    aud: p.aud,
    acr: p.acr,
    amr: p.amr,
    auth_time: authTime === undefined ? '(ausente)' : new Date(authTime * 1000).toISOString(),
    idade_s: authTime === undefined ? '(sem auth_time)' : agora - authTime,
    claims: Object.keys(p).sort(),
  };
}

const servidor = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${HOST}:${PORTA}`);
  if (req.method !== 'GET' || url.pathname !== CAMINHO) {
    responder(res, 404, 'Não encontrado.');
    return;
  }
  if (encerrado || trocando) {
    responder(res, 410, 'O receptor já recebeu um retorno.');
    return;
  }
  if (!mesmoState(url.searchParams.get('state'))) {
    // Não troca nada: pode ser outra aba ou um retorno antigo. Continua esperando.
    console.error('Retorno com state que não confere: ignorado.');
    responder(res, 400, 'State não confere. Use a URL impressa no terminal.');
    return;
  }
  const erro = url.searchParams.get('error');
  if (erro !== null) {
    console.error(`O Keycloak devolveu erro: ${erro}`);
    responder(res, 400, 'O login não foi concluído. Veja o terminal.');
    encerrar(1, 'o Keycloak devolveu erro');
    return;
  }
  const code = url.searchParams.get('code');
  if (code === null || code === '') {
    responder(res, 400, 'Retorno sem code.');
    encerrar(1, 'retorno sem code');
    return;
  }

  trocando = true; // uma troca só, mesmo com retornos repetidos
  try {
    const payload = await trocarCodigo(code);
    console.log(relatorio(payload));
    responder(res, 200, 'Pronto. O resultado está no terminal; pode fechar esta janela.');
    encerrar(0, 'troca concluída');
  } catch (e) {
    console.error(e instanceof Error ? e.message : 'falha na troca do code');
    responder(res, 502, 'A troca do code falhou. Veja o terminal.');
    encerrar(1, 'a troca do code falhou');
  }
});

servidor.on('error', (/** @type {NodeJS.ErrnoException} */ e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`A porta ${PORTA} está em uso (o Vite está no ar?). Pare-o e rode de novo.`);
  } else {
    console.error(`Receptor não subiu: ${e.code ?? e.message}`);
  }
  motivo = 'o receptor não subiu';
  clearTimeout(prazo);
  process.exitCode = 1;
});

// No Git Bash (mintty), Ctrl+C não copia: interrompe o processo. Copiar a URL com Ctrl+C
// derruba o receptor, e o retorno do login dá ERR_CONNECTION_REFUSED. O primeiro Ctrl+C
// só avisa; o segundo, em até 5 s, encerra.
let ultimoCtrlC = 0;
process.on('SIGINT', () => {
  const agora = Date.now();
  if (agora - ultimoCtrlC <= 5000) {
    encerrar(130, 'Ctrl+C');
    return;
  }
  ultimoCtrlC = agora;
  console.error(
    'Ctrl+C recebido: o receptor CONTINUA no ar. No Git Bash, para copiar, só selecione o texto ' +
      '(ou use Ctrl+Insert). Para encerrar, Ctrl+C de novo em até 5 s.',
  );
});

const prazo = setTimeout(() => {
  console.error('5 minutos sem retorno: encerrado sem troca.');
  encerrar(1, '5 minutos sem retorno');
}, PRAZO_MS);

/** chrome.exe nas instalações de sempre (máquina e usuário), ou undefined. */
function acharChrome() {
  const bases = [
    process.env.ProgramFiles ?? 'C:\\Program Files',
    process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)',
    process.env.LOCALAPPDATA,
  ].filter(/** @returns {b is string} */ (b) => typeof b === 'string' && b !== '');
  return bases
    .map((b) => join(b, 'Google', 'Chrome', 'Application', 'chrome.exe'))
    .find((caminho) => existsSync(caminho));
}

/** @param {string} url */
function imprimirUrl(url) {
  console.log(
    'Abra esta URL numa janela anônima e entre com e-mail, senha e o código do autenticador:\n',
  );
  console.log(`${url}\n`);
  console.log(
    'Deixe este terminal aberto até o fim. No Git Bash, copie selecionando o texto: Ctrl+C interrompe.',
  );
}

/**
 * Abre a URL numa janela anônima do Chrome. Chama o chrome.exe direto, com a URL como argumento
 * (sem cmd nem shell, então o "&" da URL não é interpretado). Se não houver Chrome ou ele não
 * abrir, cai no modo normal e imprime a URL.
 */
function abrirNoChrome(/** @type {string} */ url) {
  const chrome = acharChrome();
  if (chrome === undefined) {
    console.log('Chrome não encontrado em Program Files, Program Files (x86) nem LOCALAPPDATA.');
    imprimirUrl(url);
    return;
  }
  const filho = spawn(chrome, ['--incognito', url], {
    detached: true,
    stdio: 'ignore',
    shell: false,
  });
  filho.on('error', (/** @type {NodeJS.ErrnoException} */ e) => {
    console.log(`O Chrome não abriu (${e.code ?? e.message}).`);
    imprimirUrl(url);
  });
  filho.unref();
  console.log(
    'Abrindo o Chrome em janela anônima. Entre com e-mail, senha e o código do autenticador.',
  );
  console.log('Deixe este terminal aberto até o fim; não é preciso copiar nada.');
}

servidor.listen(PORTA, HOST, () => {
  console.log(`Receptor em http://${HOST}:${PORTA}${CAMINHO} (só este caminho; encerra em 5 min).`);
  const url = `${base}/auth?${parametros.toString()}`;
  if (opcoes.abrir) abrirNoChrome(url);
  else imprimirUrl(url);
});
