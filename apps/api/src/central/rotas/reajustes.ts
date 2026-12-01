import type { FastifyInstance } from 'fastify';

import { contexto, exigeAlgumaPermissao } from '../acesso.ts';
import type { RecursosCentral } from '../plugin.ts';
import { esquemaFiltroReajustes, esquemaId, naoEncontrado, validar } from './esquemas.ts';

/** Quem pode ver os lotes de reajuste: quem pede ou quem aprova (como no simular da 0019). */
export const PERMISSOES_VER_REAJUSTES = [
  'solicitar_reajuste_taxa',
  'aprovar_reajuste_taxa',
] as const;

/**
 * Lotes de reajuste de taxa (ler_reajustes, ler_reajuste e ler_reajuste_regras, 0022).
 *
 * - GET /central/reajustes: paginado, do mais recente para o mais antigo; filtros ?situacao e
 *   ?de/?ate (período [de, ate) sobre solicitado_em).
 * - GET /central/reajustes/:id: com motivo, motivo da exceção e da decisão, e as regras
 *   reajustadas (valor base e valor novo, em centavos, centavos/km ou pontos-base).
 *
 * Mesma ordem de checagens das rotas de usuários: sessão, permissão, entrada e existência.
 */
export function rotasReajustes(escopo: FastifyInstance, recursos: RecursosCentral): void {
  const preHandler = [
    recursos.sessao,
    exigeAlgumaPermissao(recursos.banco, PERMISSOES_VER_REAJUSTES),
  ];

  escopo.get('/reajustes', { preHandler }, async (req) => {
    const filtro = validar(esquemaFiltroReajustes, req.query);
    return recursos.banco.listarReajustes(contexto(req).ator, filtro);
  });

  escopo.get('/reajustes/:id', { preHandler }, async (req) => {
    const { id } = validar(esquemaId, req.params);
    const reajuste = await recursos.banco.reajuste(contexto(req).ator, id);
    if (reajuste === undefined) throw naoEncontrado();
    return reajuste;
  });
}
