import { temCaractereRecusado } from './motivo.ts';

/**
 * Índice de referência do pedido de reajuste (etapa 9-3b, D7): opcional, texto curto numa linha
 * (ex.: "IPCA de 12 meses"). As MESMAS regras da API (esquemas.ts:117-126): depois do trim, de 1
 * a 100 code points, sem quebra de linha, sem caractere de controle e sem UTF-16 malformado.
 * Vazio (ou só espaços) = sem índice: a chave sai do corpo. Texto livre: nunca na URL, no
 * storage, no título, em aviso dinâmico nem no console.
 */

export const INDICE_MAXIMO = 100;

export type ErroIndice = 'indice_longo' | 'indice_invalido';

export const TEXTO_ERRO_INDICE: Readonly<Record<ErroIndice, string>> = {
  indice_longo: `O índice de referência pode ter no máximo ${String(INDICE_MAXIMO)} caracteres.`,
  indice_invalido: 'O índice de referência fica numa linha só, sem caracteres especiais.',
};

/** O índice aparado (undefined = sem índice) ou o erro. */
export function validarIndice(
  texto: string,
): { ok: true; indice: string | undefined } | { ok: false; erro: ErroIndice } {
  const aparado = texto.trim();
  if (aparado === '') return { ok: true, indice: undefined };
  if (aparado.includes('\n') || temCaractereRecusado(aparado)) {
    return { ok: false, erro: 'indice_invalido' };
  }
  if (Array.from(aparado).length > INDICE_MAXIMO) return { ok: false, erro: 'indice_longo' };
  return { ok: true, indice: aparado };
}
