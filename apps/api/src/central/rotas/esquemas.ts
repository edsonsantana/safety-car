import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import { ErroApi } from '../../erros.ts';
import { MAXIMO_ITENS_DEFINICAO, MAXIMO_REGRAS_DEFINICAO, regrasNoPiorCaso } from '../definicao.ts';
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

// ---------------------------------------------------------------------------------------------
// Definição da primeira tarifa (etapa 6b)
// ---------------------------------------------------------------------------------------------

/** Unidades de regra_taxa (CHECK da 0010). */
export const UNIDADES_TAXA = ['centavos', 'centavos_por_km', 'pontos_base'] as const;

/** Unidade que cada componente aceita; o cancelamento exige a unidade explícita (0017). */
const UNIDADES_DO_COMPONENTE: Readonly<
  Record<(typeof COMPONENTES_TAXA)[number], readonly string[]>
> = {
  base: ['centavos'],
  minimo: ['centavos'],
  nao_comparecimento: ['centavos'],
  por_km: ['centavos_por_km'],
  cancelamento: ['centavos', 'pontos_base'],
  comissao_plataforma: ['pontos_base'],
};

/** Unidade efetiva do item: a informada ou a única que o componente aceita. */
const unidadeEfetiva = (item: {
  componente: (typeof COMPONENTES_TAXA)[number];
  unidade?: string | undefined;
}) => {
  const aceitas = UNIDADES_DO_COMPONENTE[item.componente];
  return item.unidade ?? (aceitas.length === 1 ? aceitas[0] : undefined);
};

/**
 * Valor do item: inteiro SEGURO de 0 a 10^12, na unidade (centavos, centavos/km ou pontos-base).
 * Número com fração (10.5), negativo, acima do teto ou fora do inteiro seguro (1e400 vira
 * Infinity no JSON.parse) é recusado: o banco só recebe inteiros, sem float.
 */
const valorTaxa = z
  .number()
  .int()
  .min(0)
  .max(1_000_000_000_000)
  .refine((valor) => Number.isSafeInteger(valor));

/**
 * Item da definição: exatamente um alvo (uf, regiao ou nacional: true), unidade compatível com o
 * componente e pontos-base até 10000. A UF e a região são conferidas só no formato: quem diz se
 * existem é o banco (a API não copia as tabelas de UF e de região).
 */
const itemDefinicao = z
  .strictObject({
    tipoParceiro: codigoPermissao,
    servico: codigoPermissao,
    componente: z.enum(COMPONENTES_TAXA),
    unidade: z.enum(UNIDADES_TAXA).optional(),
    valor: valorTaxa,
    uf: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .optional(),
    regiao: codigoPermissao.optional(),
    nacional: z.literal(true).optional(),
  })
  .refine(
    (item) =>
      Number(item.uf !== undefined) +
        Number(item.regiao !== undefined) +
        Number(item.nacional !== undefined) ===
      1,
  )
  .refine((item) => {
    const unidade = unidadeEfetiva(item);
    return unidade !== undefined && UNIDADES_DO_COMPONENTE[item.componente].includes(unidade);
  })
  .refine((item) => unidadeEfetiva(item) !== 'pontos_base' || item.valor <= 10_000);

/**
 * Itens do lote: de 1 a 100 e, no pior caso (região = 9 UFs), até 500 regras. Mesmos tetos na
 * solicitação e na simulação.
 */
const itensDefinicao = z
  .array(itemDefinicao)
  .min(1)
  .max(MAXIMO_ITENS_DEFINICAO)
  .refine((itens) => regrasNoPiorCaso(itens) <= MAXIMO_REGRAS_DEFINICAO);

/** Corpo da simulação: POST /central/definicoes/simulacao. */
export const esquemaSimulacaoDefinicao = z.strictObject({ itens: itensDefinicao });

/** Corpo do pedido: POST /central/definicoes. */
export const esquemaPedidoDefinicao = z.strictObject({ itens: itensDefinicao, motivo });

/** Filtros da lista de definições: os mesmos da lista de reajustes. */
export const esquemaFiltroDefinicoes = esquemaFiltroReajustes;

// ---------------------------------------------------------------------------------------------
// Parâmetros (etapa 6c)
// ---------------------------------------------------------------------------------------------

/** Chave de parâmetro, no formato do CHECK de parametro (0018). */
const chaveParametro = z.string().regex(/^[a-z][a-z0-9_]{0,62}$/);

/** :chave da rota. Chave no formato, mas desconhecida, vira 404 depois da permissão. */
export const esquemaChave = z.strictObject({ chave: chaveParametro });

/** Valor de parâmetro em texto decimal: sinal opcional, até 9 dígitos e até 6 casas. */
export const VALOR_PARAMETRO_TEXTO = /^-?\d{1,9}(\.\d{1,6})?$/;

/**
 * Valor do parâmetro: TEXTO decimal ("20", "20.5", "-1") ou número JSON INTEIRO seguro (20).
 * Número JSON com fração (20.5) é recusado: nunca há float no caminho até o banco, que recebe o
 * texto como $n::numeric. "1e2" em texto é recusado pelo formato; já o NÚMERO 1e2 do JSON chega
 * aqui como 100 (o JSON.parse o converte) e é aceito como o inteiro 100.
 * Tipo, mínimo, máximo e casas decimais são do catálogo: quem decide é o banco (SC026).
 */
const valorParametro = z
  .union([
    z.string().regex(VALOR_PARAMETRO_TEXTO),
    z
      .number()
      .int()
      .refine((valor) => Number.isSafeInteger(valor)),
  ])
  .transform((valor) => (typeof valor === 'number' ? String(valor) : valor));

/** Referência ao documento de alinhamento: texto curto, sem quebra de linha. */
const referenciaAlinhamento = textoCurto(200);

/** Corpo do PUT /central/parametros/:chave (parâmetro comum). */
export const esquemaAlteracaoDireta = z.strictObject({
  valor: valorParametro,
  motivo,
  referenciaAlinhamento: referenciaAlinhamento.optional(),
});

/** Corpo do POST /central/parametro-alteracoes (parâmetro sensível). */
export const esquemaPedidoParametro = z.strictObject({
  chave: chaveParametro,
  valor: valorParametro,
  motivo,
  referenciaAlinhamento: referenciaAlinhamento.optional(),
});

/** ?pagina, ?limite, ?situacao, ?chave e o período [de, ate) sobre solicitado_em. */
export const esquemaFiltroAlteracoes = z
  .strictObject({
    ...paginacao,
    situacao: z.enum(SITUACOES_REAJUSTE).optional(),
    chave: chaveParametro.optional(),
    de: instante.optional(),
    ate: instante.optional(),
  })
  .refine((f) => f.de === undefined || f.ate === undefined || Date.parse(f.de) < Date.parse(f.ate));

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
