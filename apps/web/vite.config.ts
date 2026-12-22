import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import { origensDev, pluginCabecalhosSeguranca, validarAmbienteBuild } from './seguranca.ts';

// O .env fica na raiz do repositório, como na API. Só as variáveis VITE_* vão
// para o navegador; as demais (inclusive senhas) ficam apenas aqui na configuração.
const DIRETORIO_ENV = '../..';

export default defineConfig(({ mode, command, isPreview }) => {
  const env = loadEnv(mode, DIRETORIO_ENV, '');
  const apiUrlDev = env.API_URL_DEV ?? 'http://127.0.0.1:3000';
  // Só as VITE_* (o que vai ao navegador), do .env e do ambiente do processo (o loadEnv junta;
  // o do processo vence).
  const envNavegador = loadEnv(mode, DIRETORIO_ENV, 'VITE_');

  // No build e no preview (que serve o build), as variáveis do navegador são obrigatórias e
  // conferidas; a falta para o build com o NOME da variável. No dev e nos testes, valem os
  // mesmos padrões do código.
  const exigeAmbiente = command === 'build' || isPreview === true;
  const origensBuild = exigeAmbiente ? validarAmbienteBuild(envNavegador) : undefined;

  const proxyApi = {
    // /api/saude -> API_URL_DEV/saude (mesma origem, sem CORS)
    '/api': {
      target: apiUrlDev,
      changeOrigin: true,
      rewrite: (caminho: string) => caminho.replace(/^\/api/, ''),
    },
  };

  return {
    envDir: DIRETORIO_ENV,
    plugins: [
      react(),
      tailwindcss(),
      pluginCabecalhosSeguranca({
        dev: () => origensDev(envNavegador),
        build: () => origensBuild ?? validarAmbienteBuild(envNavegador),
      }),
    ],
    build: {
      // Sem sourcemap público e sem arquivo embutido como data: (a CSP não libera data:).
      sourcemap: false,
      assetsInlineLimit: 0,
      rolldownOptions: {
        // Segunda página: destino da renovação silenciosa do login (iframe oculto).
        input: {
          principal: 'index.html',
          'renovar-sessao': 'renovar-sessao.html',
        },
      },
    },
    server: {
      host: '127.0.0.1',
      proxy: proxyApi,
    },
    // O preview serve o build na MESMA porta do dev (5173): as redirect URIs do realm só
    // aceitam localhost:5173. Pare o `npm run dev` antes.
    preview: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      proxy: proxyApi,
    },
    test: {
      environment: 'jsdom',
      setupFiles: ['./src/testes/configuracao.ts'],
      include: ['src/**/*.test.{ts,tsx}'],
      restoreMocks: true,
      unstubGlobals: true,
      // Com a máquina carregada, testes pesados (axe, listas grandes) passavam de 5 s.
      testTimeout: 15000,
      // O Vitest esvazia o CSS por padrão; o teste de contraste lê o estilos.css?raw.
      css: { include: [/estilos\.css/] },
    },
  };
});
