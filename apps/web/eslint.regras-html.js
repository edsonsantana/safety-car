// HTML montado a partir de texto é proibido em todo o frontend (plano da Central, etapa 1): dado
// da API, inclusive e-mail e motivo, só chega à tela pelo JSX, que escapa. Usado pelo
// eslint.config.js na regra no-restricted-syntax; conferido por scripts/regras-eslint.test.js.
export const SELETORES_HTML_PROIBIDO = [
  {
    selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
    message: 'Proibido dangerouslySetInnerHTML: mostre o dado pelo JSX, que escapa.',
  },
  {
    selector: "MemberExpression[property.name='innerHTML']",
    message: 'Proibido innerHTML: use textContent ou o JSX.',
  },
  {
    selector: "MemberExpression[property.name='outerHTML']",
    message: 'Proibido outerHTML: use textContent ou o JSX.',
  },
  {
    selector: 'MemberExpression[computed=true][property.value=/^(innerHTML|outerHTML)$/]',
    message: 'Proibido innerHTML/outerHTML (também por colchete): use textContent ou o JSX.',
  },
  {
    selector:
      "MemberExpression[computed=true][property.type='TemplateLiteral'][property.quasis.0.value.raw=/(innerHTML|outerHTML)/]",
    message: 'Proibido innerHTML/outerHTML (também por colchete): use textContent ou o JSX.',
  },
  {
    selector: "CallExpression[callee.property.name='insertAdjacentHTML']",
    message: 'Proibido insertAdjacentHTML: use o JSX.',
  },
  {
    selector:
      "CallExpression[callee.object.name='document'][callee.property.name=/^(write|writeln)$/]",
    message: 'Proibido document.write: use o JSX.',
  },
  {
    selector: "CallExpression[callee.property.name='createContextualFragment']",
    message: 'Proibido createContextualFragment: use o JSX.',
  },
];
