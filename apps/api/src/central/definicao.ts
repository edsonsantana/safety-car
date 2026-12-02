import { emTransacao, executar, type Executor, type PoolCentral } from './banco.ts';
import type { Recusa, Resultado } from './escritas.ts';
import { inteiroSeguro, type Pagina, type Paginacao, type SituacaoReajuste } from './leituras.ts';
import type { DecisaoEntrada } from './reajuste.ts';

/**
 * Definição da primeira tarifa pela Central (etapa 6b), pelas funções da 0017: pedir, aprovar,
 * rejeitar, cancelar e simular um LOTE de itens, e as leituras dos lotes.
 *
 * Permissões, conferidas pelo banco (linhas da 0017):
 * - simular (por itens e por lote): solicitar_reajuste_taxa OU aprovar_reajuste_taxa (402-406,
 *   424, 436);
 * - pedir: solicitar_reajuste_taxa (450);
 * - aprovar e rejeitar: aprovar_reajuste_taxa (483, 550), e nunca quem pediu (SC017; 498, 558);
 * - cancelar: o próprio solicitante, se operador ativo, ou aprovar_reajuste_taxa (581-584). A
 *   API exige solicitar OU aprovar (pendência 29).
 *
 * A aprovação é IRREVERSÍVEL: encerra as regras "a definir" e cria as definidas; uma regra
 * definida só muda depois por reajuste.
 *
 * O valor de cada item é inteiro (centavos, centavos/km ou pontos-base): chega como número JSON
 * inteiro seguro e vai ao banco num jsonb montado só com inteiros, sem float. O motivo é texto
 * livre: vai para o lote e para a auditoria pelas próprias funções, nunca para o log.
 */

// ---------------------------------------------------------------------------------------------
// Tetos do lote
// ---------------------------------------------------------------------------------------------

/** Itens por lote, como enviados (antes de expandir as regiões). */
export const MAXIMO_ITENS_DEFINICAO = 100;
/** Regras que o lote pode atingir depois de expandir as regiões, no pior caso. */
export const MAXIMO_REGRAS_DEFINICAO = 500;
/**
 * Pior caso de UFs por região (o Nordeste tem 9, na carga IBGE da 0017). A API não copia a
 * tabela regiao_uf: conta 9 para qualquer região. O teste de integração confere que nenhuma
 * região do banco passa disso.
 */
export const UFS_POR_REGIAO_PIOR_CASO = 9;

// ---------------------------------------------------------------------------------------------
// Entrada
// ---------------------------------------------------------------------------------------------

export type UnidadeTaxa = 'centavos' | 'centavos_por_km' | 'pontos_base';

/** Item como a API recebe (camelCase), com exatamente um alvo: uf, regiao ou nacional. */
export interface ItemDefinicao {
  tipoParceiro: string;
  servico: string;
  componente: string;
  /** Opcional, exceto no cancelamento (centavos ou pontos_base). */
  unidade?: UnidadeTaxa | undefined;
  /** Inteiro de 0 a 10^12, na unidade. */
  valor: number;
  uf?: string | undefined;
  regiao?: string | undefined;
  nacional?: true | undefined;
}

/** Regras atingidas no pior caso: 1 por item com uf ou nacional, 9 por item com região. */
export function regrasNoPiorCaso(itens: readonly ItemDefinicao[]): number {
  return itens.reduce(
    (total, item) => total + (item.regiao === undefined ? 1 : UFS_POR_REGIAO_PIOR_CASO),
    0,
  );
}

/**
 * ÚNICO ponto de conversão camelCase → snake_case: o jsonb que as funções da 0017 esperam
 * (definicao_itens), com as chaves tipo_parceiro, servico, componente, unidade, valor e um de
 * uf, regiao ou nacional. Chave ausente fica ausente (o banco recusa chave desconhecida). O
 * valor sai de JSON.stringify de um inteiro seguro: só dígitos, sem ponto nem expoente.
 */
export function itensParaBanco(itens: readonly ItemDefinicao[]): string {
  return JSON.stringify(
    itens.map((item) => {
      if (!Number.isSafeInteger(item.valor)) throw new Error('valor do item não é inteiro seguro');
      return {
        tipo_parceiro: item.tipoParceiro,
        servico: item.servico,
        componente: item.componente,
        ...(item.unidade === undefined ? {} : { unidade: item.unidade }),
        valor: item.valor,
        ...(item.uf === undefined ? {} : { uf: item.uf }),
        ...(item.regiao === undefined ? {} : { regiao: item.regiao }),
        ...(item.nacional === undefined ? {} : { nacional: true }),
      };
    }),
  );
}

// ---------------------------------------------------------------------------------------------
// Saída
// ---------------------------------------------------------------------------------------------

export interface DefinicaoCriada {
  id: string;
  situacao: SituacaoReajuste;
  /** Itens gravados, já com as regiões expandidas (um por UF). */
  itens: number;
}

export interface RegraDefinida {
  regraId: string;
  /** A regra "a definir" encerrada; nula se a regra foi criada do zero. */
  regraOrigemId: string | null;
  tipoParceiro: string;
  servico: string;
  /** Nula = regra nacional. */
  uf: string | null;
  componente: string;
  unidade: string;
  valor: number;
  inicioVigencia: string;
}

export interface AprovacaoDefinicao {
  id: string;
  regrasAfetadas: number;
  inicioEfetivo: string;
  regras: RegraDefinida[];
}

export interface ItemSimulacaoDefinicao {
  tipoParceiro: string;
  servico: string;
  uf: string | null;
  /** Região de onde o item veio (atalho), se veio. */
  regiao: string | null;
  /** Texto do banco ("UF SP", "nacional: ..."); não é texto do operador. */
  abrangencia: string;
  componente: string;
  unidade: string;
  valorNovo: number;
  regraAtualId: string | null;
  situacaoAtual: string | null;
  unidadeAtual: string | null;
  valorAtual: number | null;
  fimAtual: string | null;
  /** criar (escopo sem regra vigente) ou definir (substitui a "a definir"). */
  acao: string;
  /** Nulo se o item pode ser aplicado; senão duplicado, ja_definida ou regra_futura. */
  problema: string | null;
}

export interface SimulacaoDefinicao {
  itens: ItemSimulacaoDefinicao[];
}

export interface DefinicaoResumo {
  id: string;
  situacao: SituacaoReajuste;
  itens: number;
  solicitadoPor: string;
  solicitadoEm: string;
  decididoPor: string | null;
  decididoEm: string | null;
  inicioEfetivo: string | null;
  regrasAfetadas: number | null;
}

export interface ItemGravado {
  id: string;
  tipoParceiro: string;
  servico: string;
  uf: string | null;
  regiao: string | null;
  componente: string;
  unidade: string;
  valor: number;
}

export interface DefinicaoDetalhe extends DefinicaoResumo {
  motivo: string;
  motivoDecisao: string | null;
  itensGravados: ItemGravado[];
  /** Regras criadas pela aprovação; vazia enquanto o lote não for aprovado. */
  regras: RegraDefinida[];
}

export interface FiltroDefinicoes extends Paginacao {
  situacao?: SituacaoReajuste | undefined;
  de?: string | undefined;
  ate?: string | undefined;
}

export interface PedidoDefinicao {
  ator: string;
  itens: ItemDefinicao[];
  motivo: string;
}

/** Região (carga IBGE da 0017), atalho de escopo do lote, com as UFs em ordem alfabética. */
export interface Regiao {
  codigo: string;
  nome: string;
  ufs: string[];
}

export interface DefinicoesCentral {
  /** Regiões com as UFs (ler_regioes, 0024), em ordem de código. */
  listarRegioes(ator: string): Promise<Regiao[]>;
  /** solicitar_definicao_taxa (0017). */
  solicitarDefinicao(pedido: PedidoDefinicao): Promise<DefinicaoCriada>;
  /** aprovar_definicao_taxa (0017), com as regras criadas lidas na mesma transação. */
  aprovarDefinicao(entrada: DecisaoEntrada): Promise<Resultado<AprovacaoDefinicao>>;
  /** rejeitar_definicao_taxa (0017). */
  rejeitarDefinicao(entrada: DecisaoEntrada): Promise<Resultado>;
  /** cancelar_definicao_taxa (0017). */
  cancelarDefinicao(entrada: DecisaoEntrada): Promise<Resultado>;
  /** simular_definicao_taxa por itens (0017): só leitura. */
  simularDefinicao(entrada: { ator: string; itens: ItemDefinicao[] }): Promise<SimulacaoDefinicao>;
  /** simular_definicao_taxa de um lote já pedido, com as regras de agora (0017): só leitura. */
  simularLoteDefinicao(ator: string, id: string): Promise<SimulacaoDefinicao>;
  /** Lotes (ler_definicoes, 0022), do mais recente para o mais antigo. */
  listarDefinicoes(ator: string, filtro: FiltroDefinicoes): Promise<Pagina<DefinicaoResumo>>;
  /** Lote com motivos, itens gravados e regras criadas; undefined se não existe. */
  definicao(ator: string, id: string): Promise<DefinicaoDetalhe | undefined>;
}

const ok = <T>(valor: T): Resultado<T> => ({ ok: true, valor });
const recusa = (motivo: Recusa): { ok: false; recusa: Recusa } => ({ ok: false, recusa: motivo });
const confirmar = (resultado: Resultado<unknown>) => resultado.ok;
const iso = (data: Date) => data.toISOString();
const isoOuNulo = (data: Date | null) => (data === null ? null : iso(data));

/**
 * Situação do lote (ler_definicao, 0022); undefined se não existe. Só confere para responder 404
 * ou 409; a função do banco decide de novo com o lote travado. O ator já tem solicitar ou
 * aprovar reajuste (as rotas o exigem), e a função confere de novo.
 */
async function situacaoLote(
  conexao: Executor,
  ator: string,
  id: string,
): Promise<string | undefined> {
  const [linha] = await executar<{ situacao: string }>(
    conexao,
    'ler_definicao',
    'SELECT situacao FROM ler_definicao($1::uuid, $2::uuid)',
    [ator, id],
  );
  return linha?.situacao;
}

interface LinhaRegra {
  id: string;
  regra_origem_id: string | null;
  tipo_parceiro_codigo: string;
  servico_codigo: string;
  uf: string | null;
  componente: string;
  unidade: string;
  valor: string;
  inicio_vigencia: Date;
}

/** Regras criadas pela aprovação do lote (ler_definicao_regras, 0022), na ordem da função. */
async function regrasDoLote(
  executor: Executor,
  ator: string,
  id: string,
): Promise<RegraDefinida[]> {
  const linhas = await executar<LinhaRegra>(
    executor,
    'ler_definicao_regras',
    `SELECT id, regra_origem_id, tipo_parceiro_codigo, servico_codigo, uf, componente, unidade,
            valor, inicio_vigencia
       FROM ler_definicao_regras($1::uuid, $2::uuid)`,
    [ator, id],
  );
  return linhas.map((r) => ({
    regraId: r.id,
    regraOrigemId: r.regra_origem_id,
    tipoParceiro: r.tipo_parceiro_codigo,
    servico: r.servico_codigo,
    uf: r.uf,
    componente: r.componente,
    unidade: r.unidade,
    valor: inteiroSeguro(r.valor),
    inicioVigencia: iso(r.inicio_vigencia),
  }));
}

interface LinhaSimulacao {
  tipo_parceiro_codigo: string;
  servico_codigo: string;
  uf: string | null;
  regiao_codigo: string | null;
  abrangencia: string;
  componente: string;
  unidade: string;
  valor_novo: string;
  regra_atual_id: string | null;
  situacao_atual: string | null;
  unidade_atual: string | null;
  valor_atual: string | null;
  fim_atual: Date | null;
  acao: string;
  problema: string | null;
}

const COLUNAS_SIMULACAO = `tipo_parceiro_codigo, servico_codigo, uf, regiao_codigo, abrangencia,
       componente, unidade, valor_novo, regra_atual_id, situacao_atual, unidade_atual,
       valor_atual, fim_atual, acao, problema`;

const itemSimulacaoDe = (l: LinhaSimulacao): ItemSimulacaoDefinicao => ({
  tipoParceiro: l.tipo_parceiro_codigo,
  servico: l.servico_codigo,
  uf: l.uf,
  regiao: l.regiao_codigo,
  abrangencia: l.abrangencia,
  componente: l.componente,
  unidade: l.unidade,
  valorNovo: inteiroSeguro(l.valor_novo),
  regraAtualId: l.regra_atual_id,
  situacaoAtual: l.situacao_atual,
  unidadeAtual: l.unidade_atual,
  valorAtual: l.valor_atual === null ? null : inteiroSeguro(l.valor_atual),
  fimAtual: isoOuNulo(l.fim_atual),
  acao: l.acao,
  problema: l.problema,
});

interface LinhaDefinicao {
  total: number;
  id: string | null;
  situacao: SituacaoReajuste;
  itens: string;
  solicitado_por: string;
  solicitado_em: Date;
  decidido_por: string | null;
  decidido_em: Date | null;
  inicio_efetivo: Date | null;
  regras_afetadas: number | null;
}

const NOMES_DEFINICAO = [
  'id',
  'situacao',
  'itens',
  'solicitado_por',
  'solicitado_em',
  'decidido_por',
  'decidido_em',
  'inicio_efetivo',
  'regras_afetadas',
] as const;
/** Colunas listadas (nunca SELECT *), com prefixo opcional de tabela. */
const colunasDefinicao = (prefixo = '') => NOMES_DEFINICAO.map((c) => prefixo + c).join(', ');
const COLUNAS_DEFINICAO = colunasDefinicao();

const definicaoDe = (
  l: Omit<LinhaDefinicao, 'total' | 'id'> & { id: string },
): DefinicaoResumo => ({
  id: l.id,
  situacao: l.situacao,
  itens: inteiroSeguro(l.itens),
  solicitadoPor: l.solicitado_por,
  solicitadoEm: iso(l.solicitado_em),
  decididoPor: l.decidido_por,
  decididoEm: isoOuNulo(l.decidido_em),
  inicioEfetivo: isoOuNulo(l.inicio_efetivo),
  regrasAfetadas: l.regras_afetadas,
});

/** Rejeitar e cancelar: pré-checagem do lote e a função, numa transação. */
function decidir(
  executor: PoolCentral,
  funcao: 'rejeitar_definicao_taxa' | 'cancelar_definicao_taxa',
  { ator, id, motivo }: DecisaoEntrada,
): Promise<Resultado> {
  return emTransacao(
    executor,
    async (conexao) => {
      const situacao = await situacaoLote(conexao, ator, id);
      if (situacao === undefined) return recusa('alvo_inexistente');
      if (situacao !== 'solicitado') return recusa('ja_decidido');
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

export function criarDefinicoesCentral(executor: PoolCentral): DefinicoesCentral {
  return {
    listarRegioes(ator) {
      // ler_regioes (0024): a permissão (solicitar ou aprovar reajuste) é conferida no banco;
      // a ordem (código; UFs em ordem alfabética) vem da função.
      return executar<Regiao>(
        executor,
        'ler_regioes',
        'SELECT codigo, nome, ufs FROM ler_regioes($1::uuid)',
        [ator],
      );
    },

    solicitarDefinicao({ ator, itens, motivo }) {
      return emTransacao(executor, async (conexao) => {
        const [criado] = await executar<{ id: string }>(
          conexao,
          'solicitar_definicao_taxa',
          'SELECT solicitar_definicao_taxa($1::uuid, $2::jsonb, $3::text) AS id',
          [ator, itensParaBanco(itens), motivo],
        );
        if (criado === undefined) throw new Error('solicitar_definicao_taxa não devolveu id');
        // Pela função de leitura (0022), na mesma transação: situação e itens já expandidos.
        const [lote] = await executar<{ situacao: SituacaoReajuste; itens: string }>(
          conexao,
          'ler_definicao',
          'SELECT situacao, itens FROM ler_definicao($1::uuid, $2::uuid)',
          [ator, criado.id],
        );
        if (lote === undefined) throw new Error('lote recém-criado não encontrado');
        return { id: criado.id, situacao: lote.situacao, itens: inteiroSeguro(lote.itens) };
      });
    },

    aprovarDefinicao({ ator, id, motivo }) {
      return emTransacao(
        executor,
        async (conexao) => {
          const situacao = await situacaoLote(conexao, ator, id);
          if (situacao === undefined) return recusa('alvo_inexistente');
          if (situacao !== 'solicitado') return recusa('ja_decidido');
          await executar(
            conexao,
            'aprovar_definicao_taxa',
            'SELECT aprovar_definicao_taxa($1::uuid, $2::uuid, $3::text)',
            [ator, id, motivo],
          );
          const [decisao] = await executar<{
            inicio_efetivo: Date | null;
            regras_afetadas: number | null;
          }>(
            conexao,
            'ler_definicao',
            'SELECT inicio_efetivo, regras_afetadas FROM ler_definicao($1::uuid, $2::uuid)',
            [ator, id],
          );
          if (
            decisao === undefined ||
            decisao.inicio_efetivo === null ||
            decisao.regras_afetadas === null
          ) {
            throw new Error('lote aprovado sem decisão gravada');
          }
          return ok({
            id,
            regrasAfetadas: decisao.regras_afetadas,
            inicioEfetivo: iso(decisao.inicio_efetivo),
            regras: await regrasDoLote(conexao, ator, id),
          });
        },
        confirmar,
      );
    },

    rejeitarDefinicao(entrada) {
      return decidir(executor, 'rejeitar_definicao_taxa', entrada);
    },

    cancelarDefinicao(entrada) {
      return decidir(executor, 'cancelar_definicao_taxa', entrada);
    },

    async simularDefinicao({ ator, itens }) {
      const linhas = await executar<LinhaSimulacao>(
        executor,
        'simular_definicao_taxa',
        `SELECT ${COLUNAS_SIMULACAO} FROM simular_definicao_taxa($1::uuid, $2::jsonb)`,
        [ator, itensParaBanco(itens)],
      );
      return { itens: linhas.map(itemSimulacaoDe) };
    },

    async simularLoteDefinicao(ator, id) {
      const linhas = await executar<LinhaSimulacao>(
        executor,
        'simular_definicao_taxa',
        `SELECT ${COLUNAS_SIMULACAO} FROM simular_definicao_taxa($1::uuid, $2::uuid)`,
        [ator, id],
      );
      return { itens: linhas.map(itemSimulacaoDe) };
    },

    async listarDefinicoes(ator, filtro) {
      const linhas = await executar<LinhaDefinicao>(
        executor,
        'ler_definicoes',
        `SELECT total, ${COLUNAS_DEFINICAO}
           FROM ler_definicoes($1::uuid, $2::integer, $3::integer, $4::text, $5::timestamptz,
                               $6::timestamptz)`,
        [
          ator,
          filtro.limite,
          (filtro.pagina - 1) * filtro.limite,
          filtro.situacao ?? null,
          filtro.de ?? null,
          filtro.ate ?? null,
        ],
      );
      return {
        pagina: filtro.pagina,
        limite: filtro.limite,
        total: linhas[0]?.total ?? 0,
        itens: linhas
          .filter((l): l is LinhaDefinicao & { id: string } => l.id !== null)
          .map(definicaoDe),
      };
    },

    async definicao(ator, id) {
      const [linha] = await executar<
        Omit<LinhaDefinicao, 'total' | 'id'> & {
          id: string;
          motivo: string;
          motivo_decisao: string | null;
        }
      >(
        executor,
        'ler_definicao',
        `SELECT ${COLUNAS_DEFINICAO}, motivo, motivo_decisao
           FROM ler_definicao($1::uuid, $2::uuid)`,
        [ator, id],
      );
      if (linha === undefined) return undefined;
      // Itens gravados (ler_definicao_itens, 0022), na ordem da função.
      const itens = await executar<{
        id: string;
        tipo_parceiro_codigo: string;
        servico_codigo: string;
        uf: string | null;
        regiao_codigo: string | null;
        componente: string;
        unidade: string;
        valor: string;
      }>(
        executor,
        'ler_definicao_itens',
        `SELECT id, tipo_parceiro_codigo, servico_codigo, uf, regiao_codigo, componente, unidade,
                valor
           FROM ler_definicao_itens($1::uuid, $2::uuid)`,
        [ator, id],
      );
      return {
        ...definicaoDe(linha),
        motivo: linha.motivo,
        motivoDecisao: linha.motivo_decisao,
        itensGravados: itens.map((i) => ({
          id: i.id,
          tipoParceiro: i.tipo_parceiro_codigo,
          servico: i.servico_codigo,
          uf: i.uf,
          regiao: i.regiao_codigo,
          componente: i.componente,
          unidade: i.unidade,
          valor: inteiroSeguro(i.valor),
        })),
        regras: await regrasDoLote(executor, ator, id),
      };
    },
  };
}
