import { emTransacao, executar, type Executor, type PoolCentral } from './banco.ts';
import type { Recusa, Resultado } from './escritas.ts';
import { criarLeiturasCentral, inteiroSeguro, type RegraReajustada } from './leituras.ts';

/**
 * Reajuste de taxa pela Central (etapa 6a): pedir, aprovar, rejeitar, cancelar e simular.
 *
 * Tudo passa pelas funções SECURITY DEFINER da 0019 (e da 0015, redefinidas na 0019), com o ator
 * do token. O percentual chega em pontos-base INTEIROS e vai ao banco como `inteiro::numeric /
 * 100`, sem passar por float. O limite de variação NÃO é conferido aqui: o banco copia o
 * parâmetro limite_variacao_reajuste no pedido e recusa acima dele sem motivo de exceção (SC025).
 * Quem pede nunca decide (SC017, sem exceção desde a 0019).
 *
 * Os textos livres (motivo, motivo da exceção, índice de referência) vão para o lote e para a
 * auditoria pelas próprias funções; nunca para o log.
 */

/** Escopo do reajuste. Lista nula = sem filtro (todos), como nas funções do banco. */
export interface EscopoReajusteEntrada {
  tiposParceiro: string[] | null;
  servicos: string[] | null;
  ufs: string[] | null;
  regioes: string[] | null;
  incluiNacional: boolean;
  componentes: string[];
  incluiPontosBase: boolean;
}

export interface SimulacaoEntrada extends EscopoReajusteEntrada {
  ator: string;
  /** Inteiro de -5000 a 5000, diferente de 0 (1000 = 10%). */
  percentualBp: number;
}

export interface PedidoReajuste extends SimulacaoEntrada {
  motivo: string;
  motivoExcecao: string | null;
  indiceReferencia: string | null;
}

export interface PedidoCriado {
  id: string;
  percentualBp: number;
  /** Limite de variação copiado no pedido (pontos-base); é ele que vale na aprovação. */
  limiteBpNaCriacao: number;
  acimaDoLimite: boolean;
}

export interface AprovacaoReajuste {
  id: string;
  regrasAfetadas: number;
  inicioEfetivo: string;
  /** Regras novas: id, regra substituída (origem) e os valores base e novo. */
  regras: RegraReajustada[];
}

export interface ItemSimulacao {
  regraId: string;
  tipoParceiro: string;
  servico: string;
  /** Nula = regra nacional. */
  uf: string | null;
  componente: string;
  unidade: string;
  situacao: string;
  inicioVigencia: string;
  fimVigencia: string | null;
  valorAtual: number;
  valorNovo: number;
  /** Nulo se a regra pode ser reajustada; senão, o motivo (a_definir, regra_futura, ...). */
  problema: string | null;
}

export interface Simulacao {
  /** limite_variacao_reajuste vigente, em pontos-base; nulo se o parâmetro não tem valor. */
  limiteVariacaoBp: number | null;
  itens: ItemSimulacao[];
}

export interface DecisaoEntrada {
  ator: string;
  id: string;
  motivo: string;
}

export interface ReajustesCentral {
  /** solicitar_reajuste_taxa (0019). */
  solicitarReajuste(pedido: PedidoReajuste): Promise<PedidoCriado>;
  /** aprovar_reajuste_taxa (0019), com as regras criadas lidas na mesma transação. */
  aprovarReajuste(entrada: DecisaoEntrada): Promise<Resultado<AprovacaoReajuste>>;
  /** rejeitar_reajuste_taxa (0019). */
  rejeitarReajuste(entrada: DecisaoEntrada): Promise<Resultado>;
  /** cancelar_reajuste_taxa (0019). */
  cancelarReajuste(entrada: DecisaoEntrada): Promise<Resultado>;
  /** simular_reajuste_taxa por parâmetros (0019): só leitura. */
  simularReajuste(entrada: SimulacaoEntrada): Promise<Simulacao>;
  /** simular_reajuste_taxa de um lote já pedido, com as regras de agora (0019): só leitura. */
  simularLote(ator: string, id: string): Promise<Simulacao>;
}

const ok = <T>(valor: T): Resultado<T> => ({ ok: true, valor });
const recusa = (motivo: Recusa): { ok: false; recusa: Recusa } => ({ ok: false, recusa: motivo });
const confirmar = (resultado: Resultado<unknown>) => resultado.ok;
const iso = (data: Date) => data.toISOString();

/** Percentual do banco a partir dos pontos-base inteiros, sem float: `$n::integer::numeric / 100`. */
const PERCENTUAL = (n: number) => `($${String(n)}::integer::numeric / 100)`;

const escopo = (e: EscopoReajusteEntrada) => [
  e.tiposParceiro,
  e.servicos,
  e.ufs,
  e.regioes,
  e.incluiNacional,
  e.componentes,
  e.incluiPontosBase,
];

/**
 * Situação do lote (ler_reajuste, 0022); undefined se não existe. Só confere para responder 404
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
    'ler_reajuste',
    'SELECT situacao FROM ler_reajuste($1::uuid, $2::uuid)',
    [ator, id],
  );
  return linha?.situacao;
}

interface LinhaSimulacao {
  regra_id: string;
  tipo_parceiro_codigo: string;
  servico_codigo: string;
  uf: string | null;
  componente: string;
  unidade: string;
  situacao: string;
  inicio_vigencia: Date;
  fim_vigencia: Date | null;
  valor_atual: string;
  valor_novo: string;
  problema: string | null;
}

const COLUNAS_SIMULACAO = `regra_id, tipo_parceiro_codigo, servico_codigo, uf, componente, unidade,
       situacao, inicio_vigencia, fim_vigencia, valor_atual, valor_novo, problema`;

const itemDe = (l: LinhaSimulacao): ItemSimulacao => ({
  regraId: l.regra_id,
  tipoParceiro: l.tipo_parceiro_codigo,
  servico: l.servico_codigo,
  uf: l.uf,
  componente: l.componente,
  unidade: l.unidade,
  situacao: l.situacao,
  inicioVigencia: iso(l.inicio_vigencia),
  fimVigencia: l.fim_vigencia === null ? null : iso(l.fim_vigencia),
  valorAtual: inteiroSeguro(l.valor_atual),
  valorNovo: inteiroSeguro(l.valor_novo),
  problema: l.problema,
});

/**
 * limite_variacao_reajuste vigente em pontos-base (ler_parametros, 0022: quem solicita ou aprova
 * reajuste lê os parâmetros). O parâmetro é em % (20 = 20%); aqui vira pontos-base no SQL.
 */
async function limiteVariacaoBp(executor: Executor, ator: string): Promise<number | null> {
  const [linha] = await executar<{ limite_bp: number | null }>(
    executor,
    'ler_parametros',
    `SELECT round(valor * 100)::integer AS limite_bp
       FROM ler_parametros($1::uuid)
      WHERE chave = 'limite_variacao_reajuste'`,
    [ator],
  );
  return linha?.limite_bp ?? null;
}

/** Decisão comum a rejeitar e cancelar: pré-checagem do lote e a função. */
function decidir(
  executor: PoolCentral,
  funcao: 'rejeitar_reajuste_taxa' | 'cancelar_reajuste_taxa',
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

export function criarReajustesCentral(executor: PoolCentral): ReajustesCentral {
  return {
    solicitarReajuste(pedido) {
      return emTransacao(executor, async (conexao) => {
        const [criado] = await executar<{ id: string }>(
          conexao,
          'solicitar_reajuste_taxa',
          `SELECT solicitar_reajuste_taxa($1::uuid, ${PERCENTUAL(2)}, $3::text[], $4::text[],
                    $5::text[], $6::text[], $7::boolean, $8::text[], $9::boolean, $10::text,
                    $11::text, $12::text) AS id`,
          [
            pedido.ator,
            pedido.percentualBp,
            ...escopo(pedido),
            pedido.motivo,
            pedido.motivoExcecao,
            pedido.indiceReferencia,
          ],
        );
        if (criado === undefined) throw new Error('solicitar_reajuste_taxa não devolveu id');
        // Pela função de leitura (0022), na mesma transação: o lote recém-criado.
        const [lote] = await executar<{ percentual_bp: number; limite_bp_na_criacao: number }>(
          conexao,
          'ler_reajuste',
          'SELECT percentual_bp, limite_bp_na_criacao FROM ler_reajuste($1::uuid, $2::uuid)',
          [pedido.ator, criado.id],
        );
        if (lote === undefined) throw new Error('lote recém-criado não encontrado');
        return {
          id: criado.id,
          percentualBp: lote.percentual_bp,
          limiteBpNaCriacao: lote.limite_bp_na_criacao,
          acimaDoLimite: Math.abs(lote.percentual_bp) > lote.limite_bp_na_criacao,
        };
      });
    },

    aprovarReajuste({ ator, id, motivo }) {
      return emTransacao(
        executor,
        async (conexao) => {
          const situacao = await situacaoLote(conexao, ator, id);
          if (situacao === undefined) return recusa('alvo_inexistente');
          if (situacao !== 'solicitado') return recusa('ja_decidido');
          await executar(
            conexao,
            'aprovar_reajuste_taxa',
            'SELECT aprovar_reajuste_taxa($1::uuid, $2::uuid, $3::text)',
            [ator, id, motivo],
          );
          // As regras novas (ids, origem, valor base e valor novo) já estão gravadas pelo banco
          // em regra_taxa; a leitura é a mesma do GET /central/reajustes/:id.
          const detalhe = await criarLeiturasCentral(conexao).reajuste(ator, id);
          if (
            detalhe === undefined ||
            detalhe.inicioEfetivo === null ||
            detalhe.regrasAfetadas === null
          ) {
            throw new Error('lote aprovado sem decisão gravada');
          }
          return ok({
            id,
            regrasAfetadas: detalhe.regrasAfetadas,
            inicioEfetivo: detalhe.inicioEfetivo,
            regras: detalhe.regras,
          });
        },
        confirmar,
      );
    },

    rejeitarReajuste(entrada) {
      return decidir(executor, 'rejeitar_reajuste_taxa', entrada);
    },

    cancelarReajuste(entrada) {
      return decidir(executor, 'cancelar_reajuste_taxa', entrada);
    },

    async simularReajuste(entrada) {
      const linhas = await executar<LinhaSimulacao>(
        executor,
        'simular_reajuste_taxa',
        `SELECT ${COLUNAS_SIMULACAO}
           FROM simular_reajuste_taxa($1::uuid, ${PERCENTUAL(2)}, $3::text[], $4::text[],
                                      $5::text[], $6::text[], $7::boolean, $8::text[], $9::boolean)`,
        [entrada.ator, entrada.percentualBp, ...escopo(entrada)],
      );
      return {
        limiteVariacaoBp: await limiteVariacaoBp(executor, entrada.ator),
        itens: linhas.map(itemDe),
      };
    },

    async simularLote(ator, id) {
      const linhas = await executar<LinhaSimulacao>(
        executor,
        'simular_reajuste_taxa',
        `SELECT ${COLUNAS_SIMULACAO} FROM simular_reajuste_taxa($1::uuid, $2::uuid)`,
        [ator, id],
      );
      return {
        limiteVariacaoBp: await limiteVariacaoBp(executor, ator),
        itens: linhas.map(itemDe),
      };
    },
  };
}
