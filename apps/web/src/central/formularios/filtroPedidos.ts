import { ehChaveParametro, ehSituacaoPedido } from '../api/guardas.ts';
import type { FiltroAlteracoesParametro, SituacaoPedido } from '../api/tipos.ts';
import { paginaDaUrl } from '../formatacao.ts';

/**
 * Filtros da lista de pedidos de parâmetro (etapa 8d-1), na URL:
 *   ?pagina=N&situacao=…&chave=…&de=AAAA-MM-DD&ate=AAAA-MM-DD
 * - situação: uma das quatro do banco; ausente = "Todas";
 * - chave: no formato do catálogo (o mesmo CHECK da 0018);
 * - de/ate: datas do calendário, no fuso do navegador. "de" vira o início desse dia; "ate" é
 *   o ÚLTIMO dia incluído: vai à API como o início do dia SEGUINTE (a API trata ate como
 *   exclusivo). de = ate vale (um dia só);
 * - inválido (situação desconhecida, chave fora do formato, data inexistente, período
 *   invertido, parâmetro desconhecido ou repetido) é IGNORADO; quem usa troca a URL pela
 *   canônica (replace). Período invertido descarta as duas datas.
 * Nenhum dado de pessoa vai na URL.
 */

export interface FiltroPedidos {
  situacao?: SituacaoPedido;
  chave?: string;
  /** AAAA-MM-DD (primeiro dia incluído). */
  de?: string;
  /** AAAA-MM-DD (último dia incluído). */
  ate?: string;
}

export interface ConsultaPedidos {
  pagina: number;
  filtro: FiltroPedidos;
}

const DATA = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Meia-noite local do dia `data` mais `dias` (sem a armadilha do Date com anos < 100). Usada
 * também pelo filtro dos reajustes (filtroReajustes.ts).
 */
export function meiaNoiteLocal(data: string, dias: number): Date | undefined {
  const partes = DATA.exec(data);
  if (partes === null) return undefined;
  const [, a = '', m = '', d = ''] = partes;
  const ano = Number(a);
  const mes = Number(m);
  const dia = Number(d);
  if (ano < 1900 || mes < 1 || mes > 12 || dia < 1 || dia > 31) return undefined;
  const instante = new Date(0);
  instante.setFullYear(ano, mes - 1, dia);
  instante.setHours(0, 0, 0, 0);
  // 31/02 vira 03/03: data inexistente.
  if (
    instante.getFullYear() !== ano ||
    instante.getMonth() !== mes - 1 ||
    instante.getDate() !== dia
  ) {
    return undefined;
  }
  if (dias !== 0) instante.setDate(instante.getDate() + dias);
  return instante;
}

/** "AAAA-MM-DD" de um dia que existe no calendário (de 1900 em diante). */
export const ehDataDoCalendario = (texto: string): boolean =>
  meiaNoiteLocal(texto, 0) !== undefined;

const CHAVES_DA_URL = ['pagina', 'situacao', 'chave', 'de', 'ate'] as const;

/** Lê a consulta da URL, descartando o que não vale (ver o topo do arquivo). */
export function lerConsultaPedidos(parametros: URLSearchParams): ConsultaPedidos {
  // Um valor só por parâmetro: repetido não vale.
  const unico = (nome: string) => {
    const valores = parametros.getAll(nome);
    return valores.length === 1 ? valores[0] : undefined;
  };
  const filtro: FiltroPedidos = {};
  const situacao = unico('situacao');
  if (ehSituacaoPedido(situacao)) filtro.situacao = situacao;
  const chave = unico('chave');
  if (ehChaveParametro(chave)) filtro.chave = chave;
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

/** A consulta canônica, na ordem fixa (pagina, situacao, chave, de, ate). */
export function consultaParaUrl({ pagina, filtro }: ConsultaPedidos): string {
  const url = new URLSearchParams({ pagina: String(pagina) });
  for (const nome of CHAVES_DA_URL) {
    if (nome === 'pagina') continue;
    const valor = filtro[nome];
    if (valor !== undefined) url.set(nome, valor);
  }
  return url.toString();
}

/** O filtro como a API recebe: as datas viram instantes (início do dia; "ate" no dia seguinte). */
export function filtroParaApi(
  filtro: FiltroPedidos,
): Omit<FiltroAlteracoesParametro, 'pagina' | 'limite'> {
  const de = filtro.de === undefined ? undefined : meiaNoiteLocal(filtro.de, 0);
  const ate = filtro.ate === undefined ? undefined : meiaNoiteLocal(filtro.ate, 1);
  return {
    ...(filtro.situacao === undefined ? {} : { situacao: filtro.situacao }),
    ...(filtro.chave === undefined ? {} : { chave: filtro.chave }),
    ...(de === undefined ? {} : { de: de.toISOString() }),
    ...(ate === undefined ? {} : { ate: ate.toISOString() }),
  };
}

/** Há algum filtro além da página? */
export const temFiltro = (filtro: FiltroPedidos): boolean =>
  Object.values(filtro).some((v) => v !== undefined);
