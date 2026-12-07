import { STATUS_ALTERAVEIS, type StatusAlteravel } from '../api/tipos.ts';

/**
 * Formulário "Alterar status da conta" (etapa 7b): o novo status, entre ativo, suspenso e
 * bloqueado (os mesmos da API), diferente do atual. O motivo é validado pelo painel comum.
 */

export const ehStatusAlteravel = (status: string): status is StatusAlteravel =>
  (STATUS_ALTERAVEIS as readonly string[]).includes(status);

/** Os status que a conta pode receber agora (os outros dois). */
export const statusOferecidos = (atual: StatusAlteravel): StatusAlteravel[] =>
  STATUS_ALTERAVEIS.filter((s) => s !== atual);

/** O novo status escolhido, se estiver entre os oferecidos. */
export function validarNovoStatus(
  escolhido: string,
  atual: StatusAlteravel,
): { ok: true; status: StatusAlteravel } | { ok: false } {
  return ehStatusAlteravel(escolhido) && escolhido !== atual
    ? { ok: true, status: escolhido }
    : { ok: false };
}
