import type { Resultado } from '../api/cliente.ts';
import type { Eu } from '../api/tipos.ts';
import type { AcessoCentral } from './tipos.ts';

/** Resultado do GET /central/eu → acesso. Do erro, só o status e o código importam. */
export function acessoDoEu(resultado: Resultado<Eu>, agora: Date = new Date()): AcessoCentral {
  if (resultado.ok) return { tipo: 'liberado', eu: resultado.valor, verificadoEm: agora };
  const { erro } = resultado;
  if (erro.status === 403) return { tipo: 'restrito' };
  if (erro.status === 401 && erro.codigo === 'segundo_fator_exigido') {
    return { tipo: 'segundo_fator' };
  }
  // Sem sessão, ou 401 de token mesmo depois da renovação: volta a pedir o login (sem
  // redirecionar sozinho, para não entrar num ciclo de logins).
  if (erro.codigo === 'sem_sessao' || erro.status === 401) return { tipo: 'anonimo' };
  return { tipo: 'indisponivel', erro };
}
