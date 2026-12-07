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
