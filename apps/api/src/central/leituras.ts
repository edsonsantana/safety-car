import { executar, type Executor } from './banco.ts';

/**
 * Leituras da Central (etapa 4), sempre pelo pool do safetycar_central e só nas visões e no
 * catálogo que a 0014 a 0020 concedem a esse papel. Quem pode ler é decidido ANTES, pela API,
 * com operador_tem_permissao (opção A do plano; a opção B, funções de leitura com p_ator, é
 * pendência da 0022). SQL parametrizado e ordenação fixa e estável (com o id como desempate).
 *
 * Nada aqui devolve e-mail, nome, senha, hash ou token: o safetycar_central não lê `usuario`.
 * Os motivos de concessão e revogação de permissão também ficam de fora (texto livre).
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

export interface OperadorResumo {
  id: string;
  ativo: boolean;
  criadoEm: string;
  ultimoAcessoEm: string | null;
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
  /** Catálogo de permissões (permissao_central), em ordem de código. */
  catalogoPermissoes(): Promise<PermissaoCatalogo[]>;
  /** Operadores (vw_operador_central), em ordem de criação e id. */
  listarOperadores(paginacao: Paginacao): Promise<Pagina<OperadorResumo>>;
  /** Operador e o histórico de concessões; undefined se o id não é operador. */
  operador(id: string): Promise<OperadorDetalhe | undefined>;
  /** Lotes de reajuste (vw_reajuste_taxa), do mais recente para o mais antigo. */
  listarReajustes(filtro: FiltroReajustes): Promise<Pagina<ReajusteResumo>>;
  /** Lote com motivos e as regras reajustadas; undefined se não existe. */
  reajuste(id: string): Promise<ReajusteDetalhe | undefined>;
}

const iso = (data: Date): string => data.toISOString();
const isoOuNulo = (data: Date | null): string | null => (data === null ? null : iso(data));

/** bigint do pg (texto) → number, recusando o que não cabe com exatidão num number. */
export function inteiroSeguro(valor: string | number): number {
  const numero = typeof valor === 'number' ? valor : Number(valor);
  if (!Number.isSafeInteger(numero)) throw new Error('valor inteiro fora da faixa segura');
  return numero;
}

const offset = ({ pagina, limite }: Paginacao) => (pagina - 1) * limite;

/**
 * Página e total vêm numa só instrução (um só snapshot): a contagem é feita à parte e a página
 * entra por LEFT JOIN. Além do fim, volta uma linha só com o total (e o id nulo), e não total 0,
 * como aconteceria com count(*) OVER () numa página vazia.
 */
const totalDe = (linhas: { total: number }[]): number => linhas[0]?.total ?? 0;

interface LinhaOperador {
  total: number;
  usuario_id: string | null;
  ativo: boolean;
  criado_em: Date;
  ultimo_acesso_em: Date | null;
}

const operadorDe = (l: LinhaOperador & { usuario_id: string }): OperadorResumo => ({
  id: l.usuario_id,
  ativo: l.ativo,
  criadoEm: iso(l.criado_em),
  ultimoAcessoEm: isoOuNulo(l.ultimo_acesso_em),
});

interface LinhaReajuste {
  total: number;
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

const reajusteDe = (l: Omit<LinhaReajuste, 'total' | 'id'> & { id: string }): ReajusteResumo => ({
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
    async catalogoPermissoes() {
      return executar<PermissaoCatalogo>(
        executor,
        'permissao_central',
        `SELECT codigo, nome, descricao, sensivel, ativo
           FROM permissao_central
          ORDER BY codigo`,
        [],
      );
    },

    async listarOperadores(paginacao) {
      const linhas = await executar<LinhaOperador>(
        executor,
        'vw_operador_central',
        `WITH total AS (SELECT count(*)::int AS total FROM vw_operador_central),
              pagina AS (
                SELECT usuario_id, ativo, criado_em, ultimo_acesso_em
                  FROM vw_operador_central
                 ORDER BY criado_em, usuario_id
                 LIMIT $1 OFFSET $2)
         SELECT t.total, p.usuario_id, p.ativo, p.criado_em, p.ultimo_acesso_em
           FROM total t LEFT JOIN pagina p ON true
          ORDER BY p.criado_em, p.usuario_id`,
        [paginacao.limite, offset(paginacao)],
      );
      return {
        ...paginacao,
        total: totalDe(linhas),
        itens: linhas
          .filter((l): l is LinhaOperador & { usuario_id: string } => l.usuario_id !== null)
          .map(operadorDe),
      };
    },

    async operador(id) {
      const [linha] = await executar<Omit<LinhaOperador, 'total'> & { usuario_id: string }>(
        executor,
        'vw_operador_central',
        `SELECT usuario_id, ativo, criado_em, ultimo_acesso_em
           FROM vw_operador_central
          WHERE usuario_id = $1::uuid`,
        [id],
      );
      // usuario_id é a chave primária: a linha que vem tem sempre o id.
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
        'vw_operador_permissao',
        `SELECT permissao_codigo AS codigo, sensivel, vigente, efetiva,
                concedida_em, concedida_por, revogada_em, revogada_por
           FROM vw_operador_permissao
          WHERE operador_id = $1::uuid
          ORDER BY concedida_em, concessao_id`,
        [id],
      );
      return {
        ...operadorDe({ ...linha, total: 0 }),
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

    async listarReajustes(filtro) {
      const condicao = `($3::text IS NULL OR situacao = $3::text)
                    AND ($4::timestamptz IS NULL OR solicitado_em >= $4::timestamptz)
                    AND ($5::timestamptz IS NULL OR solicitado_em <  $5::timestamptz)`;
      const linhas = await executar<LinhaReajuste>(
        executor,
        'vw_reajuste_taxa',
        `WITH total AS (SELECT count(*)::int AS total FROM vw_reajuste_taxa WHERE ${condicao}),
              pagina AS (
                SELECT ${COLUNAS_REAJUSTE}
                  FROM vw_reajuste_taxa
                 WHERE ${condicao}
                 ORDER BY solicitado_em DESC, id DESC
                 LIMIT $1 OFFSET $2)
         SELECT t.total, p.*
           FROM total t LEFT JOIN pagina p ON true
          ORDER BY p.solicitado_em DESC, p.id DESC`,
        [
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
        itens: linhas
          .filter((l): l is LinhaReajuste & { id: string } => l.id !== null)
          .map(reajusteDe),
      };
    },

    async reajuste(id) {
      const [linha] = await executar<
        Omit<LinhaReajuste, 'total' | 'id'> & {
          id: string;
          motivo: string;
          motivo_excecao: string | null;
          indice_referencia: string | null;
          limite_bp_na_criacao: number | null;
          motivo_decisao: string | null;
        }
      >(
        executor,
        'vw_reajuste_taxa',
        `SELECT ${COLUNAS_REAJUSTE}, motivo, motivo_excecao, indice_referencia,
                limite_bp_na_criacao, motivo_decisao
           FROM vw_reajuste_taxa
          WHERE id = $1::uuid`,
        [id],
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
        'vw_reajuste_taxa_regra',
        `SELECT regra_id, regra_origem_id, tipo_parceiro_codigo, servico_codigo, uf, componente,
                unidade, valor_base, valor_novo, inicio_vigencia
           FROM vw_reajuste_taxa_regra
          WHERE reajuste_id = $1::uuid
          ORDER BY tipo_parceiro_codigo, servico_codigo, uf NULLS FIRST, componente, regra_id`,
        [id],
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
