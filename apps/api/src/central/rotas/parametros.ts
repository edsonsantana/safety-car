import type { FastifyInstance } from 'fastify';

import { contexto, exigeAlgumaPermissao, exigeOtpRecente, exigePermissao } from '../acesso.ts';
import { CAMINHO_INCORRETO, JA_DECIDIDO, NADA_A_ALTERAR, NAO_ENCONTRADO } from '../erros.ts';
import { PERMISSAO_APROVAR_PARAMETRO, PERMISSAO_PARAMETROS } from '../parametros.ts';
import type { RecursosCentral } from '../plugin.ts';
import {
  corpoJson,
  esquemaAlteracaoDireta,
  esquemaChave,
  esquemaDecisao,
  esquemaFiltroAlteracoes,
  esquemaId,
  esquemaPaginacao,
  esquemaPedidoParametro,
  naoEncontrado,
  validar,
} from './esquemas.ts';
import { PERMISSAO_APROVAR, PERMISSAO_SOLICITAR } from './escritas-reajustes.ts';
import { valorOuRecusa } from './respostas.ts';

/**
 * Parâmetros de negócio (etapa 6c), pelas funções da 0018.
 *
 * Leituras (sem OTP recente):
 * - GET /central/parametros                        administrar_parametros, aprovar_alteracao_
 *   parametro, solicitar OU aprovar reajuste (quem pede reajuste precisa ver o limite de
 *   variação). pedidoEmAberto é booleano: o id do pedido só sai nas rotas abaixo.
 * - GET /central/parametros/:chave/historico       administrar_parametros OU aprovar_alteracao_parametro
 * - GET /central/parametro-alteracoes              administrar_parametros OU aprovar_alteracao_parametro
 * - GET /central/parametro-alteracoes/:id          administrar_parametros OU aprovar_alteracao_parametro
 *
 * Escritas (★: permissão → OTP recente → 415 → 400 → transação com a função do banco):
 * - PUT  /central/parametros/:chave                 administrar_parametros, comum, direto  → 200
 * - POST /central/parametro-alteracoes              administrar_parametros, sensível       → 201
 * - POST /central/parametro-alteracoes/:id/aprovacao     aprovar_alteracao_parametro (0024) → 200
 * - POST /central/parametro-alteracoes/:id/rejeicao      aprovar_alteracao_parametro (0024) → 204
 * - POST /central/parametro-alteracoes/:id/cancelamento  administrar_parametros             → 204
 *
 * Os pedidos ficam em /central/parametro-alteracoes, e não em /central/parametros/alteracoes,
 * para que nenhuma chave de parâmetro colida com um segmento fixo da rota.
 * Quem pede nunca aprova nem rejeita, mesmo com as duas permissões: o banco recusa com SC017
 * (403 acao_sobre_si_mesmo). Quem só decide não cancela (rejeita).
 */
export function rotasParametros(escopo: FastifyInstance, recursos: RecursosCentral): void {
  const banco = recursos.banco;
  const otp = exigeOtpRecente(recursos.acr, recursos.otpRecenteSegundos, recursos.agora);
  const administrar = exigePermissao(banco, PERMISSAO_PARAMETROS);
  const leitura = {
    preHandler: [
      recursos.sessao,
      exigeAlgumaPermissao(banco, [PERMISSAO_PARAMETROS, PERMISSAO_APROVAR_PARAMETRO]),
    ],
  };
  const escrita = { preHandler: [recursos.sessao, administrar, otp] };
  const decisao = {
    preHandler: [recursos.sessao, exigePermissao(banco, PERMISSAO_APROVAR_PARAMETRO), otp],
  };

  escopo.get(
    '/parametros',
    {
      preHandler: [
        recursos.sessao,
        exigeAlgumaPermissao(banco, [
          PERMISSAO_PARAMETROS,
          PERMISSAO_APROVAR_PARAMETRO,
          PERMISSAO_SOLICITAR,
          PERMISSAO_APROVAR,
        ]),
      ],
    },
    async (req) => ({ itens: await banco.listarParametros(contexto(req).ator) }),
  );

  escopo.get('/parametros/:chave/historico', leitura, async (req) => {
    const { chave } = validar(esquemaChave, req.params);
    const paginacao = validar(esquemaPaginacao, req.query);
    const historico = await banco.historicoParametro(contexto(req).ator, chave, paginacao);
    if (historico === undefined) throw naoEncontrado();
    return historico;
  });

  escopo.get('/parametro-alteracoes', leitura, async (req) => {
    const filtro = validar(esquemaFiltroAlteracoes, req.query);
    return banco.listarAlteracoes(contexto(req).ator, filtro);
  });

  escopo.get('/parametro-alteracoes/:id', leitura, async (req) => {
    const { id } = validar(esquemaId, req.params);
    const alteracao = await banco.alteracao(contexto(req).ator, id);
    if (alteracao === undefined) throw naoEncontrado();
    return alteracao;
  });

  const recusasValor = {
    alvo_inexistente: NAO_ENCONTRADO,
    caminho_incorreto: CAMINHO_INCORRETO,
    nada_a_alterar: NADA_A_ALTERAR,
  } as const;

  escopo.put('/parametros/:chave', escrita, async (req) => {
    const corpo = corpoJson(req);
    const { chave } = validar(esquemaChave, req.params);
    const { valor, motivo, referenciaAlinhamento } = validar(esquemaAlteracaoDireta, corpo);
    const resultado = await banco.alterarParametro({
      ator: contexto(req).ator,
      chave,
      valor,
      motivo,
      referenciaAlinhamento: referenciaAlinhamento ?? null,
    });
    return valorOuRecusa(resultado, recusasValor);
  });

  escopo.post('/parametro-alteracoes', escrita, async (req, reply) => {
    const { chave, valor, motivo, referenciaAlinhamento } = validar(
      esquemaPedidoParametro,
      corpoJson(req),
    );
    const resultado = await banco.solicitarAlteracao({
      ator: contexto(req).ator,
      chave,
      valor,
      motivo,
      referenciaAlinhamento: referenciaAlinhamento ?? null,
    });
    return reply.code(201).send(valorOuRecusa(resultado, recusasValor));
  });

  const recusasDecisao = {
    alvo_inexistente: NAO_ENCONTRADO,
    ja_decidido: JA_DECIDIDO,
    nada_a_alterar: NADA_A_ALTERAR,
  } as const;

  escopo.post('/parametro-alteracoes/:id/aprovacao', decisao, async (req) => {
    const corpo = corpoJson(req);
    const { id } = validar(esquemaId, req.params);
    const { motivo } = validar(esquemaDecisao, corpo);
    const resultado = await banco.aprovarAlteracao({ ator: contexto(req).ator, id, motivo });
    return valorOuRecusa(resultado, recusasDecisao);
  });

  escopo.post('/parametro-alteracoes/:id/rejeicao', decisao, async (req, reply) => {
    const corpo = corpoJson(req);
    const { id } = validar(esquemaId, req.params);
    const { motivo } = validar(esquemaDecisao, corpo);
    const resultado = await banco.rejeitarAlteracao({ ator: contexto(req).ator, id, motivo });
    valorOuRecusa(resultado, recusasDecisao);
    return reply.code(204).send();
  });

  escopo.post('/parametro-alteracoes/:id/cancelamento', escrita, async (req, reply) => {
    const corpo = corpoJson(req);
    const { id } = validar(esquemaId, req.params);
    const { motivo } = validar(esquemaDecisao, corpo);
    const resultado = await banco.cancelarAlteracao({ ator: contexto(req).ator, id, motivo });
    valorOuRecusa(resultado, recusasDecisao);
    return reply.code(204).send();
  });
}
