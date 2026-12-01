import { executar, type Executor } from './banco.ts';

/**
 * Leituras da Central, pelas funções ler_* da 0022 (pendência 22, opção B): cada uma recebe o
 * ator, confere a permissão efetiva NO BANCO e só então devolve o dado (SC016 → 403 uniforme).
 * As rotas continuam pré-conferindo a permissão com operador_tem_permissao antes de validar a
 * entrada (403 antes de 400): a função do banco é a regra; a pré-conferência só escolhe a
 * mensagem. SQL parametrizado; a ordenação, estável, fica nas funções.
 *
 * E-mail e status do usuário só nas leituras de operadores e de usuários sem operador, que
 * exigem conceder_permissao (pendência 23). Nunca vão para o log. Os motivos de concessão e
 * revogação de permissão ficam de fora (texto livre).
 */

export interface PermissaoCatalogo {
  codigo: string;
  nome: string;
  descricao: string | null;
  sensivel: boolean;
  ativo: boolean;
}

export interface Paginacao {
  pagina: number;
  limite: number;
}

export interface Pagina<T> extends Paginacao {
  itens: T[];
  /** Total de itens que atendem ao filtro (não só os desta página). */
  total: number;
}

/** Status do usuário (usuario.status), visto só com conceder_permissao. */
export type StatusUsuario = 'pendente' | 'ativo' | 'suspenso' | 'bloqueado' | 'excluido';

export interface OperadorResumo {
  id: string;
  /** Situação do OPERADOR (operador_central.ativo). */
  ativo: boolean;
  criadoEm: string;
  ultimoAcessoEm: string | null;
  /** E-mail do usuário: dado pessoal, só com conceder_permissao, nunca no log. */
  email: string;
  /** Status do USUÁRIO (ativo, suspenso, bloqueado...). */
  status: StatusUsuario;
}

export interface ConcessaoOperador {
  codigo: string;
  sensivel: boolean;
  /** Concessão sem revogação. */
  vigente: boolean;
  /** Vigente e com operador, usuário e permissão ativos (operador_tem_permissao). */
  efetiva: boolean;
  concedidaEm: string;
  concedidaPor: string | null;
  revogadaEm: string | null;
  revogadaPor: string | null;
}

export interface OperadorDetalhe extends OperadorResumo {
  permissoes: ConcessaoOperador[];
}

/** Usuário da Central (não excluído) que ainda não é operador (pendência 23). */
export interface UsuarioSemOperador {
  id: string;
  email: string;
  status: StatusUsuario;
  criadoEm: string;
}

export const SITUACOES_REAJUSTE = ['solicitado', 'aprovado', 'rejeitado', 'cancelado'] as const;
export type SituacaoReajuste = (typeof SITUACOES_REAJUSTE)[number];

export interface FiltroReajustes extends Paginacao {
  situacao?: SituacaoReajuste | undefined;
  /** solicitado_em >= de (ISO 8601 com fuso). */
  de?: string | undefined;
  /** solicitado_em < ate (ISO 8601 com fuso). */
  ate?: string | undefined;
}

export interface EscopoReajuste {
  tiposParceiro: string[] | null;
  servicos: string[] | null;
  ufs: string[] | null;
  regioes: string[] | null;
  incluiNacional: boolean;
  componentes: string[];
  incluiPontosBase: boolean;
}

export interface ReajusteResumo {
  id: string;
  situacao: SituacaoReajuste;
  /**
   * Percentual em pontos-base (1000 = 10%). Nulo só num lote antigo "por valor", anterior à
   * 0019 (o CHECK da 0019 é NOT VALID e não alcança linhas que já existiam).
   */
  percentualBp: number | null;
  escopo: EscopoReajuste;
  solicitadoPor: string;
  solicitadoEm: string;
  decididoPor: string | null;
  decididoEm: string | null;
  inicioEfetivo: string | null;
  regrasAfetadas: number | null;
}

export interface RegraReajustada {
  regraId: string;
  regraOrigemId: string;
  tipoParceiro: string;
  servico: string;
  /** Nula = regra nacional. */
  uf: string | null;
  componente: string;
  unidade: string;
  valorBase: number;
  valorNovo: number;
  inicioVigencia: string;
}

export interface ReajusteDetalhe extends ReajusteResumo {
  motivo: string;
  motivoExcecao: string | null;
  indiceReferencia: string | null;
  limiteBpNaCriacao: number | null;
  motivoDecisao: string | null;
  regras: RegraReajustada[];
}

export interface LeiturasCentral {
  /** Catálogo de permissões (ler_catalogo_permissoes), em ordem de código. */
  catalogoPermissoes(ator: string): Promise<PermissaoCatalogo[]>;
  /** Operadores (ler_operadores), em ordem de criação e id, com e-mail e status. */
  listarOperadores(ator: string, paginacao: Paginacao): Promise<Pagina<OperadorResumo>>;
  /** Operador e o histórico de concessões; undefined se o id não é operador. */
  operador(ator: string, id: string): Promise<OperadorDetalhe | undefined>;
  /** Usuários da Central que ainda não são operadores (ler_usuarios_centrais_sem_operador). */
  listarUsuariosSemOperador(
    ator: string,
    paginacao: Paginacao,
  ): Promise<Pagina<UsuarioSemOperador>>;
  /** Lotes de reajuste (ler_reajustes), do mais recente para o mais antigo. */
  listarReajustes(ator: string, filtro: FiltroReajustes): Promise<Pagina<ReajusteResumo>>;
  /** Lote com motivos e as regras reajustadas; undefined se não existe. */
  reajuste(ator: string, id: string): Promise<ReajusteDetalhe | undefined>;
}

const iso = (data: Date): string => data.toISOString();
const isoOuNulo = (data: Date | null): string | null => (data === null ? null : iso(data));

/** bigint do pg (texto) → number, recusando o que não cabe com exatidão num number. */
export function inteiroSeguro(valor: string | number): number {
  const numero = typeof valor === 'number' ? valor : Number(valor);
  if (!Number.isSafeInteger(numero)) throw new Error('valor inteiro fora da faixa segura');
  return numero;
}

/** Deslocamento da página (a função do banco confere de 0 a 999900). */
export const offset = ({ pagina, limite }: Paginacao) => (pagina - 1) * limite;

/**
 * As funções de lista devolvem a coluna total, contada à parte, e a página por LEFT JOIN: além
 * do fim, volta uma linha só com o total (e o id nulo), e não total 0.
 */
export const totalDe = (linhas: { total: number }[]): number => linhas[0]?.total ?? 0;

interface LinhaOperador {
  usuario_id: string | null;
  ativo: boolean;
  criado_em: Date;
  ultimo_acesso_em: Date | null;
  email: string;
  status: StatusUsuario;
}

const operadorDe = (l: LinhaOperador & { usuario_id: string }): OperadorResumo => ({
  id: l.usuario_id,
  ativo: l.ativo,
  criadoEm: iso(l.criado_em),
  ultimoAcessoEm: isoOuNulo(l.ultimo_acesso_em),
  email: l.email,
  status: l.status,
});

const COLUNAS_OPERADOR = 'usuario_id, ativo, criado_em, ultimo_acesso_em, email, status';

interface LinhaReajuste {
  id: string | null;
  situacao: SituacaoReajuste;
  percentual_bp: number | null;
  tipos_parceiro: string[] | null;
  servicos: string[] | null;
  ufs: string[] | null;
  regioes: string[] | null;
  inclui_nacional: boolean;
  componentes: string[];
  inclui_pontos_base: boolean;
  solicitado_por: string;
  solicitado_em: Date;
  decidido_por: string | null;
  decidido_em: Date | null;
  inicio_efetivo: Date | null;
  regras_afetadas: number | null;
}

const COLUNAS_REAJUSTE = `id, situacao, percentual_bp, tipos_parceiro, servicos, ufs, regioes,
       inclui_nacional, componentes, inclui_pontos_base, solicitado_por, solicitado_em,
       decidido_por, decidido_em, inicio_efetivo, regras_afetadas`;

const reajusteDe = (l: LinhaReajuste & { id: string }): ReajusteResumo => ({
  id: l.id,
  situacao: l.situacao,
  percentualBp: l.percentual_bp,
  escopo: {
    tiposParceiro: l.tipos_parceiro,
    servicos: l.servicos,
    ufs: l.ufs,
    regioes: l.regioes,
    incluiNacional: l.inclui_nacional,
    componentes: l.componentes,
    incluiPontosBase: l.inclui_pontos_base,
  },
  solicitadoPor: l.solicitado_por,
  solicitadoEm: iso(l.solicitado_em),
  decididoPor: l.decidido_por,
  decididoEm: isoOuNulo(l.decidido_em),
  inicioEfetivo: isoOuNulo(l.inicio_efetivo),
  regrasAfetadas: l.regras_afetadas,
});

export function criarLeiturasCentral(executor: Executor): LeiturasCentral {
  return {
    async catalogoPermissoes(ator) {
      return executar<PermissaoCatalogo>(
        executor,
        'ler_catalogo_permissoes',
        'SELECT codigo, nome, descricao, sensivel, ativo FROM ler_catalogo_permissoes($1::uuid)',
        [ator],
      );
    },

    async listarOperadores(ator, paginacao) {
      const linhas = await executar<LinhaOperador & { total: number }>(
        executor,
        'ler_operadores',
        `SELECT total, ${COLUNAS_OPERADOR}
           FROM ler_operadores($1::uuid, $2::integer, $3::integer)`,
        [ator, paginacao.limite, offset(paginacao)],
      );
      return {
        ...paginacao,
        total: totalDe(linhas),
        itens: linhas
          .filter((l): l is typeof l & { usuario_id: string } => l.usuario_id !== null)
          .map(operadorDe),
      };
    },

    async operador(ator, id) {
      const [linha] = await executar<LinhaOperador & { usuario_id: string }>(
        executor,
        'ler_operador',
        `SELECT ${COLUNAS_OPERADOR} FROM ler_operador($1::uuid, $2::uuid)`,
        [ator, id],
      );
      if (linha === undefined) return undefined;
      const concessoes = await executar<{
        codigo: string;
        sensivel: boolean;
        vigente: boolean;
        efetiva: boolean;
        concedida_em: Date;
        concedida_por: string | null;
        revogada_em: Date | null;
        revogada_por: string | null;
      }>(
        executor,
        'ler_operador_permissoes',
        `SELECT codigo, sensivel, vigente, efetiva, concedida_em, concedida_por, revogada_em,
                revogada_por
           FROM ler_operador_permissoes($1::uuid, $2::uuid)`,
        [ator, id],
      );
      return {
        ...operadorDe(linha),
        permissoes: concessoes.map((c) => ({
          codigo: c.codigo,
          sensivel: c.sensivel,
          vigente: c.vigente,
          efetiva: c.efetiva,
          concedidaEm: iso(c.concedida_em),
          concedidaPor: c.concedida_por,
          revogadaEm: isoOuNulo(c.revogada_em),
          revogadaPor: c.revogada_por,
        })),
      };
    },

    async listarUsuariosSemOperador(ator, paginacao) {
      const linhas = await executar<{
        total: number;
        usuario_id: string | null;
        email: string;
        status: StatusUsuario;
        criado_em: Date;
      }>(
        executor,
        'ler_usuarios_centrais_sem_operador',
        `SELECT total, usuario_id, email, status, criado_em
           FROM ler_usuarios_centrais_sem_operador($1::uuid, $2::integer, $3::integer)`,
        [ator, paginacao.limite, offset(paginacao)],
      );
      return {
        ...paginacao,
        total: totalDe(linhas),
        itens: linhas
          .filter((l): l is typeof l & { usuario_id: string } => l.usuario_id !== null)
          .map((l) => ({
            id: l.usuario_id,
            email: l.email,
            status: l.status,
            criadoEm: iso(l.criado_em),
          })),
      };
    },

    async listarReajustes(ator, filtro) {
      const linhas = await executar<LinhaReajuste & { total: number }>(
        executor,
        'ler_reajustes',
        `SELECT total, ${COLUNAS_REAJUSTE}
           FROM ler_reajustes($1::uuid, $2::integer, $3::integer, $4::text, $5::timestamptz,
                              $6::timestamptz)`,
        [
          ator,
          filtro.limite,
          offset(filtro),
          filtro.situacao ?? null,
          filtro.de ?? null,
          filtro.ate ?? null,
        ],
      );
      return {
        pagina: filtro.pagina,
        limite: filtro.limite,
        total: totalDe(linhas),
        itens: linhas.filter((l): l is typeof l & { id: string } => l.id !== null).map(reajusteDe),
      };
    },

    async reajuste(ator, id) {
      const [linha] = await executar<
        LinhaReajuste & {
          id: string;
          motivo: string;
          motivo_excecao: string | null;
          indice_referencia: string | null;
          limite_bp_na_criacao: number | null;
          motivo_decisao: string | null;
        }
      >(
        executor,
        'ler_reajuste',
        `SELECT ${COLUNAS_REAJUSTE}, motivo, motivo_excecao, indice_referencia,
                limite_bp_na_criacao, motivo_decisao
           FROM ler_reajuste($1::uuid, $2::uuid)`,
        [ator, id],
      );
      if (linha === undefined) return undefined;
      const regras = await executar<{
        regra_id: string;
        regra_origem_id: string;
        tipo_parceiro_codigo: string;
        servico_codigo: string;
        uf: string | null;
        componente: string;
        unidade: string;
        valor_base: string;
        valor_novo: string;
        inicio_vigencia: Date;
      }>(
        executor,
        'ler_reajuste_regras',
        `SELECT regra_id, regra_origem_id, tipo_parceiro_codigo, servico_codigo, uf, componente,
                unidade, valor_base, valor_novo, inicio_vigencia
           FROM ler_reajuste_regras($1::uuid, $2::uuid)`,
        [ator, id],
      );
      return {
        ...reajusteDe(linha),
        motivo: linha.motivo,
        motivoExcecao: linha.motivo_excecao,
        indiceReferencia: linha.indice_referencia,
        limiteBpNaCriacao: linha.limite_bp_na_criacao,
        motivoDecisao: linha.motivo_decisao,
        regras: regras.map((r) => ({
          regraId: r.regra_id,
          regraOrigemId: r.regra_origem_id,
          tipoParceiro: r.tipo_parceiro_codigo,
          servico: r.servico_codigo,
          uf: r.uf,
          componente: r.componente,
          unidade: r.unidade,
          valorBase: inteiroSeguro(r.valor_base),
          valorNovo: inteiroSeguro(r.valor_novo),
          inicioVigencia: iso(r.inicio_vigencia),
        })),
      };
    },
  };
}
