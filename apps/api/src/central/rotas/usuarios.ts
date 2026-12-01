import type { FastifyInstance } from 'fastify';

import { contexto, exigePermissao } from '../acesso.ts';
import type { RecursosCentral } from '../plugin.ts';
import { esquemaId, esquemaPaginacao, naoEncontrado, validar } from './esquemas.ts';

/** Permissão exigida para ver os operadores e os usuários da Central. */
export const PERMISSAO_VER_USUARIOS = 'conceder_permissao';

/**
 * Operadores e usuários da Central, com conceder_permissao, pelas funções da 0022:
 * - GET /central/usuarios                (ler_operadores): página de operadores;
 * - GET /central/usuarios/:id            (ler_operador e ler_operador_permissoes);
 * - GET /central/usuarios/sem-operador   (ler_usuarios_centrais_sem_operador): usuários da
 *   Central, não excluídos, que ainda não são operadores (pendência 23). O segmento fixo vence
 *   o :id no Fastify, e "sem-operador" nem é um UUID.
 *
 * E-mail e status do usuário só aqui (pendência 23): dado pessoal, nunca no log. Os motivos de
 * concessão e revogação ficam de fora (texto livre).
 *
 * Ordem das checagens: sessão, permissão (403) e só então o id (400) e a existência (404). Quem
 * não tem a permissão recebe o mesmo 403 com qualquer id, e não descobre se ele existe. A
 * função do banco confere a permissão de novo (SC016 → o mesmo 403).
 */
export function rotasUsuarios(escopo: FastifyInstance, recursos: RecursosCentral): void {
  const preHandler = [recursos.sessao, exigePermissao(recursos.banco, PERMISSAO_VER_USUARIOS)];

  escopo.get('/usuarios', { preHandler }, async (req) => {
    const paginacao = validar(esquemaPaginacao, req.query);
    return recursos.banco.listarOperadores(contexto(req).ator, paginacao);
  });

  escopo.get('/usuarios/sem-operador', { preHandler }, async (req) => {
    const paginacao = validar(esquemaPaginacao, req.query);
    return recursos.banco.listarUsuariosSemOperador(contexto(req).ator, paginacao);
  });

  escopo.get('/usuarios/:id', { preHandler }, async (req) => {
    const { id } = validar(esquemaId, req.params);
    const operador = await recursos.banco.operador(contexto(req).ator, id);
    if (operador === undefined) throw naoEncontrado();
    return operador;
  });
}
