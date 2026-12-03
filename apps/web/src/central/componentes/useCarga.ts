import { useCallback, useEffect, useState } from 'react';
import type { Resultado } from '../api/cliente.ts';
import type { ErroCentral } from '../api/erros.ts';

export type EstadoCarga<T> =
  { tipo: 'carregando' } | { tipo: 'pronto'; valor: T } | { tipo: 'erro'; erro: ErroCentral };

const CARREGANDO = { tipo: 'carregando' } as const;

/**
 * Uma leitura da API da Central por chave (ex.: a página, o id), com:
 * - "carregando" DERIVADO: o resultado guarda a chave da requisição que o produziu, e enquanto
 *   ela não é a atual a tela mostra "carregando" (sem setState síncrono no efeito);
 * - cancelamento da anterior ao trocar de chave ou desmontar (o cancelamento não vira erro);
 * - "tentar de novo", que repete a mesma chave.
 * `carregar` precisa ser estável (useCallback com as dependências da chave).
 */
export function useCarga<T>(
  chave: string,
  carregar: (sinal: AbortSignal) => Promise<Resultado<T>>,
): { estado: EstadoCarga<T>; tentarDeNovo: () => void } {
  const [tentativa, setTentativa] = useState(0);
  const requisicao = `${chave}#${String(tentativa)}`;
  const [resultado, setResultado] = useState<{ requisicao: string; estado: EstadoCarga<T> }>();

  useEffect(() => {
    const controle = new AbortController();
    carregar(controle.signal).then(
      (r) => {
        if (controle.signal.aborted) return;
        setResultado({
          requisicao,
          estado: r.ok ? { tipo: 'pronto', valor: r.valor } : { tipo: 'erro', erro: r.erro },
        });
      },
      () => {
        // Cancelada (troca de chave ou saída da tela): nada a mostrar.
      },
    );
    return () => {
      controle.abort();
    };
  }, [requisicao, carregar]);

  const tentarDeNovo = useCallback(() => {
    setTentativa((n) => n + 1);
  }, []);

  return {
    estado: resultado?.requisicao === requisicao ? resultado.estado : CARREGANDO,
    tentarDeNovo,
  };
}
