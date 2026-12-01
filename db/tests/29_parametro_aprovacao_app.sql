-- 29 — Aprovação de parâmetro e ler_regioes (0024), como safetycar_app: nada é executável.
-- Uuids fictícios; o banco recusa antes de executar, então os argumentos não importam.

SELECT pg_temp.confere(current_user = 'safetycar_app', 'teste conectado como safetycar_app');

SELECT pg_temp.espera_erro($$SELECT * FROM ler_regioes('00000000-0000-4000-8000-000000000001')$$,
  '42501', 'app não executa ler_regioes');
SELECT pg_temp.espera_erro($$SELECT aprovar_alteracao_parametro('00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000002', '[TESTE] x')$$,
  '42501', 'app não executa aprovar_alteracao_parametro');
SELECT pg_temp.espera_erro($$SELECT rejeitar_alteracao_parametro('00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000002', '[TESTE] x')$$,
  '42501', 'app não executa rejeitar_alteracao_parametro');
SELECT pg_temp.espera_erro($$SELECT exige_permissao_parametros('00000000-0000-4000-8000-000000000001')$$,
  '42501', 'app não executa a auxiliar exige_permissao_parametros');
SELECT pg_temp.confere(
  (SELECT count(*) = 1 FROM permissao_central WHERE codigo = 'aprovar_alteracao_parametro' AND sensivel),
  'app lê a permissão nova no catálogo (SELECT da 0014), com a marca de sensível');
