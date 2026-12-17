import type { AcaoOperador } from '../api/erros.ts';
import type { CaminhoParametro, ParametroVigente, TipoParametro } from '../api/tipos.ts';
import type { AcaoRetomavel } from '../componentes/acao/useRetomada.ts';

/**
 * O novo valor de um parâmetro (etapa 8b), SEM passar por number: tudo é feito no texto.
 * - aceita vírgula ou ponto como separador decimal e devolve o texto canônico com ponto
 *   ("045,50" → "45.5"), no formato que a API aceita (até 9 dígitos inteiros e 6 casas);
 * - antecipa as recusas do banco (0018, parametro_validar_valor): dias só inteiros, percentual
 *   com até 2 casas, dentro do mínimo e do máximo; e recusa o valor igual ao vigente
 *   (o banco daria 422 nada_a_alterar). Quem decide continua sendo a API e o banco.
 */

/**
 * A ação de cada caminho do catálogo (8b e 8c): a mesma no ?retomar= e no catálogo de erros
 * (mensagemDaAcao).
 */
export const ACAO_DO_CAMINHO = {
  direto: 'alterar_parametro',
  pedido: 'pedir_parametro',
} as const satisfies Record<CaminhoParametro, AcaoRetomavel & AcaoOperador>;

export type ErroValor =
  'valor_vazio' | 'valor_formato' | 'valor_inteiro' | 'valor_casas' | 'valor_faixa' | 'valor_igual';

const ENTRADA = /^(-?)(\d{1,9})(?:[.,](\d{1,6}))?$/;
/** Texto decimal que vem da API (mínimo, máximo, valor): ponto, até 15 + 15 dígitos. */
const DA_API = /^(-?)(\d{1,15})(?:\.(\d{1,15}))?$/;

interface Decimal {
  negativo: boolean;
  /** Sem zeros à esquerda ("0" no mínimo). */
  inteiro: string;
  /** Sem zeros à direita (pode ser vazio). */
  casas: string;
}

function decimalDe(partes: RegExpExecArray | null): Decimal | undefined {
  if (partes === null) return undefined;
  const [, sinal = '', inteiroBruto = '', casasBrutas = ''] = partes;
  const inteiro = inteiroBruto.replace(/^0+(?=\d)/, '');
  const casas = casasBrutas.replace(/0+$/, '');
  const zero = inteiro === '0' && casas === '';
  return { negativo: sinal === '-' && !zero, inteiro, casas };
}

const texto = ({ negativo, inteiro, casas }: Decimal) =>
  `${negativo ? '-' : ''}${inteiro}${casas === '' ? '' : `.${casas}`}`;

/** -1, 0 ou 1, comparando os textos (sem number). */
function comparar(a: Decimal, b: Decimal): number {
  if (a.negativo !== b.negativo) return a.negativo ? -1 : 1;
  const sinal = a.negativo ? -1 : 1;
  if (a.inteiro.length !== b.inteiro.length) {
    return a.inteiro.length < b.inteiro.length ? -sinal : sinal;
  }
  if (a.inteiro !== b.inteiro) return a.inteiro < b.inteiro ? -sinal : sinal;
  const tamanho = Math.max(a.casas.length, b.casas.length);
  const casasA = a.casas.padEnd(tamanho, '0');
  const casasB = b.casas.padEnd(tamanho, '0');
  if (casasA === casasB) return 0;
  return casasA < casasB ? -sinal : sinal;
}

const daApi = (valor: string) => decimalDe(DA_API.exec(valor));

export const TEXTO_ERRO_VALOR: Readonly<Record<ErroValor, string>> = {
  valor_vazio: 'Informe o novo valor.',
  valor_formato:
    'Use só números, com vírgula ou ponto para as casas decimais (até 9 dígitos e 6 casas).',
  valor_inteiro: 'Este parâmetro é em dias inteiros: não use casas decimais.',
  valor_casas: 'Use no máximo 2 casas decimais.',
  valor_faixa: 'O valor está fora da faixa permitida.',
  valor_igual: 'O novo valor é igual ao vigente: não há nada a alterar.',
};

/** A dica do campo: a faixa e a unidade ("Entre 1 e 180 dias, sem casas decimais."). */
export function dicaDoValor(tipo: TipoParametro, minimo: string, maximo: string): string {
  const [de, ate] = [minimo, maximo].map((v) => {
    const d = daApi(v);
    return d === undefined ? v : texto(d).replace('.', ',');
  });
  return tipo === 'percentual'
    ? `Em %, entre ${de ?? minimo}% e ${ate ?? maximo}%, com até 2 casas decimais (vírgula ou ponto).`
    : `Em dias, entre ${de ?? minimo} e ${ate ?? maximo}, sem casas decimais.`;
}

/**
 * Dois valores da API são o mesmo número? Comparação no TEXTO normalizado (zeros à esquerda e à
 * direita não contam: "20.50" = "20.5" = "020.5"), nunca por number. null só é igual a null;
 * texto fora do formato só é igual ao mesmo texto.
 */
export function mesmoValorDecimal(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return a === b;
  const da = daApi(a);
  const db = daApi(b);
  if (da === undefined || db === undefined) return a === b;
  return comparar(da, db) === 0;
}

/** Valida o texto digitado contra o parâmetro e devolve o valor canônico (com ponto). */
export function validarNovoValor(
  digitado: string,
  parametro: Pick<ParametroVigente, 'tipo' | 'minimo' | 'maximo' | 'valor'>,
): { ok: true; valor: string } | { ok: false; erro: ErroValor } {
  const limpo = digitado.trim();
  if (limpo === '') return { ok: false, erro: 'valor_vazio' };
  const novo = decimalDe(ENTRADA.exec(limpo));
  if (novo === undefined) return { ok: false, erro: 'valor_formato' };
  if (parametro.tipo === 'dias' && novo.casas !== '') return { ok: false, erro: 'valor_inteiro' };
  if (parametro.tipo === 'percentual' && novo.casas.length > 2) {
    return { ok: false, erro: 'valor_casas' };
  }
  const minimo = daApi(parametro.minimo);
  const maximo = daApi(parametro.maximo);
  if (
    (minimo !== undefined && comparar(novo, minimo) < 0) ||
    (maximo !== undefined && comparar(novo, maximo) > 0)
  ) {
    return { ok: false, erro: 'valor_faixa' };
  }
  const atual = parametro.valor === null ? undefined : daApi(parametro.valor);
  if (atual !== undefined && comparar(novo, atual) === 0) return { ok: false, erro: 'valor_igual' };
  return { ok: true, valor: texto(novo) };
}
