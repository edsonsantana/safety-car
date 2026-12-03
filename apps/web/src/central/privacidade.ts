/**
 * Dado de pessoa na Central. O único que a API entrega é o e-mail do operador (o nome fica no
 * Keycloak). Regra das telas (etapa 4, decidido):
 * - lista: e-mail MASCARADO (muitos e-mails de uma vez, numa tela que aparece em capturas);
 * - detalhe: e-mail completo (quem tem conceder_permissao precisa saber exatamente quem é);
 * - nunca em document.title, URL (só o UUID, no href), console, storage nem aviso ao leitor de
 *   tela.
 */

const MASCARA = '•••';
const SEGMENTADOR = new Intl.Segmenter('pt-BR', { granularity: 'grapheme' });

/**
 * Máscara do e-mail para a lista: o começo da parte local, "•••" e o domínio.
 * - parte local com 4 ou mais caracteres: os 2 primeiros (operador-a@x → op•••@x);
 * - com 2 ou 3: só o primeiro;
 * - com 1, sem "@" ou sem domínio: só "•••".
 * Nunca devolve a parte local inteira. Conta caracteres visíveis (grafemas), não UTF-16.
 */
export function mascararEmail(email: string): string {
  const arroba = email.lastIndexOf('@');
  if (arroba <= 0) return MASCARA;
  // Caracteres visíveis (grafemas): um emoji composto conta como um.
  const local = Array.from(SEGMENTADOR.segment(email.slice(0, arroba)), (s) => s.segment);
  const dominio = email.slice(arroba + 1);
  if (dominio === '') return MASCARA;
  const visiveis = local.length >= 4 ? 2 : local.length >= 2 ? 1 : 0;
  if (visiveis === 0) return MASCARA;
  return `${local.slice(0, visiveis).join('')}${MASCARA}@${dominio}`;
}
