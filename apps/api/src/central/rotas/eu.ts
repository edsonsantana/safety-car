import type { FastifyInstance } from 'fastify';

import { contexto } from '../acesso.ts';
import type { PermissaoVigente } from '../banco.ts';
import type { RecursosCentral } from '../plugin.ts';

export interface RespostaEu {
  /** usuario.id do próprio operador (o ator): para a tela reconhecer "este é você". */
  operadorId: string;
  permissoes: PermissaoVigente[];
  otp: {
    /** auth_time dentro da janela de OTP recente (ações sensíveis liberadas sem novo OTP). */
    recente: boolean;
    /** Até quando vale, em ISO 8601; null se já venceu. */
    validoAte: string | null;
  };
}

/**
 * GET /central/eu: o id do próprio operador, as permissões efetivas e o estado do OTP recente.
 * O id (usuario.id do ator, o mesmo da URL do detalhe) serve para a interface reconhecer
 * "este é você" (ex.: aviso forte ao revogar a própria permissão; ações sobre si mesmo, que o
 * banco recusa com SC017, ficam escondidas). Sem sub, e-mail nem nome. Quem não é operador ativo
 * recebe o mesmo 403 de sempre, sem id (a sessão recusa antes desta rota).
 */
export function rotaEu(escopo: FastifyInstance, recursos: RecursosCentral): void {
  escopo.get('/eu', { preHandler: recursos.sessao }, async (req) => {
    const { ator, authTime } = contexto(req);
    const permissoes = await recursos.banco.permissoesVigentes(ator);
    const validoAteS = authTime + recursos.otpRecenteSegundos;
    const recente = Math.floor(recursos.agora() / 1000) <= validoAteS;
    const resposta: RespostaEu = {
      operadorId: ator,
      permissoes: permissoes.map(({ codigo, sensivel }) => ({ codigo, sensivel })),
      otp: { recente, validoAte: recente ? new Date(validoAteS * 1000).toISOString() : null },
    };
    return resposta;
  });
}
