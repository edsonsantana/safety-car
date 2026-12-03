import type { StatusUsuario } from './api/tipos.ts';

/** Status do USUÁRIO (usuario.status), escrito por extenso. */
export const ROTULO_STATUS_USUARIO: Readonly<Record<StatusUsuario, string>> = {
  pendente: 'Pendente',
  ativo: 'Ativo',
  suspenso: 'Suspenso',
  bloqueado: 'Bloqueado',
  excluido: 'Excluído',
};

/** Situação do OPERADOR (operador_central.ativo). */
export const rotuloOperador = (ativo: boolean) => (ativo ? 'Ativo' : 'Inativo');

const dataHora = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

/** Instante ISO 8601 → "dd/mm/aaaa hh:mm" (fuso do navegador). Nulo → o texto dado. */
export function formatarDataHora(iso: string | null, seNulo = '—'): string {
  if (iso === null) return seNulo;
  const data = new Date(iso);
  return Number.isNaN(data.getTime()) ? seNulo : dataHora.format(data).replace(',', '');
}

/** Os mesmos limites da API (?pagina de 1 a 10000). */
export const PAGINA_MAXIMA = 10_000;

/**
 * Página vinda da URL: só dígitos, de 1 a 10000. Qualquer outra coisa (vazio, "0", "abc", "1.5",
 * "-1", "10001", espaços) é inválida (undefined).
 */
export function paginaDaUrl(valor: string | null): number | undefined {
  if (valor === null || !/^\d{1,5}$/.test(valor)) return undefined;
  const numero = Number(valor);
  return numero >= 1 && numero <= PAGINA_MAXIMA ? numero : undefined;
}
