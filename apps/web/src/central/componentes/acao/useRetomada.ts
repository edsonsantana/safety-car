import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';

/**
 * Volta do redirect do step-up ("Continuar nesta janela"): ?retomar=<acao>[:<valor>].
 *
 * - Leva só a AÇÃO e, quando ela pede, o VALOR escolhido (o código da permissão, o novo status,
 *   o id do usuário a cadastrar ou o novo valor do parâmetro, em texto decimal com ponto): nunca
 *   o motivo, que se perde no redirect (a tela avisa).
 * - É lido UMA vez e sai da URL com replace, valendo ou não.
 * - Só formato aqui: quem usa decide se a ação está disponível na tela e se o valor está entre
 *   os oferecidos; senão, é ignorado.
 */

export const ACOES_RETOMAVEIS = [
  'conceder',
  'revogar',
  'desativar',
  'ativar',
  'status',
  'cadastrar',
  'alterar_parametro',
  'pedir_parametro',
  'aprovar_parametro',
  'rejeitar_parametro',
  'cancelar_parametro',
  'pedir_reajuste',
  'aprovar_reajuste',
  'rejeitar_reajuste',
  'cancelar_reajuste',
] as const;
export type AcaoRetomavel = (typeof ACOES_RETOMAVEIS)[number];

export interface Retomada {
  acao: AcaoRetomavel;
  /**
   * O valor escolhido: o código da permissão (conceder, revogar), o novo status (status), o id
   * do usuário (cadastrar, UUID em minúsculas) ou o valor do parâmetro (alterar_parametro,
   * pedir_parametro, texto decimal com ponto); null nas ações sem valor (desativar, ativar, a
   * decisão do pedido de parâmetro, o pedido de reajuste e a decisão do lote de reajuste).
   */
  valor: string | null;
}

const PARAMETRO = 'retomar';
const FORMATO = /^([a-z_]{1,20})(?::([0-9a-zA-Z_.-]{1,63}))?$/;
const CODIGO = /^[a-z][a-z0-9_]{0,62}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const VALOR_PARAMETRO = /^-?\d{1,9}(\.\d{1,6})?$/;

/** Formato do valor de cada ação; null = a ação não aceita valor. */
const VALOR_DA_ACAO: Readonly<Record<AcaoRetomavel, RegExp | null>> = {
  conceder: CODIGO,
  revogar: CODIGO,
  desativar: null,
  ativar: null,
  status: /^(ativo|suspenso|bloqueado)$/,
  cadastrar: UUID,
  // O mesmo formato que a API aceita no valor do parâmetro (texto, com ponto).
  alterar_parametro: VALOR_PARAMETRO,
  pedir_parametro: VALOR_PARAMETRO,
  // Decisão do pedido (8d-3): só a ação; o pedido é o da URL.
  aprovar_parametro: null,
  rejeitar_parametro: null,
  cancelar_parametro: null,
  // Pedido de reajuste (9-3b): só a ação; o percentual e o escopo vão na query da própria página.
  pedir_reajuste: null,
  // Decisão do lote (9-4a): só a ação; o lote é o da URL, e o motivo nunca vai.
  aprovar_reajuste: null,
  rejeitar_reajuste: null,
  cancelar_reajuste: null,
};

const ehAcao = (texto: string): texto is AcaoRetomavel =>
  (ACOES_RETOMAVEIS as readonly string[]).includes(texto);

export function lerRetomada(texto: string | null): Retomada | null {
  if (texto === null) return null;
  const partes = FORMATO.exec(texto);
  if (partes === null) return null;
  const [, acao = '', valor = null] = partes;
  if (!ehAcao(acao)) return null;
  const formato = VALOR_DA_ACAO[acao];
  if (formato === null) return valor === null ? { acao, valor: null } : null;
  return valor !== null && formato.test(valor) ? { acao, valor } : null;
}

/** O destino do redirect: o caminho com a página de origem e a ação a retomar. */
export function destinoComRetomada(
  caminho: string,
  pagina: number,
  acao: AcaoRetomavel,
  valor?: string,
): string {
  const retomar = valor === undefined ? acao : `${acao}:${valor}`;
  return `${caminho}?pagina=${String(pagina)}&${PARAMETRO}=${retomar}`;
}

/**
 * Lê ?retomar uma vez e o tira da URL (replace). Devolve a retomada só enquanto `chave` for a
 * da leitura (ex.: o id do operador aberto): ao navegar para outro, ela não passa adiante.
 */
export function useRetomada(chave: string): Retomada | null {
  const [parametros, setParametros] = useSearchParams();
  const [lida] = useState(() => ({ chave, retomada: lerRetomada(parametros.get(PARAMETRO)) }));

  useEffect(() => {
    if (!parametros.has(PARAMETRO)) return;
    setParametros(
      (atuais) => {
        const novos = new URLSearchParams(atuais);
        novos.delete(PARAMETRO);
        return novos;
      },
      { replace: true },
    );
  }, [parametros, setParametros]);

  return lida.chave === chave ? lida.retomada : null;
}
