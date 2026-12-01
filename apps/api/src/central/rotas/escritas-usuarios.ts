import type { FastifyInstance, FastifyRequest } from 'fastify';

import { contexto, exigeOtpRecente, exigePermissao } from '../acesso.ts';
import {
  erroApiDe,
  ErroFuncaoBanco,
  JA_E_OPERADOR,
  NAO_ENCONTRADO,
  OPERADOR_INATIVO,
  PERMISSAO_INVALIDA,
  SITUACAO_JA_APLICADA,
  type Traducao,
} from '../erros.ts';
import type { Recusa, Resultado } from '../escritas.ts';
import type { RecursosCentral } from '../plugin.ts';
import {
  corpoJson,
  esquemaConcessao,
  esquemaId,
  esquemaIdCodigo,
  esquemaMotivo,
  esquemaStatus,
  validar,
} from './esquemas.ts';

/** Permissão exigida em todas as escritas de usuários e permissões. */
export const PERMISSAO_ESCRITA_USUARIOS = 'conceder_permissao';

/** Tamanho máximo do corpo das escritas da Central (motivo de até 500 caracteres escapados). */
export const LIMITE_CORPO_ESCRITA = 8 * 1024;

type Sobrescritas = Readonly<Partial<Record<string, Traducao>>>;

/**
 * SQLSTATE que, nesta rota, tem um sentido só: troca a resposta genérica da tabela por uma
 * específica. O log continua só com a função e o SQLSTATE.
 */
async function comSobrescritas<T>(
  req: FastifyRequest,
  promessa: Promise<T>,
  sobrescritas: Sobrescritas,
): Promise<T> {
  try {
    return await promessa;
  } catch (erro) {
    const traducao = erro instanceof ErroFuncaoBanco ? sobrescritas[erro.sqlstate] : undefined;
    if (erro instanceof ErroFuncaoBanco && traducao !== undefined) {
      req.log.info({ funcao: erro.funcao, sqlstate: erro.sqlstate }, 'banco da Central recusou');
      throw erroApiDe(traducao);
    }
    throw erro;
  }
}

/** Resultado da escrita → valor, ou a resposta da recusa (nesta rota). */
function valorOuRecusa<T>(
  resultado: Resultado<T>,
  respostas: Readonly<Partial<Record<Recusa, Traducao>>>,
): T {
  if (resultado.ok) return resultado.valor;
  const traducao = respostas[resultado.recusa];
  // Recusa não prevista nesta rota é defeito de montagem: 500.
  if (traducao === undefined) throw new Error(`recusa sem resposta: ${resultado.recusa}`);
  throw erroApiDe(traducao);
}

/**
 * Escritas de permissões e operadores (todas ★), com conceder_permissao.
 *
 * Ordem das checagens: sessão (token, acr, ator, limite de escrita) → permissão (403 uniforme)
 * → OTP recente (401 otp_recente_exigido, max_age) → tipo do corpo (415) → corpo e parâmetros
 * (400) → transação com as pré-checagens e a função do banco. Antes do OTP recente, o banco só
 * responde ator_central e operador_tem_permissao: nenhum dado é lido e nada é escrito.
 *
 * - POST /central/usuarios/:id/permissoes                    {codigo, motivo}  → 201
 * - POST /central/usuarios/:id/permissoes/:codigo/revogacao  {motivo}          → 201
 * - POST /central/usuarios/:id/desativacao                   {motivo}          → 204
 * - POST /central/usuarios/:id/ativacao                      {motivo}          → 204
 * - PUT  /central/usuarios/:id/status                        {status, motivo}  → 204
 * - POST /central/usuarios/:id/operador                      {motivo}          → 201
 */
export function rotasEscritasUsuarios(escopo: FastifyInstance, recursos: RecursosCentral): void {
  const preHandler = [
    recursos.sessao,
    exigePermissao(recursos.banco, PERMISSAO_ESCRITA_USUARIOS),
    exigeOtpRecente(recursos.acr, recursos.otpRecenteSegundos, recursos.agora),
  ];
  const banco = recursos.banco;

  escopo.post('/usuarios/:id/permissoes', { preHandler }, async (req, reply) => {
    const corpo = corpoJson(req);
    const { id } = validar(esquemaId, req.params);
    const { codigo, motivo } = validar(esquemaConcessao, corpo);
    const resultado = await banco.concederPermissao({
      ator: contexto(req).ator,
      operador: id,
      codigo,
      motivo,
    });
    const { concessaoId } = valorOuRecusa(resultado, {
      alvo_inexistente: NAO_ENCONTRADO,
      operador_inativo: OPERADOR_INATIVO,
      permissao_inexistente: PERMISSAO_INVALIDA,
    });
    return reply.code(201).send({ concessaoId, codigo });
  });

  escopo.post('/usuarios/:id/permissoes/:codigo/revogacao', { preHandler }, async (req, reply) => {
    const corpo = corpoJson(req);
    const { id, codigo } = validar(esquemaIdCodigo, req.params);
    const { motivo } = validar(esquemaMotivo, corpo);
    const resultado = await banco.revogarPermissao({
      ator: contexto(req).ator,
      operador: id,
      codigo,
      motivo,
    });
    const { revogacaoId } = valorOuRecusa(resultado, {
      alvo_inexistente: NAO_ENCONTRADO,
      // O código está na URL: é um recurso que não existe.
      permissao_inexistente: NAO_ENCONTRADO,
    });
    return reply.code(201).send({ revogacaoId, codigo });
  });

  for (const [caminho, ativo] of [
    ['/usuarios/:id/desativacao', false],
    ['/usuarios/:id/ativacao', true],
  ] as const) {
    escopo.post(caminho, { preHandler }, async (req, reply) => {
      const corpo = corpoJson(req);
      const { id } = validar(esquemaId, req.params);
      const { motivo } = validar(esquemaMotivo, corpo);
      const resultado = await banco.definirOperadorAtivo({
        ator: contexto(req).ator,
        operador: id,
        ativo,
        motivo,
      });
      valorOuRecusa(resultado, {
        alvo_inexistente: NAO_ENCONTRADO,
        situacao_ja_aplicada: SITUACAO_JA_APLICADA,
      });
      return reply.code(204).send();
    });
  }

  escopo.put('/usuarios/:id/status', { preHandler }, async (req, reply) => {
    const corpo = corpoJson(req);
    const { id } = validar(esquemaId, req.params);
    const { status, motivo } = validar(esquemaStatus, corpo);
    const resultado = await comSobrescritas(
      req,
      banco.definirStatusUsuario({ ator: contexto(req).ator, usuario: id, status, motivo }),
      // Com o alvo conferido (operador) e o status validado, o 22023 da função só pode ser
      // "já está nesse status" ou "status atual fora de ativo/suspenso/bloqueado".
      { '22023': SITUACAO_JA_APLICADA },
    );
    valorOuRecusa(resultado, { alvo_inexistente: NAO_ENCONTRADO });
    return reply.code(204).send();
  });

  escopo.post('/usuarios/:id/operador', { preHandler }, async (req, reply) => {
    const corpo = corpoJson(req);
    const { id } = validar(esquemaId, req.params);
    const { motivo } = validar(esquemaMotivo, corpo);
    const resultado = await comSobrescritas(
      req,
      banco.cadastrarOperador({ ator: contexto(req).ator, usuario: id, motivo }),
      // SC001: usuário inexistente ou que não é central (a função não distingue).
      // 23505: outro pedido cadastrou o mesmo operador entre a pré-checagem e a função.
      { SC001: NAO_ENCONTRADO, '23505': JA_E_OPERADOR },
    );
    valorOuRecusa(resultado, { ja_e_operador: JA_E_OPERADOR });
    return reply.code(201).send({ id });
  });
}
