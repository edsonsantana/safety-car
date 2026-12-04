import * as z from 'zod/mini';
import { type ErroMotivo, erroMotivoDe, esquemaMotivo, TEXTO_ERRO_MOTIVO } from './motivo.ts';

/**
 * Formulário "Conceder permissão" (etapa 6): o código da permissão e o motivo, com as MESMAS
 * regras da API. As regras do motivo são comuns a todas as escritas (motivo.ts).
 */

export { type ErroMotivo, MOTIVO_MAXIMO, MOTIVO_MINIMO, tamanhoMotivo } from './motivo.ts';

export type ErroCodigo = 'codigo_ausente';

const codigo = z.string().check(z.regex(/^[a-z][a-z0-9_]{0,62}$/, { error: 'codigo_ausente' }));

export const esquemaConcessao = z.strictObject({ codigo, motivo: esquemaMotivo });

/** Só o código da permissão (o motivo é validado pelo painel comum). */
export function validarCodigo(
  texto: string,
): { ok: true; codigo: string } | { ok: false; erro: ErroCodigo } {
  return z.safeParse(codigo, texto).success
    ? { ok: true, codigo: texto }
    : { ok: false, erro: 'codigo_ausente' };
}

/** Textos dos erros do formulário (do front; a mensagem da API nunca aparece). */
export const TEXTO_ERRO_FORMULARIO: Readonly<Record<ErroMotivo | ErroCodigo, string>> = {
  codigo_ausente: 'Escolha a permissão.',
  ...TEXTO_ERRO_MOTIVO,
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
    if (campo === 'motivo') erros.motivo ??= erroMotivoDe(problema.message);
  }
  return { ok: false, erros };
}
