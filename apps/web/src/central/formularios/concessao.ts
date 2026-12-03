import * as z from 'zod/mini';

/**
 * Formulário "Conceder permissão" (etapa 6), com as MESMAS regras da API
 * (apps/api/src/central/rotas/esquemas.ts): o navegador só antecipa a recusa; quem decide é a
 * API (400) e o banco. Zod na forma zod/mini (decidido: 5,8 kB gzip, só no pacote da Central).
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
export type ErroCodigo = 'codigo_ausente';

const motivo = z.string().check(
  z.refine((texto) => tamanhoMotivo(texto) >= MOTIVO_MINIMO, { error: 'motivo_curto' }),
  z.refine((texto) => tamanhoMotivo(texto) <= MOTIVO_MAXIMO, { error: 'motivo_longo' }),
  z.refine((texto) => !CONTROLE.test(texto) && !SUBSTITUTO_SOLTO.test(texto), {
    error: 'motivo_invalido',
  }),
  z.trim(),
);

const codigo = z.string().check(z.regex(/^[a-z][a-z0-9_]{0,62}$/, { error: 'codigo_ausente' }));

export const esquemaConcessao = z.strictObject({ codigo, motivo });

/** Textos dos erros do formulário (do front; a mensagem da API nunca aparece). */
export const TEXTO_ERRO_FORMULARIO: Readonly<Record<ErroMotivo | ErroCodigo, string>> = {
  codigo_ausente: 'Escolha a permissão.',
  motivo_curto: `O motivo precisa ter pelo menos ${String(MOTIVO_MINIMO)} caracteres.`,
  motivo_longo: `O motivo pode ter no máximo ${String(MOTIVO_MAXIMO)} caracteres.`,
  motivo_invalido: 'O motivo tem caracteres que não são aceitos.',
};

export type ResultadoValidacao =
  | { ok: true; valor: { codigo: string; motivo: string } }
  | { ok: false; erros: { codigo?: ErroCodigo; motivo?: ErroMotivo } };

/** Valida o formulário; o motivo sai aparado (como a API grava). */
export function validarConcessao(entrada: { codigo: string; motivo: string }): ResultadoValidacao {
  const resultado = z.safeParse(esquemaConcessao, entrada);
  if (resultado.success) return { ok: true, valor: resultado.data };
  const erros: { codigo?: ErroCodigo; motivo?: ErroMotivo } = {};
  for (const problema of resultado.error.issues) {
    const campo = problema.path[0];
    if (campo === 'codigo') erros.codigo ??= 'codigo_ausente';
    if (campo === 'motivo') {
      const chave = problema.message as ErroMotivo;
      erros.motivo ??= chave in TEXTO_ERRO_FORMULARIO ? chave : 'motivo_invalido';
    }
  }
  return { ok: false, erros };
}
