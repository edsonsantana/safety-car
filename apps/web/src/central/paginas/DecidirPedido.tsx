import { type ReactNode, useEffect, useId, useRef } from 'react';
import { CartaoAviso } from '../../componentes/CartaoAviso.tsx';
import type { Resultado } from '../api/cliente.ts';
import type { ErroCentral } from '../api/erros.ts';
import type { AlteracaoParametroDetalhe, AprovacaoParametro, TipoParametro } from '../api/tipos.ts';
import { useSessaoCentral } from '../autenticacao/contexto.ts';
import { PainelAcao, type SituacaoPainel } from '../componentes/acao/PainelAcao.tsx';
import type { ItemResumo } from '../componentes/acao/RevisaoAcao.tsx';
import { destinoComRetomada } from '../componentes/acao/useRetomada.ts';
import { formatarValorParametro, nomeDoParametro } from '../formatacao.ts';
import { type DecisaoPedido, TEXTOS_DECISAO } from '../formularios/decisaoPedido.ts';
import { mesmoValorDecimal } from '../formularios/valorParametro.ts';
import { itemMenu } from '../menu.ts';

const CAMINHO_PEDIDOS = itemMenu('pedidos-parametro').caminho;

type Resposta = AprovacaoParametro | undefined;

/**
 * Decidir um pedido de alteração de parâmetro em aberto (etapa 8d-3), dentro do detalhe do
 * pedido. Quem usa confere a permissão (aprovar e rejeitar: aprovar_alteracao_parametro, nunca o
 * próprio pedido; cancelar: administrar_parametros) e a situação; a API e o banco conferem de novo.
 * - aprovar: ★ POST …/:id/aprovacao → 200 com o valor gravado (guarda no cliente); a revisão
 *   mostra o valor vigente AGORA e o novo, com o aviso "o valor muda na hora" e, se o vigente não
 *   é mais o da criação do pedido (comparação no texto decimal), o aviso de que ele mudou;
 * - rejeitar e cancelar: ★ POST …/:id/rejeicao ou /cancelamento → 204;
 * - o motivo fica só no estado do PainelAcao; no redirect do step-up vai só a ação
 *   (?retomar=aprovar_parametro, rejeitar_parametro ou cancelar_parametro), nunca o motivo;
 * - `aoConcluir` recebe o texto do aviso de sucesso (sem o motivo).
 */
export function DecidirPedido({
  decisao,
  pedido,
  tipo,
  valorVigente,
  ehSolicitante,
  retomado,
  aoConcluir,
  aoDesatualizado,
  aoFechar,
  aoMudarSituacao,
}: {
  decisao: DecisaoPedido;
  pedido: AlteracaoParametroDetalhe;
  tipo: TipoParametro | undefined;
  /** O valor vigente agora (texto decimal; null = "a definir"). Só a aprovação usa. */
  valorVigente: string | null;
  /** O operador logado fez o pedido? (o cancelamento avisa quando o pedido é de outra pessoa) */
  ehSolicitante: boolean;
  retomado: boolean;
  aoConcluir: (textoDoAviso: string) => void;
  aoDesatualizado: (erro: ErroCentral) => void;
  aoFechar: () => void;
  aoMudarSituacao: (situacao: SituacaoPainel) => void;
}) {
  const { cliente } = useSessaoCentral();
  const ids = useId();
  const titulo = useRef<HTMLHeadingElement>(null);
  const textos = TEXTOS_DECISAO[decisao];
  const valor = (v: string | null) => (v === null ? 'A definir' : formatarValorParametro(v, tipo));
  const vigente = valor(valorVigente);
  const novo = valor(pedido.valorNovo);
  const naCriacao = valor(pedido.valorNaCriacao);
  const vigenteMudou = !mesmoValorDecimal(valorVigente, pedido.valorNaCriacao);

  // Aberto por um clique (ou pela volta do redirect): o foco vai para o título do painel.
  useEffect(() => {
    titulo.current?.focus();
  }, []);

  const enviar = ({ motivo }: { motivo: string }): Promise<Resultado<Resposta>> =>
    decisao === 'aprovar_parametro'
      ? cliente.aprovarAlteracaoParametro(pedido.id, { motivo })
      : cliente.encerrarAlteracaoParametro(
          pedido.id,
          decisao === 'rejeitar_parametro' ? 'rejeicao' : 'cancelamento',
          { motivo },
        );

  const aoSucesso = (resposta: Resposta) => {
    aoConcluir(
      resposta === undefined
        ? textos.sucesso
        : `${textos.sucesso} O valor passou de ${valor(resposta.valorAnterior)} para ${valor(resposta.valor)}.`,
    );
  };

  const resumo = (): ItemResumo[] => {
    const parametro = { termo: 'Parâmetro', valor: nomeDoParametro(pedido.chave) };
    if (decisao === 'aprovar_parametro') {
      return [
        parametro,
        { termo: 'Valor vigente agora', valor: vigente },
        { termo: 'Valor novo', valor: novo },
        { termo: 'Começa a valer', valor: 'Assim que você confirmar.' },
      ];
    }
    return [
      parametro,
      { termo: 'Valor pedido', valor: novo },
      { termo: 'Pedido por', valor: ehSolicitante ? 'Você' : 'Outra pessoa' },
    ];
  };

  const avisos = (): ReactNode => {
    if (decisao === 'aprovar_parametro') {
      return (
        <>
          <CartaoAviso variante="atencao" titulo="Atenção: o valor muda na hora">
            <p>{`O valor vigente passa de ${vigente} para ${novo} assim que você confirmar.`}</p>
            <p>
              Nada é apagado: o valor atual fica no histórico. Um valor errado só se corrige com um
              novo pedido, decidido por outra pessoa.
            </p>
          </CartaoAviso>
          {vigenteMudou && (
            <CartaoAviso variante="atencao" titulo="O valor vigente mudou desde o pedido">
              <p>
                {`Quando o pedido foi feito, o valor era ${naCriacao}; agora é ${vigente}. Confira se o valor pedido ainda faz sentido.`}
              </p>
            </CartaoAviso>
          )}
        </>
      );
    }
    if (decisao === 'rejeitar_parametro') {
      return (
        <CartaoAviso titulo="O valor vigente não muda">
          <p>
            O pedido é encerrado como rejeitado e o valor atual continua valendo. Um novo pedido
            pode ser feito depois.
          </p>
        </CartaoAviso>
      );
    }
    return ehSolicitante ? (
      <CartaoAviso titulo="O valor vigente não muda">
        <p>O seu pedido é encerrado como cancelado e o valor atual continua valendo.</p>
      </CartaoAviso>
    ) : (
      <CartaoAviso variante="atencao" titulo="Atenção: o pedido é de outra pessoa">
        <p>
          Você estaria cancelando o pedido de outra pessoa. O pedido é encerrado como cancelado, sem
          decisão sobre o valor, e o valor atual continua valendo.
        </p>
      </CartaoAviso>
    );
  };

  return (
    <div className="flex flex-col gap-3" aria-labelledby={`${ids}-titulo`} role="group">
      <h3 id={`${ids}-titulo`} ref={titulo} tabIndex={-1} className="font-bold text-marinho">
        {textos.titulo}
      </h3>
      <PainelAcao<Record<string, never>, Resposta>
        acao={decisao}
        tituloRevisao={textos.tituloRevisao}
        resumo={resumo}
        avisos={avisos}
        registro="A decisão e o motivo ficam registrados no pedido e na auditoria."
        rotuloConfirmar={textos.rotuloConfirmar}
        enviar={enviar}
        destinoDoRedirect={() =>
          destinoComRetomada(`${CAMINHO_PEDIDOS}/${pedido.id.toLowerCase()}`, 1, decisao)
        }
        mantidoNoRedirect="a ação escolhida é mantida"
        aoSucesso={aoSucesso}
        aoDesatualizado={aoDesatualizado}
        retomado={retomado}
        textoRetomado={`Digite o motivo de novo para concluir ${textos.substantivo}.`}
        aoFechar={aoFechar}
        aoMudarSituacao={aoMudarSituacao}
      />
    </div>
  );
}
