-- 0023 — A Central perde o SELECT direto: lê só pelas funções ler_* (pendência 22, opção B).
--
-- Por quê: a 0022 criou as funções de leitura que conferem a permissão no banco, e a API (etapa
-- 2 da 0022) passou a usar só elas. Enquanto o safetycar_central tivesse SELECT direto nas
-- tabelas e visões, a conferência poderia ser contornada por quem conectasse com esse papel.
-- Esta migração tira esse SELECT. Ordem de deploy decidida: 0022 -> API nova -> 0023. Com a
-- API antiga no ar, as leituras dela passariam a falhar (42501).
--
-- O que muda: REVOKE SELECT do safetycar_central nas 24 relações abaixo, todas as do projeto que
-- a 0014 a 0019 lhe concederam (o plano dizia 25 por erro de contagem; a lista é a mesma). As
-- três do PostGIS que ele lê pelo PUBLIC da extensão (geography_columns, geometry_columns,
-- spatial_ref_sys) não têm dado de negócio e ficam. Nada mais:
--   - as funções de ação, as simulações e as ler_* são SECURITY DEFINER (dono
--     safetycar_migrator) e continuam lendo o que precisam;
--   - os triggers rodam com quem faz o DML, que, no caso da Central, é sempre o dono de uma
--     função SECURITY DEFINER;
--   - o safetycar_app continua com o SELECT que já tinha (permissao_central e
--     vw_parametro_vigente), que é dele e não vem da Central.
--
-- Atenção (registrado, sem mudança aqui): duas funções SECURITY INVOKER que a Central consegue
-- executar leem relações desta lista: regra_taxa_vigente (regra_taxa; EXECUTE pelo PUBLIC
-- padrão, pendência 16) e parametro_vigente (parametro e parametro_valor; GRANT da 0018).
-- Depois desta migração, chamadas diretas da Central a elas dão 42501. A API não as usa.
--
-- Reverter: migração aplicada não se edita. A volta é uma migração nova com os GRANT SELECT
-- destas mesmas 24 relações ao safetycar_central.

REVOKE SELECT ON
  -- 0014
  permissao_central, operador_central, permissao_concessao, permissao_revogacao,
  vw_permissao_vigente,
  -- 0016
  vw_operador_permissao, vw_operador_central,
  -- 0015
  regra_taxa, reajuste_taxa, reajuste_taxa_decisao, vw_reajuste_taxa,
  -- 0019
  vw_reajuste_taxa_regra,
  -- 0017
  regiao, regiao_uf, definicao_taxa, definicao_taxa_item, definicao_taxa_decisao,
  vw_definicao_taxa,
  -- 0018
  parametro, parametro_valor, parametro_alteracao, parametro_alteracao_decisao,
  vw_parametro_alteracao, vw_parametro_vigente
FROM safetycar_central;

-- Conferência pelo privilégio EFETIVO (has_table_privilege e has_any_column_privilege levam em
-- conta PUBLIC e herança de papéis), e não só pela ACL de cada relação.
DO $$
DECLARE
  v_rel text;
  v_rels text[] := ARRAY[
    'permissao_central', 'operador_central', 'permissao_concessao', 'permissao_revogacao',
    'vw_permissao_vigente', 'vw_operador_permissao', 'vw_operador_central',
    'regra_taxa', 'reajuste_taxa', 'reajuste_taxa_decisao', 'vw_reajuste_taxa',
    'vw_reajuste_taxa_regra',
    'regiao', 'regiao_uf', 'definicao_taxa', 'definicao_taxa_item', 'definicao_taxa_decisao',
    'vw_definicao_taxa',
    'parametro', 'parametro_valor', 'parametro_alteracao', 'parametro_alteracao_decisao',
    'vw_parametro_alteracao', 'vw_parametro_vigente'];
  f regprocedure;
BEGIN
  IF cardinality(v_rels) <> 24 THEN
    RAISE EXCEPTION '0023: a lista deveria ter 24 relações (tem %)', cardinality(v_rels);
  END IF;
  FOREACH v_rel IN ARRAY v_rels LOOP
    IF has_table_privilege('safetycar_central', v_rel, 'SELECT')
       OR has_any_column_privilege('safetycar_central', v_rel, 'SELECT') THEN
      RAISE EXCEPTION '0023: safetycar_central ainda lê % (direto, por coluna, por PUBLIC ou por herança)', v_rel;
    END IF;
  END LOOP;

  -- Continua sem ler usuario (0014 a 0021).
  IF has_table_privilege('safetycar_central', 'usuario', 'SELECT')
     OR has_any_column_privilege('safetycar_central', 'usuario', 'SELECT') THEN
    RAISE EXCEPTION '0023: safetycar_central não deveria ler usuario';
  END IF;

  -- O app mantém o que já tinha, e isso não vem da Central: ele não é membro do papel dela.
  IF pg_has_role('safetycar_app', 'safetycar_central', 'MEMBER') THEN
    RAISE EXCEPTION '0023: safetycar_app não deveria herdar do safetycar_central';
  END IF;
  IF NOT has_table_privilege('safetycar_app', 'permissao_central', 'SELECT')
     OR NOT has_table_privilege('safetycar_app', 'vw_parametro_vigente', 'SELECT') THEN
    RAISE EXCEPTION '0023: safetycar_app deveria continuar lendo permissao_central e vw_parametro_vigente';
  END IF;

  -- As 18 leituras da 0022 continuam executáveis pela Central.
  IF (SELECT count(*) FROM pg_proc p
       WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'ler\_%'
         AND has_function_privilege('safetycar_central', p.oid, 'EXECUTE')) <> 18 THEN
    RAISE EXCEPTION '0023: as 18 funções ler_* deveriam continuar executáveis pela Central';
  END IF;
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'ler\_%' LOOP
    IF NOT has_function_privilege('safetycar_central', f, 'EXECUTE') THEN
      RAISE EXCEPTION '0023: a Central perdeu o EXECUTE em %', f;
    END IF;
  END LOOP;
END $$;
