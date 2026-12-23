/**
 * Respostas da API da Central (apps/api/src/central), só as leituras da primeira entrega.
 * Os formatos espelham as rotas: GET /central/eu, /permissoes, /permissoes/catalogo,
 * /usuarios e /usuarios/:id (docs/DESENVOLVIMENTO.md, "API da Central").
 */

/** Permissão efetiva do operador logado (GET /central/eu e /central/permissoes). */
export interface PermissaoVigente {
  codigo: string;
  sensivel: boolean;
}

/** GET /central/eu: o id do próprio operador; sem sub, e-mail nem nome. */
export interface Eu {
  /** usuario.id do operador logado (minúsculas), para reconhecer "este é você". */
  operadorId: string;
  permissoes: PermissaoVigente[];
  otp: {
    /** auth_time dentro da janela de OTP recente (ações ★ liberadas sem novo código). */
    recente: boolean;
    /** Até quando vale (ISO 8601); null se já venceu. Só indicação: quem decide é a API. */
    validoAte: string | null;
  };
}

/** Item do catálogo (GET /central/permissoes/catalogo), inclusive as inativas. */
export interface PermissaoCatalogo {
  codigo: string;
  nome: string;
  descricao: string | null;
  sensivel: boolean;
  ativo: boolean;
}

export interface Paginacao {
  /** 1 a 10000. */
  pagina: number;
  /** 1 a 100. */
  limite: number;
}

export interface Pagina<T> extends Paginacao {
  itens: T[];
  /** Total que atende ao filtro (não só os desta página). */
  total: number;
}

export const STATUS_USUARIO = ['pendente', 'ativo', 'suspenso', 'bloqueado', 'excluido'] as const;
/** Status do USUÁRIO (usuario.status). */
export type StatusUsuario = (typeof STATUS_USUARIO)[number];

/** Operador na lista (GET /central/usuarios). E-mail: dado pessoal, nunca em URL, título ou log. */
export interface OperadorResumo {
  id: string;
  /** Situação do OPERADOR (operador_central.ativo). */
  ativo: boolean;
  criadoEm: string;
  ultimoAcessoEm: string | null;
  email: string;
  status: StatusUsuario;
}

/** Concessão no histórico do operador. */
export interface ConcessaoOperador {
  codigo: string;
  sensivel: boolean;
  /** Concessão sem revogação. */
  vigente: boolean;
  /** Vigente e com operador, usuário e permissão ativos. */
  efetiva: boolean;
  concedidaEm: string;
  concedidaPor: string | null;
  revogadaEm: string | null;
  revogadaPor: string | null;
}

/** GET /central/usuarios/:id. */
export interface OperadorDetalhe extends OperadorResumo {
  permissoes: ConcessaoOperador[];
}

/** 201 de POST /central/usuarios/:id/permissoes. */
export interface ConcessaoCriada {
  concessaoId: string;
  codigo: string;
}

/** Status que a Central pode dar a uma conta (PUT /central/usuarios/:id/status). */
export const STATUS_ALTERAVEIS = ['ativo', 'suspenso', 'bloqueado'] as const;
export type StatusAlteravel = (typeof STATUS_ALTERAVEIS)[number];

/**
 * Usuário da Central que ainda não é operador (GET /central/usuarios/sem-operador). E-mail: dado
 * pessoal, abreviado na lista e completo só na revisão do cadastro.
 */
export interface UsuarioSemOperador {
  id: string;
  email: string;
  status: StatusUsuario;
  criadoEm: string;
}

/** 201 de POST /central/usuarios/:id/operador. */
export interface OperadorCadastrado {
  id: string;
}

/** 201 de POST /central/usuarios/:id/permissoes/:codigo/revogacao. */
export interface RevogacaoCriada {
  revogacaoId: string;
  codigo: string;
}

// ---------------------------------------------------------------------------------------------
// Parâmetros de negócio (etapa 8a): GET /central/parametros, /parametros/:chave/historico,
// /parametro-alteracoes e /:id, e as escritas da 6c. O VALOR é sempre TEXTO decimal (como o
// banco o devolve, valor::text), nos dois sentidos: nunca vira number no navegador.
// ---------------------------------------------------------------------------------------------

export const TIPOS_PARAMETRO = ['percentual', 'dias'] as const;
/** percentual (em %, 20 = 20%; não pontos-base) ou dias (inteiro). */
export type TipoParametro = (typeof TIPOS_PARAMETRO)[number];

/** Caminho da mudança, pelo catálogo: comum é direto; sensível é pedido e aprovação. */
export type CaminhoParametro = 'direto' | 'pedido';

/** Item de GET /central/parametros. */
export interface ParametroVigente {
  chave: string;
  descricao: string;
  tipo: TipoParametro;
  /** Texto decimal. */
  minimo: string;
  maximo: string;
  sensivel: boolean;
  caminho: CaminhoParametro;
  /** Texto decimal; null se não há valor vigente ("a definir"). */
  valor: string | null;
  vigenteDesde: string | null;
  /** Há pedido sem decisão? (o id do pedido só nas rotas de pedidos) */
  pedidoEmAberto: boolean;
}

export const ORIGENS_VALOR = ['migracao', 'central_direta', 'central_aprovada'] as const;
export type OrigemValor = (typeof ORIGENS_VALOR)[number];

/** Versão do valor (GET /central/parametros/:chave/historico). */
export interface VersaoParametro {
  id: string;
  valor: string;
  origem: OrigemValor;
  referenciaAlinhamento: string | null;
  /** Texto livre: nunca em URL, storage, título ou aviso dinâmico. */
  motivo: string;
  alteradoPor: string | null;
  aprovadoPor: string | null;
  alteracaoId: string | null;
  inicioVigencia: string;
  fimVigencia: string | null;
}

export const SITUACOES_PEDIDO = ['solicitado', 'aprovado', 'rejeitado', 'cancelado'] as const;
export type SituacaoPedido = (typeof SITUACOES_PEDIDO)[number];

/** Pedido de alteração (GET /central/parametro-alteracoes). */
export interface AlteracaoParametroResumo {
  id: string;
  chave: string;
  valorNovo: string;
  /** Valor vigente quando o pedido foi feito (informativo). */
  valorNaCriacao: string | null;
  situacao: SituacaoPedido;
  solicitadoPor: string;
  solicitadoEm: string;
  decididoPor: string | null;
  decididoEm: string | null;
  inicioEfetivo: string | null;
}

/** GET /central/parametro-alteracoes/:id (com os motivos: texto livre). */
export interface AlteracaoParametroDetalhe extends AlteracaoParametroResumo {
  motivo: string;
  referenciaAlinhamento: string | null;
  motivoDecisao: string | null;
}

/** Filtro de GET /central/parametro-alteracoes. */
export interface FiltroAlteracoesParametro extends Paginacao {
  situacao?: SituacaoPedido;
  chave?: string;
  /** solicitado_em >= de (ISO 8601 com fuso). */
  de?: string;
  /** solicitado_em < ate (ISO 8601 com fuso). */
  ate?: string;
}

/** Corpo da alteração direta e do pedido: o valor em texto decimal. */
export interface NovoValorParametro {
  valor: string;
  motivo: string;
  referenciaAlinhamento?: string;
}

/** 200 de PUT /central/parametros/:chave: o valor gravado e o anterior. */
export interface TrocaDeValorParametro {
  chave: string;
  valor: string;
  valorAnterior: string | null;
  inicioVigencia: string;
  valorId: string;
}

/** 201 de POST /central/parametro-alteracoes. */
export interface PedidoParametroCriado {
  id: string;
  chave: string;
  valorNovo: string;
  valorNaCriacao: string | null;
  situacao: 'solicitado';
}

/** 200 de POST /central/parametro-alteracoes/:id/aprovacao: o valor gravado. */
export interface AprovacaoParametro extends TrocaDeValorParametro {
  /** O id do pedido aprovado. */
  id: string;
}

/** Encerramento de um pedido sem gravar valor (204). */
export type EncerramentoPedido = 'rejeicao' | 'cancelamento';

// ---------------------------------------------------------------------------------------------
// Reajustes de taxa (etapa 9-1: só o que a lista usa). Os números são INTEIROS: pontos-base
// (1000 = 10%); o "%" só aparece na formatação.
// ---------------------------------------------------------------------------------------------

export const SITUACOES_REAJUSTE = ['solicitado', 'aprovado', 'rejeitado', 'cancelado'] as const;
export type SituacaoReajuste = (typeof SITUACOES_REAJUSTE)[number];

/** Componentes de regra_taxa (CHECK da 0010), na ordem da API. */
export const COMPONENTES_TAXA = [
  'base',
  'por_km',
  'minimo',
  'cancelamento',
  'nao_comparecimento',
  'comissao_plataforma',
] as const;
export type ComponenteTaxa = (typeof COMPONENTES_TAXA)[number];

/** Escopo do lote. Lista null = todos (tipos, serviços, UFs estaduais); regiões viram UFs. */
export interface EscopoReajuste {
  tiposParceiro: string[] | null;
  servicos: string[] | null;
  ufs: string[] | null;
  regioes: string[] | null;
  /** A regra nacional só entra com true. */
  incluiNacional: boolean;
  componentes: ComponenteTaxa[];
  /** Valores em pontos-base (a comissão) só entram com true. */
  incluiPontosBase: boolean;
}

/** Lote de reajuste (GET /central/reajustes), sem os motivos. */
export interface ReajusteResumo {
  id: string;
  situacao: SituacaoReajuste;
  /** Pontos-base inteiros (1000 = 10%). Nulo só num lote antigo "por valor", anterior à 0019. */
  percentualBp: number | null;
  escopo: EscopoReajuste;
  solicitadoPor: string;
  solicitadoEm: string;
  decididoPor: string | null;
  decididoEm: string | null;
  /** Só no aprovado. */
  inicioEfetivo: string | null;
  /** Só no aprovado. */
  regrasAfetadas: number | null;
}

/** Filtro de GET /central/reajustes. */
export interface FiltroReajustes extends Paginacao {
  situacao?: SituacaoReajuste;
  /** solicitado_em >= de (ISO 8601 com fuso). */
  de?: string;
  /** solicitado_em < ate (ISO 8601 com fuso). */
  ate?: string;
}

/** Unidades de regra_taxa (CHECK da 0010). */
export const UNIDADES_TAXA = ['centavos', 'centavos_por_km', 'pontos_base'] as const;
export type UnidadeTaxa = (typeof UNIDADES_TAXA)[number];

/** Regra criada pela aprovação de um lote: o valor da regra substituída e o novo. */
export interface RegraReajustada {
  regraId: string;
  /** A regra substituída (encerrada no mesmo instante). */
  regraOrigemId: string;
  tipoParceiro: string;
  servico: string;
  /** Nula = regra nacional. */
  uf: string | null;
  componente: ComponenteTaxa;
  unidade: UnidadeTaxa;
  /** Inteiros na unidade da regra (centavos, centavos por km ou pontos-base). */
  valorBase: number;
  valorNovo: number;
  inicioVigencia: string;
}

/**
 * Problemas de uma regra na simulação (reajuste_calculo, 0015:270-278), na ordem do CASE do
 * banco, que é a ordem em que a aprovação recusa. Desde a 0019, termina_antes_do_inicio,
 * negativo e zeraria não acontecem (início = instante; percentual de -50% a +50% sobre valor
 * inteiro >= 0), mas a função ainda os declara: a guarda os aceita.
 */
export const PROBLEMAS_SIMULACAO = [
  'a_definir',
  'regra_futura',
  'termina_antes_do_inicio',
  'negativo',
  'zeraria',
  'acima_10000_pb',
  'sem_alteracao',
] as const;
export type ProblemaSimulacao = (typeof PROBLEMAS_SIMULACAO)[number];

/** Situação de regra_taxa (CHECK da 0010). */
export const SITUACOES_REGRA = ['a_definir', 'definido'] as const;
export type SituacaoRegra = (typeof SITUACOES_REGRA)[number];

/**
 * Uma regra na simulação (GET /central/reajustes/:id/simulacao e, na 9-3a, POST
 * /central/reajustes/simulacao). Valores INTEIROS na unidade da regra. Na regra "a definir" os
 * dois valem 0 (regra_taxa.valor é NOT NULL e o CHECK da 0010 o zera), o que NÃO é zero de
 * verdade: a tela mostra "A definir".
 */
export interface ItemSimulacao {
  regraId: string;
  tipoParceiro: string;
  servico: string;
  /** Nula = regra nacional. */
  uf: string | null;
  componente: ComponenteTaxa;
  unidade: UnidadeTaxa;
  situacao: SituacaoRegra;
  inicioVigencia: string;
  fimVigencia: string | null;
  /** >= 0 (CHECK da 0010). */
  valorAtual: number;
  /** Qualquer inteiro seguro: na simulação pode ser negativo ou passar de 10000 pb. */
  valorNovo: number;
  /** Nulo: a regra mudaria de valor sem problema. */
  problema: ProblemaSimulacao | null;
}

/** Resposta da simulação. */
export interface SimulacaoReajuste {
  /** limite_variacao_reajuste VIGENTE em pontos-base (só informativo); nulo se sem valor. */
  limiteVariacaoBp: number | null;
  /** Na ordem da API (sem ORDER BY garantido na consulta externa); pode ser vazia. */
  itens: ItemSimulacao[];
}

/** Região do IBGE com as UFs (GET /central/regioes, 0024): atalho de escopo do reajuste. */
export interface Regiao {
  codigo: string;
  nome: string;
  /** Em ordem alfabética, como a função do banco devolve. */
  ufs: string[];
}

/**
 * Corpo do POST /central/reajustes/simulacao (etapa 9-3a; a 9-3b soma o motivo). Chave AUSENTE
 * = "todos" (a API não aceita null nem lista vazia). Pontos-base INTEIROS.
 */
export interface CorpoSimulacaoReajuste {
  percentualBp: number;
  tiposParceiro?: string[];
  servicos?: string[];
  ufs?: string[];
  regioes?: string[];
  incluiNacional: boolean;
  componentes: ComponenteTaxa[];
  incluiPontosBase: boolean;
}

/**
 * Corpo do ★ POST /central/reajustes (etapa 9-3b): o escopo da simulação e os textos livres. Os
 * textos vão aparados; motivoExcecao só acima do limite e indiceReferencia só se preenchido (chave
 * ausente, nunca vazia). Nunca em URL, storage, título, aviso dinâmico ou console.
 */
export interface CorpoPedidoReajuste extends CorpoSimulacaoReajuste {
  motivo: string;
  motivoExcecao?: string;
  indiceReferencia?: string;
}

/** 201 do POST /central/reajustes: o lote criado e o limite COPIADO no pedido (0019:126). */
export interface ReajusteCriado {
  id: string;
  percentualBp: number;
  /** Pontos-base; é este limite que vale na aprovação. */
  limiteBpNaCriacao: number;
  acimaDoLimite: boolean;
}

/**
 * 200 do ★ POST /central/reajustes/:id/aprovacao (etapa 9-4a): o lote aprovado, quantas regras do
 * escopo ganharam nova versão (TODAS, inclusive as de valor igual: 0019:296-310), o instante em
 * que começaram a valer e as regras gravadas (as mesmas do GET …/:id).
 */
export interface AprovacaoReajuste {
  id: string;
  regrasAfetadas: number;
  inicioEfetivo: string;
  regras: RegraReajustada[];
}

/** Encerramento de um lote sem gravar regra (204): rejeitar ou cancelar. */
export type EncerramentoReajuste = EncerramentoPedido;

/** GET /central/reajustes/:id (com os motivos: texto livre). */
export interface ReajusteDetalhe extends ReajusteResumo {
  /** Texto livre: nunca em URL, storage, título ou aviso dinâmico. */
  motivo: string;
  motivoExcecao: string | null;
  indiceReferencia: string | null;
  /** Limite de variação copiado no pedido, em pontos-base; nulo só em lote anterior à 0019. */
  limiteBpNaCriacao: number | null;
  motivoDecisao: string | null;
  /** Só no aprovado; vazia nas outras situações. */
  regras: RegraReajustada[];
}
