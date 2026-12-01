-- 28 — A Central sem SELECT direto (0023), pelo papel safetycar_central.
-- Preparação como postgres até "-- @como_central"; depois, a sessão é safetycar_central.
--   - as 24 relações da 0023: SELECT recusado (42501) e privilégio efetivo falso (tabela e
--     qualquer coluna, inclusive por PUBLIC e herança);
--   - usuario continua sem SELECT;
--   - as 18 funções ler_* da 0022 e ler_regioes (0024) continuam funcionando, e as funções
--     de ação também.
-- Dados fictícios: e-mails @exemplo.invalid e uuids 00000000-…; ROLLBACK no fim.
--
-- id (…0000000f3a0N)  situação
-- 01 A   conceder_permissao (inicial)
-- 02 S   solicitar_reajuste_taxa
-- 03 P   aprovar_reajuste_taxa
-- 04 M   administrar_parametros

INSERT INTO usuario (id, keycloak_sub, email, perfil, status) VALUES
  ('00000000-0000-4000-8000-0000000f3a01', gen_random_uuid(), 'rev-a@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000f3a02', gen_random_uuid(), 'rev-s@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000f3a03', gen_random_uuid(), 'rev-p@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000f3a04', gen_random_uuid(), 'rev-m@exemplo.invalid', 'central', 'ativo');
SELECT conceder_permissao_inicial('00000000-0000-4000-8000-0000000f3a01', '[TESTE] administrador');
SELECT cadastrar_operador('00000000-0000-4000-8000-0000000f3a01', u::uuid, '[TESTE] equipe')
  FROM unnest(ARRAY['00000000-0000-4000-8000-0000000f3a02', '00000000-0000-4000-8000-0000000f3a03',
                    '00000000-0000-4000-8000-0000000f3a04']) u;
SELECT conceder_permissao('00000000-0000-4000-8000-0000000f3a01', '00000000-0000-4000-8000-0000000f3a02', 'solicitar_reajuste_taxa', '[TESTE] S');
SELECT conceder_permissao('00000000-0000-4000-8000-0000000f3a01', '00000000-0000-4000-8000-0000000f3a03', 'aprovar_reajuste_taxa', '[TESTE] P');
SELECT conceder_permissao('00000000-0000-4000-8000-0000000f3a01', '00000000-0000-4000-8000-0000000f3a04', 'administrar_parametros', '[TESTE] M');
INSERT INTO regra_taxa (tipo_parceiro_codigo, servico_codigo, uf, componente, unidade, valor, situacao) VALUES
  ('chaveiro', 'pneu', NULL, 'base', 'centavos', 10000, 'definido');

-- @como_central

SELECT pg_temp.confere(session_user = 'safetycar_central', 'sessão como safetycar_central');

CREATE TEMP TABLE relacoes (nome text PRIMARY KEY);
INSERT INTO relacoes VALUES
  -- 0014
  ('permissao_central'), ('operador_central'), ('permissao_concessao'), ('permissao_revogacao'),
  ('vw_permissao_vigente'),
  -- 0016
  ('vw_operador_permissao'), ('vw_operador_central'),
  -- 0015
  ('regra_taxa'), ('reajuste_taxa'), ('reajuste_taxa_decisao'), ('vw_reajuste_taxa'),
  -- 0019
  ('vw_reajuste_taxa_regra'),
  -- 0017
  ('regiao'), ('regiao_uf'), ('definicao_taxa'), ('definicao_taxa_item'), ('definicao_taxa_decisao'),
  ('vw_definicao_taxa'),
  -- 0018
  ('parametro'), ('parametro_valor'), ('parametro_alteracao'), ('parametro_alteracao_decisao'),
  ('vw_parametro_alteracao'), ('vw_parametro_vigente');

SELECT pg_temp.confere((SELECT count(*) FROM relacoes) = 24, 'as 24 relações da 0023');

-- ---------- Sem SELECT direto (uma verificação por relação e por forma) ----------
SELECT pg_temp.espera_erro(format('SELECT count(*) FROM %I', r.nome), '42501',
                           format('SELECT direto em %s: recusado', r.nome))
  FROM relacoes r ORDER BY r.nome;
SELECT pg_temp.confere(NOT has_table_privilege('safetycar_central', r.nome, 'SELECT'),
                       format('%s: sem privilégio efetivo de SELECT na tabela', r.nome))
  FROM relacoes r ORDER BY r.nome;
SELECT pg_temp.confere(NOT has_any_column_privilege('safetycar_central', r.nome, 'SELECT'),
                       format('%s: sem SELECT em nenhuma coluna', r.nome))
  FROM relacoes r ORDER BY r.nome;
SELECT pg_temp.espera_erro($$SELECT count(*) FROM usuario$$, '42501', 'usuario continua sem SELECT');
SELECT pg_temp.confere(
  NOT has_table_privilege('safetycar_central', 'usuario', 'SELECT')
  AND NOT has_any_column_privilege('safetycar_central', 'usuario', 'SELECT'),
  'usuario: sem privilégio efetivo de SELECT');

-- ---------- As funções de ação continuam funcionando ----------
SELECT set_config('teste.r', solicitar_reajuste_taxa('00000000-0000-4000-8000-0000000f3a02', 5, '{chaveiro}', '{pneu}',
  NULL, NULL, true, '{base}', false, '[TESTE] reajuste')::text, false);
SELECT pg_temp.confere(current_setting('teste.r') <> '', 'ação: S pede um reajuste');
SELECT pg_temp.confere(
  (SELECT count(*) = 1 FROM simular_reajuste_taxa('00000000-0000-4000-8000-0000000f3a03', current_setting('teste.r')::uuid)),
  'simulação: P simula o lote');
SELECT pg_temp.confere(
  aprovar_reajuste_taxa('00000000-0000-4000-8000-0000000f3a03', current_setting('teste.r')::uuid, '[TESTE] aprovado') = 1,
  'ação: P aprova o reajuste');
SELECT set_config('teste.v', alterar_parametro('00000000-0000-4000-8000-0000000f3a04', 'alerta_documento_dias', 45,
  '[TESTE] alerta')::text, false);
SELECT pg_temp.confere(current_setting('teste.v') <> '', 'ação: M altera o parâmetro comum');
SELECT set_config('teste.d', solicitar_definicao_taxa('00000000-0000-4000-8000-0000000f3a02',
  '[{"tipo_parceiro":"mecanica","servico":"bateria","componente":"base","valor":9000,"uf":"PR"}]',
  '[TESTE] definição')::text, false);
SELECT pg_temp.confere(current_setting('teste.d') <> '', 'ação: S pede uma definição');
SELECT set_config('teste.p', solicitar_alteracao_parametro('00000000-0000-4000-8000-0000000f3a04',
  'limite_variacao_reajuste', 25, '[TESTE] pedido')::text, false);
SELECT pg_temp.confere(current_setting('teste.p') <> '', 'ação: M pede a alteração do parâmetro sensível');
SELECT pg_temp.aceita($$SELECT registrar_acesso_central('00000000-0000-4000-8000-0000000f3a01')$$,
  'ação: registrar o acesso');

-- ---------- As 19 leituras continuam funcionando (18 da 0022 e ler_regioes, 0024) ----------
SELECT pg_temp.aceita(c, 'leitura funciona: ' || split_part(c, '(', 1))
  FROM unnest(ARRAY[
    $$SELECT * FROM ler_permissoes_ator('00000000-0000-4000-8000-0000000f3a02')$$,
    $$SELECT * FROM ler_catalogo_permissoes('00000000-0000-4000-8000-0000000f3a02')$$,
    $$SELECT * FROM ler_operadores('00000000-0000-4000-8000-0000000f3a01', 20, 0)$$,
    $$SELECT * FROM ler_operador('00000000-0000-4000-8000-0000000f3a01', '00000000-0000-4000-8000-0000000f3a02')$$,
    $$SELECT * FROM ler_operador_permissoes('00000000-0000-4000-8000-0000000f3a01', '00000000-0000-4000-8000-0000000f3a02')$$,
    $$SELECT * FROM ler_usuarios_centrais_sem_operador('00000000-0000-4000-8000-0000000f3a01', 20, 0)$$,
    $$SELECT * FROM ler_reajustes('00000000-0000-4000-8000-0000000f3a02', 20, 0, NULL, NULL, NULL)$$,
    format($f$SELECT * FROM ler_reajuste('00000000-0000-4000-8000-0000000f3a02', %L)$f$, current_setting('teste.r')),
    format($f$SELECT * FROM ler_reajuste_regras('00000000-0000-4000-8000-0000000f3a02', %L)$f$, current_setting('teste.r')),
    $$SELECT * FROM ler_definicoes('00000000-0000-4000-8000-0000000f3a02', 20, 0, NULL, NULL, NULL)$$,
    format($f$SELECT * FROM ler_definicao('00000000-0000-4000-8000-0000000f3a02', %L)$f$, current_setting('teste.d')),
    format($f$SELECT * FROM ler_definicao_itens('00000000-0000-4000-8000-0000000f3a02', %L)$f$, current_setting('teste.d')),
    format($f$SELECT * FROM ler_definicao_regras('00000000-0000-4000-8000-0000000f3a02', %L)$f$, current_setting('teste.d')),
    $$SELECT * FROM ler_parametros('00000000-0000-4000-8000-0000000f3a02')$$,
    $$SELECT * FROM ler_parametro_historico('00000000-0000-4000-8000-0000000f3a04', 'alerta_documento_dias', 20, 0)$$,
    $$SELECT * FROM ler_parametro_alteracoes('00000000-0000-4000-8000-0000000f3a04', 20, 0, NULL, NULL, NULL, NULL)$$,
    format($f$SELECT * FROM ler_parametro_alteracao('00000000-0000-4000-8000-0000000f3a04', %L)$f$, current_setting('teste.p')),
    format($f$SELECT * FROM ler_parametro_valor('00000000-0000-4000-8000-0000000f3a04', %L)$f$, current_setting('teste.v')),
    $$SELECT * FROM ler_regioes('00000000-0000-4000-8000-0000000f3a02')$$
  ]) AS c;
SELECT pg_temp.confere(
  (SELECT count(*) = 1 AND bool_and(valor_base = 10000 AND valor_novo = 10500)
     FROM ler_reajuste_regras('00000000-0000-4000-8000-0000000f3a02', current_setting('teste.r')::uuid))
  AND (SELECT valor = 45 AND valor_anterior = 30
         FROM ler_parametro_valor('00000000-0000-4000-8000-0000000f3a04', current_setting('teste.v')::uuid)),
  'as leituras devolvem o que as ações gravaram (reajuste 10000 → 10500; alerta 30 → 45)');
