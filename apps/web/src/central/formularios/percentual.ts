/**
 * Percentual do reajuste (etapa 9-3a): texto digitado → pontos-base INTEIROS, sem float.
 * - aceita sinal opcional, até 2 dígitos inteiros e até 2 casas, com vírgula ou ponto
 *   (`^[+-]?\d{1,2}([.,]\d{1,2})?$`), depois de tirar os espaços das pontas;
 * - a conversão junta os dígitos no texto ("5" + "50" = "550") e só então vira inteiro (uma
 *   string de até 4 dígitos, sem fração): nunca `Number("5.5")`;
 * - válido: de 1 a 5000 pb em módulo, diferente de zero (o teto de ±50% da 0015/0019). O limite
 *   de variação (parâmetro) não é conferido aqui: acima dele, o pedido exige motivo (9-3b).
 */

export type ErroPercentual = 'vazio' | 'formato' | 'zero' | 'faixa';

export type LeituraPercentual = { ok: true; bp: number } | { ok: false; erro: ErroPercentual };

/** Só dígitos ASCII (sem a flag u, \d não casa dígito de outra escrita). */
const PERCENTUAL = /^([+-]?)(\d{1,2})(?:[.,](\d{1,2}))?$/;

/** Teto absoluto em pontos-base (±50%). */
export const PERCENTUAL_MAXIMO_BP = 5000;

export function lerPercentual(texto: string): LeituraPercentual {
  const limpo = texto.trim();
  if (limpo === '') return { ok: false, erro: 'vazio' };
  const partes = PERCENTUAL.exec(limpo);
  if (partes === null) return { ok: false, erro: 'formato' };
  const [, sinal = '', inteiro = '', casas = ''] = partes;
  const modulo = Number.parseInt(`${inteiro}${casas.padEnd(2, '0')}`, 10);
  if (modulo === 0) return { ok: false, erro: 'zero' };
  if (modulo > PERCENTUAL_MAXIMO_BP) return { ok: false, erro: 'faixa' };
  return { ok: true, bp: sinal === '-' ? -modulo : modulo };
}

/** Textos do erro, ao lado do campo. */
export const MENSAGEM_PERCENTUAL: Readonly<Record<ErroPercentual, string>> = {
  vazio: 'Informe o percentual.',
  formato: 'Use até 2 dígitos e até 2 casas, com vírgula ou ponto.',
  zero: 'O percentual não pode ser zero.',
  faixa: 'O percentual vai de -50% a +50%.',
};

/**
 * Pontos-base de volta ao texto do campo, sem "%": 550 → "5,5", -300 → "-3", 1 → "0,01".
 * Para reabrir o formulário a partir da URL (9-3b); o que não é percentual válido dá "".
 */
export function percentualParaTexto(bp: number): string {
  if (!Number.isSafeInteger(bp) || bp === 0 || Math.abs(bp) > PERCENTUAL_MAXIMO_BP) return '';
  const digitos = String(Math.abs(bp)).padStart(3, '0');
  const inteiro = digitos.slice(0, -2);
  const casas = digitos.slice(-2).replace(/0+$/, '');
  return `${bp < 0 ? '-' : ''}${inteiro}${casas === '' ? '' : `,${casas}`}`;
}
