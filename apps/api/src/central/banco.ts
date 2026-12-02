import pg from 'pg';

import { ErroPapelBanco } from '../banco.ts';
import type { Config } from '../config.ts';
import { NOME_SERVICO } from '../identidade.ts';
import { ErroFuncaoBanco, sqlstateDe } from './erros.ts';
import { criarDefinicoesCentral, type DefinicoesCentral } from './definicao.ts';
import { criarEscritasCentral, type EscritasCentral } from './escritas.ts';
import { criarReajustesCentral, type ReajustesCentral } from './reajuste.ts';
import { criarLeiturasCentral, type LeiturasCentral } from './leituras.ts';
import { criarParametrosCentral, type ParametrosCentral } from './parametros.ts';

export interface PermissaoVigente {
  codigo: string;
  sensivel: boolean;
}

/**
 * O que o módulo da Central usa do banco, sempre pelo papel safetycar_central.
 * Toda falha vira ErroFuncaoBanco (nome da função + SQLSTATE, sem a mensagem do banco).
 * Interface para os testes trocarem por um falso.
 */
export interface BancoCentral
  extends LeiturasCentral, EscritasCentral, ReajustesCentral, DefinicoesCentral, ParametrosCentral {
  /** usuario.id do operador ativo com este sub (0021); undefined em qualquer outro caso. */
  atorPorSub(keycloakSub: string): Promise<string | undefined>;
  /** O ator tem a permissão agora? (operador_tem_permissao, 0014). */
  temPermissao(ator: string, permissao: string): Promise<boolean>;
  /** Permissões efetivas do ator, em ordem de código. */
  permissoesVigentes(ator: string): Promise<PermissaoVigente[]>;
  /** Evento central_acesso (0016). */
  registrarAcesso(ator: string): Promise<void>;
  encerrar(): Promise<void>;
}

/** Pool ou cliente avulso. */
export interface Executor {
  query<R extends pg.QueryResultRow>(texto: string, valores: unknown[]): Promise<pg.QueryResult<R>>;
}

/** O pool: além de consultar, empresta uma conexão exclusiva para as transações das escritas. */
export interface PoolCentral extends Executor {
  /** Opcional só para os testes de leitura, que passam um executor simples. */
  connect?(): Promise<Conexao>;
}

/** Conexão exclusiva do pool; release(true) a descarta em vez de devolvê-la. */
export interface Conexao extends Executor {
  release(descartar?: boolean): void;
}

/**
 * Transação única: BEGIN, fn e COMMIT na mesma conexão. Qualquer erro (do banco ou da própria
 * fn) desfaz tudo com ROLLBACK; se o ROLLBACK também falhar, a conexão é descartada. `confirmar`
 * decide, pelo resultado, entre COMMIT e ROLLBACK (uma recusa das pré-checagens não grava nada).
 */
export async function emTransacao<T>(
  executor: PoolCentral,
  fn: (conexao: Executor) => Promise<T>,
  confirmar: (resultado: T) => boolean = () => true,
): Promise<T> {
  if (executor.connect === undefined) throw new Error('executor da Central sem connect()');
  let conexao: Conexao;
  try {
    conexao = await executor.connect();
  } catch (erro) {
    throw new ErroFuncaoBanco('connect', sqlstateDe(erro));
  }
  let descartar = false;
  try {
    await executar(conexao, 'BEGIN', 'BEGIN', []);
    const resultado = await fn(conexao);
    if (confirmar(resultado)) await executar(conexao, 'COMMIT', 'COMMIT', []);
    else await executar(conexao, 'ROLLBACK', 'ROLLBACK', []);
    return resultado;
  } catch (erro) {
    try {
      await conexao.query('ROLLBACK', []);
    } catch {
      descartar = true;
    }
    throw erro;
  } finally {
    conexao.release(descartar);
  }
}

/** Executa e, em caso de erro, troca o erro do pg por ErroFuncaoBanco (sem mensagem nem detalhe). */
export async function executar<R extends pg.QueryResultRow>(
  executor: Executor,
  funcao: string,
  texto: string,
  valores: unknown[],
): Promise<R[]> {
  try {
    return (await executor.query<R>(texto, valores)).rows;
  } catch (erro) {
    throw new ErroFuncaoBanco(funcao, sqlstateDe(erro));
  }
}

export function criarBancoCentral(
  executor: PoolCentral,
  encerrar: () => Promise<void> = () => Promise.resolve(),
): BancoCentral {
  return {
    ...criarLeiturasCentral(executor),
    ...criarEscritasCentral(executor),
    ...criarReajustesCentral(executor),
    ...criarDefinicoesCentral(executor),
    ...criarParametrosCentral(executor),
    async atorPorSub(keycloakSub) {
      const linhas = await executar<{ ator: string | null }>(
        executor,
        'ator_central',
        'SELECT ator_central($1::uuid) AS ator',
        [keycloakSub],
      );
      return linhas[0]?.ator ?? undefined;
    },
    async temPermissao(ator, permissao) {
      const linhas = await executar<{ tem: boolean }>(
        executor,
        'operador_tem_permissao',
        'SELECT operador_tem_permissao($1::uuid, $2) AS tem',
        [ator, permissao],
      );
      return linhas[0]?.tem === true;
    },
    permissoesVigentes(ator) {
      // ler_permissoes_ator (0022): as efetivas do próprio ator, em ordem de código.
      return executar<PermissaoVigente>(
        executor,
        'ler_permissoes_ator',
        'SELECT codigo, sensivel FROM ler_permissoes_ator($1::uuid)',
        [ator],
      );
    },
    async registrarAcesso(ator) {
      await executar(
        executor,
        'registrar_acesso_central',
        'SELECT registrar_acesso_central($1::uuid)',
        [ator],
      );
    },
    encerrar,
  };
}

/** Pool do safetycar_central: separado do pool do app, menor e com lock_timeout. */
export function criarPoolCentral(config: Config['central']['banco']): pg.Pool {
  return new pg.Pool({
    host: config.host,
    port: config.porta,
    database: config.nome,
    user: config.usuario,
    password: config.senha,
    application_name: `${NOME_SERVICO}-central`,
    max: 5,
    connectionTimeoutMillis: 2_000,
    idleTimeoutMillis: 30_000,
    statement_timeout: 5_000,
    // As aprovações esperam advisory lock e FOR UPDATE: melhor 409 "tente novamente" do que
    // estourar o statement_timeout.
    lock_timeout: 3_000,
  });
}

/** Sentinela da 0022: a API nova lê só pelas funções ler_*; sem ela, não sobe. */
export const SENTINELA_0022 =
  'ler_reajustes(uuid, integer, integer, text, timestamptz, timestamptz)';

/**
 * Sentinela da 0024: GET /central/regioes lê por ler_regioes, e a decisão de parâmetro sensível
 * passa a exigir aprovar_alteracao_parametro (as rotas já pré-conferem a permissão nova). Sem a
 * 0024, as rotas de decisão negariam a todos e as regiões dariam 500: a API não sobe.
 */
export const SENTINELA_0024 = 'ler_regioes(uuid)';

/**
 * Confere, na subida, o papel do pool da Central: é o safetycar_central, sem superusuário nem
 * DDL, continua sem ler usuario, já executa ator_central (0021), as leituras ler_* (0022, pela
 * sentinela ler_reajustes) e ler_regioes (0024). NÃO confere a ausência de SELECT direto: isso é
 * da 0023, aplicada depois da API da 0022 (ordem de deploy 0022 → API → 0023), e fica nos testes
 * de banco.
 */
export async function verificarPapelCentral(pool: Executor): Promise<string> {
  const { rows } = await pool.query<{
    papel: string;
    superusuario: boolean;
    ddl: boolean;
    le_usuario: boolean;
    ator_central: boolean | null;
    leituras_0022: boolean | null;
    leituras_0024: boolean | null;
  }>(
    `SELECT current_user AS papel,
            r.rolsuper AS superusuario,
            has_schema_privilege(current_user, 'public', 'CREATE') AS ddl,
            has_table_privilege(current_user, 'usuario', 'SELECT') AS le_usuario,
            CASE WHEN to_regprocedure('ator_central(uuid)') IS NULL THEN NULL
                 ELSE has_function_privilege(current_user, to_regprocedure('ator_central(uuid)'), 'EXECUTE')
            END AS ator_central,
            CASE WHEN to_regprocedure($1) IS NULL THEN NULL
                 ELSE has_function_privilege(current_user, to_regprocedure($1), 'EXECUTE')
            END AS leituras_0022,
            CASE WHEN to_regprocedure($2) IS NULL THEN NULL
                 ELSE has_function_privilege(current_user, to_regprocedure($2), 'EXECUTE')
            END AS leituras_0024
       FROM pg_roles r
      WHERE r.rolname = current_user`,
    [SENTINELA_0022, SENTINELA_0024],
  );
  const linha = rows[0];
  if (linha === undefined)
    throw new ErroPapelBanco('não foi possível identificar o papel conectado');
  if (linha.papel !== 'safetycar_central') {
    throw new ErroPapelBanco(
      `o pool da Central conectou como "${linha.papel}"; use o safetycar_central`,
    );
  }
  if (linha.superusuario || linha.ddl) {
    throw new ErroPapelBanco(
      'o safetycar_central não pode ser superusuário nem ter DDL no schema public',
    );
  }
  if (linha.le_usuario) {
    throw new ErroPapelBanco('o safetycar_central não deveria ler a tabela usuario (0014 a 0021)');
  }
  if (linha.ator_central !== true) {
    throw new ErroPapelBanco(
      'o safetycar_central não executa ator_central: aplique a migração 0021 (bash db/scripts/migrar.sh)',
    );
  }
  if (linha.leituras_0022 !== true) {
    throw new ErroPapelBanco(
      'o safetycar_central não executa as leituras ler_*: aplique a migração 0022 (bash db/scripts/migrar.sh)',
    );
  }
  if (linha.leituras_0024 !== true) {
    throw new ErroPapelBanco(
      'o safetycar_central não executa ler_regioes: aplique a migração 0024 (bash db/scripts/migrar.sh)',
    );
  }
  return linha.papel;
}
