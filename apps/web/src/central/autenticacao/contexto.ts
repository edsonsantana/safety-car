import { createContext, useContext } from 'react';
import type { SessaoCentral } from './tipos.ts';

export const ContextoSessaoCentral = createContext<SessaoCentral | null>(null);

/** Sessão da Central. Só funciona dentro do <ProvedorSessaoCentral>. */
export function useSessaoCentral(): SessaoCentral {
  const sessao = useContext(ContextoSessaoCentral);
  if (!sessao) throw new Error('useSessaoCentral usado fora do <ProvedorSessaoCentral>');
  return sessao;
}
