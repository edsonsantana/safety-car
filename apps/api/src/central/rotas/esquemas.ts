import { z } from 'zod';

import { ErroApi } from '../../erros.ts';
import { SITUACOES_REAJUSTE } from '../leituras.ts';

/** Limites da paginação das leituras da Central. */
export const PAGINA_MAXIMA = 10_000;
export const LIMITE_PADRAO = 20;
export const LIMITE_MAXIMO = 100;

/**
 * Inteiro positivo vindo da query string, só com dígitos ("1.5", " 5", "1e2", "-1" e listas
 * como ?pagina=1&pagina=2 são recusados), entre 1 e `maximo`.
 */
const inteiroDaQuery = (maximo: number, padrao: number) =>
  z
    .string()
    .regex(/^\d{1,6}$/)
    .transform(Number)
    .pipe(z.number().int().min(1).max(maximo))
    .default(padrao);

const paginacao = {
  pagina: inteiroDaQuery(PAGINA_MAXIMA, 1),
  limite: inteiroDaQuery(LIMITE_MAXIMO, LIMITE_PADRAO),
};

/** ?pagina e ?limite, sem nenhum outro parâmetro. */
export const esquemaPaginacao = z.strictObject(paginacao);

/** Instante ISO 8601 com fuso explícito (Z ou ±hh:mm). */
const instante = z.iso.datetime({ offset: true });

/** ?pagina, ?limite, ?situacao e o período [de, ate) sobre solicitado_em. */
export const esquemaFiltroReajustes = z
  .strictObject({
    ...paginacao,
    situacao: z.enum(SITUACOES_REAJUSTE).optional(),
    de: instante.optional(),
    ate: instante.optional(),
  })
  .refine(
    (f) => f.de === undefined || f.ate === undefined || Date.parse(f.de) < Date.parse(f.ate),
    {
      message: 'de deve ser anterior a ate',
    },
  );

/** :id da rota: UUID na forma canônica (qualquer versão), normalizado em minúsculas. */
export const esquemaId = z.strictObject({
  id: z
    .string()
    .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)
    .transform((id) => id.toLowerCase()),
});

/** Requisição fora do esquema: 400 genérico, sem dizer qual campo nem repetir o valor. */
export function requisicaoInvalida(): ErroApi {
  return new ErroApi(400, 'requisicao_invalida', 'Requisição inválida.');
}

/** Id que não existe (ou que não é do tipo pedido): o 404 padrão da API. */
export function naoEncontrado(): ErroApi {
  return new ErroApi(404, 'nao_encontrado', 'Recurso não encontrado.');
}

export function validar<S extends z.ZodType>(esquema: S, entrada: unknown): z.output<S> {
  const resultado = esquema.safeParse(entrada);
  if (!resultado.success) throw requisicaoInvalida();
  return resultado.data;
}
