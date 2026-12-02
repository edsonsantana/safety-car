import type { FastifyInstance } from 'fastify';

import { contexto, exigeAlgumaPermissao, exigeOtpRecente, exigePermissao } from '../acesso.ts';
import { JA_DECIDIDO, NAO_ENCONTRADO } from '../erros.ts';
import type { RecursosCentral } from '../plugin.ts';
import {
  corpoJson,
  esquemaDecisao,
  esquemaFiltroDefinicoes,
  esquemaId,
  esquemaPedidoDefinicao,
  esquemaSimulacaoDefinicao,
  naoEncontrado,
  validar,
} from './esquemas.ts';
import { PERMISSAO_APROVAR, PERMISSAO_SOLICITAR } from './escritas-reajustes.ts';
import { comSobrescritas, valorOuRecusa } from './respostas.ts';

/**
 * Corpo de até 32 KiB, SÓ em POST /central/definicoes e POST /central/definicoes/simulacao (um
 * lote de até 100 itens). As outras rotas da Central ficam nos 8 KiB do parser do módulo: no
 * Fastify 5, o bodyLimit da rota vence o do parser (lib/content-type-parser.js).
 *
 * O corpo é lido ANTES do token (o tamanho é conferido na leitura, como em toda a Central): um
 * cliente sem token pode fazer o servidor ler até 32 KiB nestas duas rotas antes do 401.
 */
export const LIMITE_CORPO_DEFINICAO = 32 * 1024;

/**
 * Definição da primeira tarifa (etapa 6b), pelas funções da 0017.
 *
 * Escritas (★: permissão → OTP recente → 415 → 400 → transação com a função do banco):
 * - POST /central/definicoes                    solicitar_reajuste_taxa        → 201
 * - POST /central/definicoes/:id/aprovacao      aprovar_reajuste_taxa          → 200
 * - POST /central/definicoes/:id/rejeicao       aprovar_reajuste_taxa          → 204
 * - POST /central/definicoes/:id/cancelamento   solicitar OU aprovar           → 204
 *
 * Só leitura (sem OTP recente; consomem o limite de LEITURA):
 * - POST /central/definicoes/simulacao          solicitar OU aprovar           → 200
 * - GET  /central/definicoes/:id/simulacao      solicitar OU aprovar           → 200
 * - GET  /central/definicoes                    solicitar OU aprovar           → 200 (página)
 * - GET  /central/definicoes/:id                solicitar OU aprovar           → 200
 * - GET  /central/regioes                       solicitar OU aprovar           → 200 (0024)
 *   {"itens":[{"codigo","nome","ufs":[...]}]}: o atalho de região do lote (pendência 31).
 *
 * Quem pediu nunca aprova nem rejeita: o banco recusa com SC017 (403 acao_sobre_si_mesmo), sem
 * exceção. A aprovação é IRREVERSÍVEL (as regras ficam definidas; depois, só por reajuste).
 */
export function rotasDefinicoes(escopo: FastifyInstance, recursos: RecursosCentral): void {
  const banco = recursos.banco;
  const otp = exigeOtpRecente(recursos.acr, recursos.otpRecenteSegundos, recursos.agora);
  const solicitarOuAprovar = exigeAlgumaPermissao(banco, [PERMISSAO_SOLICITAR, PERMISSAO_APROVAR]);
  const leitura = { preHandler: [recursos.sessao, solicitarOuAprovar] };

  // GET: sem OTP recente e no limite de leitura (o padrão do método).
  escopo.get('/regioes', leitura, async (req) => ({
    itens: await banco.listarRegioes(contexto(req).ator),
  }));

  escopo.get('/definicoes', leitura, async (req) => {
    const filtro = validar(esquemaFiltroDefinicoes, req.query);
    return banco.listarDefinicoes(contexto(req).ator, filtro);
  });

  escopo.get('/definicoes/:id', leitura, async (req) => {
    const { id } = validar(esquemaId, req.params);
    const definicao = await banco.definicao(contexto(req).ator, id);
    if (definicao === undefined) throw naoEncontrado();
    return definicao;
  });

  escopo.post(
    '/definicoes/simulacao',
    {
      preHandler: [recursos.sessao, solicitarOuAprovar],
      bodyLimit: LIMITE_CORPO_DEFINICAO,
      // Só leitura: consome o limite de leitura, não as 20 escritas por minuto.
      config: { limiteCentral: 'leitura' },
    },
    async (req) => {
      const { itens } = validar(esquemaSimulacaoDefinicao, corpoJson(req));
      return banco.simularDefinicao({ ator: contexto(req).ator, itens });
    },
  );

  escopo.get('/definicoes/:id/simulacao', leitura, async (req) => {
    const { id } = validar(esquemaId, req.params);
    // Depois da permissão, o único 22023 da função é "lote inexistente".
    return comSobrescritas(req, banco.simularLoteDefinicao(contexto(req).ator, id), {
      '22023': NAO_ENCONTRADO,
    });
  });

  escopo.post(
    '/definicoes',
    {
      preHandler: [recursos.sessao, exigePermissao(banco, PERMISSAO_SOLICITAR), otp],
      bodyLimit: LIMITE_CORPO_DEFINICAO,
    },
    async (req, reply) => {
      const { itens, motivo } = validar(esquemaPedidoDefinicao, corpoJson(req));
      const criada = await banco.solicitarDefinicao({ ator: contexto(req).ator, itens, motivo });
      return reply.code(201).send(criada);
    },
  );

  const recusasDecisao = { alvo_inexistente: NAO_ENCONTRADO, ja_decidido: JA_DECIDIDO } as const;

  escopo.post(
    '/definicoes/:id/aprovacao',
    { preHandler: [recursos.sessao, exigePermissao(banco, PERMISSAO_APROVAR), otp] },
    async (req) => {
      const corpo = corpoJson(req);
      const { id } = validar(esquemaId, req.params);
      const { motivo } = validar(esquemaDecisao, corpo);
      const resultado = await banco.aprovarDefinicao({ ator: contexto(req).ator, id, motivo });
      return valorOuRecusa(resultado, recusasDecisao);
    },
  );

  escopo.post(
    '/definicoes/:id/rejeicao',
    { preHandler: [recursos.sessao, exigePermissao(banco, PERMISSAO_APROVAR), otp] },
    async (req, reply) => {
      const corpo = corpoJson(req);
      const { id } = validar(esquemaId, req.params);
      const { motivo } = validar(esquemaDecisao, corpo);
      const resultado = await banco.rejeitarDefinicao({ ator: contexto(req).ator, id, motivo });
      valorOuRecusa(resultado, recusasDecisao);
      return reply.code(204).send();
    },
  );

  escopo.post(
    '/definicoes/:id/cancelamento',
    // O banco aceita o próprio solicitante ou quem tem aprovar_reajuste_taxa; a API exige uma
    // das duas permissões, como na 6a (pendência 29).
    { preHandler: [recursos.sessao, solicitarOuAprovar, otp] },
    async (req, reply) => {
      const corpo = corpoJson(req);
      const { id } = validar(esquemaId, req.params);
      const { motivo } = validar(esquemaDecisao, corpo);
      const resultado = await banco.cancelarDefinicao({ ator: contexto(req).ator, id, motivo });
      valorOuRecusa(resultado, recusasDecisao);
      return reply.code(204).send();
    },
  );
}
