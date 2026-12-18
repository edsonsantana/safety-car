import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Botao } from '../../componentes/Botao.tsx';
import { CartaoAviso } from '../../componentes/CartaoAviso.tsx';
import { Titulo } from '../../paginas/Titulo.tsx';
import { type ErroCentral, mensagemDaAcao } from '../api/erros.ts';
import { ehUuid } from '../api/guardas.ts';
import type { AlteracaoParametroDetalhe, ParametroVigente, TipoParametro } from '../api/tipos.ts';
import { useSessaoCentral } from '../autenticacao/contexto.ts';
import { ConfirmarTroca } from '../componentes/acao/ConfirmarTroca.tsx';
import type { SituacaoPainel } from '../componentes/acao/PainelAcao.tsx';
import { type Retomada, useRetomada } from '../componentes/acao/useRetomada.ts';
import { ErroCarga } from '../componentes/ErroCarga.tsx';
import { Pessoa } from '../componentes/Pessoa.tsx';
import { SeloSituacaoPedido } from '../componentes/Selo.tsx';
import { type EstadoCarga, useCarga } from '../componentes/useCarga.ts';
import { formatarDataHora, formatarValorParametro, nomeDoParametro } from '../formatacao.ts';
import {
  DECISOES_PEDIDO,
  type DecisaoPedido,
  ehDecisaoPedido,
  TEXTOS_DECISAO,
} from '../formularios/decisaoPedido.ts';
import { itemMenu } from '../menu.ts';
import { PERMISSAO_ADMINISTRAR } from './ConcederPermissao.tsx';
import { DecidirPedido } from './DecidirPedido.tsx';

const CAMINHO_PEDIDOS = itemMenu('pedidos-parametro').caminho;
const PEDIDO_NAO_ENCONTRADO = 'Pedido não encontrado.';
const APROVAR_ALTERACAO = 'aprovar_alteracao_parametro';
const ADMINISTRAR_PARAMETROS = 'administrar_parametros';
const SITUACAO_LIVRE: SituacaoPainel = { sujo: false, ocupado: false };

type Aviso = { tipo: 'sucesso'; texto: string } | { tipo: 'desatualizado'; texto: string };

const naoEncontrado = (erro: ErroCentral) =>
  erro.status === 404 || erro.codigo === 'nao_encontrado';

/**
 * Detalhe de um pedido de alteração de parâmetro: GET /central/parametro-alteracoes/:id (8d-2) e
 * o catálogo (GET /central/parametros), para o tipo e o valor vigente.
 * - :id que não é UUID: "Pedido não encontrado." sem nenhuma chamada; o 404 da API dá o mesmo
 *   texto; os demais erros, o texto do catálogo de mensagens (nunca o da API);
 * - catálogo indisponível: o detalhe segue, com os valores sem a unidade (e sem aprovar, que
 *   precisa mostrar o valor vigente);
 * - valores em TEXTO decimal do começo ao fim (nunca number);
 * - quem pediu e quem decidiu: "Você", "Ver operador" (só com conceder_permissao) ou "Outra
 *   pessoa"; nunca e-mail nem UUID na tela; motivos como texto (o React escapa);
 * - ao carregar, o foco vai ao título do pedido (o nome do parâmetro).
 * Decisão (8d-3), só com o pedido em aberto, UM painel por vez:
 * - aprovar e rejeitar: com aprovar_alteracao_parametro e só quando o pedido NÃO é do operador
 *   logado (o banco recusaria, SC017); para o próprio pedido, a tela explica quem decide;
 * - cancelar: com administrar_parametros, inclusive o pedido de outra pessoa (com aviso);
 * - sucesso e tela desatualizada (ja_decidido, pedido_em_aberto) são avisados AQUI, no topo; o
 *   pedido e o catálogo recarregam em silêncio, e o /eu também;
 * - enquanto o PEDIDO recarrega em silêncio (o da tela é o de antes da decisão), a seção Decisão
 *   não aparece: nenhum botão sobre um pedido que acabou de ser decidido. Ela volta só se a
 *   resposta ainda disser "Em aberto" (a API e o banco barram uma segunda decisão); se a
 *   recarga falhar, a tela de erro com "Tentar de novo" já não tem a seção;
 * - ?retomar=aprovar_parametro, rejeitar_parametro ou cancelar_parametro (volta do redirect do
 *   step-up, sem valor) é lido uma vez, sai da URL e só vale se a ação estiver disponível.
 * A guarda (a mesma de "Pedidos de parâmetro") fica na rota; a API e o banco conferem de novo.
 */
export function PedidoParametroDetalhe() {
  const { id = '' } = useParams();
  const retomada = useRetomada(id.toLowerCase());
  return (
    <>
      <Titulo>Pedido de parâmetro</Titulo>
      <Link
        to={`${CAMINHO_PEDIDOS}?pagina=1`}
        className="self-start text-link underline underline-offset-2"
      >
        Voltar para os pedidos
      </Link>
      {ehUuid(id) ? (
        <Conteudo key={id.toLowerCase()} id={id.toLowerCase()} retomada={retomada} />
      ) : (
        <p className="text-texto">{PEDIDO_NAO_ENCONTRADO}</p>
      )}
    </>
  );
}

function Conteudo({ id, retomada }: { id: string; retomada: Retomada | null }) {
  const { cliente, recarregar } = useSessaoCentral();
  const carregarPedido = useCallback(
    (sinal: AbortSignal) => cliente.alteracaoParametro(id, sinal),
    [cliente, id],
  );
  const carregarCatalogo = useCallback(
    (sinal: AbortSignal) => cliente.parametros(sinal),
    [cliente],
  );
  // Recargas silenciosas depois de uma decisão: os dados ficam na tela até a resposta.
  const {
    estado: pedido,
    tentarDeNovo: tentarPedido,
    atualizando: pedidoAtualizando,
  } = useCarga(id, carregarPedido, { manterNaRecarga: true });
  const { estado: catalogo, tentarDeNovo: tentarCatalogo } = useCarga(
    'parametros',
    carregarCatalogo,
    { manterNaRecarga: true },
  );
  const [aviso, setAviso] = useState<Aviso | null>(null);

  // Sem useCallback: o React Compiler memoiza.
  const recarregarTudo = (novo: Aviso) => {
    setAviso(novo);
    tentarPedido();
    tentarCatalogo();
  };
  const aoConcluir = (texto: string) => {
    recarregarTudo({ tipo: 'sucesso', texto });
    // O /eu de novo, em silêncio (as permissões podem ter mudado nesse meio-tempo).
    void recarregar().catch(() => undefined);
  };
  const aoDesatualizado = (decisao: DecisaoPedido, erro: ErroCentral) => {
    recarregarTudo({ tipo: 'desatualizado', texto: mensagemDaAcao(decisao, erro) });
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
        <p>Os dados foram atualizados.</p>
      </CartaoAviso>
    ));

  // Os valores esperam o catálogo (a unidade); se ele falhar, seguem sem a unidade.
  if (pedido.tipo === 'carregando' || catalogo.tipo === 'carregando') {
    return (
      <>
        {blocoAviso}
        <p role="status">Carregando pedido…</p>
      </>
    );
  }
  if (pedido.tipo === 'erro') {
    return naoEncontrado(pedido.erro) ? (
      <p className="text-texto">{PEDIDO_NAO_ENCONTRADO}</p>
    ) : (
      <>
        {blocoAviso}
        <ErroCarga erro={pedido.erro} tentarDeNovo={tentarPedido} />
      </>
    );
  }
  const parametro =
    catalogo.tipo === 'pronto'
      ? catalogo.valor.find((p) => p.chave === pedido.valor.chave)
      : undefined;
  return (
    <>
      {blocoAviso}
      <DadosPedido pedido={pedido.valor} tipo={parametro?.tipo} />
      {pedido.valor.situacao === 'solicitado' && !pedidoAtualizando && (
        <Decisao
          // Outro pedido (ou o mesmo, recarregado) começa sem painel aberto.
          key={pedido.valor.id}
          pedido={pedido.valor}
          parametro={parametro}
          catalogo={catalogo}
          tentarCatalogo={tentarCatalogo}
          retomada={retomada}
          aoConcluir={aoConcluir}
          aoDesatualizado={aoDesatualizado}
          aoLimparAviso={() => {
            setAviso(null);
          }}
        />
      )}
    </>
  );
}

function Decisao({
  pedido,
  parametro,
  catalogo,
  tentarCatalogo,
  retomada,
  aoConcluir,
  aoDesatualizado,
  aoLimparAviso,
}: {
  pedido: AlteracaoParametroDetalhe;
  parametro: ParametroVigente | undefined;
  catalogo: EstadoCarga<ParametroVigente[]>;
  tentarCatalogo: () => void;
  retomada: Retomada | null;
  aoConcluir: (texto: string) => void;
  aoDesatualizado: (decisao: DecisaoPedido, erro: ErroCentral) => void;
  aoLimparAviso: () => void;
}) {
  const { acesso } = useSessaoCentral();
  const [escolhido, setEscolhido] = useState<DecisaoPedido | null>(null);
  const [retomadaAtiva, setRetomadaAtiva] = useState(retomada);
  const [situacao, setSituacao] = useState<SituacaoPainel>(SITUACAO_LIVRE);
  const [trocaPendente, setTrocaPendente] = useState<DecisaoPedido | null>(null);

  const permissoes = acesso.tipo === 'liberado' ? acesso.eu.permissoes : [];
  const eu = acesso.tipo === 'liberado' ? acesso.eu.operadorId : undefined;
  const aprova = permissoes.some((p) => p.codigo === APROVAR_ALTERACAO);
  const administra = permissoes.some((p) => p.codigo === ADMINISTRAR_PARAMETROS);
  const ehSolicitante = eu !== undefined && eu === pedido.solicitadoPor.toLowerCase();
  // Aprovar precisa do valor vigente (o catálogo); rejeitar e cancelar, não.
  const temVigente = parametro !== undefined;

  const disponivel = (d: DecisaoPedido): boolean => {
    switch (d) {
      case 'aprovar_parametro':
        return aprova && !ehSolicitante && temVigente;
      case 'rejeitar_parametro':
        return aprova && !ehSolicitante;
      case 'cancelar_parametro':
        return administra;
    }
  };
  const visiveis = DECISOES_PEDIDO.filter((d) =>
    d === 'aprovar_parametro' ? aprova && !ehSolicitante : disponivel(d),
  );
  if (visiveis.length === 0 && !ehSolicitante) return null;

  const daRetomada =
    retomadaAtiva !== null &&
    retomadaAtiva.valor === null &&
    ehDecisaoPedido(retomadaAtiva.acao) &&
    disponivel(retomadaAtiva.acao)
      ? retomadaAtiva.acao
      : null;
  const escolhidoValido = escolhido !== null && disponivel(escolhido) ? escolhido : null;
  const aberto = escolhidoValido ?? daRetomada;
  const retomado = escolhidoValido === null && daRetomada !== null;

  const abrir = (d: DecisaoPedido) => {
    setTrocaPendente(null);
    aoLimparAviso();
    setEscolhido(d);
    setRetomadaAtiva(null);
    // O valor vigente pode ter mudado desde a carga: a revisão da aprovação usa o de agora.
    if (d === 'aprovar_parametro') tentarCatalogo();
  };
  /** Pedido de abrir um painel: nada durante um envio; com motivo digitado, confirma antes. */
  const pedir = (d: DecisaoPedido) => {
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
    <section aria-labelledby="decisao-pedido" className="flex flex-col gap-3">
      <h2 id="decisao-pedido" className="text-lg font-bold text-marinho">
        Decisão
      </h2>
      {ehSolicitante && (
        <p className="text-texto">
          Você pediu esta alteração; outra pessoa com &quot;Aprovar alteração de parâmetro&quot;
          precisa decidir.
        </p>
      )}
      {aprova && !ehSolicitante && !temVigente && (
        <>
          <p className="text-texto">
            Para aprovar, é preciso ver o valor vigente do parâmetro, que não pôde ser carregado.
          </p>
          {catalogo.tipo === 'erro' && (
            <ErroCarga erro={catalogo.erro} tentarDeNovo={tentarCatalogo} />
          )}
        </>
      )}
      {trocaPendente && aberto && (
        <ConfirmarTroca
          rotuloNovo={TEXTOS_DECISAO[trocaPendente].titulo}
          rotuloAtual={TEXTOS_DECISAO[aberto].titulo}
          descartar={() => {
            abrir(trocaPendente);
          }}
          continuar={() => {
            setTrocaPendente(null);
          }}
        />
      )}
      {visiveis.length > 0 && (
        <div className="flex flex-wrap gap-3">
          {visiveis.map((d) => (
            <Botao
              key={d}
              variante="secundario"
              disabled={situacao.ocupado || !disponivel(d)}
              onClick={() => {
                pedir(d);
              }}
            >
              {TEXTOS_DECISAO[d].titulo}
            </Botao>
          ))}
        </div>
      )}
      {aberto && (
        <DecidirPedido
          key={aberto}
          decisao={aberto}
          pedido={pedido}
          tipo={parametro?.tipo}
          valorVigente={parametro?.valor ?? null}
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

function DadosPedido({
  pedido: p,
  tipo,
}: {
  pedido: AlteracaoParametroDetalhe;
  tipo: TipoParametro | undefined;
}) {
  const { acesso } = useSessaoCentral();
  const eu = acesso.tipo === 'liberado' ? acesso.eu.operadorId : undefined;
  const veOperadores =
    acesso.tipo === 'liberado' &&
    acesso.eu.permissoes.some((x) => x.codigo === PERMISSAO_ADMINISTRAR);
  const titulo = useRef<HTMLHeadingElement>(null);

  // Ao carregar o pedido, o foco vai ao título dele.
  useEffect(() => {
    titulo.current?.focus();
  }, []);

  const naCriacao =
    p.valorNaCriacao === null ? '—' : formatarValorParametro(p.valorNaCriacao, tipo);
  const valorNovo = formatarValorParametro(p.valorNovo, tipo);
  const decidido = p.situacao !== 'solicitado';

  return (
    <section aria-labelledby="dados-pedido" className="flex flex-col gap-2">
      <h2 id="dados-pedido" ref={titulo} tabIndex={-1} className="text-lg font-bold text-marinho">
        {nomeDoParametro(p.chave)}
      </h2>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-texto sm:grid-cols-[max-content_1fr]">
        <dt className="font-semibold">Parâmetro</dt>
        <dd>{nomeDoParametro(p.chave)}</dd>
        <dt className="font-semibold">Situação</dt>
        <dd>
          <SeloSituacaoPedido situacao={p.situacao} />
        </dd>
        <dt className="font-semibold">Valor</dt>
        <dd className="font-bold">{`${naCriacao} → ${valorNovo}`}</dd>
        <dt className="font-semibold">Pedido em</dt>
        <dd>{formatarDataHora(p.solicitadoEm)}</dd>
        <dt className="font-semibold">Pedido por</dt>
        <dd>
          <Pessoa
            id={p.solicitadoPor}
            eu={eu}
            veOperadores={veOperadores}
            detalhe="que fez o pedido"
          />
        </dd>
        <dt className="font-semibold">Motivo do pedido</dt>
        <dd className="break-words whitespace-pre-wrap">{p.motivo}</dd>
        <dt className="font-semibold">Referência</dt>
        <dd className="break-words">{p.referenciaAlinhamento ?? '—'}</dd>
        {decidido && (
          <>
            <dt className="font-semibold">Decidido por</dt>
            <dd>
              <Pessoa
                id={p.decididoPor}
                eu={eu}
                veOperadores={veOperadores}
                detalhe="que decidiu o pedido"
              />
            </dd>
            <dt className="font-semibold">Decidido em</dt>
            <dd>{formatarDataHora(p.decididoEm)}</dd>
            <dt className="font-semibold">Motivo da decisão</dt>
            <dd className="break-words whitespace-pre-wrap">{p.motivoDecisao ?? '—'}</dd>
          </>
        )}
        {p.situacao === 'aprovado' && (
          <>
            <dt className="font-semibold">Começou a valer em</dt>
            <dd>{formatarDataHora(p.inicioEfetivo)}</dd>
          </>
        )}
      </dl>
    </section>
  );
}
