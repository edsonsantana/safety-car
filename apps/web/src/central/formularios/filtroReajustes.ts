import { ehSituacaoReajuste } from '../api/guardas.ts';
import type { FiltroReajustes, SituacaoReajuste } from '../api/tipos.ts';
import { paginaDaUrl } from '../formatacao.ts';
import { ehDataDoCalendario, meiaNoiteLocal } from './filtroPedidos.ts';

/**
 * Filtros da lista de reajustes (etapa 9-1), na URL, como os dos pedidos de parâmetro (8d-1),
 * sem a chave:
 *   ?pagina=N&situacao=…&de=AAAA-MM-DD&ate=AAAA-MM-DD
 * - situação: uma das quatro do banco; ausente = "Todas";
 * - de/ate: datas do calendário, no fuso do navegador. "de" vira o início desse dia; "ate" é
 *   o ÚLTIMO dia incluído: vai à API como o início do dia SEGUINTE (a API trata ate como
 *   exclusivo). de = ate vale (um dia só);
 * - a página tem tamanho fixo (20): o limite não vai na URL;
 * - inválido (situação desconhecida, data inexistente, período invertido, parâmetro
 *   desconhecido ou repetido) é IGNORADO; quem usa troca a URL pela canônica (replace).
 *   Período invertido descarta as duas datas.
 * Nenhum dado de pessoa vai na URL.
 */
export interface FiltroListaReajustes {
  situacao?: SituacaoReajuste;
  /** AAAA-MM-DD (primeiro dia incluído). */
  de?: string;
  /** AAAA-MM-DD (último dia incluído). */
  ate?: string;
}

export interface ConsultaReajustes {
  pagina: number;
  filtro: FiltroListaReajustes;
}

const CHAVES_DO_FILTRO = ['situacao', 'de', 'ate'] as const;

/** Lê a consulta da URL, descartando o que não vale (ver o topo do arquivo). */
export function lerConsultaReajustes(parametros: URLSearchParams): ConsultaReajustes {
  // Um valor só por parâmetro: repetido não vale.
  const unico = (nome: string) => {
    const valores = parametros.getAll(nome);
    return valores.length === 1 ? valores[0] : undefined;
  };
  const filtro: FiltroListaReajustes = {};
  const situacao = unico('situacao');
  if (ehSituacaoReajuste(situacao)) filtro.situacao = situacao;
  const de = unico('de');
  const ate = unico('ate');
  const deValido = de !== undefined && ehDataDoCalendario(de) ? de : undefined;
  const ateValido = ate !== undefined && ehDataDoCalendario(ate) ? ate : undefined;
  // AAAA-MM-DD compara como texto; invertido descarta as duas.
  if (!(deValido !== undefined && ateValido !== undefined && deValido > ateValido)) {
    if (deValido !== undefined) filtro.de = deValido;
    if (ateValido !== undefined) filtro.ate = ateValido;
  }
  return { pagina: paginaDaUrl(unico('pagina') ?? null) ?? 1, filtro };
}

/** A consulta canônica, na ordem fixa (pagina, situacao, de, ate). */
export function consultaReajustesParaUrl({ pagina, filtro }: ConsultaReajustes): string {
  const url = new URLSearchParams({ pagina: String(pagina) });
  for (const nome of CHAVES_DO_FILTRO) {
    const valor = filtro[nome];
    if (valor !== undefined) url.set(nome, valor);
  }
  return url.toString();
}

/** O filtro como a API recebe: as datas viram instantes (início do dia; "ate" no dia seguinte). */
export function filtroReajustesParaApi(
  filtro: FiltroListaReajustes,
): Omit<FiltroReajustes, 'pagina' | 'limite'> {
  const de = filtro.de === undefined ? undefined : meiaNoiteLocal(filtro.de, 0);
  const ate = filtro.ate === undefined ? undefined : meiaNoiteLocal(filtro.ate, 1);
  return {
    ...(filtro.situacao === undefined ? {} : { situacao: filtro.situacao }),
    ...(de === undefined ? {} : { de: de.toISOString() }),
    ...(ate === undefined ? {} : { ate: ate.toISOString() }),
  };
}

/** Há algum filtro além da página? */
export const temFiltroReajustes = (filtro: FiltroListaReajustes): boolean =>
  Object.values(filtro).some((v) => v !== undefined);
