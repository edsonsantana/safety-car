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
 * - "tentar de novo", que repete a mesma chave;
 * - com `manterNaRecarga` (etapa 8b), "tentar de novo" sobre a MESMA chave já carregada segue
 *   mostrando os dados anteriores até a resposta chegar (recarga silenciosa, sem "carregando");
 *   trocar de chave ou repetir depois de um erro mostra "carregando" como sempre;
 * - `atualizando` (etapa 8d): true SÓ enquanto a tela mostra o dado anterior à espera dessa
 *   recarga silenciosa (para não oferecer ação sobre um dado que está sendo trocado); false na
 *   primeira carga, na troca de chave, depois da resposta (pronta ou erro) e sem
 *   `manterNaRecarga`.
 * `carregar` precisa ser estável (useCallback com as dependências da chave).
 */
export function useCarga<T>(
  chave: string,
  carregar: (sinal: AbortSignal) => Promise<Resultado<T>>,
  { manterNaRecarga = false }: { manterNaRecarga?: boolean } = {},
): { estado: EstadoCarga<T>; tentarDeNovo: () => void; atualizando: boolean } {
  const [tentativa, setTentativa] = useState(0);
  const requisicao = `${chave}#${String(tentativa)}`;
  const [resultado, setResultado] = useState<{
    chave: string;
    requisicao: string;
    estado: EstadoCarga<T>;
  }>();

  useEffect(() => {
    const controle = new AbortController();
    carregar(controle.signal).then(
      (r) => {
        if (controle.signal.aborted) return;
        setResultado({
          chave,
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
  }, [chave, requisicao, carregar]);

  const tentarDeNovo = useCallback(() => {
    setTentativa((n) => n + 1);
  }, []);

  const anterior =
    manterNaRecarga && resultado?.chave === chave && resultado.estado.tipo === 'pronto'
      ? resultado.estado
      : CARREGANDO;
  const respondida = resultado?.requisicao === requisicao;
  return {
    estado: respondida ? resultado.estado : anterior,
    tentarDeNovo,
    // O anterior só é "pronto" com manterNaRecarga e a mesma chave: é a recarga silenciosa.
    atualizando: !respondida && anterior.tipo === 'pronto',
  };
}
