// Regra contra HTML montado a partir de texto (eslint.regras-html.js): cada forma proibida é
// barrada, as formas seguras passam, e o eslint.config.js a aplica a TS, TSX e testes.
// Roda no npm run lint (node --test), sem o Vitest: é configuração de ferramenta, não do app.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ESLint, Linter } from 'eslint';
import tseslint from 'typescript-eslint';

import { SELETORES_HTML_PROIBIDO } from '../eslint.regras-html.js';

const linter = new Linter({ configType: 'flat' });
const configuracao = [
  {
    files: ['**/*.tsx'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: { 'no-restricted-syntax': ['error', ...SELETORES_HTML_PROIBIDO] },
  },
];

/** Mensagens da regra para um trecho de código (arquivo .tsx fictício). */
const violacoes = (codigo) =>
  linter
    .verify(codigo, configuracao, { filename: 'exemplo.tsx' })
    .filter((m) => m.ruleId === 'no-restricted-syntax' || m.fatal);

const proibidos = {
  dangerouslySetInnerHTML: 'const c = <div dangerouslySetInnerHTML={{ __html: dado }} />;',
  'innerHTML (escrita)': 'elemento.innerHTML = dado;',
  'innerHTML (leitura)': 'const t = elemento.innerHTML;',
  'innerHTML (+=)': 'elemento.innerHTML += dado;',
  'innerHTML (por colchete)': "elemento['innerHTML'] = dado;",
  'outerHTML (por colchete)': 'elemento[`outerHTML`];',
  outerHTML: 'elemento.outerHTML = dado;',
  insertAdjacentHTML: "elemento.insertAdjacentHTML('beforeend', dado);",
  'document.write': 'document.write(dado);',
  'document.writeln': 'document.writeln(dado);',
  createContextualFragment: 'document.createRange().createContextualFragment(dado);',
};

for (const [nome, codigo] of Object.entries(proibidos)) {
  test(`proíbe ${nome}`, () => {
    const achadas = violacoes(codigo);
    assert.equal(achadas.length, 1, `${nome}: ${JSON.stringify(achadas)}`);
    assert.equal(achadas[0].fatal, undefined, 'o trecho de teste tem de ser válido');
  });
}

test('permite as formas seguras', () => {
  const seguros = [
    'const c = <p>{dado}</p>;',
    'elemento.textContent = dado;',
    "const c = <p title={dado} className='x'>{dado}</p>;",
    'const fluxo = { write: () => 1 }; fluxo.write();',
  ];
  for (const codigo of seguros) {
    assert.deepEqual(violacoes(codigo), [], codigo);
  }
});

test('o eslint.config.js aplica a regra ao código, aos testes e aos scripts', async () => {
  const eslint = new ESLint();
  for (const arquivo of [
    'src/main.tsx',
    'src/central/api/cliente.ts',
    'src/central/api/cliente.test.ts',
    'scripts/verificar-dist.test.js',
  ]) {
    const config = await eslint.calculateConfigForFile(arquivo);
    const regra = config.rules?.['no-restricted-syntax'];
    assert.ok(Array.isArray(regra), `${arquivo}: regra ausente`);
    // Severidade 2 (error) e todos os seletores presentes.
    assert.equal(regra[0], 2, arquivo);
    const seletores = regra.slice(1).map((r) => r.selector);
    for (const { selector } of SELETORES_HTML_PROIBIDO) {
      assert.ok(seletores.includes(selector), `${arquivo}: falta ${selector}`);
    }
  }
});
