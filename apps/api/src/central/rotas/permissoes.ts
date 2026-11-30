import type { FastifyInstance } from 'fastify';

import { contexto } from '../acesso.ts';
import type { PermissaoVigente } from '../banco.ts';
import type { PermissaoCatalogo } from '../leituras.ts';
import type { RecursosCentral } from '../plugin.ts';

/**
 * Leituras de permissões. Só a sessão da Central (sem permissão específica): o catálogo não tem
 * dado de pessoa (o próprio safetycar_app o lê) e cada operador vê só as próprias permissões.
 *
 * - GET /central/permissoes: as permissões EFETIVAS do ator (o mesmo dado do GET /central/eu).
 * - GET /central/permissoes/catalogo: o catálogo permissao_central, inclusive as inativas.
 */
export function rotasPermissoes(escopo: FastifyInstance, recursos: RecursosCentral): void {
  escopo.get('/permissoes', { preHandler: recursos.sessao }, async (req) => {
    const permissoes = await recursos.banco.permissoesVigentes(contexto(req).ator);
    const itens: PermissaoVigente[] = permissoes.map(({ codigo, sensivel }) => ({
      codigo,
      sensivel,
    }));
    return { itens };
  });

  escopo.get('/permissoes/catalogo', { preHandler: recursos.sessao }, async () => {
    const catalogo = await recursos.banco.catalogoPermissoes();
    const itens: PermissaoCatalogo[] = catalogo.map(
      ({ codigo, nome, descricao, sensivel, ativo }) => ({
        codigo,
        nome,
        descricao,
        sensivel,
        ativo,
      }),
    );
    return { itens };
  });
}
