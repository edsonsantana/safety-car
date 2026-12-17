import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { Botao } from '../../componentes/Botao.tsx';
import { CartaoAviso } from '../../componentes/CartaoAviso.tsx';
import { Titulo } from '../../paginas/Titulo.tsx';
import type { Resultado } from '../api/cliente.ts';
import { type ErroCentral, mensagemDaAcao, mensagemDoErro } from '../api/erros.ts';
import { ehChaveParametro } from '../api/guardas.ts';
import type { Pagina, ParametroVigente, VersaoParametro } from '../api/tipos.ts';
import { useSessaoCentral } from '../autenticacao/contexto.ts';
import { type Retomada, useRetomada } from '../componentes/acao/useRetomada.ts';
import { ErroCarga } from '../componentes/ErroCarga.tsx';
import { Pessoa } from '../componentes/Pessoa.tsx';
import { Paginacao } from '../componentes/Paginacao.tsx';
import { Selo } from '../componentes/Selo.tsx';
import { type EstadoCarga, useCarga } from '../componentes/useCarga.ts';
import {
  formatarDataHora,
  formatarValorParametro,
  nomeDoParametro,
  paginaDaUrl,
  ROTULO_ORIGEM_VALOR,
} from '../formatacao.ts';
import { consultaParaUrl } from '../formularios/filtroPedidos.ts';
import { ACAO_DO_CAMINHO, validarNovoValor } from '../formularios/valorParametro.ts';
import { itemMenu } from '../menu.ts';
import { AlterarParametro } from './AlterarParametro.tsx';
import { PERMISSAO_ADMINISTRAR } from './ConcederPermissao.tsx';

const CAMINHO_PARAMETROS = itemMenu('parametros').caminho;
const CAMINHO_PEDIDOS = itemMenu('pedidos-parametro').caminho;
/** Página fixa do histórico (decidido); o limite não vai na URL. */
const TAMANHO_PAGINA = 20;
const ADMINISTRAR_PARAMETROS = 'administrar_parametros';
/** Enquanto a lista não confirma a chave, o histórico não é pedido (nenhuma chamada à toa). */
const AGUARDANDO = () => new Promise<Resultado<Pagina<VersaoParametro>>>(() => undefined);

type Aviso = { tipo: 'sucesso'; texto: string } | { tipo: 'desatualizado'; texto: string };

/**
 * Detalhe de um parâmetro (etapa 8b): os dados vêm da lista (GET /central/parametros) e o
 * histórico de GET /central/parametros/:chave/historico, 20 por página (?pagina=N).
 * - :chave fora do formato do catálogo, ou ausente da lista: "Não encontrado." uniforme, sem
 *   pedir o histórico;
 * - motivo e referência do histórico aparecem como TEXTO (o React escapa; nunca HTML);
 * - quem alterou ou aprovou: link para o operador só com conceder_permissao; senão "outra
 *   pessoa" ("Você" para o próprio operador); a carga inicial (migração) não tem pessoa;
 * - só com administrar_parametros, um painel pelo caminho do catálogo: "Alterar valor" (★ PUT,
 *   comum, 8b) ou "Pedir alteração" (★ POST de pedido, sensível, 8c); com pedido em aberto, o
 *   sensível não oferece o painel (um novo só depois da decisão); quem só aprova vê o histórico
 *   e a nota de quem altera ou pede, sem painel (a decisão é da 8d);
 * - no sensível, "Ver pedidos deste parâmetro" abre a lista de pedidos filtrada pela chave (8d-1);
 *   com pedido em aberto, "Ver o pedido em aberto" abre o detalhe dele (8d-2); no histórico, a
 *   versão que veio de um pedido tem "Ver pedido";
 * - sucesso e tela desatualizada são avisados aqui; a lista e o histórico recarregam em
 *   silêncio (os dados anteriores ficam na tela até a resposta);
 * - ?retomar=alterar_parametro:<valor> ou pedir_parametro:<valor> (volta do redirect do
 *   step-up) é lido uma vez, sai da URL e só vale se for a ação do caminho do parâmetro, o painel
 *   estiver disponível e o valor passar na validação; o motivo nunca vai na URL.
 */
export function ParametroDetalhe() {
  const { chave = '' } = useParams();
  const [parametros] = useSearchParams();
  const pagina = paginaDaUrl(parametros.get('pagina')) ?? 1;
  const retomada = useRetomada(chave);

  return (
    <>
      <Titulo>Parâmetro</Titulo>
      <Link to={CAMINHO_PARAMETROS} className="self-start text-link underline underline-offset-2">
        Voltar para parâmetros
      </Link>
      {ehChaveParametro(chave) ? (
        <Conteudo key={chave} chave={chave} pagina={pagina} retomada={retomada} />
      ) : (
        <NaoEncontrado />
      )}
    </>
  );
}

function NaoEncontrado() {
  return <p className="text-texto">{mensagemDoErro({ status: 404, codigo: 'nao_encontrado' })}</p>;
}

function Conteudo({
  chave,
  pagina,
  retomada,
}: {
  chave: string;
  pagina: number;
  retomada: Retomada | null;
}) {
  const { cliente, acesso } = useSessaoCentral();
  const carregarLista = useCallback((sinal: AbortSignal) => cliente.parametros(sinal), [cliente]);
  const { estado: lista, tentarDeNovo: tentarLista } = useCarga('parametros', carregarLista, {
    manterNaRecarga: true,
  });
  const parametro =
    lista.tipo === 'pronto' ? lista.valor.find((p) => p.chave === chave) : undefined;
  const confirmado = parametro !== undefined;

  const carregarHistorico = useCallback(
    (sinal: AbortSignal) =>
      confirmado
        ? cliente.historicoParametro(chave, { pagina, limite: TAMANHO_PAGINA }, sinal)
        : AGUARDANDO(),
    [cliente, chave, pagina, confirmado],
  );
  const { estado: historico, tentarDeNovo: tentarHistorico } = useCarga(
    `${String(confirmado)}:${String(pagina)}`,
    carregarHistorico,
    { manterNaRecarga: true },
  );

  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [aberto, setAberto] = useState(false);
  const [retomadaAtiva, setRetomadaAtiva] = useState(retomada);

  // Sem useCallback: o React Compiler memoiza (a memoização manual aqui não se preservava).
  const recarregar = (novo: Aviso) => {
    setAviso(novo);
    setAberto(false);
    setRetomadaAtiva(null);
    tentarLista();
    tentarHistorico();
  };
  const caminho = parametro?.caminho ?? 'direto';
  const aoConcluir = (texto: string) => {
    recarregar({ tipo: 'sucesso', texto });
  };
  const aoDesatualizado = (erro: ErroCentral) => {
    recarregar({ tipo: 'desatualizado', texto: mensagemDaAcao(ACAO_DO_CAMINHO[caminho], erro) });
  };

  if (lista.tipo === 'carregando') return <p role="status">Carregando parâmetro…</p>;
  if (lista.tipo === 'erro') {
    return <ErroCarga erro={lista.erro} tentarDeNovo={tentarLista} />;
  }
  if (parametro === undefined) return <NaoEncontrado />;

  const permissoes = acesso.tipo === 'liberado' ? acesso.eu.permissoes : [];
  const eu = acesso.tipo === 'liberado' ? acesso.eu.operadorId : undefined;
  const administra = permissoes.some((p) => p.codigo === ADMINISTRAR_PARAMETROS);
  // Pedido em aberto: um novo só depois que esse for decidido (o banco recusaria, SC024).
  const bloqueadoPorPedido = parametro.caminho === 'pedido' && parametro.pedidoEmAberto;
  const podeAlterar = administra && !bloqueadoPorPedido;
  const veOperadores = permissoes.some((p) => p.codigo === PERMISSAO_ADMINISTRAR);
  const textoBotao = parametro.caminho === 'direto' ? 'Alterar valor' : 'Pedir alteração';

  // A retomada só vale se o painel deste caminho estiver disponível e o valor ainda for aceito.
  const valorRetomado =
    podeAlterar &&
    retomadaAtiva?.acao === ACAO_DO_CAMINHO[parametro.caminho] &&
    retomadaAtiva.valor !== null &&
    validarNovoValor(retomadaAtiva.valor, parametro).ok
      ? retomadaAtiva.valor
      : undefined;
  const painelAberto = podeAlterar && (aberto || valorRetomado !== undefined);
  const fechar = () => {
    setAberto(false);
    setRetomadaAtiva(null);
  };

  return (
    <>
      {aviso &&
        (aviso.tipo === 'sucesso' ? (
          <p role="status" className="font-semibold text-texto">
            {aviso.texto}
          </p>
        ) : (
          <CartaoAviso variante="erro" reacaoAAcao>
            <p>{aviso.texto}</p>
            <p>Os dados foram atualizados.</p>
          </CartaoAviso>
        ))}

      <DadosParametro parametro={parametro} />
      {parametro.caminho === 'pedido' && (
        <Link
          to={`${CAMINHO_PEDIDOS}?pagina=1&chave=${chave}`}
          className="self-start text-link underline underline-offset-2"
        >
          Ver pedidos deste parâmetro
        </Link>
      )}
      {parametro.caminho === 'pedido' && parametro.pedidoEmAberto && (
        <LinkPedidoEmAberto chave={chave} />
      )}

      <section aria-labelledby="alteracao-parametro" className="flex flex-col gap-2">
        <h2 id="alteracao-parametro" className="text-lg font-bold text-marinho">
          Alteração
        </h2>
        {!administra ? (
          <p className="text-texto">
            {parametro.caminho === 'direto'
              ? 'A alteração direta é feita por quem tem "Administrar parâmetros".'
              : 'O pedido de alteração é feito por quem tem "Administrar parâmetros".'}
          </p>
        ) : bloqueadoPorPedido ? (
          <p className="text-texto">
            Já existe um pedido em aberto para este parâmetro; ele precisa ser decidido antes de um
            novo.
          </p>
        ) : painelAberto ? (
          <AlterarParametro
            key={`${parametro.caminho}:${valorRetomado ?? ''}`}
            modo={parametro.caminho}
            parametro={parametro}
            valorInicial={valorRetomado}
            paginaHistorico={pagina}
            aoConcluir={aoConcluir}
            aoDesatualizado={aoDesatualizado}
            aoFechar={fechar}
          />
        ) : (
          <Botao
            variante="secundario"
            className="self-start"
            onClick={() => {
              setAviso(null);
              setAberto(true);
            }}
          >
            {textoBotao}
          </Botao>
        )}
      </section>

      <Historico
        chave={chave}
        tipo={parametro.tipo}
        pagina={pagina}
        estado={historico}
        tentarDeNovo={tentarHistorico}
        eu={eu}
        veOperadores={veOperadores}
      />
    </>
  );
}

/**
 * "Ver o pedido em aberto" (8d-2): o id vem de UMA consulta à lista de pedidos (o em aberto da
 * chave, limite 1). Enquanto carrega, nada; se falhar ou não achar (decidido nesse meio-tempo),
 * o link cai para a lista de pedidos filtrada, sem quebrar a tela.
 */
function LinkPedidoEmAberto({ chave }: { chave: string }) {
  const { cliente } = useSessaoCentral();
  const carregar = useCallback(
    (sinal: AbortSignal) =>
      cliente.alteracoesParametro({ pagina: 1, limite: 1, chave, situacao: 'solicitado' }, sinal),
    [cliente, chave],
  );
  const { estado } = useCarga(`pedido-em-aberto:${chave}`, carregar);
  if (estado.tipo === 'carregando') return null;
  const id = estado.tipo === 'pronto' ? estado.valor.itens[0]?.id : undefined;
  const destino =
    id === undefined
      ? `${CAMINHO_PEDIDOS}?${consultaParaUrl({ pagina: 1, filtro: { situacao: 'solicitado', chave } })}`
      : `${CAMINHO_PEDIDOS}/${id.toLowerCase()}`;
  return (
    <Link to={destino} className="self-start text-link underline underline-offset-2">
      Ver o pedido em aberto
    </Link>
  );
}

function DadosParametro({ parametro: p }: { parametro: ParametroVigente }) {
  return (
    <section aria-labelledby="dados-parametro" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="dados-parametro" className="text-lg font-bold text-marinho">
          {nomeDoParametro(p.chave)}
        </h2>
        {p.sensivel ? <Selo texto="Sensível" tom="atencao" /> : <Selo texto="Comum" tom="neutro" />}
        {p.pedidoEmAberto && <Selo texto="Pedido em aberto" tom="atencao" />}
      </div>
      <p className="text-sm text-texto-sec">{p.descricao}</p>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-texto sm:grid-cols-[max-content_1fr]">
        <dt className="font-semibold">Valor vigente</dt>
        <dd>
          {p.valor === null ? (
            <Selo texto="A definir" tom="negativo" />
          ) : (
            <span className="font-bold">{formatarValorParametro(p.valor, p.tipo)}</span>
          )}
        </dd>
        <dt className="font-semibold">Vigente desde</dt>
        <dd>{formatarDataHora(p.vigenteDesde)}</dd>
        <dt className="font-semibold">Faixa permitida</dt>
        <dd>{`de ${formatarValorParametro(p.minimo, p.tipo)} a ${formatarValorParametro(p.maximo, p.tipo)}`}</dd>
        <dt className="font-semibold">Como muda</dt>
        <dd>
          {p.caminho === 'direto'
            ? 'Direto, por quem tem "Administrar parâmetros".'
            : 'Por pedido de quem tem "Administrar parâmetros" e decisão de outra pessoa, com "Aprovar alteração de parâmetro".'}
        </dd>
        <dt className="font-semibold">Chave</dt>
        <dd>
          <code className="break-all">{p.chave}</code>
        </dd>
      </dl>
    </section>
  );
}

function Historico({
  chave,
  tipo,
  pagina,
  estado,
  tentarDeNovo,
  eu,
  veOperadores,
}: {
  chave: string;
  tipo: ParametroVigente['tipo'];
  pagina: number;
  estado: EstadoCarga<Pagina<VersaoParametro>>;
  tentarDeNovo: () => void;
  eu: string | undefined;
  veOperadores: boolean;
}) {
  const titulo = useRef<HTMLHeadingElement>(null);
  const paginaAnterior = useRef<number | undefined>(undefined);

  // Depois de TROCAR de página (não na primeira carga), o foco vai ao título do histórico.
  useEffect(() => {
    if (estado.tipo !== 'pronto') return;
    if (paginaAnterior.current !== undefined && paginaAnterior.current !== pagina) {
      titulo.current?.focus();
    }
    paginaAnterior.current = pagina;
  }, [estado, pagina]);

  const totalPaginas =
    estado.tipo === 'pronto' ? Math.max(1, Math.ceil(estado.valor.total / TAMANHO_PAGINA)) : 1;
  const linkDaPagina = (n: number) => `${CAMINHO_PARAMETROS}/${chave}?pagina=${String(n)}`;

  return (
    <section aria-labelledby="historico-parametro" className="flex flex-col gap-3">
      <h2
        id="historico-parametro"
        ref={titulo}
        tabIndex={-1}
        className="text-lg font-bold text-marinho"
      >
        Histórico do valor
      </h2>
      <p role="status" className="text-sm text-texto-sec">
        {estado.tipo === 'carregando'
          ? 'Carregando histórico…'
          : estado.tipo === 'pronto'
            ? `Página ${String(pagina)} de ${String(totalPaginas)}.`
            : ''}
      </p>
      {estado.tipo === 'erro' && <ErroCarga erro={estado.erro} tentarDeNovo={tentarDeNovo} />}
      {estado.tipo === 'pronto' && (
        <>
          {estado.valor.itens.length === 0 ? (
            <p className="text-texto">Nenhuma versão nesta página.</p>
          ) : (
            <ul aria-label="Versões do valor" className="flex flex-col gap-3">
              {estado.valor.itens.map((v) => (
                <ItemHistorico
                  key={v.id}
                  versao={v}
                  tipo={tipo}
                  eu={eu}
                  veOperadores={veOperadores}
                />
              ))}
            </ul>
          )}
          <Paginacao
            rotulo="Paginação do histórico"
            pagina={pagina}
            totalPaginas={totalPaginas}
            linkDaPagina={linkDaPagina}
          />
        </>
      )}
    </section>
  );
}

function ItemHistorico({
  versao: v,
  tipo,
  eu,
  veOperadores,
}: {
  versao: VersaoParametro;
  tipo: ParametroVigente['tipo'];
  eu: string | undefined;
  veOperadores: boolean;
}) {
  const valor = formatarValorParametro(v.valor, tipo);
  const contexto = `a versão ${valor} de ${formatarDataHora(v.inicioVigencia)}`;
  const pessoa = (id: string | null, acao: string) => (
    <Pessoa id={id} eu={eu} veOperadores={veOperadores} detalhe={`que ${acao} ${contexto}`} />
  );
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-borda bg-branco p-4 text-texto">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-bold text-marinho">{valor}</span>
        <Selo
          texto={ROTULO_ORIGEM_VALOR[v.origem]}
          tom={v.origem === 'migracao' ? 'neutro' : 'positivo'}
        />
        {v.fimVigencia === null && <Selo texto="Vigente" tom="positivo" />}
      </div>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">
        <dt className="font-semibold">Vigência</dt>
        <dd>
          {v.fimVigencia === null
            ? `Desde ${formatarDataHora(v.inicioVigencia)}`
            : `De ${formatarDataHora(v.inicioVigencia)} até ${formatarDataHora(v.fimVigencia)}`}
        </dd>
        {v.origem === 'migracao' ? (
          <>
            <dt className="font-semibold">Alterado por</dt>
            <dd>Carga inicial</dd>
          </>
        ) : v.origem === 'central_direta' ? (
          <>
            <dt className="font-semibold">Alterado por</dt>
            <dd>{pessoa(v.alteradoPor, 'alterou')}</dd>
          </>
        ) : (
          <>
            <dt className="font-semibold">Pedido por</dt>
            <dd>{pessoa(v.alteradoPor, 'pediu')}</dd>
            <dt className="font-semibold">Aprovado por</dt>
            <dd>{pessoa(v.aprovadoPor, 'aprovou')}</dd>
          </>
        )}
        <dt className="font-semibold">Motivo</dt>
        <dd className="break-words whitespace-pre-wrap">{v.motivo}</dd>
        <dt className="font-semibold">Referência</dt>
        <dd className="break-words">{v.referenciaAlinhamento ?? '—'}</dd>
      </dl>
      {v.alteracaoId !== null && (
        <Link
          to={`${CAMINHO_PEDIDOS}/${v.alteracaoId.toLowerCase()}`}
          // O nome acessível começa pelo texto visível (WCAG 2.5.3) e o completa (único na lista).
          aria-label={`Ver pedido da versão ${valor} de ${formatarDataHora(v.inicioVigencia)}`}
          className="self-start text-sm text-link underline underline-offset-2"
        >
          Ver pedido
        </Link>
      )}
    </li>
  );
}
