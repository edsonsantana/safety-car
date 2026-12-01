import type { FastifyRequest } from 'fastify';

import { erroApiDe, ErroFuncaoBanco, type Traducao } from '../erros.ts';
import type { Recusa, Resultado } from '../escritas.ts';

/** Sobrescritas de SQLSTATE válidas numa rota. */
export type Sobrescritas = Readonly<Partial<Record<string, Traducao>>>;

/**
 * SQLSTATE que, numa rota, tem um sentido só: troca a resposta genérica da tabela por uma
 * específica. O log continua só com a função e o SQLSTATE.
 */
export async function comSobrescritas<T>(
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
export function valorOuRecusa<T>(
  resultado: Resultado<T>,
  respostas: Readonly<Partial<Record<Recusa, Traducao>>>,
): T {
  if (resultado.ok) return resultado.valor;
  const traducao = respostas[resultado.recusa];
  // Recusa não prevista nesta rota é defeito de montagem: 500.
  if (traducao === undefined) throw new Error(`recusa sem resposta: ${resultado.recusa}`);
  throw erroApiDe(traducao);
}
