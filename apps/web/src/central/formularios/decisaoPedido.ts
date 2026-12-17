import type { AcaoOperador } from '../api/erros.ts';
import type { AcaoRetomavel } from '../componentes/acao/useRetomada.ts';

/**
 * As três decisões sobre um pedido de alteração de parâmetro em aberto (etapa 8d-3). O nome é o
 * mesmo no ?retomar= e no catálogo de erros (mensagemDaAcao).
 */
export const DECISOES_PEDIDO = [
  'aprovar_parametro',
  'rejeitar_parametro',
  'cancelar_parametro',
] as const satisfies readonly (AcaoRetomavel & AcaoOperador)[];
export type DecisaoPedido = (typeof DECISOES_PEDIDO)[number];

export const ehDecisaoPedido = (acao: string): acao is DecisaoPedido =>
  (DECISOES_PEDIDO as readonly string[]).includes(acao);

interface TextosDecisao {
  /** Botão e título do painel. */
  titulo: string;
  tituloRevisao: string;
  rotuloConfirmar: string;
  /** "a aprovação", "a rejeição", "o cancelamento". */
  substantivo: string;
  /** Aviso de sucesso (sem o motivo). */
  sucesso: string;
}

export const TEXTOS_DECISAO: Readonly<Record<DecisaoPedido, TextosDecisao>> = {
  aprovar_parametro: {
    titulo: 'Aprovar pedido',
    tituloRevisao: 'Revisar a aprovação',
    rotuloConfirmar: 'Confirmar e aprovar',
    substantivo: 'a aprovação',
    sucesso: 'Pedido aprovado.',
  },
  rejeitar_parametro: {
    titulo: 'Rejeitar pedido',
    tituloRevisao: 'Revisar a rejeição',
    rotuloConfirmar: 'Confirmar e rejeitar',
    substantivo: 'a rejeição',
    sucesso: 'Pedido rejeitado. O valor vigente não mudou.',
  },
  cancelar_parametro: {
    titulo: 'Cancelar pedido',
    tituloRevisao: 'Revisar o cancelamento',
    rotuloConfirmar: 'Confirmar e cancelar o pedido',
    substantivo: 'o cancelamento',
    sucesso: 'Pedido cancelado. O valor vigente não mudou.',
  },
};
