import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Botao } from '../../componentes/Botao.tsx';
import { Titulo } from '../../paginas/Titulo.tsx';
import type { Pagina, ReajusteResumo, SituacaoReajuste } from '../api/tipos.ts';
import { SITUACOES_REAJUSTE } from '../api/tipos.ts';
import { useSessaoCentral } from '../autenticacao/contexto.ts';
import { ErroCarga } from '../componentes/ErroCarga.tsx';
import { Paginacao } from '../componentes/Paginacao.tsx';
import { Pessoa } from '../componentes/Pessoa.tsx';
import { SeloSituacaoReajuste } from '../componentes/Selo.tsx';
import { useCarga } from '../componentes/useCarga.ts';
import {
  descreverEscopo,
  formatarDataHora,
  loteNaFrase,
  percentualDoLote,
  ROTULO_SITUACAO_REAJUSTE,
} from '../formatacao.ts';
import { ehDataDoCalendario } from '../formularios/filtroPedidos.ts';
import {
  type ConsultaReajustes,
  consultaReajustesParaUrl,
  type FiltroListaReajustes,
  filtroReajustesParaApi,
  lerConsultaReajustes,
  temFiltroReajustes,
} from '../formularios/filtroReajustes.ts';
import { itemMenu, NOVO_REAJUSTE, podeVer } from '../menu.ts';
import { PERMISSAO_ADMINISTRAR } from './ConcederPermissao.tsx';

/** Página fixa (decidido na 9-1); o limite não vai na URL. */
const TAMANHO_PAGINA = 20;
const CAMINHO_REAJUSTES = itemMenu('reajustes').caminho;

const linkDaConsulta = (consulta: ConsultaReajustes) =>
  `${CAMINHO_REAJUSTES}?${consultaReajustesParaUrl(consulta)}`;

/**
 * Reajustes de taxa (etapa 9-1, só leitura): GET /central/reajustes, 20 por página, do mais
 * recente para o mais antigo.
 * - a página e os filtros ficam na URL (formularios/filtroReajustes.ts); o que não vale é
 *   ignorado e sai da URL (replace), sem chegar à API;
 * - o percentual vem em pontos-base INTEIROS e só vira "%" na formatação; o escopo aparece em
 *   palavras (nomes dos catálogos), nunca como o JSON da API;
 * - quem pediu: "Você", "Ver operador" (só com conceder_permissao) ou "Outra pessoa"; nunca
 *   e-mail nem UUID na tela; o motivo nem vem na lista;
 * - ao trocar de página, o foco vai ao título da lista.
 * A guarda (solicitar_reajuste_taxa ou aprovar_reajuste_taxa) fica na rota; a API e o banco
 * conferem de novo. Cada linha leva ao detalhe do lote (9-2a).
 */
export function Reajustes() {
  const [parametros, setParametros] = useSearchParams();
  const consulta = lerConsultaReajustes(parametros);
  const canonica = consultaReajustesParaUrl(consulta);
  const atual = parametros.toString();

  // Filtro inválido ou URL fora da ordem: troca pela canônica, sem nova entrada no histórico.
  useEffect(() => {
    if (atual !== canonica) setParametros(new URLSearchParams(canonica), { replace: true });
  }, [atual, canonica, setParametros]);

  return (
    <>
      <Titulo>Reajustes</Titulo>
      <p className="text-texto-sec">
        Lotes de reajuste das taxas, do mais recente para o mais antigo. Um lote só muda as taxas
        quando outra pessoa, com &quot;Aprovar reajuste de taxas&quot;, o aprova; o valor novo é
        calculado na aprovação.
      </p>
      <LinkNovoPedido />
      {/* Chaves com prefixo: são irmãos e, sem filtro, as duas URLs seriam iguais ("pagina=1").
          Filtros remonta a cada mudança de URL; Lista só quando o filtro muda (não a página),
          para o foco no título ao trocar de página. */}
      <Filtros key={`filtros:${canonica}`} filtro={consulta.filtro} />
      <Lista
        key={`lista:${consultaReajustesParaUrl({ pagina: 1, filtro: consulta.filtro })}`}
        canonica={canonica}
        consulta={consulta}
      />
    </>
  );
}

/** "Novo pedido de reajuste" (etapa 9-3a): só com solicitar_reajuste_taxa (a guarda da rota). */
function LinkNovoPedido() {
  const { acesso } = useSessaoCentral();
  const permissoes = acesso.tipo === 'liberado' ? acesso.eu.permissoes : [];
  if (!podeVer(NOVO_REAJUSTE, permissoes)) return null;
  return (
    <Link to={NOVO_REAJUSTE.caminho} className="self-start text-link underline underline-offset-2">
      Novo pedido de reajuste
    </Link>
  );
}

function Filtros({ filtro }: { filtro: FiltroListaReajustes }) {
  const navegar = useNavigate();
  const ids = useId();
  const [situacao, setSituacao] = useState<string>(filtro.situacao ?? '');
  const [de, setDe] = useState(filtro.de ?? '');
  const [ate, setAte] = useState(filtro.ate ?? '');
  const [erroPeriodo, setErroPeriodo] = useState<string | undefined>();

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
    const novo: FiltroListaReajustes = {
      ...(situacao === '' ? {} : { situacao: situacao as SituacaoReajuste }),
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
      aria-label="Filtros dos reajustes"
      className="flex flex-col gap-3 rounded-xl border border-borda bg-branco p-4"
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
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
            {SITUACOES_REAJUSTE.map((s) => (
              <option key={s} value={s}>
                {ROTULO_SITUACAO_REAJUSTE[s]}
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

function Lista({ canonica, consulta }: { canonica: string; consulta: ConsultaReajustes }) {
  const { cliente } = useSessaoCentral();
  const { pagina, filtro } = consulta;
  // Depende só do TEXTO da consulta (o objeto do filtro é novo a cada render).
  const carregar = useCallback(
    (sinal: AbortSignal) => {
      const lida = lerConsultaReajustes(new URLSearchParams(canonica));
      return cliente.reajustes(
        { pagina: lida.pagina, limite: TAMANHO_PAGINA, ...filtroReajustesParaApi(lida.filtro) },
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

  const totalPaginas =
    estado.tipo === 'pronto' ? Math.max(1, Math.ceil(estado.valor.total / TAMANHO_PAGINA)) : 1;
  const plural = (n: number) => `${String(n)} ${n === 1 ? 'reajuste' : 'reajustes'}`;

  return (
    <section aria-labelledby="titulo-lista-reajustes" className="flex flex-col gap-3">
      <h2
        id="titulo-lista-reajustes"
        ref={titulo}
        tabIndex={-1}
        className="text-lg font-bold text-marinho"
      >
        {temFiltroReajustes(filtro) ? 'Reajustes encontrados' : 'Lista de reajustes'}
      </h2>
      <p role="status" className="text-sm text-texto-sec">
        {estado.tipo === 'carregando'
          ? 'Carregando reajustes…'
          : estado.tipo === 'pronto'
            ? `Página ${String(pagina)} de ${String(totalPaginas)}. ${plural(estado.valor.total)}.`
            : ''}
      </p>
      {estado.tipo === 'erro' && <ErroCarga erro={estado.erro} tentarDeNovo={tentarDeNovo} />}
      {estado.tipo === 'pronto' && (
        <ConteudoPagina consulta={consulta} dados={estado.valor} totalPaginas={totalPaginas} />
      )}
    </section>
  );
}

function ConteudoPagina({
  consulta,
  dados,
  totalPaginas,
}: {
  consulta: ConsultaReajustes;
  dados: Pagina<ReajusteResumo>;
  totalPaginas: number;
}) {
  const { acesso } = useSessaoCentral();
  const eu = acesso.tipo === 'liberado' ? acesso.eu.operadorId : undefined;
  const veOperadores =
    acesso.tipo === 'liberado' &&
    acesso.eu.permissoes.some((p) => p.codigo === PERMISSAO_ADMINISTRAR);
  const linkDaPagina = (n: number) => linkDaConsulta({ pagina: n, filtro: consulta.filtro });

  if (dados.total === 0) return <p className="text-texto">Nenhum reajuste encontrado.</p>;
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
        <table className="w-full min-w-[900px] border-collapse text-left text-sm text-texto">
          <caption className="sr-only">
            {`Reajustes de taxa, página ${String(consulta.pagina)} de ${String(totalPaginas)}`}
          </caption>
          <thead className="bg-fundo text-marinho">
            <tr>
              {[
                'Percentual',
                'Escopo',
                'Situação',
                'Pedido em',
                'Pedido por',
                'Decisão',
                'Detalhe',
              ].map((coluna) => (
                <th key={coluna} scope="col" className="px-3 py-2 font-bold">
                  {coluna}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {dados.itens.map((lote) => {
              const percentual = percentualDoLote(lote.percentualBp);
              const quando = formatarDataHora(lote.solicitadoEm);
              return (
                <tr key={lote.id} className="border-t border-borda align-top">
                  <th scope="row" className="px-3 py-2 text-left font-semibold whitespace-nowrap">
                    {percentual}
                  </th>
                  <td className="px-3 py-2">
                    <ul className="flex flex-col gap-0.5">
                      {descreverEscopo(lote.escopo).map(({ rotulo, texto }) => (
                        <li key={rotulo}>
                          <span className="text-texto-sec">{rotulo}:</span> {texto}
                        </li>
                      ))}
                    </ul>
                  </td>
                  <td className="px-3 py-2">
                    <SeloSituacaoReajuste situacao={lote.situacao} />
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">{quando}</td>
                  <td className="px-3 py-2">
                    <Pessoa
                      id={lote.solicitadoPor}
                      eu={eu}
                      veOperadores={veOperadores}
                      detalhe={`que pediu ${loteNaFrase(lote.percentualBp)} em ${quando}`}
                    />
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {lote.decididoEm === null ? (
                      'Aguardando decisão'
                    ) : (
                      <>
                        {formatarDataHora(lote.decididoEm)}
                        {lote.regrasAfetadas !== null && (
                          <>
                            <br />
                            {`${String(lote.regrasAfetadas)} ${lote.regrasAfetadas === 1 ? 'regra reajustada' : 'regras reajustadas'}`}
                          </>
                        )}
                      </>
                    )}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <Link
                      to={`${CAMINHO_REAJUSTES}/${lote.id.toLowerCase()}`}
                      // O nome acessível começa pelo texto visível (WCAG 2.5.3) e o completa.
                      // O lote antigo vira frase ("do lote antigo, sem percentual,").
                      aria-label={`Ver reajuste ${lote.percentualBp === null ? 'do lote antigo, sem percentual,' : percentual} de ${quando} (${ROTULO_SITUACAO_REAJUSTE[lote.situacao]})`}
                      className="text-link underline underline-offset-2"
                    >
                      Ver reajuste
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Paginacao
        rotulo="Paginação dos reajustes"
        pagina={consulta.pagina}
        totalPaginas={totalPaginas}
        linkDaPagina={linkDaPagina}
      />
    </>
  );
}
