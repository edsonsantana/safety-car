import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Botao } from '../../componentes/Botao.tsx';
import { CartaoAviso } from '../../componentes/CartaoAviso.tsx';
import { Titulo } from '../../paginas/Titulo.tsx';
import type { Resultado } from '../api/cliente.ts';
import type { ErroCentral } from '../api/erros.ts';
import type { CorpoSimulacaoReajuste, ReajusteCriado, SimulacaoReajuste } from '../api/tipos.ts';
import { useSessaoCentral } from '../autenticacao/contexto.ts';
import { ConfirmarTroca } from '../componentes/acao/ConfirmarTroca.tsx';
import type { SituacaoPainel } from '../componentes/acao/PainelAcao.tsx';
import { type Retomada, useRetomada } from '../componentes/acao/useRetomada.ts';
import { ErroCarga } from '../componentes/ErroCarga.tsx';
import { type FocoDosCampos, FormularioEscopo } from '../componentes/reajuste/FormularioEscopo.tsx';
import { PainelPedido, RevisaoPedido } from '../componentes/reajuste/PedidoReajuste.tsx';
import { ResumoSimulacao } from '../componentes/ResumoSimulacao.tsx';
import { TabelaSimulacao } from '../componentes/TabelaSimulacao.tsx';
import { useCarga } from '../componentes/useCarga.ts';
import { formatarPontosBase } from '../formatacao.ts';
import {
  type AjustePontosBase,
  type CampoFormulario,
  chaveDoCorpo,
  destinoDoPedido,
  type ErroFormulario,
  escopoDoCorpo,
  type FormularioReajuste,
  FORMULARIO_INICIAL,
  lerFormularioDaUrl,
  ORDEM_CAMPOS,
  urlDoFormulario,
  validarFormulario,
} from '../formularios/escopoReajuste.ts';
import { itemMenu, NOVO_REAJUSTE } from '../menu.ts';
import { bloqueioDoPedido, exigeExcecao, pluralRegras, quantasMudam } from '../simulacao.ts';

const CAMINHO_REAJUSTES = itemMenu('reajustes').caminho;
const RETOMAR = 'retomar';

/** A simulação pedida: o corpo, a chave canônica dele e a rodada (cada clique, uma). */
interface Pedido {
  corpo: CorpoSimulacaoReajuste;
  chave: string;
  rodada: number;
}

/** Sem pedido: nada vai para a rede (a carga "ociosa" resolve na hora). */
const OCIOSO: Resultado<SimulacaoReajuste | null> = { ok: true, valor: null };

/** Recusas do pedido que mostram que as regras mudaram desde a simulação: simule de novo. */
const CODIGOS_SIMULACAO_VENCIDA: readonly string[] = [
  'valor_a_definir',
  'escopo_vazio',
  'regra_futura',
  'nada_a_alterar',
  'dados_invalidos',
];

/**
 * Novo pedido de reajuste (etapas 9-3a e 9-3b), em três etapas na mesma página:
 * - escolher: percentual e escopo, simulação sob demanda com as regras de agora (sem OTP). Mudar
 *   qualquer campo descarta o resultado e cancela a chamada; resposta tardia é ignorada.
 *   "Continuar para a revisão" só com a simulação pronta, sem recusa prevista e com limite (D11);
 * - pedir: a revisão (o escopo como o banco grava) e o PainelAcao com motivo, motivo da exceção
 *   (só acima do limite) e índice (opcional) → ★ POST com o step-up de sempre;
 * - enviado: o cartão de sucesso, com "Ver reajuste" e "Fazer outro pedido" (D8).
 * URL (D10): espelha o percentual e o escopo com replace, limpa enquanto o formulário for o
 * inicial; o ?retomar fica até o useRetomada tirá-lo. Nunca motivo, exceção, índice nem outro
 * texto livre (nem no storage, no título, em aviso dinâmico ou no console).
 * A guarda (solicitar_reajuste_taxa) fica na rota; a API confere de novo.
 */
export function NovoReajuste() {
  const retomada = useRetomada(NOVO_REAJUSTE.id);
  // "Fazer outro pedido" recomeça do zero (e a retomada só vale para o primeiro).
  const [geracao, setGeracao] = useState(0);
  return (
    <>
      <Titulo>Novo pedido de reajuste</Titulo>
      <Link
        to={`${CAMINHO_REAJUSTES}?pagina=1`}
        className="self-start text-link underline underline-offset-2"
      >
        Voltar para os reajustes
      </Link>
      <p className="text-texto-sec">
        Escolha o percentual e o escopo e simule com as regras vigentes agora; depois, revise e
        envie o pedido. Outra pessoa, com &quot;Aprovar reajuste de taxas&quot;, decide. O valor
        novo de cada regra só é calculado na aprovação.
      </p>
      <Conteudo
        key={geracao}
        retomada={geracao === 0 ? retomada : null}
        doZero={geracao > 0}
        recomecar={() => {
          setGeracao((n) => n + 1);
        }}
      />
    </>
  );
}

type Etapa = 'escolher' | 'pedir' | 'enviado';
type Foco = 'revisao' | 'percentual' | 'sucesso';

function Conteudo({
  retomada,
  doZero,
  recomecar,
}: {
  retomada: Retomada | null;
  /** "Fazer outro pedido": o formulário inicial, sem ler a URL (que pode ainda não ter sido limpa). */
  doZero: boolean;
  recomecar: () => void;
}) {
  const { cliente } = useSessaoCentral();
  const [parametros, setParametros] = useSearchParams();
  const [formulario, setFormulario] = useState<FormularioReajuste>(() =>
    doZero ? FORMULARIO_INICIAL : lerFormularioDaUrl(parametros),
  );
  // Volta do redirect do step-up: só se o formulário da URL for válido (senão, ignorada).
  const [veioDoRedirect, setVeioDoRedirect] = useState(
    () => retomada?.acao === 'pedir_reajuste' && validarFormulario(formulario).ok,
  );
  const [erros, setErros] = useState<Partial<Record<CampoFormulario, ErroFormulario>>>({});
  const [ajuste, setAjuste] = useState<AjustePontosBase>();
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [rodadas, setRodadas] = useState(0);
  const [descartada, setDescartada] = useState(false);
  const [etapa, setEtapa] = useState<Etapa>('escolher');
  const [vencida, setVencida] = useState(false);
  const [excecaoForcada, setExcecaoForcada] = useState(false);
  const [situacao, setSituacao] = useState<SituacaoPainel>({ sujo: false, ocupado: false });
  const [trocaPendente, setTrocaPendente] = useState(false);
  const [criado, setCriado] = useState<ReajusteCriado | null>(null);
  // Foco a mover depois que a etapa trocar (ref: não é estado de tela).
  const focoPendente = useRef<Foco | null>(null);
  const foco = useRef<FocoDosCampos>({});
  const tituloRevisao = useRef<HTMLHeadingElement>(null);
  const tituloSucesso = useRef<HTMLHeadingElement>(null);

  // D10: a URL espelha o formulário (replace), limpa enquanto ele for o inicial; o ?retomar
  // continua até o useRetomada tirá-lo.
  const desejada = urlDoFormulario(formulario);
  useEffect(() => {
    const atual = new URLSearchParams(parametros);
    atual.delete(RETOMAR);
    if (atual.toString() === desejada) return;
    setParametros(
      (correntes) => {
        const novos = new URLSearchParams(desejada);
        const retomar = correntes.get(RETOMAR);
        if (retomar !== null) novos.set(RETOMAR, retomar);
        return novos;
      },
      { replace: true },
    );
  }, [desejada, parametros, setParametros]);

  useEffect(() => {
    const alvo = focoPendente.current;
    focoPendente.current = null;
    if (alvo === 'revisao') tituloRevisao.current?.focus();
    if (alvo === 'sucesso') tituloSucesso.current?.focus();
    if (alvo === 'percentual') foco.current.percentual?.focus();
  }, [etapa]);

  const carregarRegioes = useCallback((sinal: AbortSignal) => cliente.regioes(sinal), [cliente]);
  const { estado: regioes, tentarDeNovo: tentarRegioes } = useCarga('regioes', carregarRegioes);

  const carregar = useCallback(
    (sinal: AbortSignal) =>
      pedido === null ? Promise.resolve(OCIOSO) : cliente.simularReajuste(pedido.corpo, sinal),
    [cliente, pedido],
  );
  const { estado, tentarDeNovo } = useCarga(
    pedido === null ? 'ociosa' : `${pedido.chave}#${String(pedido.rodada)}`,
    carregar,
  );
  const fase = pedido === null ? 'ociosa' : estado.tipo;
  const simulacao = estado.tipo === 'pronto' ? estado.valor : null;

  function aoMudar(novo: FormularioReajuste, ajusteNovo?: AjustePontosBase) {
    setFormulario(novo);
    setAjuste(ajusteNovo);
    // Erros já mostrados acompanham o que foi corrigido.
    if (Object.keys(erros).length > 0) {
      const v = validarFormulario(novo);
      setErros(v.ok ? {} : v.erros);
    }
    // Qualquer mudança descarta a simulação (e cancela a chamada em andamento).
    if (pedido !== null) {
      setPedido(null);
      setDescartada(true);
    }
  }

  function simular() {
    if (fase === 'carregando') return;
    const v = validarFormulario(formulario);
    if (!v.ok) {
      setErros(v.erros);
      const primeiro = ORDEM_CAMPOS.find((c) => v.erros[c] !== undefined);
      if (primeiro !== undefined) foco.current[primeiro]?.focus();
      return;
    }
    setErros({});
    setDescartada(false);
    setVencida(false);
    setExcecaoForcada(false);
    setRodadas((n) => n + 1);
    setPedido({ corpo: v.corpo, chave: chaveDoCorpo(v.corpo), rodada: rodadas + 1 });
  }

  const aoErroDoPedido = useCallback((erro: ErroCentral) => {
    if (erro.codigo === 'motivo_excecao_exigido') setExcecaoForcada(true);
    else if (CODIGOS_SIMULACAO_VENCIDA.includes(erro.codigo)) setVencida(true);
  }, []);

  const aoSucesso = useCallback((lote: ReajusteCriado) => {
    setCriado(lote);
    setEtapa('enviado');
    setVeioDoRedirect(false);
    // A URL fica limpa: o F5 não traz de volta o pedido enviado.
    setFormulario(FORMULARIO_INICIAL);
    setPedido(null);
    focoPendente.current = 'sucesso';
  }, []);

  function voltarAoEscopo() {
    setTrocaPendente(false);
    setSituacao({ sujo: false, ocupado: false });
    setVeioDoRedirect(false);
    setEtapa('escolher');
    focoPendente.current = 'percentual';
  }

  if (etapa === 'enviado' && criado !== null) {
    return <Enviado criado={criado} tituloRef={tituloSucesso} recomecar={recomecar} />;
  }

  const escopo =
    pedido === null
      ? undefined
      : escopoDoCorpo(pedido.corpo, regioes.tipo === 'pronto' ? regioes.valor : []);
  const bloqueio = simulacao === null ? undefined : bloqueioDoPedido(simulacao);
  const limite = simulacao?.limiteVariacaoBp ?? null;
  const excecao =
    pedido !== null &&
    simulacao !== null &&
    (excecaoForcada || exigeExcecao(pedido.corpo.percentualBp, simulacao.limiteVariacaoBp));

  if (
    etapa === 'pedir' &&
    pedido !== null &&
    simulacao !== null &&
    limite !== null &&
    escopo !== undefined
  ) {
    const corpo = pedido.corpo;
    return (
      <>
        <RevisaoPedido
          corpo={corpo}
          escopo={escopo}
          totalRegras={simulacao.itens.length}
          regrasQueMudam={quantasMudam(simulacao.itens)}
          limiteBp={limite}
          exigeExcecao={excecao}
          tituloRef={tituloRevisao}
        />
        <div className="flex flex-col gap-2">
          <Botao
            variante="secundario"
            className="self-start"
            disabled={situacao.ocupado}
            onClick={() => {
              if (situacao.sujo) setTrocaPendente(true);
              else voltarAoEscopo();
            }}
          >
            Alterar percentual ou escopo
          </Botao>
          {trocaPendente && (
            <ConfirmarTroca
              rotuloNovo="Alterar percentual ou escopo"
              rotuloAtual="Pedido de reajuste"
              descartar={voltarAoEscopo}
              continuar={() => {
                setTrocaPendente(false);
              }}
            />
          )}
        </div>
        <section aria-labelledby="titulo-pedido" className="flex flex-col gap-3">
          <h2 id="titulo-pedido" className="text-lg font-bold text-marinho">
            Motivo e envio
          </h2>
          <PainelPedido
            corpo={corpo}
            escopo={escopo}
            limiteBp={limite}
            exigeExcecao={excecao}
            retomado={veioDoRedirect}
            enviar={cliente.pedirReajuste}
            destinoDoRedirect={() => destinoDoPedido(NOVO_REAJUSTE.caminho, formulario)}
            aoSucesso={aoSucesso}
            aoErro={aoErroDoPedido}
            aoMudarSituacao={setSituacao}
          />
        </section>
      </>
    );
  }

  const aviso =
    fase === 'carregando'
      ? 'Simulando…'
      : fase === 'pronto' && simulacao !== null
        ? `Simulação pronta: ${pluralRegras(simulacao.itens.length)} no escopo.`
        : fase === 'ociosa' && descartada
          ? 'O escopo mudou: simule de novo.'
          : '';

  return (
    <>
      {veioDoRedirect && (
        <CartaoAviso titulo="Código confirmado">
          <p>
            O percentual e o escopo foram mantidos. Simule de novo para continuar; o motivo, o
            motivo da exceção e o índice precisam ser digitados de novo.
          </p>
        </CartaoAviso>
      )}
      <FormularioEscopo
        valor={formulario}
        aoMudar={aoMudar}
        erros={erros}
        ajuste={ajuste}
        regioes={regioes}
        tentarRegioes={tentarRegioes}
        foco={foco}
        aoEnviar={simular}
      >
        <div className="flex flex-col gap-2">
          <Botao type="submit" className="self-start" aria-disabled={fase === 'carregando'}>
            {rodadas > 0 ? 'Simular de novo' : 'Simular'}
          </Botao>
          <p role="status" className="text-texto-sec">
            {aviso}
          </p>
        </div>
      </FormularioEscopo>
      {fase === 'erro' && estado.tipo === 'erro' && (
        <ErroCarga erro={estado.erro} tentarDeNovo={tentarDeNovo} />
      )}
      {fase === 'pronto' && simulacao !== null && pedido !== null && (
        <section aria-labelledby="resultado-simulacao" className="flex flex-col gap-3">
          <h2 id="resultado-simulacao" className="text-lg font-bold text-marinho">
            Resultado da simulação
          </h2>
          <ResumoSimulacao
            itens={simulacao.itens}
            limiteVariacaoBp={simulacao.limiteVariacaoBp}
            momento="pedido"
          />
          <p className="text-texto">
            {linhaDoLimite(pedido.corpo.percentualBp, simulacao.limiteVariacaoBp)}
          </p>
          <Continuar
            vencida={vencida}
            bloqueio={bloqueio}
            semEscopo={escopo === undefined}
            continuar={() => {
              setEtapa('pedir');
              focoPendente.current = 'revisao';
            }}
          />
          {simulacao.itens.length > 0 && (
            <TabelaSimulacao
              itens={simulacao.itens}
              legenda="Simulação do novo reajuste: valor atual e simulado de cada regra"
            />
          )}
        </section>
      )}
    </>
  );
}

/** "Continuar para a revisão", ou por que não dá (D11: recusa prevista e limite nulo). */
function Continuar({
  vencida,
  bloqueio,
  semEscopo,
  continuar,
}: {
  vencida: boolean;
  bloqueio: ReturnType<typeof bloqueioDoPedido>;
  semEscopo: boolean;
  continuar: () => void;
}) {
  if (vencida) {
    return (
      <p className="font-semibold text-texto">
        As regras mudaram desde a simulação: simule de novo para continuar.
      </p>
    );
  }
  // Limite nulo: a linha do limite já diz que o pedido não pode ser confirmado agora.
  if (bloqueio === 'limite_indisponivel') return null;
  if (bloqueio === 'recusa') {
    return (
      <p className="text-texto">
        Para continuar, a simulação não pode prever recusa: mude o escopo e simule de novo.
      </p>
    );
  }
  if (semEscopo) {
    return <p className="text-texto">Carregue as regiões de novo para continuar.</p>;
  }
  return (
    <Botao className="self-start" onClick={continuar}>
      Continuar para a revisão
    </Botao>
  );
}

/** Cartão de sucesso (D8): o lote criado, "Ver reajuste" e "Fazer outro pedido". */
function Enviado({
  criado,
  tituloRef,
  recomecar,
}: {
  criado: ReajusteCriado;
  tituloRef: RefObject<HTMLHeadingElement | null>;
  recomecar: () => void;
}) {
  const limite = formatarPontosBase(criado.limiteBpNaCriacao);
  return (
    <section
      aria-labelledby="pedido-enviado"
      className="flex flex-col gap-3 rounded-xl border border-borda bg-branco p-4"
    >
      <h2
        id="pedido-enviado"
        ref={tituloRef}
        tabIndex={-1}
        className="text-lg font-bold text-marinho"
      >
        Pedido de reajuste enviado
      </h2>
      <p className="text-texto">
        {`Percentual de ${formatarPontosBase(criado.percentualBp, true)}. Outra pessoa, com "Aprovar reajuste de taxas", aprova ou rejeita o pedido; o valor novo de cada regra é calculado na aprovação.`}
      </p>
      <p className="text-texto">
        {criado.acimaDoLimite
          ? `Limite de variação registrado no pedido: ${limite}. O percentual passa desse limite: o pedido leva o motivo da exceção.`
          : `Limite de variação registrado no pedido: ${limite}.`}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Link
          to={`${CAMINHO_REAJUSTES}/${criado.id}`}
          className="text-link underline underline-offset-2"
        >
          Ver reajuste
        </Link>
        <Botao variante="secundario" onClick={recomecar}>
          Fazer outro pedido
        </Botao>
      </div>
    </section>
  );
}

/**
 * O percentual do CORPO simulado diante do limite vigente, só em inteiros (pontos-base). Só
 * informa: quem decide é o banco (SC025).
 */
function linhaDoLimite(percentualBp: number, limiteBp: number | null): string {
  if (limiteBp === null) return 'Limite indisponível: o pedido não poderá ser confirmado agora.';
  const percentual = formatarPontosBase(percentualBp, true);
  const limite = formatarPontosBase(limiteBp);
  return Math.abs(percentualBp) > limiteBp
    ? `${percentual} passa do limite vigente de ${limite}: o pedido vai exigir o motivo da exceção.`
    : `${percentual} está dentro do limite vigente de ${limite}.`;
}
