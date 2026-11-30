import type { FastifyInstance } from 'fastify';

import { exigePermissao } from '../acesso.ts';
import type { RecursosCentral } from '../plugin.ts';
import { esquemaId, esquemaPaginacao, naoEncontrado, validar } from './esquemas.ts';

/** Permissão exigida para ver os operadores da Central. */
export const PERMISSAO_VER_USUARIOS = 'conceder_permissao';

/**
 * Operadores da Central (vw_operador_central e vw_operador_permissao), com conceder_permissao.
 *
 * O safetycar_central não lê `usuario`: não há e-mail, nome nem status do usuário, e um usuário
 * central que ainda não é operador não aparece (pendências da 0022). Os motivos de concessão e
 * revogação ficam de fora (texto livre).
 *
 * Ordem das checagens: sessão, permissão (403) e só então o id (400) e a existência (404). Quem
 * não tem a permissão recebe o mesmo 403 com qualquer id, e não descobre se ele existe.
 */
export function rotasUsuarios(escopo: FastifyInstance, recursos: RecursosCentral): void {
  const preHandler = [recursos.sessao, exigePermissao(recursos.banco, PERMISSAO_VER_USUARIOS)];

  escopo.get('/usuarios', { preHandler }, async (req) => {
    const paginacao = validar(esquemaPaginacao, req.query);
    return recursos.banco.listarOperadores(paginacao);
  });

  escopo.get('/usuarios/:id', { preHandler }, async (req) => {
    const { id } = validar(esquemaId, req.params);
    const operador = await recursos.banco.operador(id);
    if (operador === undefined) throw naoEncontrado();
    return operador;
  });
}
