import type { OrigemValor, SituacaoPedido, StatusUsuario } from './api/tipos.ts';

/** Status do USUÁRIO (usuario.status), escrito por extenso. */
export const ROTULO_STATUS_USUARIO: Readonly<Record<StatusUsuario, string>> = {
  pendente: 'Pendente',
  ativo: 'Ativo',
  suspenso: 'Suspenso',
  bloqueado: 'Bloqueado',
  excluido: 'Excluído',
};

/** Situação do OPERADOR (operador_central.ativo). */
export const rotuloOperador = (ativo: boolean) => (ativo ? 'Ativo' : 'Inativo');

const dataHora = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

/** Instante ISO 8601 → "dd/mm/aaaa hh:mm" (fuso do navegador). Nulo → o texto dado. */
export function formatarDataHora(iso: string | null, seNulo = '—'): string {
  if (iso === null) return seNulo;
  const data = new Date(iso);
  return Number.isNaN(data.getTime()) ? seNulo : dataHora.format(data).replace(',', '');
}

/** Os mesmos limites da API (?pagina de 1 a 10000). */
export const PAGINA_MAXIMA = 10_000;

/**
 * Página vinda da URL: só dígitos, de 1 a 10000. Qualquer outra coisa (vazio, "0", "abc", "1.5",
 * "-1", "10001", espaços) é inválida (undefined).
 */
export function paginaDaUrl(valor: string | null): number | undefined {
  if (valor === null || !/^\d{1,5}$/.test(valor)) return undefined;
  const numero = Number(valor);
  return numero >= 1 && numero <= PAGINA_MAXIMA ? numero : undefined;
}

/**
 * Valor de parâmetro (TEXTO decimal, como a API devolve) para a tela, sem passar por number:
 * zeros à direita das casas saem ("20.50" → "20,5"; "20.00" → "20"), a vírgula é a decimal e a
 * unidade vem do tipo ("20,5%", "30 dias", "1 dia"). Texto fora do formato fica como veio.
 */
export function formatarValorParametro(
  valor: string,
  /** Sem o tipo (ex.: catálogo indisponível), o número vai sem a unidade. */
  tipo: 'percentual' | 'dias' | undefined,
): string {
  const partes = /^(-?)(\d+)(?:\.(\d+))?$/.exec(valor);
  if (partes === null) return valor;
  const [, sinal = '', inteiro = '', casas = ''] = partes;
  const decimais = casas.replace(/0+$/, '');
  const numero = `${sinal}${inteiro}${decimais === '' ? '' : `,${decimais}`}`;
  if (tipo === undefined) return numero;
  if (tipo === 'percentual') return `${numero}%`;
  return `${numero} ${numero === '1' || numero === '-1' ? 'dia' : 'dias'}`;
}

/**
 * Nome curto dos parâmetros conhecidos (o catálogo do banco só tem chave e descrição longa).
 * Chave nova, ainda sem nome aqui, aparece pela própria chave.
 */
const NOMES_PARAMETRO: Readonly<Record<string, string>> = {
  limite_variacao_reajuste: 'Limite de variação do reajuste',
  alerta_documento_dias: 'Alerta de vencimento de documento',
};

export const nomeDoParametro = (chave: string): string =>
  Object.hasOwn(NOMES_PARAMETRO, chave) ? (NOMES_PARAMETRO[chave] ?? chave) : chave;

/** Origem de cada versão do valor de um parâmetro (CHECK da 0018). */
export const ROTULO_ORIGEM_VALOR: Readonly<Record<OrigemValor, string>> = {
  migracao: 'Carga inicial',
  central_direta: 'Alteração direta',
  central_aprovada: 'Aprovada por outra pessoa',
};

/** Situação de um pedido de alteração de parâmetro (vw_parametro_alteracao, 0018). */
export const ROTULO_SITUACAO_PEDIDO: Readonly<Record<SituacaoPedido, string>> = {
  solicitado: 'Em aberto',
  aprovado: 'Aprovado',
  rejeitado: 'Rejeitado',
  cancelado: 'Cancelado',
};

/** O valor de um parâmetro para a tela: "A definir" quando não há (nunca zero). */
export const valorParaTela = (valor: string | null, tipo: 'percentual' | 'dias'): string =>
  valor === null ? 'A definir' : formatarValorParametro(valor, tipo);
