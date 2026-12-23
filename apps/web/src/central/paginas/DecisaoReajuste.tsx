import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { CartaoAviso } from '../../componentes/CartaoAviso.tsx';
import { Botao } from '../../componentes/Botao.tsx';
import type { Resultado } from '../api/cliente.ts';
import type { ErroCentral } from '../api/erros.ts';
import type { ReajusteDetalhe } from '../api/tipos.ts';
import { useSessaoCentral } from '../autenticacao/contexto.ts';
import { ConfirmarTroca } from '../componentes/acao/ConfirmarTroca.tsx';
import { PainelAcao, type SituacaoPainel } from '../componentes/acao/PainelAcao.tsx';
import type { ItemResumo } from '../componentes/acao/RevisaoAcao.tsx';
import type { Retomada } from '../componentes/acao/useRetomada.ts';
import { descreverEscopo, percentualDoLote } from '../formatacao.ts';
import {
  type DecisaoReajuste as Decisao,
  decisoesDoLote,
  ehDecisaoReajuste,
  ehDesatualizadoNaDecisao,
  TEXTO_LOTE_ANTIGO,
  TEXTO_PROPRIO_PEDIDO,
  TEXTOS_DECISAO_REAJUSTE,
} from '../formularios/decisaoReajuste.ts';
import { itemMenu } from '../menu.ts';

const CAMINHO_REAJUSTES = itemMenu('reajustes').caminho;
const SITUACAO_LIVRE: SituacaoPainel = { sujo: false, ocupado: false };

/**
 * As decisões que esta etapa já oferece. A 9-4c acrescenta 'aprovar_reajuste' aqui e o ramo dela
 * no painel (enviar, resumo e avisos); a seção e a retomada não mudam.
 */
const DECISOES_PRONTAS: ReadonlySet<Decisao> = new Set<Decisao>([
  'rejeitar_reajuste',
  'cancelar_reajuste',
]);

/**
 * Seção "Decisão" do lote de reajuste EM ABERTO (etapa 9-4b), no padrão da 8d
 * (PedidoParametroDetalhe): UM painel por vez, ConfirmarTroca com motivo digitado, nada abre
 * durante um envio.
 * - Quem vê o quê: só `decisoesDoLote` decide (D12 e D17). Sem nenhum botão, a seção não aparece.
 *   No próprio pedido, o aviso de que outra pessoa decide e só "Cancelar"; no lote antigo, o
 *   aviso de que ele não pode ser aprovado (no lugar do "Aprovar").
 * - ?retomar= (volta do redirect do step-up, sem valor) só vale para uma decisão disponível;
 *   senão, é ignorado (o useRetomada já o tirou da URL).
 * - Sucesso e tela desatualizada (ja_decidido e o resultado ambíguo, D15) vão à página, que avisa
 *   no topo e recarrega; nada é reenviado sozinho.
 */
export function DecisaoReajuste({
  lote,
  retomada,
  aoConcluir,
  aoDesatualizado,
  aoLimparAviso,
}: {
  lote: ReajusteDetalhe;
  retomada: Retomada | null;
  aoConcluir: (texto: string) => void;
  aoDesatualizado: (decisao: Decisao, erro: ErroCentral) => void;
  aoLimparAviso: () => void;
}) {
  const { acesso } = useSessaoCentral();
  const [escolhido, setEscolhido] = useState<Decisao | null>(null);
  const [retomadaAtiva, setRetomadaAtiva] = useState(retomada);
  const [situacao, setSituacao] = useState<SituacaoPainel>(SITUACAO_LIVRE);
  const [trocaPendente, setTrocaPendente] = useState<Decisao | null>(null);

  const decisoes = decisoesDoLote(lote, {
    operadorId: acesso.tipo === 'liberado' ? acesso.eu.operadorId : undefined,
    permissoes: acesso.tipo === 'liberado' ? acesso.eu.permissoes.map((p) => p.codigo) : [],
  });
  const visiveis = decisoes.visiveis.filter((d) => DECISOES_PRONTAS.has(d));
  if (visiveis.length === 0) return null;
  const { ehSolicitante } = decisoes;
  // Rejeitar só aparece para quem aprova e não pediu: é quem veria o "Aprovar" (D17).
  const semAprovarPorSerAntigo = decisoes.loteAntigo && visiveis.includes('rejeitar_reajuste');

  const disponivel = (d: Decisao) => visiveis.includes(d);
  const daRetomada =
    retomadaAtiva !== null &&
    retomadaAtiva.valor === null &&
    ehDecisaoReajuste(retomadaAtiva.acao) &&
    disponivel(retomadaAtiva.acao)
      ? retomadaAtiva.acao
      : null;
  const escolhidoValido = escolhido !== null && disponivel(escolhido) ? escolhido : null;
  const aberto = escolhidoValido ?? daRetomada;
  const retomado = escolhidoValido === null && daRetomada !== null;

  const abrir = (d: Decisao) => {
    setTrocaPendente(null);
    aoLimparAviso();
    setEscolhido(d);
    setRetomadaAtiva(null);
  };
  /** Pedido de abrir um painel: nada durante um envio; com motivo digitado, confirma antes. */
  const pedir = (d: Decisao) => {
    if (situacao.ocupado || d === aberto) return;
    if (situacao.sujo) {
      setTrocaPendente(d);
      return;
    }
    abrir(d);
  };
  const fechar = () => {
    setTrocaPendente(null);
    setEscolhido(null);
    setRetomadaAtiva(null);
  };

  return (
    <section aria-labelledby="decisao-reajuste" className="flex flex-col gap-3">
      <h2 id="decisao-reajuste" className="text-lg font-bold text-marinho">
        Decisão
      </h2>
      {ehSolicitante && <p className="text-texto">{TEXTO_PROPRIO_PEDIDO}</p>}
      {semAprovarPorSerAntigo && <p className="text-texto">{TEXTO_LOTE_ANTIGO}</p>}
      {trocaPendente && aberto && (
        <ConfirmarTroca
          rotuloNovo={TEXTOS_DECISAO_REAJUSTE[trocaPendente].titulo}
          rotuloAtual={TEXTOS_DECISAO_REAJUSTE[aberto].titulo}
          descartar={() => {
            abrir(trocaPendente);
          }}
          continuar={() => {
            setTrocaPendente(null);
          }}
        />
      )}
      <div className="flex flex-wrap gap-3">
        {visiveis.map((d) => (
          <Botao
            key={d}
            variante="secundario"
            disabled={situacao.ocupado}
            onClick={() => {
              pedir(d);
            }}
          >
            {TEXTOS_DECISAO_REAJUSTE[d].titulo}
          </Botao>
        ))}
      </div>
      {aberto && (
        <DecidirReajuste
          key={aberto}
          decisao={aberto}
          lote={lote}
          ehSolicitante={ehSolicitante}
          retomado={retomado}
          aoConcluir={(texto) => {
            fechar();
            aoConcluir(texto);
          }}
          aoDesatualizado={(erro) => {
            fechar();
            aoDesatualizado(aberto, erro);
          }}
          aoFechar={fechar}
          aoMudarSituacao={setSituacao}
        />
      )}
    </section>
  );
}

/**
 * O painel de UMA decisão (rejeitar ou cancelar, 9-4b): ★ POST …/rejeicao ou /cancelamento → 204.
 * - o motivo fica só no estado do PainelAcao; no redirect do step-up vai só a ação
 *   (/central/reajustes/:id?retomar=<ação>), nunca o motivo;
 * - revisão com o percentual e o escopo do lote, e o aviso de que as tarifas não mudam; cancelar
 *   o lote de outra pessoa ganha o aviso de atenção; sem caixa "Entendo";
 * - ja_decidido e o resultado ambíguo (rede, tempo esgotado, resposta inválida) vão à página
 *   (`ehDesatualizadoNaDecisao`); as demais recusas ficam no painel.
 */
function DecidirReajuste({
  decisao,
  lote,
  ehSolicitante,
  retomado,
  aoConcluir,
  aoDesatualizado,
  aoFechar,
  aoMudarSituacao,
}: {
  decisao: Decisao;
  lote: ReajusteDetalhe;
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
  const textos = TEXTOS_DECISAO_REAJUSTE[decisao];

  // Aberto por um clique (ou pela volta do redirect): o foco vai para o título do painel.
  useEffect(() => {
    titulo.current?.focus();
  }, []);

  const enviar = ({ motivo }: { motivo: string }): Promise<Resultado<undefined>> =>
    cliente.encerrarReajuste(
      lote.id,
      decisao === 'rejeitar_reajuste' ? 'rejeicao' : 'cancelamento',
      { motivo },
    );

  const resumo = (): ItemResumo[] => [
    { termo: 'Reajuste', valor: percentualDoLote(lote.percentualBp) },
    ...descreverEscopo(lote.escopo).map(({ rotulo, texto }) => ({ termo: rotulo, valor: texto })),
    { termo: 'Pedido por', valor: ehSolicitante ? 'Você' : 'Outra pessoa' },
  ];

  const avisos = (): ReactNode => {
    const naoMudam = (
      <CartaoAviso titulo="As tarifas não mudam">
        <p>
          {decisao === 'rejeitar_reajuste'
            ? 'O pedido é encerrado como rejeitado e as regras vigentes continuam valendo. Um novo pedido pode ser feito depois.'
            : 'O pedido é encerrado como cancelado e as regras vigentes continuam valendo.'}
        </p>
      </CartaoAviso>
    );
    if (decisao === 'cancelar_reajuste' && !ehSolicitante) {
      return (
        <>
          <CartaoAviso variante="atencao" titulo="Atenção: o pedido é de outra pessoa">
            <p>
              Este pedido é de outra pessoa. Você estaria cancelando o pedido dela, sem decidir
              sobre o reajuste.
            </p>
          </CartaoAviso>
          {naoMudam}
        </>
      );
    }
    return naoMudam;
  };

  return (
    <div className="flex flex-col gap-3" aria-labelledby={`${ids}-titulo`} role="group">
      <h3 id={`${ids}-titulo`} ref={titulo} tabIndex={-1} className="font-bold text-marinho">
        {textos.titulo}
      </h3>
      <PainelAcao<Record<string, never>, undefined>
        acao={decisao}
        tituloRevisao={textos.tituloRevisao}
        resumo={resumo}
        avisos={avisos}
        registro="A decisão e o motivo ficam registrados no lote e na auditoria."
        rotuloConfirmar={textos.rotuloConfirmar}
        enviar={enviar}
        destinoDoRedirect={() =>
          `${CAMINHO_REAJUSTES}/${lote.id.toLowerCase()}?${new URLSearchParams({ retomar: decisao }).toString()}`
        }
        mantidoNoRedirect="a ação escolhida é mantida"
        aoSucesso={() => {
          aoConcluir(textos.sucesso);
        }}
        aoDesatualizado={aoDesatualizado}
        desatualizado={ehDesatualizadoNaDecisao}
        retomado={retomado}
        textoRetomado={`Digite o motivo de novo para concluir ${textos.substantivo}.`}
        aoFechar={aoFechar}
        aoMudarSituacao={aoMudarSituacao}
      />
    </div>
  );
}
