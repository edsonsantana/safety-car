import { CartaoAviso } from '../../componentes/CartaoAviso.tsx';
import type { ItemSimulacao } from '../api/tipos.ts';
import { formatarPontosBase, ROTULO_PROBLEMA_SIMULACAO } from '../formatacao.ts';
import {
  contarProblemas,
  pluralRegras,
  quantasMudam,
  recusaPrevista,
  TEXTO_RECUSA_PREVISTA,
} from '../simulacao.ts';

interface Props {
  itens: readonly ItemSimulacao[];
  /** limite_variacao_reajuste VIGENTE (pontos-base), só informativo; nulo se sem valor. */
  limiteVariacaoBp: number | null;
  /**
   * Só na simulação de um lote já pedido: o limite COPIADO no pedido (é o que vale na
   * aprovação). Ausente (9-3a, antes do pedido): sem a nota. Nulo: lote sem limite registrado.
   */
  limiteDoPedidoBp?: number | null;
  /**
   * De quem é a recusa prevista (D6, 9-3a): 'aprovacao' (padrão; simulação de um lote já pedido)
   * ou 'pedido' (simulação antes de pedir: solicitar_reajuste_taxa faz a MESMA checagem, 0019:218).
   */
  momento?: 'pedido' | 'aprovacao';
}

const TEXTOS_DO_MOMENTO = {
  aprovacao: {
    titulo: 'A aprovação seria recusada agora',
    frase: 'Se fosse aprovado agora, o pedido seria recusado',
  },
  pedido: {
    titulo: 'O pedido seria recusado agora',
    frase: 'Se fosse pedido agora, seria recusado',
  },
} as const;

/**
 * Resumo da simulação (etapa 9-2b; a 9-3a reaproveita): quantas regras e quantas mudariam, uma
 * linha por problema presente, a recusa que a aprovação encontraria agora (só o texto: o SQLSTATE
 * fica em simulacao.ts) e o limite vigente, só como informação.
 */
export function ResumoSimulacao({
  itens,
  limiteVariacaoBp,
  limiteDoPedidoBp,
  momento = 'aprovacao',
}: Props) {
  const textos = TEXTOS_DO_MOMENTO[momento];
  const total = itens.length;
  const mudam = quantasMudam(itens);
  const problemas = contarProblemas(itens);
  const recusa = recusaPrevista(itens);

  return (
    <div className="flex flex-col gap-3 text-texto">
      <p className="font-semibold">
        {`${pluralRegras(total)} no escopo; ${String(mudam)} ${mudam === 1 ? 'mudaria' : 'mudariam'} de valor.`}
      </p>
      {problemas.length > 0 && (
        <ul aria-label="Regras com problema" className="list-disc pl-5">
          {problemas.map(({ problema, quantidade }) => {
            const texto = `${ROTULO_PROBLEMA_SIMULACAO[problema]}: ${pluralRegras(quantidade)}`;
            return <li key={problema}>{texto}</li>;
          })}
        </ul>
      )}
      {recusa !== undefined && (
        <CartaoAviso variante="atencao" titulo={textos.titulo}>
          <p>{`${textos.frase}: ${TEXTO_RECUSA_PREVISTA[recusa]}.`}</p>
        </CartaoAviso>
      )}
      <p className="text-sm text-texto-sec">
        A aprovação calcula de novo, com as regras do momento: o resultado pode mudar.
      </p>
      <p>
        {`Limite vigente: ${limiteVariacaoBp === null ? 'indisponível' : formatarPontosBase(limiteVariacaoBp)}`}
      </p>
      {limiteDoPedidoBp !== undefined && (
        <p className="text-sm text-texto-sec">
          {limiteDoPedidoBp === null
            ? 'Só para informação: a aprovação usa o limite registrado no pedido.'
            : `Só para informação: a aprovação usa o limite registrado no pedido (${formatarPontosBase(limiteDoPedidoBp)}).`}
        </p>
      )}
    </div>
  );
}
