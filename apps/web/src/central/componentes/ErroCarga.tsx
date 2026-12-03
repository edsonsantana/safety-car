import { Botao } from '../../componentes/Botao.tsx';
import { CartaoAviso } from '../../componentes/CartaoAviso.tsx';
import { type ErroCentral, mensagemDoErro } from '../api/erros.ts';

interface Props {
  erro: ErroCentral;
  /** Sem ele (ex.: 404), só o aviso. */
  tentarDeNovo?: () => void;
}

/** Falha numa carga: o texto do catálogo de mensagens (nunca o da API) e "Tentar de novo". */
export function ErroCarga({ erro, tentarDeNovo }: Props) {
  return (
    <CartaoAviso variante="erro" reacaoAAcao>
      <p>{mensagemDoErro(erro)}</p>
      {tentarDeNovo && (
        <Botao variante="secundario" className="mt-2" onClick={tentarDeNovo}>
          Tentar de novo
        </Botao>
      )}
    </CartaoAviso>
  );
}
