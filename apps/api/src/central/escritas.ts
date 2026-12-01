import { emTransacao, executar, type Executor, type PoolCentral } from './banco.ts';

/**
 * Escritas da Central (etapa 5): permissões e operadores.
 *
 * Cada escrita é UMA transação, pelo pool do safetycar_central: pré-checagens de leitura e, se
 * passarem, a função SECURITY DEFINER do banco (0014, 0016, 0020). Nada de INSERT nem UPDATE
 * direto. O ator vem sempre do contexto da requisição (ator_central do sub do token).
 *
 * As pré-checagens só servem para responder com a mensagem certa (404, 409) nos casos em que o
 * SQLSTATE da função é ambíguo ou falta (pendências 24 a 26, em docs/BANCO_DE_DADOS.md). Quem
 * garante a regra é a função: numa corrida, vale o erro que ela levantar.
 *
 * O motivo é texto livre e vai para o histórico e para a auditoria (pelas próprias funções). Não
 * pode ter dado pessoal, e nunca é logado: só o nome da função e o SQLSTATE vão para o log.
 */

/** Recusa das pré-checagens; a rota a traduz em HTTP. Nada é gravado. */
export type Recusa =
  | 'alvo_inexistente'
  | 'operador_inativo'
  | 'permissao_inexistente'
  | 'situacao_ja_aplicada'
  | 'ja_e_operador'
  /** Lote ou pedido que já tem decisão (aprovado, rejeitado ou cancelado). */
  | 'ja_decidido'
  /** Parâmetro sensível pelo caminho direto, ou comum por pedido (6c). */
  | 'caminho_incorreto'
  /** Valor igual ao vigente (6c). */
  | 'nada_a_alterar';

export type Resultado<T = undefined> = { ok: true; valor: T } | { ok: false; recusa: Recusa };

export interface EntradaPermissao {
  ator: string;
  operador: string;
  codigo: string;
  motivo: string;
}

export interface EscritasCentral {
  /** conceder_permissao (0016). */
  concederPermissao(entrada: EntradaPermissao): Promise<Resultado<{ concessaoId: string }>>;
  /** revogar_permissao (0016). */
  revogarPermissao(entrada: EntradaPermissao): Promise<Resultado<{ revogacaoId: string }>>;
  /** definir_operador_ativo (0016). */
  definirOperadorAtivo(entrada: {
    ator: string;
    operador: string;
    ativo: boolean;
    motivo: string;
  }): Promise<Resultado>;
  /** definir_status_usuario_central (0020), só para quem é operador. */
  definirStatusUsuario(entrada: {
    ator: string;
    usuario: string;
    status: string;
    motivo: string;
  }): Promise<Resultado>;
  /** cadastrar_operador (0014): um usuário central que já existe passa a ser operador. */
  cadastrarOperador(entrada: { ator: string; usuario: string; motivo: string }): Promise<Resultado>;
}

const ok = <T>(valor: T): Resultado<T> => ({ ok: true, valor });
const recusa = (motivo: Recusa): { ok: false; recusa: Recusa } => ({ ok: false, recusa: motivo });
const confirmar = (resultado: Resultado<unknown>) => resultado.ok;

/** Situação do operador (operador_central); undefined se o id não é operador. */
async function operador(conexao: Executor, id: string): Promise<{ ativo: boolean } | undefined> {
  const [linha] = await executar<{ ativo: boolean }>(
    conexao,
    'operador_central',
    'SELECT ativo FROM operador_central WHERE usuario_id = $1::uuid',
    [id],
  );
  return linha;
}

async function permissaoExiste(conexao: Executor, codigo: string): Promise<boolean> {
  const linhas = await executar(
    conexao,
    'permissao_central',
    'SELECT 1 FROM permissao_central WHERE codigo = $1::text',
    [codigo],
  );
  return linhas.length > 0;
}

/** Id devolvido pela função (uuid NOT NULL nas funções da 0016). */
function idDe(linhas: { id: string | null }[], funcao: string): string {
  const id = linhas[0]?.id;
  if (typeof id !== 'string') throw new Error(`${funcao} não devolveu id`);
  return id;
}

export function criarEscritasCentral(executor: PoolCentral): EscritasCentral {
  return {
    concederPermissao({ ator, operador: alvo, codigo, motivo }) {
      return emTransacao(
        executor,
        async (conexao) => {
          const situacao = await operador(conexao, alvo);
          if (situacao === undefined) return recusa('alvo_inexistente');
          // Alvo inativo: o trigger levantaria SC016, o mesmo código de "ator sem permissão".
          if (!situacao.ativo) return recusa('operador_inativo');
          if (!(await permissaoExiste(conexao, codigo))) return recusa('permissao_inexistente');
          const linhas = await executar<{ id: string | null }>(
            conexao,
            'conceder_permissao',
            'SELECT conceder_permissao($1::uuid, $2::uuid, $3::text, $4::text) AS id',
            [ator, alvo, codigo, motivo],
          );
          return ok({ concessaoId: idDe(linhas, 'conceder_permissao') });
        },
        confirmar,
      );
    },

    revogarPermissao({ ator, operador: alvo, codigo, motivo }) {
      return emTransacao(
        executor,
        async (conexao) => {
          // Operador inativo também pode ter a permissão revogada (só reduz poder).
          if ((await operador(conexao, alvo)) === undefined) return recusa('alvo_inexistente');
          if (!(await permissaoExiste(conexao, codigo))) return recusa('permissao_inexistente');
          const linhas = await executar<{ id: string | null }>(
            conexao,
            'revogar_permissao',
            'SELECT revogar_permissao($1::uuid, $2::uuid, $3::text, $4::text) AS id',
            [ator, alvo, codigo, motivo],
          );
          return ok({ revogacaoId: idDe(linhas, 'revogar_permissao') });
        },
        confirmar,
      );
    },

    definirOperadorAtivo({ ator, operador: alvo, ativo, motivo }) {
      return emTransacao(
        executor,
        async (conexao) => {
          const situacao = await operador(conexao, alvo);
          if (situacao === undefined) return recusa('alvo_inexistente');
          // A função não recusa a repetição (gravaria o evento de novo): a API recusa antes.
          // Sobre si mesmo, a decisão fica com a função (SC017), que vem antes de tudo nela.
          if (alvo !== ator && situacao.ativo === ativo) return recusa('situacao_ja_aplicada');
          await executar(
            conexao,
            'definir_operador_ativo',
            'SELECT definir_operador_ativo($1::uuid, $2::uuid, $3::boolean, $4::text)',
            [ator, alvo, ativo, motivo],
          );
          return ok(undefined);
        },
        confirmar,
      );
    },

    definirStatusUsuario({ ator, usuario, status, motivo }) {
      return emTransacao(
        executor,
        async (conexao) => {
          // Só operadores: a Central não lê `usuario` e não enxerga os demais (pendência 23).
          if ((await operador(conexao, usuario)) === undefined) return recusa('alvo_inexistente');
          await executar(
            conexao,
            'definir_status_usuario_central',
            'SELECT definir_status_usuario_central($1::uuid, $2::uuid, $3::text, $4::text)',
            [ator, usuario, status, motivo],
          );
          return ok(undefined);
        },
        confirmar,
      );
    },

    cadastrarOperador({ ator, usuario, motivo }) {
      return emTransacao(
        executor,
        async (conexao) => {
          if ((await operador(conexao, usuario)) !== undefined) return recusa('ja_e_operador');
          await executar(
            conexao,
            'cadastrar_operador',
            'SELECT cadastrar_operador($1::uuid, $2::uuid, $3::text)',
            [ator, usuario, motivo],
          );
          return ok(undefined);
        },
        confirmar,
      );
    },
  };
}
