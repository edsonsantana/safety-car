-- 26 — Funções de leitura da Central (0022 e ler_regioes, 0024), como safetycar_migrator: catálogo e privilégios.
-- Cada ler_* é SECURITY DEFINER, STABLE, com search_path fixo e dono safetycar_migrator, e só o
-- safetycar_central a executa (nem PUBLIC nem o app). As auxiliares são só do dono.
-- O comportamento (permitido, negado, nulo, inexistente) está em 26_leituras_central.sql;
-- a recusa ao app, em 26_leituras_app.sql.

CREATE TEMP TABLE leituras (assinatura regprocedure PRIMARY KEY);
INSERT INTO leituras VALUES
  ('ler_permissoes_ator(uuid)'),
  ('ler_catalogo_permissoes(uuid)'),
  ('ler_operadores(uuid, integer, integer)'),
  ('ler_operador(uuid, uuid)'),
  ('ler_operador_permissoes(uuid, uuid)'),
  ('ler_usuarios_centrais_sem_operador(uuid, integer, integer)'),
  ('ler_reajustes(uuid, integer, integer, text, timestamptz, timestamptz)'),
  ('ler_reajuste(uuid, uuid)'),
  ('ler_reajuste_regras(uuid, uuid)'),
  ('ler_definicoes(uuid, integer, integer, text, timestamptz, timestamptz)'),
  ('ler_definicao(uuid, uuid)'),
  ('ler_definicao_itens(uuid, uuid)'),
  ('ler_definicao_regras(uuid, uuid)'),
  ('ler_parametros(uuid)'),
  ('ler_parametro_historico(uuid, text, integer, integer)'),
  ('ler_parametro_alteracoes(uuid, integer, integer, text, text, timestamptz, timestamptz)'),
  ('ler_parametro_alteracao(uuid, uuid)'),
  ('ler_parametro_valor(uuid, uuid)'),
  ('ler_regioes(uuid)');                   -- 0024

SELECT pg_temp.confere(
  (SELECT count(*) FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'ler\_%') = 19
  AND NOT EXISTS (SELECT 1 FROM pg_proc p
                   WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'ler\_%'
                     AND p.oid NOT IN (SELECT assinatura FROM leituras)),
  'há exatamente as 19 funções ler_* (18 da 0022 e ler_regioes da 0024)');

-- Uma verificação por função e por propriedade (19 × 7).
SELECT pg_temp.confere(p.prosecdef, format('%s é SECURITY DEFINER', l.assinatura))
  FROM leituras l JOIN pg_proc p ON p.oid = l.assinatura ORDER BY l.assinatura::text;
SELECT pg_temp.confere('search_path=public, pg_temp' = ANY (p.proconfig),
                       format('%s tem search_path fixo (public, pg_temp)', l.assinatura))
  FROM leituras l JOIN pg_proc p ON p.oid = l.assinatura ORDER BY l.assinatura::text;
SELECT pg_temp.confere(p.provolatile = 's', format('%s é STABLE (não escreve)', l.assinatura))
  FROM leituras l JOIN pg_proc p ON p.oid = l.assinatura ORDER BY l.assinatura::text;
SELECT pg_temp.confere(pg_get_userbyid(p.proowner) = 'safetycar_migrator',
                       format('%s tem dono safetycar_migrator', l.assinatura))
  FROM leituras l JOIN pg_proc p ON p.oid = l.assinatura ORDER BY l.assinatura::text;
SELECT pg_temp.confere(has_function_privilege('safetycar_central', l.assinatura, 'EXECUTE'),
                       format('safetycar_central executa %s', l.assinatura))
  FROM leituras l ORDER BY l.assinatura::text;
SELECT pg_temp.confere(NOT has_function_privilege('safetycar_app', l.assinatura, 'EXECUTE'),
                       format('safetycar_app não executa %s', l.assinatura))
  FROM leituras l ORDER BY l.assinatura::text;
SELECT pg_temp.confere(
         NOT EXISTS (SELECT 1 FROM pg_proc p, aclexplode(p.proacl) a
                      WHERE p.oid = l.assinatura AND a.grantee = 0),
         format('%s não tem EXECUTE para PUBLIC', l.assinatura))
  FROM leituras l ORDER BY l.assinatura::text;

-- As leituras não recebem nenhum texto livre que vire SQL: só uuid, inteiros, text de filtro
-- (situação, chave) e instantes. Nenhuma devolve motivo de concessão ou revogação.
SELECT pg_temp.confere(
  NOT EXISTS (SELECT 1 FROM leituras l JOIN pg_proc p ON p.oid = l.assinatura
               WHERE p.proargnames && ARRAY['motivo_concessao', 'motivo_revogacao']),
  'nenhuma leitura devolve motivo de concessão ou de revogação de permissão');
SELECT pg_temp.confere(
  (SELECT array_agg(p.proname::text ORDER BY p.proname) FROM leituras l JOIN pg_proc p ON p.oid = l.assinatura
    WHERE 'email' = ANY (p.proargnames))
  = ARRAY['ler_operador', 'ler_operadores', 'ler_usuarios_centrais_sem_operador'],
  'e-mail só nas três leituras de operadores e usuários (que exigem conceder_permissao)');

-- Auxiliares: só o dono (são chamadas de dentro das funções SECURITY DEFINER).
SELECT pg_temp.confere(
  NOT has_function_privilege('safetycar_central', f, 'EXECUTE')
  AND NOT has_function_privilege('safetycar_app', f, 'EXECUTE'),
  format('auxiliar %s: nem a Central nem o app executam', f))
  FROM unnest(ARRAY['exige_paginacao(integer, integer)'::regprocedure,
                    'exige_situacao_filtro(text)'::regprocedure,
                    'exige_leitura_parametros(uuid)'::regprocedure]) AS f;

-- As funções redefinidas na 0022 continuam com os privilégios de antes.
SELECT pg_temp.confere(
  has_function_privilege('safetycar_central', f, 'EXECUTE')
  AND NOT has_function_privilege('safetycar_app', f, 'EXECUTE'),
  format('%s continua só da Central', f))
  FROM unnest(ARRAY['cancelar_reajuste_taxa(uuid, uuid, text)'::regprocedure,
                    'cancelar_definicao_taxa(uuid, uuid, text)'::regprocedure,
                    'cancelar_alteracao_parametro(uuid, uuid, text)'::regprocedure,
                    'definir_operador_ativo(uuid, uuid, boolean, text)'::regprocedure,
                    'definir_status_usuario_central(uuid, uuid, text, text)'::regprocedure]) AS f;
