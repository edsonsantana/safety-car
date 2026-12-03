import type { ClienteCentral } from '../api/cliente.ts';
import type { ErroCentral } from '../api/erros.ts';
import type { Eu } from '../api/tipos.ts';

/**
 * Acesso à Central, decidido pelo GET /central/eu (nunca pelo token nem pelo GET /me):
 * - verificando: recuperando a sessão ou consultando o /central/eu;
 * - anonimo: sem sessão da Central;
 * - liberado: operador ativo, com as permissões e o estado do OTP;
 * - restrito: 403 uniforme (sem registro, não operador, inativo, suspenso: a API não diz qual);
 * - segundo_fator: 401 segundo_fator_exigido (o token não tem acr "otp");
 * - indisponivel: API fora do ar, tempo esgotado, resposta fora do formato.
 */
export type AcessoCentral =
  | { tipo: 'verificando' }
  | { tipo: 'anonimo' }
  /** verificadoEm: quando o /central/eu respondeu (mostrado no painel). */
  | { tipo: 'liberado'; eu: Eu; verificadoEm: Date }
  | { tipo: 'restrito' }
  | { tipo: 'segundo_fator' }
  | { tipo: 'indisponivel'; erro: ErroCentral }
  /** O popup do step-up voltou com OUTRA conta: a sessão local foi descartada (etapa 6). */
  | { tipo: 'sessao_trocada' };

/** Resultado da confirmação do código, como as telas o recebem. */
export type ResultadoConfirmacao =
  'confirmado' | 'outra_conta' | 'bloqueado' | 'cancelado' | 'falhou';

/** O que as telas da Central usam da sessão. */
export interface SessaoCentral {
  acesso: AcessoCentral;
  /** Cliente da API com o token da Central (renovação no 401 de token já embutida). */
  cliente: ClienteCentral;
  /** Vai ao Keycloak pelo client da Central; ao voltar, segue para o destino (só /central…). */
  entrar: (destino?: string) => Promise<void>;
  /** Trata o retorno em /central/entrando, consulta o /eu e devolve o destino. */
  concluirEntrada: () => Promise<string>;
  /** Consulta o /central/eu de novo (depois de uma falha, ou para conferir a sessão). */
  recarregar: () => Promise<void>;
  /** Encerra a sessão no Keycloak (inclusive a do app no mesmo navegador). */
  sair: () => Promise<void>;
  /**
   * Step-up por popup. Chame DIRETO do clique: a janela abre de forma síncrona. Confirmado, o
   * token novo é guardado e o /central/eu é consultado de novo (em silêncio). Outra conta: a
   * sessão local é descartada e o acesso vira "sessao_trocada" (nada é repetido).
   */
  confirmarCodigo: (sinal: AbortSignal) => Promise<ResultadoConfirmacao>;
  /** Alternativa por redirect: sai da página e volta ao destino (só /central…). */
  confirmarCodigoNestaJanela: (destino: string) => Promise<void>;
}
