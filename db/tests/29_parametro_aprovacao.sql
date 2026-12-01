-- 29 — Aprovação de parâmetro sensível com permissão própria e ler_regioes (0024), como
-- safetycar_migrator: catálogo, auditoria e privilégios. O comportamento pela Central está em
-- 29_parametro_aprovacao_central.sql; a recusa ao app, em 29_parametro_aprovacao_app.sql.

-- ---------- Catálogo ----------
SELECT pg_temp.confere(
  (SELECT ativo AND sensivel AND NOT permite_autoaprovacao AND nome = 'Aprovar alteração de parâmetro'
     FROM permissao_central WHERE codigo = 'aprovar_alteracao_parametro'),
  'aprovar_alteracao_parametro: ativa, sensível e sem autoaprovação');
SELECT pg_temp.espera_erro(
  $$UPDATE permissao_central SET permite_autoaprovacao = true WHERE codigo = 'aprovar_alteracao_parametro'$$,
  '23514', 'CHECK: a decisão de parâmetro não admite autoaprovação');
SELECT pg_temp.confere(
  (SELECT descricao LIKE '%A decisão é de aprovar_alteracao_parametro (0024).%'
     FROM permissao_central WHERE codigo = 'administrar_parametros'),
  'a descrição de administrar_parametros diz que a decisão passou para a permissão nova');
SELECT pg_temp.confere(
  NOT EXISTS (SELECT 1 FROM permissao_concessao WHERE permissao_codigo = 'aprovar_alteracao_parametro'),
  'nenhuma concessão automática da permissão nova');
SELECT pg_temp.confere(
  EXISTS (SELECT 1 FROM auditoria
           WHERE entidade = 'permissao_central' AND acao = 'parametrizacao_insert'
             AND papel_bd = 'safetycar_migrator' AND depois ->> 'codigo' = 'aprovar_alteracao_parametro')
  AND EXISTS (SELECT 1 FROM auditoria
               WHERE entidade = 'permissao_central' AND acao = 'parametrizacao_update'
                 AND papel_bd = 'safetycar_migrator' AND depois ->> 'codigo' = 'administrar_parametros'
                 AND depois ->> 'descricao' LIKE '%(0024)%'),
  'a permissão nova e a descrição nova entraram na auditoria (papel safetycar_migrator)');

-- ---------- Funções redefinidas: mesma assinatura, mesmo dono, mesmos privilégios ----------
SELECT pg_temp.confere(
  p.prosecdef AND 'search_path=public, pg_temp' = ANY (p.proconfig)
  AND pg_get_userbyid(p.proowner) = 'safetycar_migrator'
  AND has_function_privilege('safetycar_central', p.oid, 'EXECUTE')
  AND NOT has_function_privilege('safetycar_app', p.oid, 'EXECUTE')
  AND NOT EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee = 0),
  format('%s: SECURITY DEFINER, search_path fixo, dono migrator, só a Central executa', p.oid::regprocedure))
  FROM pg_proc p
 WHERE p.oid IN ('aprovar_alteracao_parametro(uuid, uuid, text)'::regprocedure,
                 'rejeitar_alteracao_parametro(uuid, uuid, text)'::regprocedure)
 ORDER BY p.proname;
SELECT pg_temp.confere(
  (SELECT count(*) = 1 FROM pg_proc WHERE proname = 'aprovar_alteracao_parametro')
  AND (SELECT count(*) = 1 FROM pg_proc WHERE proname = 'rejeitar_alteracao_parametro'),
  'aprovar e rejeitar: uma assinatura só (CREATE OR REPLACE, sem sobrecarga)');
SELECT pg_temp.confere(
  position('aprovar_alteracao_parametro' IN pg_get_functiondef(f)) > 0
  AND position('''administrar_parametros''' IN pg_get_functiondef(f)) = 0,
  format('%s exige aprovar_alteracao_parametro, e não administrar_parametros', f))
  FROM unnest(ARRAY['aprovar_alteracao_parametro(uuid, uuid, text)'::regprocedure,
                    'rejeitar_alteracao_parametro(uuid, uuid, text)'::regprocedure]) f;
SELECT pg_temp.confere(
  position('exige_permissao(p_ator, ''administrar_parametros'')'
           IN pg_get_functiondef('cancelar_alteracao_parametro(uuid, uuid, text)'::regprocedure)) > 0,
  'o cancelamento continua com administrar_parametros (0022)');

-- ---------- Auxiliar nova: só o dono ----------
SELECT pg_temp.confere(
  NOT has_function_privilege('safetycar_central', 'exige_permissao_parametros(uuid)', 'EXECUTE')
  AND NOT has_function_privilege('safetycar_app', 'exige_permissao_parametros(uuid)', 'EXECUTE')
  AND NOT has_function_privilege('safetycar_central', 'exige_leitura_parametros(uuid)', 'EXECUTE')
  AND NOT has_function_privilege('safetycar_app', 'exige_leitura_parametros(uuid)', 'EXECUTE'),
  'auxiliares exige_permissao_parametros e exige_leitura_parametros: nem a Central nem o app executam');

-- ---------- ler_regioes (a forma e os privilégios também estão em 26_leituras.sql) ----------
SELECT pg_temp.confere(
  (SELECT array_agg(n ORDER BY o) FROM unnest(p.proargnames) WITH ORDINALITY AS t(n, o))
    = ARRAY['p_ator', 'codigo', 'nome', 'ufs'],
  'ler_regioes(p_ator) devolve código, nome e UFs')
  FROM pg_proc p WHERE p.oid = 'ler_regioes(uuid)'::regprocedure;
SELECT pg_temp.confere(
  NOT has_table_privilege('safetycar_central', 'regiao', 'SELECT')
  AND NOT has_table_privilege('safetycar_central', 'regiao_uf', 'SELECT'),
  'a 0023 continua valendo: a Central não lê regiao nem regiao_uf direto');
