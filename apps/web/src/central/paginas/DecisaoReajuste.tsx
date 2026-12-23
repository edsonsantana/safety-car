import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react';
import { CartaoAviso } from '../../componentes/CartaoAviso.tsx';
import { Botao } from '../../componentes/Botao.tsx';
import type { Resultado } from '../api/cliente.ts';
import type { ErroCentral } from '../api/erros.ts';
import type { AprovacaoReajuste, ReajusteDetalhe } from '../api/tipos.ts';
import { useSessaoCentral } from '../autenticacao/contexto.ts';
import { ConfirmarTroca } from '../componentes/acao/ConfirmarTroca.tsx';
import { PainelAcao, type SituacaoPainel } from '../componentes/acao/PainelAcao.tsx';
import type { ItemResumo } from '../componentes/acao/RevisaoAcao.tsx';
import type { Retomada } from '../componentes/acao/useRetomada.ts';
import { ErroCarga } from '../componentes/ErroCarga.tsx';
import { ResumoSimulacao } from '../componentes/ResumoSimulacao.tsx';
import { useCarga } from '../componentes/useCarga.ts';
import { descreverEscopo, formatarPontosBase, percentualDoLote } from '../formatacao.ts';
import {
  avisoDaAprovacao,
  CIENCIA_APROVACAO,
  type DecisaoReajuste as Decisao,
  decisoesDoLote,
  ehDecisaoReajuste,
  ehDesatualizadoNaDecisao,
  sucessoDaAprovacao,
  TEXTO_LOTE_ANTIGO,
  TEXTO_PROPRIO_PEDIDO,
  TEXTOS_DECISAO_REAJUSTE,
} from '../formularios/decisaoReajuste.ts';
import { itemMenu } from '../menu.ts';
import { quantasMudam, recusaPrevista } from '../simulacao.ts';

const CAMINHO_REAJUSTES = itemMenu('reajustes').caminho;
const SITUACAO_LIVRE: SituacaoPainel = { sujo: false, ocupado: false };

/** As decisões oferecidas na tela (rejeitar e cancelar desde a 9-4b; aprovar desde a 9-4c). */
const DECISOES_PRONTAS: ReadonlySet<Decisao> = new Set<Decisao>([
  'aprovar_reajuste',
  'rejeitar_reajuste',
  'cancelar_reajuste',
]);

/**
 * Seção "Decisão" do lote de reajuste EM ABERTO (etapas 9-4b e 9-4c), no padrão da 8d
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

interface PropsPainel {
  decisao: Decisao;
  lote: ReajusteDetalhe;
  ehSolicitante: boolean;
  retomado: boolean;
  aoConcluir: (textoDoAviso: string) => void;
  aoDesatualizado: (erro: ErroCentral) => void;
  aoFechar: () => void;
  aoMudarSituacao: (situacao: SituacaoPainel) => void;
}

/**
 * O painel de UMA decisão: o título (com o foco ao abrir) e o ramo da decisão. Comum aos dois:
 * - o motivo fica só no estado do PainelAcao; no redirect do step-up vai só a ação
 *   (/central/reajustes/:id?retomar=<ação>), nunca o motivo;
 * - ja_decidido e o resultado ambíguo (rede, tempo esgotado, resposta inválida) vão à página
 *   (`ehDesatualizadoNaDecisao`); as demais recusas ficam no painel.
 */
function DecidirReajuste(props: PropsPainel) {
  const ids = useId();
  const titulo = useRef<HTMLHeadingElement>(null);

  // Aberto por um clique (ou pela volta do redirect): o foco vai para o título do painel.
  useEffect(() => {
    titulo.current?.focus();
  }, []);

  return (
    <div className="flex flex-col gap-3" aria-labelledby={`${ids}-titulo`} role="group">
      <h3 id={`${ids}-titulo`} ref={titulo} tabIndex={-1} className="font-bold text-marinho">
        {TEXTOS_DECISAO_REAJUSTE[props.decisao].titulo}
      </h3>
      {props.decisao === 'aprovar_reajuste' ? (
        <PainelAprovar {...props} />
      ) : (
        <PainelEncerrar {...props} decisao={props.decisao} />
      )}
    </div>
  );
}

/** O lote na revisão: percentual, escopo e quem pediu. */
const resumoDoLote = (lote: ReajusteDetalhe, ehSolicitante: boolean): ItemResumo[] => [
  { termo: 'Reajuste', valor: percentualDoLote(lote.percentualBp) },
  ...descreverEscopo(lote.escopo).map(({ rotulo, texto }) => ({ termo: rotulo, valor: texto })),
  { termo: 'Pedido por', valor: ehSolicitante ? 'Você' : 'Outra pessoa' },
];

/** Destino do redirect do step-up: o detalhe com a ação, sem valor nem motivo. */
const destinoDaRetomada = (lote: ReajusteDetalhe, decisao: Decisao) =>
  `${CAMINHO_REAJUSTES}/${lote.id.toLowerCase()}?${new URLSearchParams({ retomar: decisao }).toString()}`;

const REGISTRO = 'A decisão e o motivo ficam registrados no lote e na auditoria.';

/**
 * Rejeitar ou cancelar (9-4b): ★ POST …/rejeicao ou /cancelamento → 204. Revisão com o percentual
 * e o escopo do lote e o aviso de que as tarifas não mudam; cancelar o lote de outra pessoa ganha
 * o aviso de atenção; sem caixa "Entendo".
 */
function PainelEncerrar({
  decisao,
  lote,
  ehSolicitante,
  retomado,
  aoConcluir,
  aoDesatualizado,
  aoFechar,
  aoMudarSituacao,
}: PropsPainel & { decisao: Exclude<Decisao, 'aprovar_reajuste'> }) {
  const { cliente } = useSessaoCentral();
  const textos = TEXTOS_DECISAO_REAJUSTE[decisao];

  const enviar = ({ motivo }: { motivo: string }): Promise<Resultado<undefined>> =>
    cliente.encerrarReajuste(
      lote.id,
      decisao === 'rejeitar_reajuste' ? 'rejeicao' : 'cancelamento',
      { motivo },
    );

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
    <PainelAcao<Record<string, never>, undefined>
      acao={decisao}
      tituloRevisao={textos.tituloRevisao}
      resumo={() => resumoDoLote(lote, ehSolicitante)}
      avisos={avisos}
      registro={REGISTRO}
      rotuloConfirmar={textos.rotuloConfirmar}
      enviar={enviar}
      destinoDoRedirect={() => destinoDaRetomada(lote, decisao)}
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
  );
}

/** Os números da simulação que a revisão da aprovação mostra. */
interface ContagemAprovacao {
  total: number;
  mudam: number;
}

/**
 * Recusas da API que dependem das regras de agora (D16): a simulação do painel roda UMA vez de
 * novo (uma por recusa, nunca em laço) e o motivo fica. O 22023 do lote antigo vem como
 * dados_invalidos. 403, 429 e 5xx não simulam.
 */
const RECUSAS_QUE_RESSIMULAM: readonly string[] = [
  'valor_a_definir',
  'escopo_vazio',
  'regra_futura',
  'nada_a_alterar',
  'dados_invalidos',
];

/**
 * Aprovar (9-4c): ★ POST …/aprovacao → 200 com as regras gravadas.
 * - D13: o painel roda a PRÓPRIA simulação ao abrir (GET …/:id/simulacao, o mesmo
 *   ResumoSimulacao da seção da página), cancelada ao fechar o painel ou sair; enquanto simula,
 *   se falhar ou se a recusa for prevista, o "Revisar" não passa;
 * - revisão: percentual, escopo, o limite REGISTRADO no pedido (é ele que vale), o aviso forte
 *   com as contagens da simulação e a caixa "Entendo" obrigatória (D14);
 * - D16: as recusas de aplicabilidade ficam no painel e simulam de novo uma vez;
 * - sucesso: o aviso com o que a API devolveu; a tabela das regras é a do detalhe recarregado.
 */
function PainelAprovar({
  lote,
  ehSolicitante,
  retomado,
  aoConcluir,
  aoDesatualizado,
  aoFechar,
  aoMudarSituacao,
}: PropsPainel) {
  const { cliente } = useSessaoCentral();
  const textos = TEXTOS_DECISAO_REAJUSTE.aprovar_reajuste;
  // Cada rodada é uma simulação (a chave do useCarga); a anterior é cancelada, como ao fechar.
  const [rodada, setRodada] = useState(0);
  const [tentouRevisar, setTentouRevisar] = useState(false);
  // Uma recusa da API já fez a simulação rodar de novo (D16): ela aparece também na revisão.
  const [refeita, setRefeita] = useState(false);
  const carregar = useCallback(
    (sinal: AbortSignal) => cliente.simularLote(lote.id, sinal),
    [cliente, lote.id],
  );
  const { estado, tentarDeNovo } = useCarga(`${lote.id}#aprovar#${String(rodada)}`, carregar);
  const simulacao = estado.tipo === 'pronto' ? estado.valor : null;
  const recusa = simulacao === null ? undefined : recusaPrevista(simulacao.itens);

  const bloqueio =
    estado.tipo === 'carregando'
      ? 'Aguarde o fim da simulação para revisar.'
      : estado.tipo === 'erro'
        ? 'Sem a simulação não é possível revisar: tente de novo.'
        : recusa !== undefined
          ? 'Com as regras de agora, a aprovação seria recusada: não é possível revisar.'
          : null;
  const mostrarBloqueio = bloqueio !== null && (tentouRevisar || recusa !== undefined);

  const validarCampos = (): { ok: true; valor: ContagemAprovacao } | { ok: false } => {
    if (simulacao === null || recusa !== undefined) {
      setTentouRevisar(true);
      return { ok: false };
    }
    return {
      ok: true,
      valor: { total: simulacao.itens.length, mudam: quantasMudam(simulacao.itens) },
    };
  };

  const limite = lote.limiteBpNaCriacao;
  const resumo = (): ItemResumo[] => [
    ...resumoDoLote(lote, ehSolicitante),
    {
      termo: 'Limite registrado no pedido',
      valor:
        limite === null
          ? 'Sem limite registrado'
          : `${formatarPontosBase(limite)} (é este que vale, não o vigente)`,
    },
    { termo: 'Começa a valer', valor: 'Assim que você confirmar.' },
  ];

  // A simulação (com "Simulando…", a falha e o resumo), no passo de editar e, depois de uma
  // recusa que simula de novo (D16), também na revisão, onde o painel fica.
  const blocoSimulacao = (titulo: string, comBloqueio: boolean) => (
    <div className="flex flex-col gap-2">
      <h4 className="font-semibold text-marinho">{titulo}</h4>
      <p className="text-sm text-texto-sec">
        Calculada com as regras vigentes agora, sem gravar nada.
      </p>
      <p role="status" className="text-texto-sec">
        {estado.tipo === 'carregando' ? 'Simulando…' : ''}
      </p>
      {estado.tipo === 'erro' && <ErroCarga erro={estado.erro} tentarDeNovo={tentarDeNovo} />}
      {simulacao !== null && (
        <ResumoSimulacao
          itens={simulacao.itens}
          limiteVariacaoBp={simulacao.limiteVariacaoBp}
          limiteDoPedidoBp={limite}
        />
      )}
      {comBloqueio && mostrarBloqueio && (
        <p role={tentouRevisar ? 'alert' : undefined} className="text-sm font-semibold text-erro">
          {bloqueio}
        </p>
      )}
    </div>
  );

  const avisos = ({ total, mudam }: ContagemAprovacao): ReactNode => (
    <>
      <CartaoAviso variante="atencao" titulo="Atenção: a aprovação vale na hora">
        {avisoDaAprovacao(total, mudam).map((paragrafo) => (
          <p key={paragrafo}>{paragrafo}</p>
        ))}
      </CartaoAviso>
      {refeita && blocoSimulacao('Simulação refeita depois da recusa', false)}
    </>
  );

  return (
    <PainelAcao<ContagemAprovacao, AprovacaoReajuste>
      acao="aprovar_reajuste"
      campos={blocoSimulacao('Simulação para a aprovação', true)}
      validarCampos={validarCampos}
      tituloRevisao={textos.tituloRevisao}
      resumo={resumo}
      avisos={avisos}
      registro={REGISTRO}
      ciencia={() => CIENCIA_APROVACAO}
      rotuloConfirmar={textos.rotuloConfirmar}
      enviar={({ motivo }) => cliente.aprovarReajuste(lote.id, { motivo })}
      destinoDoRedirect={() => destinoDaRetomada(lote, 'aprovar_reajuste')}
      mantidoNoRedirect="a ação escolhida é mantida"
      aoSucesso={(aprovacao) => {
        aoConcluir(sucessoDaAprovacao(aprovacao));
      }}
      aoDesatualizado={aoDesatualizado}
      desatualizado={ehDesatualizadoNaDecisao}
      aoErro={(erro) => {
        if (RECUSAS_QUE_RESSIMULAM.includes(erro.codigo)) {
          setTentouRevisar(false);
          setRefeita(true);
          setRodada((n) => n + 1);
        }
      }}
      retomado={retomado}
      textoRetomado={`Digite o motivo de novo para concluir ${textos.substantivo}.`}
      aoFechar={aoFechar}
      aoMudarSituacao={aoMudarSituacao}
    />
  );
}
