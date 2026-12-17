import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Botao } from '../../componentes/Botao.tsx';
import { Titulo } from '../../paginas/Titulo.tsx';
import type {
  AlteracaoParametroResumo,
  Pagina,
  ParametroVigente,
  SituacaoPedido,
  TipoParametro,
} from '../api/tipos.ts';
import { SITUACOES_PEDIDO } from '../api/tipos.ts';
import { useSessaoCentral } from '../autenticacao/contexto.ts';
import { ErroCarga } from '../componentes/ErroCarga.tsx';
import { Paginacao } from '../componentes/Paginacao.tsx';
import { Pessoa } from '../componentes/Pessoa.tsx';
import { SeloSituacaoPedido } from '../componentes/Selo.tsx';
import { type EstadoCarga, useCarga } from '../componentes/useCarga.ts';
import {
  formatarDataHora,
  formatarValorParametro,
  nomeDoParametro,
  ROTULO_SITUACAO_PEDIDO,
} from '../formatacao.ts';
import {
  type ConsultaPedidos,
  consultaParaUrl,
  ehDataDoCalendario,
  type FiltroPedidos,
  filtroParaApi,
  lerConsultaPedidos,
  temFiltro,
} from '../formularios/filtroPedidos.ts';
import { itemMenu } from '../menu.ts';
import { PERMISSAO_ADMINISTRAR } from './ConcederPermissao.tsx';

/** Página fixa (decidido); o limite não vai na URL. */
const TAMANHO_PAGINA = 20;
const CAMINHO_PEDIDOS = itemMenu('pedidos-parametro').caminho;

const linkDaConsulta = (consulta: ConsultaPedidos) =>
  `${CAMINHO_PEDIDOS}?${consultaParaUrl(consulta)}`;

/**
 * Pedidos de alteração de parâmetro (etapa 8d-1, só leitura): GET /central/parametro-alteracoes,
 * 20 por página, do mais recente para o mais antigo.
 * - a página e os filtros ficam na URL (formularios/filtroPedidos.ts); o que não vale é
 *   ignorado e sai da URL (replace), sem chegar à API;
 * - o catálogo (GET /central/parametros) dá o nome e o tipo de cada parâmetro (para a unidade do
 *   valor) e as opções do filtro; se falhar, a lista segue, com a chave e sem a unidade;
 * - os valores são TEXTO decimal do começo ao fim (nunca number);
 * - quem pediu: "Você", "Ver operador" (só com conceder_permissao) ou "Outra pessoa"; nunca
 *   e-mail nem UUID na tela;
 * - ao trocar de página, o foco vai ao título da lista.
 * A guarda (administrar_parametros ou aprovar_alteracao_parametro) fica na rota; a API e o banco
 * conferem de novo. Cada linha leva ao detalhe do pedido (8d-2); a decisão chega na 8d-3.
 */
export function PedidosParametro() {
  const [parametros, setParametros] = useSearchParams();
  const consulta = lerConsultaPedidos(parametros);
  const canonica = consultaParaUrl(consulta);
  const atual = parametros.toString();

  // Filtro inválido ou URL fora da ordem: troca pela canônica, sem nova entrada no histórico.
  useEffect(() => {
    if (atual !== canonica) setParametros(new URLSearchParams(canonica), { replace: true });
  }, [atual, canonica, setParametros]);

  const { cliente } = useSessaoCentral();
  const carregarCatalogo = useCallback(
    (sinal: AbortSignal) => cliente.parametros(sinal),
    [cliente],
  );
  const { estado: catalogo } = useCarga('parametros', carregarCatalogo);

  return (
    <>
      <Titulo>Pedidos de parâmetro</Titulo>
      <p className="text-texto-sec">
        Pedidos de alteração dos parâmetros sensíveis, do mais recente para o mais antigo. Um pedido
        só muda o valor quando outra pessoa, com &quot;Aprovar alteração de parâmetro&quot;, o
        aprova.
      </p>
      {/* Chaves com prefixo: são irmãos e, sem filtro, as duas URLs seriam iguais ("pagina=1").
          Filtros remonta a cada mudança de URL; Lista só quando o filtro muda (não a página),
          para o foco no título ao trocar de página. */}
      <Filtros key={`filtros:${canonica}`} filtro={consulta.filtro} catalogo={catalogo} />
      <Lista
        key={`lista:${consultaParaUrl({ pagina: 1, filtro: consulta.filtro })}`}
        canonica={canonica}
        consulta={consulta}
        catalogo={catalogo}
      />
    </>
  );
}

function Filtros({
  filtro,
  catalogo,
}: {
  filtro: FiltroPedidos;
  catalogo: EstadoCarga<ParametroVigente[]>;
}) {
  const navegar = useNavigate();
  const ids = useId();
  const [situacao, setSituacao] = useState<string>(filtro.situacao ?? '');
  const [chave, setChave] = useState(filtro.chave ?? '');
  const [de, setDe] = useState(filtro.de ?? '');
  const [ate, setAte] = useState(filtro.ate ?? '');
  const [erroPeriodo, setErroPeriodo] = useState<string | undefined>();

  // As opções: o catálogo e, se a URL trouxer outra chave válida, ela também (pela chave).
  const chaves = catalogo.tipo === 'pronto' ? catalogo.valor.map((p) => p.chave) : [];
  if (filtro.chave !== undefined && !chaves.includes(filtro.chave)) chaves.push(filtro.chave);

  function filtrar(evento: { preventDefault: () => void }) {
    evento.preventDefault();
    const datasValidas =
      (de === '' || ehDataDoCalendario(de)) && (ate === '' || ehDataDoCalendario(ate));
    if (!datasValidas) {
      setErroPeriodo('Use datas válidas (dia, mês e ano).');
      return;
    }
    if (de !== '' && ate !== '' && de > ate) {
      setErroPeriodo('A data final não pode ser anterior à inicial.');
      return;
    }
    setErroPeriodo(undefined);
    const novo: FiltroPedidos = {
      ...(situacao === '' ? {} : { situacao: situacao as SituacaoPedido }),
      ...(chave === '' ? {} : { chave }),
      ...(de === '' ? {} : { de }),
      ...(ate === '' ? {} : { ate }),
    };
    void navegar(linkDaConsulta({ pagina: 1, filtro: novo }));
  }

  const campo = 'min-h-11 rounded-lg border-2 border-borda-campo bg-branco px-3 text-texto';
  const idErro = `${ids}-erro-periodo`;
  return (
    <form
      noValidate
      onSubmit={filtrar}
      aria-label="Filtros dos pedidos"
      className="flex flex-col gap-3 rounded-xl border border-borda bg-branco p-4"
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${ids}-situacao`} className="font-semibold text-texto">
            Situação
          </label>
          <select
            id={`${ids}-situacao`}
            value={situacao}
            onChange={(e) => {
              setSituacao(e.target.value);
            }}
            className={campo}
          >
            <option value="">Todas</option>
            {SITUACOES_PEDIDO.map((s) => (
              <option key={s} value={s}>
                {ROTULO_SITUACAO_PEDIDO[s]}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${ids}-chave`} className="font-semibold text-texto">
            Parâmetro
          </label>
          <select
            id={`${ids}-chave`}
            value={chave}
            onChange={(e) => {
              setChave(e.target.value);
            }}
            className={campo}
          >
            <option value="">Todos</option>
            {chaves.map((c) => (
              <option key={c} value={c}>
                {nomeDoParametro(c)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${ids}-de`} className="font-semibold text-texto">
            Pedidos a partir de
          </label>
          <input
            id={`${ids}-de`}
            type="date"
            value={de}
            onChange={(e) => {
              setDe(e.target.value);
            }}
            aria-invalid={erroPeriodo !== undefined}
            aria-describedby={erroPeriodo ? idErro : undefined}
            className={campo}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${ids}-ate`} className="font-semibold text-texto">
            Até (o dia entra no filtro)
          </label>
          <input
            id={`${ids}-ate`}
            type="date"
            value={ate}
            onChange={(e) => {
              setAte(e.target.value);
            }}
            aria-invalid={erroPeriodo !== undefined}
            aria-describedby={erroPeriodo ? idErro : undefined}
            className={campo}
          />
        </div>
      </div>
      {erroPeriodo && (
        <p id={idErro} className="text-sm font-semibold text-erro">
          {erroPeriodo}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <Botao type="submit">Filtrar</Botao>
        <Botao
          variante="secundario"
          onClick={() => {
            // Se a URL já for a canônica sem filtros, a navegação não remonta o formulário:
            // o estado local é zerado aqui.
            setSituacao('');
            setChave('');
            setDe('');
            setAte('');
            setErroPeriodo(undefined);
            void navegar(linkDaConsulta({ pagina: 1, filtro: {} }));
          }}
        >
          Limpar
        </Botao>
      </div>
    </form>
  );
}

function Lista({
  canonica,
  consulta,
  catalogo,
}: {
  /** A consulta canônica (texto): a chave estável da carga. */
  canonica: string;
  consulta: ConsultaPedidos;
  catalogo: EstadoCarga<ParametroVigente[]>;
}) {
  const { cliente } = useSessaoCentral();
  const { pagina, filtro } = consulta;
  // Depende só do TEXTO da consulta (o objeto do filtro é novo a cada render).
  const carregar = useCallback(
    (sinal: AbortSignal) => {
      const lida = lerConsultaPedidos(new URLSearchParams(canonica));
      return cliente.alteracoesParametro(
        { pagina: lida.pagina, limite: TAMANHO_PAGINA, ...filtroParaApi(lida.filtro) },
        sinal,
      );
    },
    [cliente, canonica],
  );
  const { estado, tentarDeNovo } = useCarga(canonica, carregar);
  const titulo = useRef<HTMLHeadingElement>(null);
  const paginaAnterior = useRef<number | undefined>(undefined);

  // Depois de TROCAR de página (não na primeira carga), o foco vai ao título da lista.
  useEffect(() => {
    if (estado.tipo !== 'pronto') return;
    if (paginaAnterior.current !== undefined && paginaAnterior.current !== pagina) {
      titulo.current?.focus();
    }
    paginaAnterior.current = pagina;
  }, [estado, pagina]);

  // As linhas esperam o catálogo (nome e unidade); se ele falhar, seguem sem a unidade.
  const carregando = estado.tipo === 'carregando' || catalogo.tipo === 'carregando';
  const totalPaginas =
    estado.tipo === 'pronto' ? Math.max(1, Math.ceil(estado.valor.total / TAMANHO_PAGINA)) : 1;
  const plural = (n: number) => `${String(n)} ${n === 1 ? 'pedido' : 'pedidos'}`;

  return (
    <section aria-labelledby="titulo-lista-pedidos" className="flex flex-col gap-3">
      <h2
        id="titulo-lista-pedidos"
        ref={titulo}
        tabIndex={-1}
        className="text-lg font-bold text-marinho"
      >
        {temFiltro(filtro) ? 'Pedidos encontrados' : 'Lista de pedidos'}
      </h2>
      <p role="status" className="text-sm text-texto-sec">
        {carregando
          ? 'Carregando pedidos…'
          : estado.tipo === 'pronto'
            ? `Página ${String(pagina)} de ${String(totalPaginas)}. ${plural(estado.valor.total)}.`
            : ''}
      </p>
      {estado.tipo === 'erro' && <ErroCarga erro={estado.erro} tentarDeNovo={tentarDeNovo} />}
      {estado.tipo === 'pronto' && !carregando && (
        <ConteudoPagina
          consulta={consulta}
          dados={estado.valor}
          totalPaginas={totalPaginas}
          tipos={
            new Map(catalogo.tipo === 'pronto' ? catalogo.valor.map((p) => [p.chave, p.tipo]) : [])
          }
        />
      )}
    </section>
  );
}

function ConteudoPagina({
  consulta,
  dados,
  totalPaginas,
  tipos,
}: {
  consulta: ConsultaPedidos;
  dados: Pagina<AlteracaoParametroResumo>;
  totalPaginas: number;
  tipos: ReadonlyMap<string, TipoParametro>;
}) {
  const { acesso } = useSessaoCentral();
  const eu = acesso.tipo === 'liberado' ? acesso.eu.operadorId : undefined;
  const veOperadores =
    acesso.tipo === 'liberado' &&
    acesso.eu.permissoes.some((p) => p.codigo === PERMISSAO_ADMINISTRAR);
  const linkDaPagina = (n: number) => linkDaConsulta({ pagina: n, filtro: consulta.filtro });

  if (dados.total === 0) return <p className="text-texto">Nenhum pedido encontrado.</p>;
  if (dados.itens.length === 0) {
    return (
      <p className="text-texto">
        Esta página não existe.{' '}
        <Link to={linkDaPagina(totalPaginas)} className="text-link underline underline-offset-2">
          Ir para a última página
        </Link>
      </p>
    );
  }
  return (
    <>
      {/* No celular, a tabela rola na horizontal; os links de cada linha são focáveis. */}
      <div className="overflow-x-auto rounded-xl border border-borda bg-branco">
        <table className="w-full min-w-[800px] border-collapse text-left text-sm text-texto">
          <caption className="sr-only">
            {`Pedidos de alteração de parâmetro, página ${String(consulta.pagina)} de ${String(totalPaginas)}`}
          </caption>
          <thead className="bg-fundo text-marinho">
            <tr>
              {['Parâmetro', 'Valor', 'Situação', 'Pedido em', 'Pedido por', 'Detalhe'].map(
                (coluna) => (
                  <th key={coluna} scope="col" className="px-3 py-2 font-bold">
                    {coluna}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {dados.itens.map((pedido) => {
              const tipo = tipos.get(pedido.chave);
              const nome = nomeDoParametro(pedido.chave);
              const pedidoValor = formatarValorParametro(pedido.valorNovo, tipo);
              const naCriacao =
                pedido.valorNaCriacao === null
                  ? '—'
                  : formatarValorParametro(pedido.valorNaCriacao, tipo);
              const quando = formatarDataHora(pedido.solicitadoEm);
              return (
                <tr key={pedido.id} className="border-t border-borda">
                  <th scope="row" className="px-3 py-2 text-left font-semibold">
                    {nome}
                  </th>
                  <td className="px-3 py-2 whitespace-nowrap">{`${naCriacao} → ${pedidoValor}`}</td>
                  <td className="px-3 py-2">
                    <SeloSituacaoPedido situacao={pedido.situacao} />
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">{quando}</td>
                  <td className="px-3 py-2">
                    <Pessoa
                      id={pedido.solicitadoPor}
                      eu={eu}
                      veOperadores={veOperadores}
                      detalhe={`que pediu ${pedidoValor} para ${nome} em ${quando}`}
                    />
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <Link
                      to={`${CAMINHO_PEDIDOS}/${pedido.id.toLowerCase()}`}
                      // O nome acessível começa pelo texto visível (WCAG 2.5.3) e o completa.
                      aria-label={`Ver pedido ${naCriacao} → ${pedidoValor} de ${quando} (${nome})`}
                      className="text-link underline underline-offset-2"
                    >
                      Ver pedido
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Paginacao
        rotulo="Paginação dos pedidos"
        pagina={consulta.pagina}
        totalPaginas={totalPaginas}
        linkDaPagina={linkDaPagina}
      />
    </>
  );
}
