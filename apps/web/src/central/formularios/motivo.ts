import * as z from 'zod/mini';

/**
 * O motivo das escritas da Central (conceder, revogar, desativar, ativar…), com as MESMAS regras
 * da API (apps/api/src/central/rotas/esquemas.ts): o navegador só antecipa a recusa; quem decide
 * é a API (400) e o banco. Zod na forma zod/mini (decidido: só no pacote da Central).
 *
 * O motivo é texto livre que vai para o histórico e a auditoria: NÃO pode ter dado pessoal. Ele
 * nunca é logado, guardado no navegador, posto na URL nem repetido em aviso.
 */

export const MOTIVO_MINIMO = 10;
export const MOTIVO_MAXIMO = 500;

/** Caracteres de controle (C0, DEL e C1), exceto a quebra de linha \n (como na API). */
// eslint-disable-next-line no-control-regex
const CONTROLE = /[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/u;
/** Metade de par substituto sozinha (UTF-16 malformado). */
const SUBSTITUTO_SOLTO = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** Tamanho como a API conta: code points, depois do trim. */
export const tamanhoMotivo = (texto: string) => Array.from(texto.trim()).length;

export type ErroMotivo = 'motivo_curto' | 'motivo_longo' | 'motivo_invalido';

/** Esquema do motivo; a saída vem aparada (como a API grava). */
export const esquemaMotivo = z.string().check(
  z.refine((texto) => tamanhoMotivo(texto) >= MOTIVO_MINIMO, { error: 'motivo_curto' }),
  z.refine((texto) => tamanhoMotivo(texto) <= MOTIVO_MAXIMO, { error: 'motivo_longo' }),
  z.refine((texto) => !CONTROLE.test(texto) && !SUBSTITUTO_SOLTO.test(texto), {
    error: 'motivo_invalido',
  }),
  z.trim(),
);

/** Textos dos erros do motivo (do front; a mensagem da API nunca aparece). */
export const TEXTO_ERRO_MOTIVO: Readonly<Record<ErroMotivo, string>> = {
  motivo_curto: `O motivo precisa ter pelo menos ${String(MOTIVO_MINIMO)} caracteres.`,
  motivo_longo: `O motivo pode ter no máximo ${String(MOTIVO_MAXIMO)} caracteres.`,
  motivo_invalido: 'O motivo tem caracteres que não são aceitos.',
};

/** Erro do motivo a partir da mensagem de um problema do Zod (o primeiro conhecido). */
export function erroMotivoDe(mensagem: string): ErroMotivo {
  return mensagem in TEXTO_ERRO_MOTIVO ? (mensagem as ErroMotivo) : 'motivo_invalido';
}

/** Só o motivo (revogar, desativar, ativar): sai aparado. */
export function validarMotivo(
  texto: string,
): { ok: true; motivo: string } | { ok: false; erro: ErroMotivo } {
  const resultado = z.safeParse(esquemaMotivo, texto);
  if (resultado.success) return { ok: true, motivo: resultado.data };
  return { ok: false, erro: erroMotivoDe(resultado.error.issues[0]?.message ?? '') };
}
