import { emTransacao, executar, type Executor, type PoolCentral } from './banco.ts';
import type { Recusa, Resultado } from './escritas.ts';
import type { Pagina, Paginacao, SituacaoReajuste } from './leituras.ts';
import type { DecisaoEntrada } from './reajuste.ts';

/**
 * Parâmetros de negócio pela Central (etapa 6c), pelas funções da 0018. Todas exigem
 * administrar_parametros (linhas 304, 330, 363 e 399 da 0018); o cancelamento aceita, no banco,
 * também o próprio solicitante (430 a 433), mas a API exige a permissão (pendência 29).
 *
 * O CAMINHO é do catálogo (parametro.sensivel), não da API:
 * - parâmetro comum: alterado direto (alterar_parametro); por pedido, SC027 (335);
 * - parâmetro sensível: pedido e aprovação de OUTRO operador; direto, SC027 (309).
 * Quem pede nunca aprova nem rejeita (SC017; 372 e 407).
 *
 * O valor é numeric no banco e TEXTO decimal na API, nos dois sentidos: entra como `$n::numeric`
 * e sai como `valor::text`. Nunca passa por float. Tipo, mínimo, máximo e casas decimais são do
 * catálogo; quem decide é o banco (SC026). O percentual do parâmetro é em % (20 = 20%), e não
 * em pontos-base como o percentualBp do reajuste.
 *
 * As comparações com o valor vigente ("nada a alterar") são feitas no SQL, com ::numeric, nunca
 * em JS. O motivo e a referência de alinhamento são texto livre: vão para o histórico e para a
 * auditoria pelas próprias funções, nunca para o log.
 */

export const PERMISSAO_PARAMETROS = 'administrar_parametros';

export type TipoParametro = 'percentual' | 'dias';

export interface ParametroVigente {
  chave: string;
  descricao: string;
  /** percentual (em %, até 2 casas) ou dias (inteiro). */
  tipo: TipoParametro;
  /** Texto decimal, como no banco. */
  minimo: string;
  maximo: string;
  sensivel: boolean;
  /** direto (comum, alterar_parametro) ou pedido (sensível, pedido e aprovação). */
  caminho: 'direto' | 'pedido';
  /** Texto decimal; nulo se o parâmetro não tem valor vigente. */
  valor: string | null;
  vigenteDesde: string | null;
  /** Há pedido de alteração sem decisão? (o id só nas rotas de administrar_parametros) */
  pedidoEmAberto: boolean;
}

export type OrigemValor = 'migracao' | 'central_direta' | 'central_aprovada';

export interface VersaoParametro {
  id: string;
  valor: string;
  origem: OrigemValor;
  referenciaAlinhamento: string | null;
  motivo: string;
  alteradoPor: string | null;
  aprovadoPor: string | null;
  alteracaoId: string | null;
  inicioVigencia: string;
  fimVigencia: string | null;
}

export interface AlteracaoResumo {
  id: string;
  chave: string;
  valorNovo: string;
  /** Valor vigente quando o pedido foi feito (informativo). */
  valorNaCriacao: string | null;
  situacao: SituacaoReajuste;
  solicitadoPor: string;
  solicitadoEm: string;
  decididoPor: string | null;
  decididoEm: string | null;
  inicioEfetivo: string | null;
}

export interface AlteracaoDetalhe extends AlteracaoResumo {
  motivo: string;
  referenciaAlinhamento: string | null;
  motivoDecisao: string | null;
}

export interface FiltroAlteracoes extends Paginacao {
  situacao?: SituacaoReajuste | undefined;
  chave?: string | undefined;
  de?: string | undefined;
  ate?: string | undefined;
}

export interface EntradaValor {
  ator: string;
  chave: string;
  /** Texto decimal já validado no formato (^-?\d{1,9}(\.\d{1,6})?$). */
  valor: string;
  motivo: string;
  referenciaAlinhamento: string | null;
}

/** Valor gravado: o novo e o anterior (encerrado no mesmo instante). */
export interface TrocaDeValor {
  chave: string;
  valor: string;
  valorAnterior: string | null;
  inicioVigencia: string;
  valorId: string;
}

export interface PedidoParametroCriado {
  id: string;
  chave: string;
  valorNovo: string;
  valorNaCriacao: string | null;
  situacao: SituacaoReajuste;
}

export interface AprovacaoParametro extends TrocaDeValor {
  id: string;
}

export interface ParametrosCentral {
  /** Catálogo ativo com o valor de agora (vw_parametro_vigente), em ordem de chave. */
  listarParametros(): Promise<ParametroVigente[]>;
  /** Histórico de valores (parametro_valor); undefined se a chave não existe ou está inativa. */
  historicoParametro(
    chave: string,
    paginacao: Paginacao,
  ): Promise<Pagina<VersaoParametro> | undefined>;
  /** Pedidos de alteração (vw_parametro_alteracao), do mais recente para o mais antigo. */
  listarAlteracoes(filtro: FiltroAlteracoes): Promise<Pagina<AlteracaoResumo>>;
  /** Pedido com motivos; undefined se não existe. */
  alteracao(id: string): Promise<AlteracaoDetalhe | undefined>;
  /** alterar_parametro (0018): parâmetro comum, direto. */
  alterarParametro(entrada: EntradaValor): Promise<Resultado<TrocaDeValor>>;
  /** solicitar_alteracao_parametro (0018): parâmetro sensível. */
  solicitarAlteracao(entrada: EntradaValor): Promise<Resultado<PedidoParametroCriado>>;
  /** aprovar_alteracao_parametro (0018), com o valor gravado lido na mesma transação. */
  aprovarAlteracao(entrada: DecisaoEntrada): Promise<Resultado<AprovacaoParametro>>;
  /** rejeitar_alteracao_parametro (0018). */
  rejeitarAlteracao(entrada: DecisaoEntrada): Promise<Resultado>;
  /** cancelar_alteracao_parametro (0018). */
  cancelarAlteracao(entrada: DecisaoEntrada): Promise<Resultado>;
}

const ok = <T>(valor: T): Resultado<T> => ({ ok: true, valor });
const recusa = (motivo: Recusa): { ok: false; recusa: Recusa } => ({ ok: false, recusa: motivo });
const confirmar = (resultado: Resultado<unknown>) => resultado.ok;
const iso = (data: Date) => data.toISOString();
const isoOuNulo = (data: Date | null) => (data === null ? null : iso(data));

/**
 * Pré-checagem do parâmetro (vw_parametro_vigente): existe e está ativo, é sensível, e o valor
 * pedido é igual ao vigente — comparado no SQL, com ::numeric ("20" = "20.00"). Só serve para
 * responder 404, 409 ou 422 com a mensagem certa; a função do banco decide de novo com o
 * parâmetro travado (FOR UPDATE).
 */
async function conferirParametro(
  conexao: Executor,
  chave: string,
  valor: string,
): Promise<{ sensivel: boolean; igual: boolean } | undefined> {
  const [linha] = await executar<{ sensivel: boolean; igual: boolean | null }>(
    conexao,
    'vw_parametro_vigente',
    `SELECT sensivel, (valor = $2::numeric) AS igual
       FROM vw_parametro_vigente
      WHERE chave = $1::text`,
    [chave, valor],
  );
  if (linha === undefined) return undefined;
  return { sensivel: linha.sensivel, igual: linha.igual === true };
}

/**
 * O valor gravado e o anterior, lidos da TABELA parametro_valor (pendência 22): dentro da mesma
 * transação, vw_parametro_vigente ainda mostra o valor antigo, porque filtra por now() (o início
 * da transação) e o valor novo começa em clock_timestamp(). O anterior é o que terminou no
 * instante em que o novo começou.
 */
async function trocaGravada(conexao: Executor, valorId: string): Promise<TrocaDeValor> {
  const [linha] = await executar<{
    chave: string;
    valor: string;
    inicio_vigencia: Date;
    valor_anterior: string | null;
  }>(
    conexao,
    'parametro_valor',
    `SELECT n.parametro_chave AS chave, n.valor::text AS valor, n.inicio_vigencia,
            (SELECT a.valor::text FROM parametro_valor a
              WHERE a.parametro_chave = n.parametro_chave AND a.fim_vigencia = n.inicio_vigencia
                AND a.id <> n.id) AS valor_anterior
       FROM parametro_valor n
      WHERE n.id = $1::uuid`,
    [valorId],
  );
  if (linha === undefined) throw new Error('valor de parâmetro recém-gravado não encontrado');
  return {
    chave: linha.chave,
    valor: linha.valor,
    valorAnterior: linha.valor_anterior,
    inicioVigencia: iso(linha.inicio_vigencia),
    valorId,
  };
}

/**
 * Pré-checagem do pedido (vw_parametro_alteracao): situação e, para a aprovação, se o valor
 * pedido já é o vigente (comparado no SQL, com numeric).
 */
async function conferirPedido(
  conexao: Executor,
  id: string,
): Promise<{ situacao: string; igual: boolean } | undefined> {
  const [linha] = await executar<{ situacao: string; igual: boolean | null }>(
    conexao,
    'vw_parametro_alteracao',
    `SELECT a.situacao, (a.valor_novo = v.valor) AS igual
       FROM vw_parametro_alteracao a
       LEFT JOIN vw_parametro_vigente v ON v.chave = a.parametro_chave
      WHERE a.id = $1::uuid`,
    [id],
  );
  if (linha === undefined) return undefined;
  return { situacao: linha.situacao, igual: linha.igual === true };
}

/** Rejeitar e cancelar: pré-checagem do pedido e a função, numa transação. */
function decidir(
  executor: PoolCentral,
  funcao: 'rejeitar_alteracao_parametro' | 'cancelar_alteracao_parametro',
  { ator, id, motivo }: DecisaoEntrada,
): Promise<Resultado> {
  return emTransacao(
    executor,
    async (conexao) => {
      const pedido = await conferirPedido(conexao, id);
      if (pedido === undefined) return recusa('alvo_inexistente');
      if (pedido.situacao !== 'solicitado') return recusa('ja_decidido');
      await executar(conexao, funcao, `SELECT ${funcao}($1::uuid, $2::uuid, $3::text)`, [
        ator,
        id,
        motivo,
      ]);
      return ok(undefined);
    },
    confirmar,
  );
}

interface LinhaAlteracao {
  total: number;
  id: string | null;
  parametro_chave: string;
  valor_novo: string;
  valor_na_criacao: string | null;
  situacao: SituacaoReajuste;
  solicitado_por: string;
  solicitado_em: Date;
  decidido_por: string | null;
  decidido_em: Date | null;
  inicio_efetivo: Date | null;
}

/** Colunas listadas (nunca SELECT *), com os numeric como texto. */
const colunasAlteracao = (p = '') =>
  [
    `${p}id`,
    `${p}parametro_chave`,
    `${p}valor_novo::text AS valor_novo`,
    `${p}valor_na_criacao::text AS valor_na_criacao`,
    `${p}situacao`,
    `${p}solicitado_por`,
    `${p}solicitado_em`,
    `${p}decidido_por`,
    `${p}decidido_em`,
    `${p}inicio_efetivo`,
  ].join(', ');

const alteracaoDe = (
  l: Omit<LinhaAlteracao, 'total' | 'id'> & { id: string },
): AlteracaoResumo => ({
  id: l.id,
  chave: l.parametro_chave,
  valorNovo: l.valor_novo,
  valorNaCriacao: l.valor_na_criacao,
  situacao: l.situacao,
  solicitadoPor: l.solicitado_por,
  solicitadoEm: iso(l.solicitado_em),
  decididoPor: l.decidido_por,
  decididoEm: isoOuNulo(l.decidido_em),
  inicioEfetivo: isoOuNulo(l.inicio_efetivo),
});

export function criarParametrosCentral(executor: PoolCentral): ParametrosCentral {
  return {
    async listarParametros() {
      const linhas = await executar<{
        chave: string;
        descricao: string;
        tipo: TipoParametro;
        minimo: string;
        maximo: string;
        sensivel: boolean;
        valor: string | null;
        vigente_desde: Date | null;
        pedido_em_aberto: boolean;
      }>(
        executor,
        'vw_parametro_vigente',
        `SELECT p.chave, p.descricao, p.tipo, p.minimo::text AS minimo, p.maximo::text AS maximo,
                p.sensivel, p.valor::text AS valor, p.vigente_desde,
                EXISTS (SELECT 1 FROM vw_parametro_alteracao a
                         WHERE a.parametro_chave = p.chave AND a.situacao = 'solicitado')
                  AS pedido_em_aberto
           FROM vw_parametro_vigente p
          ORDER BY p.chave`,
        [],
      );
      return linhas.map((l) => ({
        chave: l.chave,
        descricao: l.descricao,
        tipo: l.tipo,
        minimo: l.minimo,
        maximo: l.maximo,
        sensivel: l.sensivel,
        caminho: l.sensivel ? 'pedido' : 'direto',
        valor: l.valor,
        vigenteDesde: isoOuNulo(l.vigente_desde),
        pedidoEmAberto: l.pedido_em_aberto,
      }));
    },

    async historicoParametro(chave, paginacao) {
      const [existe] = await executar<{ chave: string }>(
        executor,
        'vw_parametro_vigente',
        'SELECT chave FROM vw_parametro_vigente WHERE chave = $1::text',
        [chave],
      );
      if (existe === undefined) return undefined;
      // Lê a TABELA parametro_valor direto (não há visão do histórico; pendência 22).
      const linhas = await executar<{
        total: number;
        id: string | null;
        valor: string;
        origem: OrigemValor;
        referencia_alinhamento: string | null;
        motivo: string;
        alterado_por: string | null;
        aprovado_por: string | null;
        alteracao_id: string | null;
        inicio_vigencia: Date;
        fim_vigencia: Date | null;
      }>(
        executor,
        'parametro_valor',
        `WITH total AS (SELECT count(*)::int AS total FROM parametro_valor WHERE parametro_chave = $3::text),
              pagina AS (
                SELECT id, valor::text AS valor, origem, referencia_alinhamento, motivo, alterado_por,
                       aprovado_por, alteracao_id, inicio_vigencia, fim_vigencia
                  FROM parametro_valor
                 WHERE parametro_chave = $3::text
                 ORDER BY inicio_vigencia DESC, id DESC
                 LIMIT $1 OFFSET $2)
         SELECT t.total, p.id, p.valor, p.origem, p.referencia_alinhamento, p.motivo, p.alterado_por,
                p.aprovado_por, p.alteracao_id, p.inicio_vigencia, p.fim_vigencia
           FROM total t LEFT JOIN pagina p ON true
          ORDER BY p.inicio_vigencia DESC, p.id DESC`,
        [paginacao.limite, (paginacao.pagina - 1) * paginacao.limite, chave],
      );
      return {
        ...paginacao,
        total: linhas[0]?.total ?? 0,
        itens: linhas
          .filter((l): l is typeof l & { id: string } => l.id !== null)
          .map((l) => ({
            id: l.id,
            valor: l.valor,
            origem: l.origem,
            referenciaAlinhamento: l.referencia_alinhamento,
            motivo: l.motivo,
            alteradoPor: l.alterado_por,
            aprovadoPor: l.aprovado_por,
            alteracaoId: l.alteracao_id,
            inicioVigencia: iso(l.inicio_vigencia),
            fimVigencia: isoOuNulo(l.fim_vigencia),
          })),
      };
    },

    async listarAlteracoes(filtro) {
      const condicao = `($3::text IS NULL OR situacao = $3::text)
                    AND ($4::text IS NULL OR parametro_chave = $4::text)
                    AND ($5::timestamptz IS NULL OR solicitado_em >= $5::timestamptz)
                    AND ($6::timestamptz IS NULL OR solicitado_em <  $6::timestamptz)`;
      const linhas = await executar<LinhaAlteracao>(
        executor,
        'vw_parametro_alteracao',
        `WITH total AS (SELECT count(*)::int AS total FROM vw_parametro_alteracao WHERE ${condicao}),
              pagina AS (
                SELECT ${colunasAlteracao()}
                  FROM vw_parametro_alteracao
                 WHERE ${condicao}
                 ORDER BY solicitado_em DESC, id DESC
                 LIMIT $1 OFFSET $2)
         SELECT t.total, p.id, p.parametro_chave, p.valor_novo, p.valor_na_criacao, p.situacao,
                p.solicitado_por, p.solicitado_em, p.decidido_por, p.decidido_em, p.inicio_efetivo
           FROM total t LEFT JOIN pagina p ON true
          ORDER BY p.solicitado_em DESC, p.id DESC`,
        [
          filtro.limite,
          (filtro.pagina - 1) * filtro.limite,
          filtro.situacao ?? null,
          filtro.chave ?? null,
          filtro.de ?? null,
          filtro.ate ?? null,
        ],
      );
      return {
        pagina: filtro.pagina,
        limite: filtro.limite,
        total: linhas[0]?.total ?? 0,
        itens: linhas
          .filter((l): l is LinhaAlteracao & { id: string } => l.id !== null)
          .map(alteracaoDe),
      };
    },

    async alteracao(id) {
      const [linha] = await executar<
        Omit<LinhaAlteracao, 'total' | 'id'> & {
          id: string;
          motivo: string;
          referencia_alinhamento: string | null;
          motivo_decisao: string | null;
        }
      >(
        executor,
        'vw_parametro_alteracao',
        `SELECT ${colunasAlteracao()}, motivo, referencia_alinhamento, motivo_decisao
           FROM vw_parametro_alteracao
          WHERE id = $1::uuid`,
        [id],
      );
      if (linha === undefined) return undefined;
      return {
        ...alteracaoDe(linha),
        motivo: linha.motivo,
        referenciaAlinhamento: linha.referencia_alinhamento,
        motivoDecisao: linha.motivo_decisao,
      };
    },

    alterarParametro({ ator, chave, valor, motivo, referenciaAlinhamento }) {
      return emTransacao(
        executor,
        async (conexao) => {
          const parametro = await conferirParametro(conexao, chave, valor);
          if (parametro === undefined) return recusa('alvo_inexistente');
          if (parametro.sensivel) return recusa('caminho_incorreto');
          if (parametro.igual) return recusa('nada_a_alterar');
          const [gravado] = await executar<{ id: string }>(
            conexao,
            'alterar_parametro',
            'SELECT alterar_parametro($1::uuid, $2::text, $3::numeric, $4::text, $5::text) AS id',
            [ator, chave, valor, motivo, referenciaAlinhamento],
          );
          if (gravado === undefined) throw new Error('alterar_parametro não devolveu id');
          return ok(await trocaGravada(conexao, gravado.id));
        },
        confirmar,
      );
    },

    solicitarAlteracao({ ator, chave, valor, motivo, referenciaAlinhamento }) {
      return emTransacao(
        executor,
        async (conexao) => {
          const parametro = await conferirParametro(conexao, chave, valor);
          if (parametro === undefined) return recusa('alvo_inexistente');
          if (!parametro.sensivel) return recusa('caminho_incorreto');
          if (parametro.igual) return recusa('nada_a_alterar');
          const [criado] = await executar<{ id: string }>(
            conexao,
            'solicitar_alteracao_parametro',
            `SELECT solicitar_alteracao_parametro($1::uuid, $2::text, $3::numeric, $4::text,
                                                  $5::text) AS id`,
            [ator, chave, valor, motivo, referenciaAlinhamento],
          );
          if (criado === undefined)
            throw new Error('solicitar_alteracao_parametro não devolveu id');
          // Pela visão: o pedido ainda não decidido.
          const [pedido] = await executar<{
            parametro_chave: string;
            valor_novo: string;
            valor_na_criacao: string | null;
            situacao: SituacaoReajuste;
          }>(
            conexao,
            'vw_parametro_alteracao',
            `SELECT parametro_chave, valor_novo::text AS valor_novo,
                    valor_na_criacao::text AS valor_na_criacao, situacao
               FROM vw_parametro_alteracao
              WHERE id = $1::uuid`,
            [criado.id],
          );
          if (pedido === undefined) throw new Error('pedido recém-criado não encontrado');
          return ok({
            id: criado.id,
            chave: pedido.parametro_chave,
            valorNovo: pedido.valor_novo,
            valorNaCriacao: pedido.valor_na_criacao,
            situacao: pedido.situacao,
          });
        },
        confirmar,
      );
    },

    aprovarAlteracao({ ator, id, motivo }) {
      return emTransacao(
        executor,
        async (conexao) => {
          const pedido = await conferirPedido(conexao, id);
          if (pedido === undefined) return recusa('alvo_inexistente');
          if (pedido.situacao !== 'solicitado') return recusa('ja_decidido');
          if (pedido.igual) return recusa('nada_a_alterar');
          const [gravado] = await executar<{ id: string }>(
            conexao,
            'aprovar_alteracao_parametro',
            'SELECT aprovar_alteracao_parametro($1::uuid, $2::uuid, $3::text) AS id',
            [ator, id, motivo],
          );
          if (gravado === undefined) throw new Error('aprovar_alteracao_parametro não devolveu id');
          return ok({ id, ...(await trocaGravada(conexao, gravado.id)) });
        },
        confirmar,
      );
    },

    rejeitarAlteracao(entrada) {
      return decidir(executor, 'rejeitar_alteracao_parametro', entrada);
    },

    cancelarAlteracao(entrada) {
      return decidir(executor, 'cancelar_alteracao_parametro', entrada);
    },
  };
}
