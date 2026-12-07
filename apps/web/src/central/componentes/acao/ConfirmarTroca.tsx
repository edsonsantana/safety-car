import { useEffect, useRef } from 'react';
import { Botao } from '../../../componentes/Botao.tsx';
import { CartaoAviso } from '../../../componentes/CartaoAviso.tsx';

/**
 * Pedido de abrir outro painel com um motivo digitado no painel aberto (um painel por vez):
 * "Descartar e abrir" ou "Continuar editando". O foco vai para "Descartar e abrir". O texto só
 * leva os rótulos dos painéis, nunca o motivo.
 */
export function ConfirmarTroca({
  rotuloNovo,
  rotuloAtual,
  descartar,
  continuar,
}: {
  rotuloNovo: string;
  rotuloAtual: string;
  descartar: () => void;
  continuar: () => void;
}) {
  const botao = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    botao.current?.focus();
  }, [rotuloNovo]);

  return (
    <CartaoAviso variante="atencao" titulo="Há um motivo digitado">
      <p>{`Abrir "${rotuloNovo}" descarta o motivo digitado em "${rotuloAtual}".`}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Botao ref={botao} variante="secundario" onClick={descartar}>
          Descartar e abrir
        </Botao>
        <Botao variante="secundario" onClick={continuar}>
          Continuar editando
        </Botao>
      </div>
    </CartaoAviso>
  );
}
