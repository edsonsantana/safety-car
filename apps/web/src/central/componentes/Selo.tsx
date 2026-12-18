import { classes } from '../../componentes/classes.ts';
import type { SituacaoPedido, SituacaoReajuste, StatusUsuario } from '../api/tipos.ts';
import {
  ROTULO_SITUACAO_PEDIDO,
  ROTULO_SITUACAO_REAJUSTE,
  ROTULO_STATUS_USUARIO,
  rotuloOperador,
} from '../formatacao.ts';

/** Tons com pares de cor já conferidos no teste de contraste (estilos.test.ts). */
const TONS = {
  positivo: 'bg-selo-aprovado-fundo text-selo-aprovado-texto',
  atencao: 'bg-selo-em-analise-fundo text-selo-em-analise-texto',
  neutro: 'bg-selo-pendente-fundo text-selo-pendente-texto',
  negativo: 'bg-selo-vencido-fundo text-selo-vencido-texto',
} as const;

export type TomSelo = keyof typeof TONS;

/** A cor nunca é o único sinal: o selo sempre traz o texto. */
export function Selo({ texto, tom }: { texto: string; tom: TomSelo }) {
  return (
    <span
      className={classes(
        'inline-flex items-center rounded-full px-3 py-1 text-xs font-bold whitespace-nowrap',
        TONS[tom],
      )}
    >
      {texto}
    </span>
  );
}

const TOM_STATUS: Readonly<Record<StatusUsuario, TomSelo>> = {
  ativo: 'positivo',
  pendente: 'atencao',
  suspenso: 'negativo',
  bloqueado: 'negativo',
  excluido: 'negativo',
};

export function SeloStatusUsuario({ status }: { status: StatusUsuario }) {
  return <Selo texto={ROTULO_STATUS_USUARIO[status]} tom={TOM_STATUS[status]} />;
}

export function SeloOperador({ ativo }: { ativo: boolean }) {
  return <Selo texto={rotuloOperador(ativo)} tom={ativo ? 'positivo' : 'neutro'} />;
}

const TOM_SITUACAO_PEDIDO: Readonly<Record<SituacaoPedido, TomSelo>> = {
  solicitado: 'atencao',
  aprovado: 'positivo',
  rejeitado: 'negativo',
  cancelado: 'neutro',
};

/** Situação de um pedido de alteração de parâmetro ("Em aberto", "Aprovado"…). */
export function SeloSituacaoPedido({ situacao }: { situacao: SituacaoPedido }) {
  return <Selo texto={ROTULO_SITUACAO_PEDIDO[situacao]} tom={TOM_SITUACAO_PEDIDO[situacao]} />;
}

/** Situação de um lote de reajuste: os mesmos textos e tons dos pedidos de parâmetro. */
const TOM_SITUACAO_REAJUSTE: Readonly<Record<SituacaoReajuste, TomSelo>> = {
  solicitado: 'atencao',
  aprovado: 'positivo',
  rejeitado: 'negativo',
  cancelado: 'neutro',
};

export function SeloSituacaoReajuste({ situacao }: { situacao: SituacaoReajuste }) {
  return <Selo texto={ROTULO_SITUACAO_REAJUSTE[situacao]} tom={TOM_SITUACAO_REAJUSTE[situacao]} />;
}
