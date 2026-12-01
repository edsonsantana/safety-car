import type { FastifyInstance } from 'fastify';

import { contexto, exigeAlgumaPermissao, exigeOtpRecente, exigePermissao } from '../acesso.ts';
import { JA_DECIDIDO, NAO_ENCONTRADO } from '../erros.ts';
import type { RecursosCentral } from '../plugin.ts';
import type { EscopoReajusteEntrada } from '../reajuste.ts';
import {
  corpoJson,
  esquemaDecisao,
  esquemaId,
  esquemaPedidoReajuste,
  esquemaSimulacaoReajuste,
  validar,
} from './esquemas.ts';
import { comSobrescritas, valorOuRecusa } from './respostas.ts';

export const PERMISSAO_SOLICITAR = 'solicitar_reajuste_taxa';
export const PERMISSAO_APROVAR = 'aprovar_reajuste_taxa';

/** Lista ausente vira nula (sem filtro), como nas funções do banco. */
const escopoDe = (corpo: {
  tiposParceiro?: string[] | undefined;
  servicos?: string[] | undefined;
  ufs?: string[] | undefined;
  regioes?: string[] | undefined;
  incluiNacional: boolean;
  componentes: string[];
  incluiPontosBase: boolean;
}): EscopoReajusteEntrada => ({
  tiposParceiro: corpo.tiposParceiro ?? null,
  servicos: corpo.servicos ?? null,
  ufs: corpo.ufs ?? null,
  regioes: corpo.regioes ?? null,
  incluiNacional: corpo.incluiNacional,
  componentes: corpo.componentes,
  incluiPontosBase: corpo.incluiPontosBase,
});

/**
 * Reajuste de taxa (etapa 6a), pelas funções da 0019.
 *
 * Escritas (★: permissão → OTP recente → 415 → 400 → transação com a função do banco):
 * - POST /central/reajustes                     solicitar_reajuste_taxa        → 201
 * - POST /central/reajustes/:id/aprovacao       aprovar_reajuste_taxa          → 200
 * - POST /central/reajustes/:id/rejeicao        aprovar_reajuste_taxa          → 204
 * - POST /central/reajustes/:id/cancelamento    solicitar OU aprovar           → 204
 *
 * Simulações (só leitura; sem OTP recente; consomem o limite de LEITURA):
 * - POST /central/reajustes/simulacao           solicitar OU aprovar           → 200
 * - GET  /central/reajustes/:id/simulacao       solicitar OU aprovar           → 200
 *
 * Quem pede nunca decide: o banco recusa com SC017 (403 acao_sobre_si_mesmo). O limite de
 * variação é do banco (SC025 → 422 motivo_excecao_exigido).
 */
export function rotasEscritasReajustes(escopo: FastifyInstance, recursos: RecursosCentral): void {
  const banco = recursos.banco;
  const otp = exigeOtpRecente(recursos.acr, recursos.otpRecenteSegundos, recursos.agora);
  const solicitarOuAprovar = exigeAlgumaPermissao(banco, [PERMISSAO_SOLICITAR, PERMISSAO_APROVAR]);

  escopo.post(
    '/reajustes/simulacao',
    {
      preHandler: [recursos.sessao, solicitarOuAprovar],
      // Só leitura: consome o limite de leitura, não as 20 escritas por minuto.
      config: { limiteCentral: 'leitura' },
    },
    async (req) => {
      const corpo = validar(esquemaSimulacaoReajuste, corpoJson(req));
      return banco.simularReajuste({
        ator: contexto(req).ator,
        percentualBp: corpo.percentualBp,
        ...escopoDe(corpo),
      });
    },
  );

  escopo.get(
    '/reajustes/:id/simulacao',
    { preHandler: [recursos.sessao, solicitarOuAprovar] },
    async (req) => {
      const { id } = validar(esquemaId, req.params);
      // Depois da permissão, o único 22023 da função é "lote inexistente".
      return comSobrescritas(req, banco.simularLote(contexto(req).ator, id), {
        '22023': NAO_ENCONTRADO,
      });
    },
  );

  escopo.post(
    '/reajustes',
    { preHandler: [recursos.sessao, exigePermissao(banco, PERMISSAO_SOLICITAR), otp] },
    async (req, reply) => {
      const corpo = validar(esquemaPedidoReajuste, corpoJson(req));
      const criado = await banco.solicitarReajuste({
        ator: contexto(req).ator,
        percentualBp: corpo.percentualBp,
        ...escopoDe(corpo),
        motivo: corpo.motivo,
        motivoExcecao: corpo.motivoExcecao ?? null,
        indiceReferencia: corpo.indiceReferencia ?? null,
      });
      return reply.code(201).send(criado);
    },
  );

  const recusasDecisao = { alvo_inexistente: NAO_ENCONTRADO, ja_decidido: JA_DECIDIDO } as const;

  escopo.post(
    '/reajustes/:id/aprovacao',
    { preHandler: [recursos.sessao, exigePermissao(banco, PERMISSAO_APROVAR), otp] },
    async (req) => {
      const corpo = corpoJson(req);
      const { id } = validar(esquemaId, req.params);
      const { motivo } = validar(esquemaDecisao, corpo);
      const resultado = await banco.aprovarReajuste({ ator: contexto(req).ator, id, motivo });
      return valorOuRecusa(resultado, recusasDecisao);
    },
  );

  escopo.post(
    '/reajustes/:id/rejeicao',
    { preHandler: [recursos.sessao, exigePermissao(banco, PERMISSAO_APROVAR), otp] },
    async (req, reply) => {
      const corpo = corpoJson(req);
      const { id } = validar(esquemaId, req.params);
      const { motivo } = validar(esquemaDecisao, corpo);
      const resultado = await banco.rejeitarReajuste({ ator: contexto(req).ator, id, motivo });
      valorOuRecusa(resultado, recusasDecisao);
      return reply.code(204).send();
    },
  );

  escopo.post(
    '/reajustes/:id/cancelamento',
    // O banco aceita o próprio solicitante ou quem tem aprovar_reajuste_taxa; quem tem só
    // solicitar e não pediu o lote recebe SC016 (403).
    { preHandler: [recursos.sessao, solicitarOuAprovar, otp] },
    async (req, reply) => {
      const corpo = corpoJson(req);
      const { id } = validar(esquemaId, req.params);
      const { motivo } = validar(esquemaDecisao, corpo);
      const resultado = await banco.cancelarReajuste({ ator: contexto(req).ator, id, motivo });
      valorOuRecusa(resultado, recusasDecisao);
      return reply.code(204).send();
    },
  );
}
