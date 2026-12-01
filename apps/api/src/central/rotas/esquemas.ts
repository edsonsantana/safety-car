import type { FastifyRequest } from 'fastify';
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

/** UUID na forma canônica (qualquer versão), normalizado em minúsculas. */
const uuid = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)
  .transform((id) => id.toLowerCase());

/** :id da rota. */
export const esquemaId = z.strictObject({ id: uuid });

/** Código de permissão, no formato do CHECK de permissao_central (0014). */
const codigoPermissao = z.string().regex(/^[a-z][a-z0-9_]{0,62}$/);

/** :id e :codigo da rota de revogação. */
export const esquemaIdCodigo = z.strictObject({ id: uuid, codigo: codigoPermissao });

/** Tamanho do motivo, em caracteres Unicode (code points), contado DEPOIS do trim. */
export const MOTIVO_MINIMO = 10;
export const MOTIVO_MAXIMO = 500;

/** Caracteres de controle (C0, DEL e C1), exceto a quebra de linha \n. */
// eslint-disable-next-line no-control-regex
const CONTROLE = /[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/u;

/**
 * Motivo das escritas da Central: texto livre que vai para o histórico e para a auditoria.
 * NÃO pode ter dado pessoal (nome, e-mail, CPF, telefone): a interface avisa e ninguém o loga.
 * Recusa caracteres de controle (o NUL daria erro no PostgreSQL) e UTF-16 malformado.
 */
const motivo = z
  .string()
  .transform((texto) => texto.trim())
  .refine((texto) => {
    // Code points, de propósito (decisão da etapa 5): nem unidades UTF-16 nem grafemas.
    // eslint-disable-next-line @typescript-eslint/no-misused-spread
    const tamanho = [...texto].length;
    return tamanho >= MOTIVO_MINIMO && tamanho <= MOTIVO_MAXIMO;
  })
  .refine((texto) => texto.isWellFormed() && !CONTROLE.test(texto));

/** Corpo da concessão: POST /central/usuarios/:id/permissoes. */
export const esquemaConcessao = z.strictObject({ codigo: codigoPermissao, motivo });

/** Corpo só com o motivo: revogação, ativação, desativação e cadastro de operador. */
export const esquemaMotivo = z.strictObject({ motivo });

/** Status que definir_status_usuario_central aceita (0020). */
export const STATUS_USUARIO_CENTRAL = ['ativo', 'suspenso', 'bloqueado'] as const;

/** Corpo do PUT /central/usuarios/:id/status. */
export const esquemaStatus = z.strictObject({ status: z.enum(STATUS_USUARIO_CENTRAL), motivo });

/** Requisição fora do esquema: 400 genérico, sem dizer qual campo nem repetir o valor. */
export function requisicaoInvalida(): ErroApi {
  return new ErroApi(400, 'requisicao_invalida', 'Requisição inválida.');
}

/** Id que não existe (ou que não é do tipo pedido): o 404 padrão da API. */
export function naoEncontrado(): ErroApi {
  return new ErroApi(404, 'nao_encontrado', 'Recurso não encontrado.');
}

// ---------------------------------------------------------------------------------------------
// Reajuste de taxa (etapa 6a)
// ---------------------------------------------------------------------------------------------

/** Texto livre opcional e curto (índice de referência): trim, 1 a `maximo` code points. */
const textoCurto = (maximo: number) =>
  z
    .string()
    .transform((texto) => texto.trim())
    .refine((texto) => {
      // eslint-disable-next-line @typescript-eslint/no-misused-spread
      const tamanho = [...texto].length;
      return tamanho >= 1 && tamanho <= maximo;
    })
    .refine((texto) => texto.isWellFormed() && !CONTROLE.test(texto) && !texto.includes('\n'));

/** Lista sem repetição, com 1 a `maximo` itens. */
const listaUnica = <T extends z.ZodType<string>>(item: T, maximo: number) =>
  z
    .array(item)
    .min(1)
    .max(maximo)
    .refine((lista) => new Set(lista).size === lista.length);

/** Componentes de regra_taxa (CHECK da 0010). */
export const COMPONENTES_TAXA = [
  'base',
  'por_km',
  'minimo',
  'cancelamento',
  'nao_comparecimento',
  'comissao_plataforma',
] as const;

/**
 * Percentual do reajuste em pontos-base INTEIROS (1000 = 10%), de -5000 a 5000, diferente de 0
 * (teto absoluto de ±50% da 0015). Número com fração, como 10.5, é recusado: nunca há float no
 * caminho até o banco. O limite de variação (parâmetro) é conferido pelo banco, não aqui.
 */
const percentualBp = z
  .number()
  .int()
  .min(-5000)
  .max(5000)
  .refine((bp) => bp !== 0);

/**
 * Escopo do reajuste. Lista ausente = sem filtro (todos os tipos, serviços ou UFs estaduais),
 * como nas funções do banco; lista presente não pode ser vazia nem repetir itens.
 */
const escopoReajuste = {
  percentualBp,
  tiposParceiro: listaUnica(codigoPermissao, 20).optional(),
  servicos: listaUnica(codigoPermissao, 50).optional(),
  ufs: listaUnica(z.string().regex(/^[A-Z]{2}$/), 27).optional(),
  regioes: listaUnica(codigoPermissao, 5).optional(),
  incluiNacional: z.boolean(),
  componentes: listaUnica(z.enum(COMPONENTES_TAXA), COMPONENTES_TAXA.length),
  incluiPontosBase: z.boolean(),
};

/** Corpo da simulação: POST /central/reajustes/simulacao. */
export const esquemaSimulacaoReajuste = z.strictObject(escopoReajuste);

/** Corpo do pedido: POST /central/reajustes. */
export const esquemaPedidoReajuste = z.strictObject({
  ...escopoReajuste,
  motivo,
  /** Obrigatório (pelo banco, SC025) só acima do limite de variação copiado no pedido. */
  motivoExcecao: motivo.optional(),
  indiceReferencia: textoCurto(100).optional(),
});

/** Corpo das decisões (aprovação, rejeição, cancelamento): só o motivo. */
export const esquemaDecisao = esquemaMotivo;

/** Corpo de escrita fora de application/json. */
export function tipoNaoSuportado(): ErroApi {
  return new ErroApi(415, 'tipo_nao_suportado', 'Envie o corpo como application/json.');
}

/** application/json, com no máximo o parâmetro charset=utf-8 (sem diferenciar maiúsculas). */
const TIPO_JSON = /^application\/json\s*(;\s*charset\s*=\s*"?utf-8"?\s*)?$/i;

/**
 * Corpo JSON de uma escrita da Central. O módulo da Central guarda o corpo como texto, sem
 * interpretar, para que o tipo (415) e o formato (400) sejam conferidos SÓ aqui, no handler,
 * depois da sessão, da permissão e do OTP recente. O erro do JSON.parse (que repete um trecho
 * do corpo, e portanto do motivo) nunca é propagado nem logado.
 */
export function corpoJson(req: FastifyRequest): unknown {
  const tipo = req.headers['content-type'];
  if (tipo === undefined || !TIPO_JSON.test(tipo.trim())) throw tipoNaoSuportado();
  if (typeof req.body !== 'string' || req.body === '') throw requisicaoInvalida();
  try {
    return JSON.parse(req.body) as unknown;
  } catch {
    throw requisicaoInvalida();
  }
}

export function validar<S extends z.ZodType>(esquema: S, entrada: unknown): z.output<S> {
  const resultado = esquema.safeParse(entrada);
  if (!resultado.success) throw requisicaoInvalida();
  return resultado.data;
}
