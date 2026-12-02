// Configuração em JS (não TS): o ESLint exigiria a biblioteca jiti para ler TS.
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { SELETORES_HTML_PROIBIDO } from './eslint.regras-html.js';

export default tseslint.config(
  { ignores: ['dist/', 'node_modules/', 'coverage/'] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  reactHooks.configs.flat['recommended-latest'],
  reactRefresh.configs.vite,
  jsxA11y.flatConfigs.strict,
  {
    languageOptions: {
      globals: globals.browser,
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // Nada de console no navegador: pode expor dados pessoais nas ferramentas do desenvolvedor.
      'no-console': 'error',
      // HTML a partir de texto (XSS): só JSX. Vale também nos testes.
      'no-restricted-syntax': ['error', ...SELETORES_HTML_PROIBIDO],
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  { files: ['**/*.js'], ...tseslint.configs.disableTypeChecked },
  { files: ['scripts/**/*.js'], languageOptions: { globals: globals.node } },
  prettier,
);
