import { useCallback, useEffect, useRef } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router';
import { Titulo } from '../../paginas/Titulo.tsx';
import type { OperadorResumo, Pagina } from '../api/tipos.ts';
import { useSessaoCentral } from '../autenticacao/contexto.ts';
import { ErroCarga } from '../componentes/ErroCarga.tsx';
import { useCarga } from '../componentes/useCarga.ts';
import { Selo, SeloOperador, SeloStatusUsuario } from '../componentes/Selo.tsx';
import { formatarDataHora, paginaDaUrl } from '../formatacao.ts';
import { itemMenu } from '../menu.ts';
import { mascararEmail } from '../privacidade.ts';

/** Página fixa (decidido); o limite não vai na URL. */
const TAMANHO_PAGINA = 20;
/** O caminho vem do menu.ts (a única fonte do mapa). */
const CAMINHO_OPERADORES = itemMenu('operadores').caminho;

/** A consulta só vale se for exatamente ?pagina=N válido (nenhum outro parâmetro). */
function paginaDaConsulta(parametros: URLSearchParams): number | undefined {
  const chaves = [...parametros.keys()];
  if (chaves.length !== 1 || chaves[0] !== 'pagina') return undefined;
  return paginaDaUrl(parametros.get('pagina'));
}

const linkDaPagina = (pagina: number) => `${CAMINHO_OPERADORES}?pagina=${String(pagina)}`;

/**
 * Operadores (etapa 4, só leitura): GET /central/usuarios, 20 por página, com a página na URL.
 * - ?pagina ausente ou inválida (ou com outro parâmetro): troca para ?pagina=1 (replace), sem
 *   chamar a API com valor inválido;
 * - e-mail MASCARADO (o completo só no detalhe); o UUID só no href;
 * - cada carga é cancelada ao trocar de página ou sair da tela;
 * - ao trocar de página, o foco vai ao título da lista e o aviso de status diz a página.
 * A guarda (conceder_permissao) fica na rota; a API e o banco conferem de novo.
 */
export function Operadores() {
  const [parametros] = useSearchParams();
  const pagina = paginaDaConsulta(parametros);
  if (pagina === undefined) return <Navigate to={linkDaPagina(1)} replace />;
  return <ListaOperadores pagina={pagina} />;
}

function ListaOperadores({ pagina }: { pagina: number }) {
  const { cliente } = useSessaoCentral();
  const carregar = useCallback(
    (sinal: AbortSignal) => cliente.operadores({ pagina, limite: TAMANHO_PAGINA }, sinal),
    [cliente, pagina],
  );
  const { estado, tentarDeNovo } = useCarga(String(pagina), carregar);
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

  return (
    <>
      <Titulo>Operadores</Titulo>
      <p className="text-texto-sec">
        Operadores da Central, em ordem de cadastro. O e-mail aparece abreviado; o completo fica no
        detalhe de cada operador.
      </p>

      <section aria-labelledby="titulo-lista-operadores" className="flex flex-col gap-3">
        <h2
          id="titulo-lista-operadores"
          ref={titulo}
          tabIndex={-1}
          className="text-lg font-bold text-marinho"
        >
          Lista de operadores
        </h2>

        <p role="status" className="text-sm text-texto-sec">
          {estado.tipo === 'carregando'
            ? 'Carregando operadores…'
            : estado.tipo === 'pronto'
              ? `Página ${String(pagina)} de ${String(totalPaginas)}. ${String(estado.valor.total)} ${estado.valor.total === 1 ? 'operador' : 'operadores'}.`
              : ''}
        </p>

        {estado.tipo === 'erro' && <ErroCarga erro={estado.erro} tentarDeNovo={tentarDeNovo} />}

        {estado.tipo === 'pronto' && (
          <ConteudoPagina pagina={pagina} dados={estado.valor} totalPaginas={totalPaginas} />
        )}
      </section>
    </>
  );
}

function ConteudoPagina({
  pagina,
  dados,
  totalPaginas,
}: {
  pagina: number;
  dados: Pagina<OperadorResumo>;
  totalPaginas: number;
}) {
  const { acesso } = useSessaoCentral();
  // "Você": o operador logado (operadorId do /eu, etapa 7-0).
  const voce = acesso.tipo === 'liberado' ? acesso.eu.operadorId : undefined;
  if (dados.total === 0) {
    return <p className="text-texto">Nenhum operador cadastrado.</p>;
  }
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
        <table className="w-full min-w-[640px] border-collapse text-left text-sm text-texto">
          <caption className="sr-only">
            {`Operadores da Central, página ${String(pagina)} de ${String(totalPaginas)}`}
          </caption>
          <thead className="bg-fundo text-marinho">
            <tr>
              <th scope="col" className="px-3 py-2 font-bold">
                E-mail
              </th>
              <th scope="col" className="px-3 py-2 font-bold">
                Usuário
              </th>
              <th scope="col" className="px-3 py-2 font-bold">
                Operador
              </th>
              <th scope="col" className="px-3 py-2 font-bold">
                Cadastrado em
              </th>
              <th scope="col" className="px-3 py-2 font-bold">
                Último acesso
              </th>
            </tr>
          </thead>
          <tbody>
            {dados.itens.map((operador) => (
              <tr key={operador.id} className="border-t border-borda">
                <td className="px-3 py-2">
                  <span className="flex flex-wrap items-center gap-2">
                    <Link
                      to={`${CAMINHO_OPERADORES}/${operador.id}?pagina=${String(pagina)}`}
                      className="text-link underline underline-offset-2"
                    >
                      {mascararEmail(operador.email)}
                    </Link>
                    {operador.id.toLowerCase() === voce && <Selo texto="Você" tom="neutro" />}
                  </span>
                </td>
                <td className="px-3 py-2">
                  <SeloStatusUsuario status={operador.status} />
                </td>
                <td className="px-3 py-2">
                  <SeloOperador ativo={operador.ativo} />
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  {formatarDataHora(operador.criadoEm)}
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  {formatarDataHora(operador.ultimoAcessoEm, 'Nunca')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <nav aria-label="Paginação de operadores" className="flex items-center gap-4 text-sm">
        <LinkPagina rotulo="Anterior" destino={pagina > 1 ? pagina - 1 : undefined} />
        <span className="text-texto-sec">{`Página ${String(pagina)} de ${String(totalPaginas)}`}</span>
        <LinkPagina rotulo="Próxima" destino={pagina < totalPaginas ? pagina + 1 : undefined} />
      </nav>
    </>
  );
}

/** Sem destino: texto desabilitado, fora da tabulação (não é link). */
function LinkPagina({ rotulo, destino }: { rotulo: string; destino: number | undefined }) {
  if (destino === undefined) {
    return (
      <span aria-disabled="true" className="text-texto-sec">
        {rotulo}
      </span>
    );
  }
  return (
    <Link
      to={linkDaPagina(destino)}
      className="inline-flex min-h-11 items-center font-semibold text-link underline underline-offset-2"
    >
      {rotulo}
    </Link>
  );
}
