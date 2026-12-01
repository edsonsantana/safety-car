-- 26 — Funções de leitura da Central (0022), como safetycar_app: nenhuma é executável.
-- O app público nunca lê os dados da Central por essas funções (42501 em todas). Uuids
-- fictícios; o banco recusa antes de executar, então os argumentos não importam.

SELECT pg_temp.espera_erro($$SELECT * FROM ler_permissoes_ator('00000000-0000-4000-8000-000000000001')$$,
  '42501', 'app não executa ler_permissoes_ator');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_catalogo_permissoes('00000000-0000-4000-8000-000000000001')$$,
  '42501', 'app não executa ler_catalogo_permissoes');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_operadores('00000000-0000-4000-8000-000000000001', 20, 0)$$,
  '42501', 'app não executa ler_operadores');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_operador('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002')$$,
  '42501', 'app não executa ler_operador');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_operador_permissoes('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002')$$,
  '42501', 'app não executa ler_operador_permissoes');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_usuarios_centrais_sem_operador('00000000-0000-4000-8000-000000000001', 20, 0)$$,
  '42501', 'app não executa ler_usuarios_centrais_sem_operador');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_reajustes('00000000-0000-4000-8000-000000000001', 20, 0, NULL, NULL, NULL)$$,
  '42501', 'app não executa ler_reajustes');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_reajuste('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002')$$,
  '42501', 'app não executa ler_reajuste');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_reajuste_regras('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002')$$,
  '42501', 'app não executa ler_reajuste_regras');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_definicoes('00000000-0000-4000-8000-000000000001', 20, 0, NULL, NULL, NULL)$$,
  '42501', 'app não executa ler_definicoes');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_definicao('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002')$$,
  '42501', 'app não executa ler_definicao');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_definicao_itens('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002')$$,
  '42501', 'app não executa ler_definicao_itens');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_definicao_regras('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002')$$,
  '42501', 'app não executa ler_definicao_regras');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_parametros('00000000-0000-4000-8000-000000000001')$$,
  '42501', 'app não executa ler_parametros');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_parametro_historico('00000000-0000-4000-8000-000000000001', 'alerta_documento_dias', 20, 0)$$,
  '42501', 'app não executa ler_parametro_historico');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_parametro_alteracoes('00000000-0000-4000-8000-000000000001', 20, 0, NULL, NULL, NULL, NULL)$$,
  '42501', 'app não executa ler_parametro_alteracoes');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_parametro_alteracao('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002')$$,
  '42501', 'app não executa ler_parametro_alteracao');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_parametro_valor('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002')$$,
  '42501', 'app não executa ler_parametro_valor');
SELECT pg_temp.espera_erro($$SELECT exige_paginacao(20, 0)$$,
  '42501', 'app não executa a auxiliar exige_paginacao');
