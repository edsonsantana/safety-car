-- 22 — Parâmetros (0018) pelo papel safetycar_central.
-- Preparação como postgres até a linha "-- @como_central"; depois dela, a sessão é safetycar_central.

INSERT INTO usuario (id, keycloak_sub, email, perfil, status) VALUES
  ('00000000-0000-4000-8000-0000000d2b01', gen_random_uuid(), 'par-cen-a@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000d2b02', gen_random_uuid(), 'par-cen-m@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000d2b03', gen_random_uuid(), 'par-cen-n@exemplo.invalid', 'central', 'ativo');
SELECT conceder_permissao_inicial('00000000-0000-4000-8000-0000000d2b01', '[TESTE] administrador');
SELECT cadastrar_operador('00000000-0000-4000-8000-0000000d2b01', o::uuid, '[TESTE] equipe')
  FROM unnest(ARRAY['00000000-0000-4000-8000-0000000d2b02', '00000000-0000-4000-8000-0000000d2b03']) o;
-- M: administrar_parametros e aprovar_alteracao_parametro; N: só aprovar_alteracao_parametro (0024).
SELECT conceder_permissao('00000000-0000-4000-8000-0000000d2b01', o::uuid, p, '[TESTE] parâmetros')
  FROM (VALUES ('00000000-0000-4000-8000-0000000d2b02', 'administrar_parametros'),
               ('00000000-0000-4000-8000-0000000d2b02', 'aprovar_alteracao_parametro'),
               ('00000000-0000-4000-8000-0000000d2b03', 'aprovar_alteracao_parametro')) AS t(o, p);

-- @como_central

SELECT pg_temp.confere(session_user = 'safetycar_central', 'sessão como safetycar_central');
CREATE TEMP TABLE v (k text PRIMARY KEY, id uuid);

-- Desde a 0023, pelas funções ler_* (0022), e não pelas visões e tabelas.
SELECT pg_temp.confere(
  (SELECT count(*) = 2 FROM ler_parametros('00000000-0000-4000-8000-0000000d2b02'))
  AND (SELECT valor = 20 FROM ler_parametros('00000000-0000-4000-8000-0000000d2b02')
        WHERE chave = 'limite_variacao_reajuste'),
  'Central lê os valores vigentes por ler_parametros');
SELECT pg_temp.espera_erro($$SELECT count(*) FROM vw_parametro_vigente$$,
  '42501', 'Central não lê vw_parametro_vigente direto (0023)');
-- parametro_vigente é SECURITY INVOKER e lê parametro e parametro_valor: depois da 0023, chamada
-- direta pela Central dá 42501 (registrado na 0023; a API não a usa).
SELECT pg_temp.espera_erro($$SELECT parametro_vigente('limite_variacao_reajuste')$$,
  '42501', 'parametro_vigente (INVOKER) chamada pela Central: 42501 depois da 0023');
SELECT pg_temp.aceita($$
  SELECT alterar_parametro('00000000-0000-4000-8000-0000000d2b02', 'alerta_documento_dias', 60, '[TESTE] mais antecedência')$$,
  'Central: M altera o alerta (comum)');
INSERT INTO v (k, id)
SELECT 'P', solicitar_alteracao_parametro('00000000-0000-4000-8000-0000000d2b02', 'limite_variacao_reajuste', 22, '[TESTE] ajuste');
SELECT pg_temp.espera_erro($$
  SELECT aprovar_alteracao_parametro('00000000-0000-4000-8000-0000000d2b02', (SELECT id FROM v WHERE k = 'P'), '[TESTE]')$$,
  'SC017', 'Central: M não aprova o próprio pedido, mesmo com aprovar_alteracao_parametro');
SELECT pg_temp.aceita($$
  SELECT aprovar_alteracao_parametro('00000000-0000-4000-8000-0000000d2b03', (SELECT id FROM v WHERE k = 'P'), '[TESTE] de acordo')$$,
  'Central: N, só com aprovar_alteracao_parametro, aprova');
-- O valor mais recente de cada histórico (ler_parametros filtra por now(), o início desta
-- transação, e ainda mostraria os valores antigos).
SELECT pg_temp.confere(
  (SELECT valor = 22 FROM ler_parametro_historico('00000000-0000-4000-8000-0000000d2b02', 'limite_variacao_reajuste', 1, 0))
  AND (SELECT valor = 60 FROM ler_parametro_historico('00000000-0000-4000-8000-0000000d2b02', 'alerta_documento_dias', 1, 0))
  AND (SELECT situacao = 'aprovado'
         FROM ler_parametro_alteracao('00000000-0000-4000-8000-0000000d2b02', (SELECT id FROM v WHERE k = 'P'))),
  'Central: limite 22, alerta 60, pedido aprovado (pelas funções ler_*)');
SELECT pg_temp.confere(
  (SELECT DISTINCT total FROM ler_parametro_historico('00000000-0000-4000-8000-0000000d2b02', 'limite_variacao_reajuste', 20, 0))
  + (SELECT DISTINCT total FROM ler_parametro_historico('00000000-0000-4000-8000-0000000d2b02', 'alerta_documento_dias', 20, 0)) = 4,
  'Central lê o histórico de valores por ler_parametro_historico');
SELECT pg_temp.espera_erro($$SELECT count(*) FROM parametro_valor$$,
  '42501', 'Central não lê parametro_valor direto (0023)');
SELECT pg_temp.espera_erro($$SELECT count(*) FROM vw_parametro_alteracao$$,
  '42501', 'Central não lê vw_parametro_alteracao direto (0023)');

-- ---------- Sem escrita direta nem acesso aos utilitários ----------
SELECT pg_temp.espera_erro($$INSERT INTO parametro_valor (parametro_chave, valor, origem, motivo) VALUES ('alerta_documento_dias', 10, 'migracao', 'x')$$,
  '42501', 'Central não grava valor direto');
SELECT pg_temp.espera_erro($$UPDATE parametro SET maximo = 40 WHERE chave = 'limite_variacao_reajuste'$$,
  '42501', 'Central não altera o catálogo');
SELECT pg_temp.espera_erro($$INSERT INTO parametro_alteracao_decisao (alteracao_id, situacao, decidido_por, motivo)
  VALUES ((SELECT id FROM v WHERE k = 'P'), 'rejeitado', '00000000-0000-4000-8000-0000000d2b03', 'x')$$,
  '42501', 'Central não grava decisão direto');
SELECT pg_temp.espera_erro($$SELECT parametro_validar_valor('alerta_documento_dias', 10)$$,
  '42501', 'Central não executa parametro_validar_valor');
SELECT pg_temp.espera_erro($$SELECT * FROM parametro_trocar_valor('alerta_documento_dias', 10, 'migracao', NULL, 'x', NULL, NULL, NULL)$$,
  '42501', 'Central não executa parametro_trocar_valor');

-- ---------- Auditoria (conferida como postgres) ----------
RESET SESSION AUTHORIZATION;
SELECT pg_temp.confere(
  EXISTS (SELECT 1 FROM auditoria WHERE acao = 'central_parametro_alterado' AND papel_bd = 'safetycar_central'
             AND ator_usuario_id = '00000000-0000-4000-8000-0000000d2b02')
  AND EXISTS (SELECT 1 FROM auditoria WHERE acao = 'central_parametro_solicitado' AND papel_bd = 'safetycar_central'
             AND ator_usuario_id = '00000000-0000-4000-8000-0000000d2b02')
  AND EXISTS (SELECT 1 FROM auditoria WHERE acao = 'central_parametro_decidido' AND papel_bd = 'safetycar_central'
             AND ator_usuario_id = '00000000-0000-4000-8000-0000000d2b03'),
  'alterado e solicitado (ator M) e decidido (ator N), com papel_bd = safetycar_central');
SELECT pg_temp.confere(
  (SELECT count(*) = 2 FROM parametro_valor WHERE papel_bd = 'safetycar_central'),
  'os valores gravados guardam o papel que os gravou');
