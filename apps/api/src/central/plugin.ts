import type { FastifyInstance, FastifyRequest } from 'fastify';

import type { VerificadorToken } from '../autenticacao.ts';
import { corpoErro, responderErro } from '../erros.ts';
import { exigeSessaoCentral, limiteExcedido } from './acesso.ts';
import type { BancoCentral } from './banco.ts';
import { erroApiDe, ErroFuncaoBanco, traduzir } from './erros.ts';
import { criarLimites, criarPseudonimo, type Limites } from './limite.ts';
import { rotasDefinicoes } from './rotas/definicoes.ts';
import { rotaEu } from './rotas/eu.ts';
import { rotasParametros } from './rotas/parametros.ts';
import { rotasEscritasReajustes } from './rotas/escritas-reajustes.ts';
import { LIMITE_CORPO_ESCRITA, rotasEscritasUsuarios } from './rotas/escritas-usuarios.ts';
import { rotasPermissoes } from './rotas/permissoes.ts';
import { rotasReajustes } from './rotas/reajustes.ts';
import { rotaSessao } from './rotas/sessao.ts';
import { rotasUsuarios } from './rotas/usuarios.ts';
import { SessoesRegistradas } from './sessoes.ts';

export interface OpcoesCentral {
  banco: BancoCentral;
  /** Verificador com o azp do client da Central (nunca o do app). */
  verificador: VerificadorToken;
  /** Único acr aceito (nível 2: senha + OTP). */
  acr: string;
  /** Idade máxima do auth_time nas ações sensíveis (★). */
  otpRecenteSegundos: number;
  /** Relógio em ms (os testes o controlam). */
  agora?: () => number;
  /** Limites prontos (os testes passam valores menores). */
  limites?: Limites;
}

/** O que as rotas da Central recebem. */
export interface RecursosCentral {
  banco: BancoCentral;
  acr: string;
  otpRecenteSegundos: number;
  agora: () => number;
  sessoes: SessoesRegistradas;
  /** preHandler de sessão (token, acr, ator e limite por ator). */
  sessao: (req: FastifyRequest) => Promise<void>;
}

/**
 * Módulo da Central, sob /central (encapsulado: hooks e tratamento de erros valem só aqui).
 * - Toda resposta: cache-control no-store.
 * - Limite por IP pseudonimizado para respostas 401 e 403; atingido, o IP recebe 429 antes de o
 *   token ser lido. Os limites ficam em memória: valem para uma instância.
 * - Falha de banco: só a função e o SQLSTATE vão para o log; a resposta é a da tabela de tradução.
 */
export function registrarCentral(app: FastifyInstance, opcoes: OpcoesCentral): void {
  const agora = opcoes.agora ?? Date.now;
  const limites = opcoes.limites ?? criarLimites(agora);
  const pseudonimo = criarPseudonimo();

  void app.register(
    (escopo, _opcoes, pronto) => {
      // request.central é decorado no app.ts (null até exigeSessaoCentral preencher).
      escopo.setErrorHandler((erro, req, reply) => {
        if (erro instanceof ErroFuncaoBanco) {
          const traducao = traduzir(erro.sqlstate);
          const dados = { funcao: erro.funcao, sqlstate: erro.sqlstate };
          if (traducao.status >= 500) req.log.error(dados, 'falha no banco da Central');
          else req.log.info(dados, 'banco da Central recusou');
          return responderErro(erroApiDe(traducao), req, reply);
        }
        return responderErro(erro, req, reply);
      });

      // Corpo guardado como TEXTO, sem interpretar, qualquer que seja o tipo: o tipo (415) e o
      // JSON (400) são conferidos no handler (corpoJson), depois da sessão, da permissão e do
      // OTP recente. Com os parsers padrão, isso aconteceria antes dos preHandlers, e o erro do
      // JSON.parse (que repete um trecho do corpo, e portanto do motivo) iria para o log.
      // O tamanho continua barrado aqui (413), antes de tudo.
      escopo.removeAllContentTypeParsers();
      escopo.addContentTypeParser(
        '*',
        { parseAs: 'string', bodyLimit: LIMITE_CORPO_ESCRITA },
        (_req, corpo, pronto) => {
          pronto(null, corpo);
        },
      );

      escopo.addHook('onRequest', async (req, reply) => {
        void reply.header('cache-control', 'no-store');
        const espera = limites.falhas.excedido(pseudonimo(req.ip));
        if (espera > 0) throw limiteExcedido(espera);
      });

      // Caminho inexistente sob /central: o 404 padrão, também com no-store (o onRequest acima
      // só vale para as rotas deste escopo).
      escopo.setNotFoundHandler((_req, reply) =>
        reply
          .code(404)
          .header('cache-control', 'no-store')
          .send(corpoErro('nao_encontrado', 'Recurso não encontrado.')),
      );

      escopo.addHook('onResponse', async (req, reply) => {
        if (reply.statusCode === 401 || reply.statusCode === 403) {
          limites.falhas.consumir(pseudonimo(req.ip));
        }
      });

      const recursos: RecursosCentral = {
        banco: opcoes.banco,
        acr: opcoes.acr,
        otpRecenteSegundos: opcoes.otpRecenteSegundos,
        agora,
        sessoes: new SessoesRegistradas(agora),
        sessao: exigeSessaoCentral({
          verificador: opcoes.verificador,
          banco: opcoes.banco,
          acr: opcoes.acr,
          limites,
        }),
      };
      rotaEu(escopo, recursos);
      rotaSessao(escopo, recursos);
      rotasPermissoes(escopo, recursos);
      rotasUsuarios(escopo, recursos);
      rotasEscritasUsuarios(escopo, recursos);
      rotasReajustes(escopo, recursos);
      rotasEscritasReajustes(escopo, recursos);
      rotasDefinicoes(escopo, recursos);
      rotasParametros(escopo, recursos);
      pronto();
    },
    { prefix: '/central' },
  );
}
