import {
  CODIGOS_DESATUALIZADO,
  CODIGOS_LOCAIS,
  type AcaoOperador,
  type ErroCentral,
} from '../api/erros.ts';
import type { AprovacaoReajuste, ReajusteDetalhe } from '../api/tipos.ts';
import type { AcaoRetomavel } from '../componentes/acao/useRetomada.ts';
import { formatarDataHora } from '../formatacao.ts';
import { pluralRegras } from '../simulacao.ts';

/**
 * As três decisões sobre um lote de reajuste em aberto (etapa 9-4a; a tela é da 9-4b e da 9-4c).
 * O nome é o mesmo no ?retomar= e no catálogo de erros (mensagemDaAcao). Sem React: tudo aqui é
 * puro e testável.
 */
export const DECISOES_REAJUSTE = [
  'aprovar_reajuste',
  'rejeitar_reajuste',
  'cancelar_reajuste',
] as const satisfies readonly (AcaoRetomavel & AcaoOperador)[];
export type DecisaoReajuste = (typeof DECISOES_REAJUSTE)[number];

export const ehDecisaoReajuste = (acao: string): acao is DecisaoReajuste =>
  (DECISOES_REAJUSTE as readonly string[]).includes(acao);

const SOLICITAR = 'solicitar_reajuste_taxa';
const APROVAR = 'aprovar_reajuste_taxa';

interface TextosDecisao {
  /** Botão e título do painel. */
  titulo: string;
  tituloRevisao: string;
  rotuloConfirmar: string;
  /** "a aprovação", "a rejeição", "o cancelamento". */
  substantivo: string;
  /** Aviso de sucesso (sem o motivo). Na aprovação, a 9-4c usa `sucessoDaAprovacao`. */
  sucesso: string;
}

export const TEXTOS_DECISAO_REAJUSTE: Readonly<Record<DecisaoReajuste, TextosDecisao>> = {
  aprovar_reajuste: {
    titulo: 'Aprovar reajuste',
    tituloRevisao: 'Revisar a aprovação',
    rotuloConfirmar: 'Confirmar e aprovar',
    substantivo: 'a aprovação',
    sucesso: 'Reajuste aprovado.',
  },
  rejeitar_reajuste: {
    titulo: 'Rejeitar reajuste',
    tituloRevisao: 'Revisar a rejeição',
    rotuloConfirmar: 'Confirmar e rejeitar',
    substantivo: 'a rejeição',
    sucesso: 'Reajuste rejeitado. As tarifas não mudaram.',
  },
  cancelar_reajuste: {
    titulo: 'Cancelar pedido de reajuste',
    tituloRevisao: 'Revisar o cancelamento',
    rotuloConfirmar: 'Confirmar e cancelar o pedido',
    substantivo: 'o cancelamento',
    sucesso: 'Pedido de reajuste cancelado. As tarifas não mudaram.',
  },
};

/** Para o próprio pedido: aprovar e rejeitar não aparecem (SC017). */
export const TEXTO_PROPRIO_PEDIDO =
  'Você pediu este reajuste; outra pessoa com "Aprovar reajuste de taxas" precisa decidir. Você pode cancelar o pedido.';
/** Lote anterior à 0019 (sem percentual ou sem limite): o banco recusa a aprovação (22023). */
export const TEXTO_LOTE_ANTIGO =
  'Este lote foi pedido antes das regras atuais e não pode ser aprovado: rejeite ou cancele.';

/** O que a seção Decisão mostra para o operador logado. */
export interface DecisoesDoLote {
  /** Os botões, na ordem de DECISOES_REAJUSTE. */
  visiveis: DecisaoReajuste[];
  ehSolicitante: boolean;
  /** Pedido antes da 0019: "Aprovar" não aparece (D17). */
  loteAntigo: boolean;
}

/**
 * Quem vê qual botão (D12 e D17), com as regras do banco (0019:241-349 e 0022:465-490):
 * - nada fora do lote em aberto;
 * - aprovar: aprovar_reajuste_taxa, nunca o próprio pedido (SC017), e não no lote antigo;
 * - rejeitar: aprovar_reajuste_taxa, nunca o próprio pedido (SC017);
 * - cancelar: o próprio solicitante com uma das duas permissões de tarifa, ou quem tem
 *   aprovar_reajuste_taxa (inclusive o lote de outra pessoa; a tela avisa).
 * A tela só antecipa: a API e o banco conferem de novo.
 */
export function decisoesDoLote(
  lote: Pick<ReajusteDetalhe, 'situacao' | 'solicitadoPor' | 'percentualBp' | 'limiteBpNaCriacao'>,
  operador: { operadorId: string | undefined; permissoes: readonly string[] },
): DecisoesDoLote {
  const ehSolicitante = operador.operadorId?.toLowerCase() === lote.solicitadoPor.toLowerCase();
  const loteAntigo = lote.percentualBp === null || lote.limiteBpNaCriacao === null;
  if (lote.situacao !== 'solicitado') return { visiveis: [], ehSolicitante, loteAntigo };

  const aprova = operador.permissoes.includes(APROVAR);
  const solicita = operador.permissoes.includes(SOLICITAR);
  const disponivel: Record<DecisaoReajuste, boolean> = {
    aprovar_reajuste: aprova && !ehSolicitante && !loteAntigo,
    rejeitar_reajuste: aprova && !ehSolicitante,
    cancelar_reajuste: aprova || (ehSolicitante && solicita),
  };
  return {
    visiveis: DECISOES_REAJUSTE.filter((d) => disponivel[d]),
    ehSolicitante,
    loteAntigo,
  };
}

/** Resultado ambíguo (D15): a decisão pode ter sido gravada. */
const TALVEZ_GRAVADA: readonly string[] = [
  CODIGOS_LOCAIS.rede,
  CODIGOS_LOCAIS.tempoEsgotado,
  CODIGOS_LOCAIS.respostaInvalida,
];

/**
 * Erros em que a tela recarrega o lote (passa como `desatualizado` ao PainelAcao): os de tela
 * desatualizada (ja_decidido…) e o resultado ambíguo (D15), que nunca é reenviado sozinho.
 */
export const ehDesatualizadoNaDecisao = (erro: ErroCentral): boolean =>
  CODIGOS_DESATUALIZADO.includes(erro.codigo) || TALVEZ_GRAVADA.includes(erro.codigo);

/**
 * Aviso forte da aprovação (9-4c), com os números da simulação do painel: `total` regras do escopo
 * e `mudam` as que mudam de valor. Toda regra do escopo ganha nova versão (0019:296-310), mesmo as
 * de valor igual; por isso as duas contagens.
 */
export function avisoDaAprovacao(total: number, mudam: number): string[] {
  const recebem = `${pluralRegras(total)} do escopo ${total === 1 ? 'recebe' : 'recebem'} nova versão agora`;
  const mudanca =
    mudam === 0
      ? 'nenhuma muda de valor'
      : `${String(mudam)} ${mudam === 1 ? 'muda' : 'mudam'} de valor`;
  return [
    `${recebem}; ${mudanca}.`,
    'Os valores novos são calculados sobre as regras vigentes no momento em que você confirmar. Não há aprovação parcial.',
    'Nada é apagado: as versões anteriores ficam no histórico. Esta tela não desfaz a aprovação; a correção é um novo reajuste.',
  ];
}

/** Caixa "Entendo" da aprovação (D14). */
export const CIENCIA_APROVACAO =
  'Entendo que as regras do escopo recebem nova versão assim que eu confirmar. Esta tela não desfaz a aprovação; a correção é um novo reajuste.';

/** Aviso de sucesso da aprovação, com o que a API devolveu (sem o motivo). */
export function sucessoDaAprovacao({ regrasAfetadas, inicioEfetivo }: AprovacaoReajuste): string {
  const verbo = regrasAfetadas === 1 ? 'recebeu' : 'receberam';
  return `Reajuste aprovado: ${pluralRegras(regrasAfetadas)} ${verbo} nova versão, valendo desde ${formatarDataHora(inicioEfetivo)}.`;
}
