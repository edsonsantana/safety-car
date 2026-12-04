import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';

/**
 * Volta do redirect do step-up ("Continuar nesta janela"): ?retomar=<acao>[:<valor>].
 *
 * - Leva só a AÇÃO e, quando ela pede, o VALOR escolhido (o código da permissão): nunca o
 *   motivo, que se perde no redirect (a tela avisa antes).
 * - É lido UMA vez e sai da URL com replace, valendo ou não.
 * - Só formato aqui: quem usa decide se a ação está disponível na tela e se o valor está entre
 *   os oferecidos; senão, é ignorado.
 */

export const ACOES_RETOMAVEIS = ['conceder', 'revogar', 'desativar', 'ativar'] as const;
export type AcaoRetomavel = (typeof ACOES_RETOMAVEIS)[number];

export interface Retomada {
  acao: AcaoRetomavel;
  /** O código da permissão (conceder, revogar); null nas ações sem valor. */
  valor: string | null;
}

const PARAMETRO = 'retomar';
const FORMATO = /^(conceder|revogar|desativar|ativar)(?::([a-z][a-z0-9_]{0,62}))?$/;
/** Ações que exigem valor (as demais não aceitam). */
const COM_VALOR: readonly AcaoRetomavel[] = ['conceder', 'revogar'];

export function lerRetomada(texto: string | null): Retomada | null {
  if (texto === null) return null;
  const partes = FORMATO.exec(texto);
  if (partes === null) return null;
  const acao = partes[1] as AcaoRetomavel;
  const valor = partes[2] ?? null;
  if (COM_VALOR.includes(acao) !== (valor !== null)) return null;
  return { acao, valor };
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
