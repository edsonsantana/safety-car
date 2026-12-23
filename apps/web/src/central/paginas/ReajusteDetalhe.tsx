import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Botao } from '../../componentes/Botao.tsx';
import { CartaoAviso } from '../../componentes/CartaoAviso.tsx';
import { Titulo } from '../../paginas/Titulo.tsx';
import type { Resultado } from '../api/cliente.ts';
import { CODIGOS_DESATUALIZADO, type ErroCentral, mensagemDaAcao } from '../api/erros.ts';
import { ehUuid } from '../api/guardas.ts';
import type { ReajusteDetalhe as Lote, RegraReajustada, SimulacaoReajuste } from '../api/tipos.ts';
import { useSessaoCentral } from '../autenticacao/contexto.ts';
import { type Retomada, useRetomada } from '../componentes/acao/useRetomada.ts';
import { ErroCarga } from '../componentes/ErroCarga.tsx';
import { Pessoa } from '../componentes/Pessoa.tsx';
import { ResumoSimulacao } from '../componentes/ResumoSimulacao.tsx';
import { SeloSituacaoReajuste } from '../componentes/Selo.tsx';
import { TabelaSimulacao } from '../componentes/TabelaSimulacao.tsx';
import { useCarga } from '../componentes/useCarga.ts';
import {
  abrangenciaDaRegra,
  descreverEscopo,
  formatarDataHora,
  formatarPontosBase,
  formatarValorRegra,
  nomeDoComponente,
  nomeDoServico,
  nomeDoTipoParceiro,
  percentualDoLote,
} from '../formatacao.ts';
import { itemMenu } from '../menu.ts';
import { pluralRegras } from '../simulacao.ts';
import { PERMISSAO_ADMINISTRAR } from './ConcederPermissao.tsx';
import { DecisaoReajuste } from './DecisaoReajuste.tsx';

const CAMINHO_REAJUSTES = itemMenu('reajustes').caminho;
const REAJUSTE_NAO_ENCONTRADO = 'Reajuste não encontrado.';
/** Linhas de regras visíveis antes de "Mostrar todas" (decidido na 9-2a). */
export const REGRAS_VISIVEIS = 50;

const naoEncontrado = (erro: ErroCentral) =>
  erro.status === 404 || erro.codigo === 'nao_encontrado';

/**
 * Detalhe de um lote de reajuste (etapa 9-2a, só leitura): GET /central/reajustes/:id.
 * - :id que não é UUID: "Reajuste não encontrado." sem nenhuma chamada; o 404 da API dá o mesmo
 *   texto; os demais erros, o texto do catálogo de mensagens (nunca o da API);
 * - números INTEIROS do começo ao fim (pontos-base, centavos): o "%" e o "R$" só na formatação;
 * - o limite mostrado é o COPIADO no pedido (limiteBpNaCriacao): é ele que vale na aprovação,
 *   não o vigente;
 * - motivos e índice como texto (o React escapa); quem pediu e quem decidiu: "Você", "Ver
 *   operador" (só com conceder_permissao) ou "Outra pessoa"; nunca e-mail nem UUID na tela;
 * - no aprovado, as regras gravadas (antes → depois, na unidade de cada uma): as primeiras 50 e
 *   "Mostrar todas as N regras" (a API não pagina);
 * - ao carregar, o foco vai ao título dos dados;
 * - só no lote em aberto, "Simular com as regras de agora" (etapa 9-2b), sob demanda;
 * - só no lote em aberto, a seção "Decisão" (etapa 9-4b: rejeitar e cancelar), oculta enquanto o
 *   lote recarrega; sucesso, tela desatualizada e resultado ambíguo (D15) são avisados AQUI, no
 *   topo, e o lote e o /eu recarregam em silêncio;
 * - ?retomar=rejeitar_reajuste ou cancelar_reajuste (volta do redirect do step-up, sem valor) é
 *   lido uma vez, sai da URL e só vale se a decisão estiver disponível.
 * A guarda (a mesma da lista) fica na rota; a API e o banco conferem de novo (a simulação exige
 * a mesma permissão da guarda).
 */
export function ReajusteDetalhe() {
  const { id = '' } = useParams();
  // Lida uma vez e tirada da URL aqui, valendo ou não (o id é o da rota).
  const retomada = useRetomada(id.toLowerCase());
  return (
    <>
      <Titulo>Reajuste</Titulo>
      <Link
        to={`${CAMINHO_REAJUSTES}?pagina=1`}
        className="self-start text-link underline underline-offset-2"
      >
        Voltar para os reajustes
      </Link>
      {ehUuid(id) ? (
        <Conteudo key={id.toLowerCase()} id={id.toLowerCase()} retomada={retomada} />
      ) : (
        <p className="text-texto">{REAJUSTE_NAO_ENCONTRADO}</p>
      )}
    </>
  );
}

type Aviso =
  | { tipo: 'sucesso'; texto: string }
  | { tipo: 'desatualizado'; texto: string; recarregado: boolean };

function Conteudo({ id, retomada }: { id: string; retomada: Retomada | null }) {
  const { cliente, recarregar } = useSessaoCentral();
  const carregar = useCallback((sinal: AbortSignal) => cliente.reajuste(id, sinal), [cliente, id]);
  // Recarga silenciosa depois de uma decisão: o lote fica na tela até a resposta.
  const { estado, tentarDeNovo, atualizando } = useCarga(id, carregar, { manterNaRecarga: true });
  const [aviso, setAviso] = useState<Aviso | null>(null);
  // A retomada vale uma vez: depois de uma decisão, a seção que volta não a reabre.
  const [retomadaPendente, setRetomadaPendente] = useState(retomada);

  // Sem useCallback: o React Compiler memoiza.
  const recarregarTudo = (novo: Aviso) => {
    setAviso(novo);
    setRetomadaPendente(null);
    tentarDeNovo();
    // O /eu de novo, em silêncio (as permissões podem ter mudado nesse meio-tempo).
    void recarregar().catch(() => undefined);
  };

  const blocoAviso =
    aviso &&
    (aviso.tipo === 'sucesso' ? (
      <p role="status" className="font-semibold text-texto">
        {aviso.texto}
      </p>
    ) : (
      <CartaoAviso variante="erro" reacaoAAcao>
        <p>{aviso.texto}</p>
        {aviso.recarregado && <p>Os dados foram atualizados.</p>}
      </CartaoAviso>
    ));

  if (estado.tipo === 'carregando') {
    return (
      <>
        {blocoAviso}
        <p role="status" className="text-texto-sec">
          Carregando reajuste…
        </p>
      </>
    );
  }
  if (estado.tipo === 'erro') {
    return naoEncontrado(estado.erro) ? (
      <p className="text-texto">{REAJUSTE_NAO_ENCONTRADO}</p>
    ) : (
      <>
        {blocoAviso}
        <ErroCarga erro={estado.erro} tentarDeNovo={tentarDeNovo} />
      </>
    );
  }
  const lote = estado.valor;
  return (
    <>
      {blocoAviso}
      <DadosLote lote={lote} />
      {/* Enquanto o lote recarrega (o da tela é o de antes da decisão), sem a Decisão: nenhum
          botão sobre um lote que acabou de ser decidido. Ela volta só se ainda estiver em aberto. */}
      {lote.situacao === 'solicitado' && !atualizando && (
        <DecisaoReajuste
          // Outro lote (ou o mesmo, recarregado) começa sem painel aberto.
          key={lote.id}
          lote={lote}
          retomada={retomadaPendente}
          aoConcluir={(texto) => {
            recarregarTudo({ tipo: 'sucesso', texto });
          }}
          aoDesatualizado={(decisao, erro) => {
            recarregarTudo({
              tipo: 'desatualizado',
              texto: mensagemDaAcao(decisao, erro),
              // O resultado ambíguo já diz que a tela foi recarregada.
              recarregado: CODIGOS_DESATUALIZADO.includes(erro.codigo),
            });
          }}
          aoLimparAviso={() => {
            setAviso(null);
          }}
        />
      )}
      {/* Como a Decisão: some enquanto o lote recarrega (o da tela pode já ter sido decidido). */}
      {lote.situacao === 'solicitado' && !atualizando && (
        <SimulacaoLote id={id} limiteDoPedidoBp={lote.limiteBpNaCriacao} />
      )}
      {lote.situacao === 'aprovado' && <RegrasReajustadas regras={lote.regras} />}
    </>
  );
}

/** Antes do primeiro clique: nada é chamado (a rodada 0 resolve na hora, sem rede). */
const OCIOSO: Resultado<SimulacaoReajuste | null> = { ok: true, valor: null };

/**
 * Simulação do lote EM ABERTO com as regras de agora (etapa 9-2b): GET
 * /central/reajustes/:id/simulacao, só leitura e sem OTP recente. Nada é chamado ao abrir: cada
 * clique é uma rodada (a chave do useCarga), e a anterior é cancelada, como ao sair da página.
 * O resultado antigo some durante a nova rodada, para não ser lido como atual. O limite vigente
 * é só informativo: a aprovação usa o copiado no pedido.
 */
function SimulacaoLote({ id, limiteDoPedidoBp }: { id: string; limiteDoPedidoBp: number | null }) {
  const { cliente } = useSessaoCentral();
  const [rodada, setRodada] = useState(0);
  const carregar = useCallback(
    (sinal: AbortSignal) =>
      rodada === 0 ? Promise.resolve(OCIOSO) : cliente.simularLote(id, sinal),
    [cliente, id, rodada],
  );
  const { estado, tentarDeNovo } = useCarga(`${id}#${String(rodada)}`, carregar);
  const fase = rodada === 0 ? 'ociosa' : estado.tipo;
  const simulacao = estado.tipo === 'pronto' ? estado.valor : null;

  const aviso =
    fase === 'carregando'
      ? 'Simulando…'
      : fase === 'pronto' && simulacao !== null
        ? `Simulação pronta: ${pluralRegras(simulacao.itens.length)} no escopo.`
        : '';

  return (
    <section aria-labelledby="simulacao-lote" className="flex flex-col gap-3">
      <h2 id="simulacao-lote" className="text-lg font-bold text-marinho">
        Simulação com as regras de agora
      </h2>
      <p className="text-sm text-texto-sec">
        Calcula este reajuste sobre as regras vigentes agora, sem gravar nada.
      </p>
      <Botao
        variante="secundario"
        className="self-start"
        aria-disabled={fase === 'carregando'}
        onClick={() => {
          if (fase !== 'carregando') setRodada((n) => n + 1);
        }}
      >
        {fase === 'pronto' || rodada > 1 ? 'Simular de novo' : 'Simular com as regras de agora'}
      </Botao>
      <p role="status" className="text-texto-sec">
        {aviso}
      </p>
      {fase === 'erro' && estado.tipo === 'erro' && (
        <ErroCarga erro={estado.erro} tentarDeNovo={tentarDeNovo} />
      )}
      {fase === 'pronto' && simulacao !== null && (
        <>
          <ResumoSimulacao
            itens={simulacao.itens}
            limiteVariacaoBp={simulacao.limiteVariacaoBp}
            limiteDoPedidoBp={limiteDoPedidoBp}
          />
          {simulacao.itens.length > 0 && (
            <TabelaSimulacao
              itens={simulacao.itens}
              legenda="Simulação do reajuste: valor atual e simulado de cada regra"
            />
          )}
        </>
      )}
    </section>
  );
}

/** O limite copiado no pedido e se o percentual passou dele. */
function textoDoLimite({ percentualBp, limiteBpNaCriacao }: Lote): string {
  if (limiteBpNaCriacao === null) return 'Sem limite registrado';
  const limite = formatarPontosBase(limiteBpNaCriacao);
  return percentualBp !== null && Math.abs(percentualBp) > limiteBpNaCriacao
    ? `${limite}; o pedido passou do limite`
    : limite;
}

function DadosLote({ lote: l }: { lote: Lote }) {
  const { acesso } = useSessaoCentral();
  const eu = acesso.tipo === 'liberado' ? acesso.eu.operadorId : undefined;
  const veOperadores =
    acesso.tipo === 'liberado' &&
    acesso.eu.permissoes.some((x) => x.codigo === PERMISSAO_ADMINISTRAR);
  const titulo = useRef<HTMLHeadingElement>(null);

  // Ao carregar o lote, o foco vai ao título dele.
  useEffect(() => {
    titulo.current?.focus();
  }, []);

  const decidido = l.situacao !== 'solicitado';
  const textoLongo = 'break-words whitespace-pre-wrap';

  return (
    <section aria-labelledby="dados-reajuste" className="flex flex-col gap-2">
      <h2 id="dados-reajuste" ref={titulo} tabIndex={-1} className="text-lg font-bold text-marinho">
        {`Reajuste de ${percentualDoLote(l.percentualBp)}`}
      </h2>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-texto sm:grid-cols-[max-content_1fr]">
        <dt className="font-semibold">Percentual</dt>
        <dd className="font-bold">{percentualDoLote(l.percentualBp)}</dd>
        <dt className="font-semibold">Situação</dt>
        <dd>
          <SeloSituacaoReajuste situacao={l.situacao} />
        </dd>
        {descreverEscopo(l.escopo).map(({ rotulo, texto }) => (
          <div key={rotulo} className="contents">
            <dt className="font-semibold">{rotulo}</dt>
            <dd>{texto}</dd>
          </div>
        ))}
        <dt className="font-semibold">Limite de variação no pedido</dt>
        <dd>{textoDoLimite(l)}</dd>
        <dt className="font-semibold">Pedido em</dt>
        <dd>{formatarDataHora(l.solicitadoEm)}</dd>
        <dt className="font-semibold">Pedido por</dt>
        <dd>
          <Pessoa
            id={l.solicitadoPor}
            eu={eu}
            veOperadores={veOperadores}
            detalhe="que fez o pedido"
          />
        </dd>
        <dt className="font-semibold">Motivo do pedido</dt>
        <dd className={textoLongo}>{l.motivo}</dd>
        <dt className="font-semibold">Motivo da exceção</dt>
        <dd className={textoLongo}>{l.motivoExcecao ?? '—'}</dd>
        <dt className="font-semibold">Índice de referência</dt>
        <dd className="break-words">{l.indiceReferencia ?? '—'}</dd>
        {decidido && (
          <>
            <dt className="font-semibold">Decidido por</dt>
            <dd>
              <Pessoa
                id={l.decididoPor}
                eu={eu}
                veOperadores={veOperadores}
                detalhe="que decidiu o pedido"
              />
            </dd>
            <dt className="font-semibold">Decidido em</dt>
            <dd>{formatarDataHora(l.decididoEm)}</dd>
            <dt className="font-semibold">Motivo da decisão</dt>
            <dd className={textoLongo}>{l.motivoDecisao ?? '—'}</dd>
          </>
        )}
        {l.situacao === 'aprovado' && (
          <>
            <dt className="font-semibold">Começou a valer em</dt>
            <dd>{formatarDataHora(l.inicioEfetivo)}</dd>
            <dt className="font-semibold">Regras reajustadas</dt>
            <dd>{String(l.regrasAfetadas ?? l.regras.length)}</dd>
          </>
        )}
      </dl>
    </section>
  );
}

/**
 * Regras gravadas pela aprovação, na ordem da API (tipo, serviço, UF nacional primeiro,
 * componente). A API não pagina (até ~1.180 regras): a tabela mostra as primeiras 50 e um botão
 * alterna para todas; o foco fica no botão, que não sai do lugar.
 */
function RegrasReajustadas({ regras }: { regras: RegraReajustada[] }) {
  const [todas, setTodas] = useState(false);
  const idTabela = useId();
  const total = regras.length;
  const visiveis = todas ? regras : regras.slice(0, REGRAS_VISIVEIS);
  const plural = (n: number) => `${String(n)} ${n === 1 ? 'regra' : 'regras'}`;

  return (
    <section aria-labelledby="regras-reajustadas" className="flex flex-col gap-3">
      <h2 id="regras-reajustadas" className="text-lg font-bold text-marinho">
        Regras reajustadas
      </h2>
      {total === 0 ? (
        <p className="text-texto">Nenhuma regra registrada.</p>
      ) : (
        <>
          <p className="text-sm text-texto-sec">
            {visiveis.length < total
              ? `Mostrando ${String(visiveis.length)} de ${plural(total)}.`
              : `${plural(total)}.`}
          </p>
          <div className="overflow-x-auto rounded-xl border border-borda bg-branco">
            <table
              id={idTabela}
              className="w-full min-w-[720px] border-collapse text-left text-sm text-texto"
            >
              <caption className="sr-only">Regras reajustadas: valor antes e depois</caption>
              <thead className="bg-fundo text-marinho">
                <tr>
                  {[
                    'Tipo de parceiro',
                    'Serviço',
                    'Abrangência',
                    'Componente',
                    'Antes',
                    'Depois',
                  ].map((coluna) => (
                    <th key={coluna} scope="col" className="px-3 py-2 font-bold">
                      {coluna}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visiveis.map((r) => (
                  <tr key={r.regraId} className="border-t border-borda">
                    <td className="px-3 py-2">{nomeDoTipoParceiro(r.tipoParceiro)}</td>
                    <td className="px-3 py-2">{nomeDoServico(r.servico)}</td>
                    <td className="px-3 py-2">{abrangenciaDaRegra(r.uf)}</td>
                    <td className="px-3 py-2">{nomeDoComponente(r.componente)}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {formatarValorRegra(r.valorBase, r.unidade)}
                    </td>
                    <td className="px-3 py-2 font-semibold whitespace-nowrap">
                      {formatarValorRegra(r.valorNovo, r.unidade)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {total > REGRAS_VISIVEIS && (
            <Botao
              variante="secundario"
              className="self-start"
              aria-controls={idTabela}
              aria-expanded={todas}
              onClick={() => {
                setTodas((atual) => !atual);
              }}
            >
              {todas
                ? `Mostrar só as primeiras ${String(REGRAS_VISIVEIS)}`
                : `Mostrar todas as ${plural(total)}`}
            </Botao>
          )}
        </>
      )}
    </section>
  );
}
