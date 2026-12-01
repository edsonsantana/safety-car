-- 0024 — Aprovação de parâmetro sensível com permissão própria, e ler_regioes.
--
-- Por quê:
--   1) Pendência 30 (decidida em 01/12/2026, opção a): até aqui administrar_parametros pedia E
--      decidia a alteração de parâmetro sensível; só a SC017 separava as pessoas. Agora a
--      decisão (aprovar e rejeitar) exige a permissão nova aprovar_alteracao_parametro, no
--      mesmo padrão do reajuste (aprovar_reajuste_taxa). administrar_parametros continua para
--      alterar parâmetro comum, pedir alteração de sensível, cancelar e ler.
--   2) Pendência 31 (decidida em 01/12/2026): desde a 0023 a Central não lê regiao nem
--      regiao_uf, e a tela de definição da primeira tarifa precisa da lista. ler_regioes devolve
--      as regiões com as UFs, para quem pede ou aprova reajuste/definição.
--
-- O que muda:
--   - Catálogo: aprovar_alteracao_parametro (sensível, sem autoaprovação, com CHECK). NINGUÉM
--     a recebe automaticamente: a concessão é explícita, por conceder_permissao, com auditoria.
--     Efeito num banco com concessões: quem só tem administrar_parametros deixa de aprovar e
--     rejeitar (SC016) até receber a permissão nova; pedidos em aberto continuam em aberto.
--   - aprovar_alteracao_parametro e rejeitar_alteracao_parametro (CREATE OR REPLACE, mesma
--     assinatura e GRANTs): a permissão nova é a PRIMEIRA conferência, antes do motivo e da
--     busca (SC016 mesmo com id inexistente ou motivo vazio; antes, motivo vazio dava 22023).
--     "Quem pede não decide" continua incondicional (SC017), mesmo com as duas permissões.
--   - cancelar_alteracao_parametro: não muda (administrar_parametros, 0022). Quem só decide
--     rejeita; não cancela.
--   - Leituras: ler_parametros passa a aceitar também a permissão nova (exige_leitura_parametros);
--     ler_parametro_historico, ler_parametro_alteracoes, ler_parametro_alteracao e
--     ler_parametro_valor passam a aceitar administrar_parametros OU a permissão nova (o
--     aprovador precisa ver o pedido, o histórico e o valor que gravou). Só a linha da
--     permissão muda; o corpo é o da 0022.
--   - ler_regioes(ator): mesmo padrão das ler_* da 0022 (plpgsql STABLE SECURITY DEFINER,
--     search_path fixo, dono safetycar_migrator, EXECUTE só da Central), com
--     solicitar_reajuste_taxa ou aprovar_reajuste_taxa.
--
-- Sem código de erro novo. Reverter é uma migração nova (desativar a permissão no catálogo e
-- devolver as funções a administrar_parametros); a concessão não se apaga (histórico).

-- ---------------------------------------------------------------------
-- 1) Catálogo
-- ---------------------------------------------------------------------

INSERT INTO permissao_central (codigo, nome, descricao, sensivel, permite_autoaprovacao) VALUES
  ('aprovar_alteracao_parametro', 'Aprovar alteração de parâmetro',
   'Aprova ou rejeita pedidos de alteração de parâmetros sensíveis (0024). Quem pede não decide.',
   true, false);

-- Como no reajuste (0019): a autoaprovação da decisão de parâmetro só mudaria removendo este
-- CHECK, por migração. As funções recusam o próprio pedido (SC017) de qualquer forma.
ALTER TABLE permissao_central
  ADD CONSTRAINT ck_permissao_parametro_sem_auto
  CHECK (codigo <> 'aprovar_alteracao_parametro' OR NOT permite_autoaprovacao);

UPDATE permissao_central
   SET descricao = 'Altera parâmetros comuns; pede e cancela alteração de parâmetros sensíveis; '
                   'lê o histórico e os pedidos. A decisão é de aprovar_alteracao_parametro (0024).'
 WHERE codigo = 'administrar_parametros';

-- ---------------------------------------------------------------------
-- 2) Auxiliares (internas: sem EXECUTE para ninguém além do dono)
-- ---------------------------------------------------------------------

-- Leituras dos pedidos, do histórico e do valor gravado: quem administra ou quem decide.
CREATE FUNCTION exige_permissao_parametros(p_ator uuid) RETURNS void
LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF p_ator IS NULL OR NOT (operador_tem_permissao(p_ator, 'administrar_parametros')
                            OR operador_tem_permissao(p_ator, 'aprovar_alteracao_parametro')) THEN
    RAISE EXCEPTION 'ator sem administrar_parametros nem aprovar_alteracao_parametro vigente'
      USING ERRCODE = 'SC016';
  END IF;
END $$;

-- Lista de parâmetros (0022) mais a permissão nova.
CREATE OR REPLACE FUNCTION exige_leitura_parametros(p_ator uuid) RETURNS void
LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF p_ator IS NULL OR NOT (operador_tem_permissao(p_ator, 'administrar_parametros')
                            OR operador_tem_permissao(p_ator, 'aprovar_alteracao_parametro')
                            OR operador_tem_permissao(p_ator, 'solicitar_reajuste_taxa')
                            OR operador_tem_permissao(p_ator, 'aprovar_reajuste_taxa')) THEN
    RAISE EXCEPTION 'ator sem permissão de leitura de parâmetros' USING ERRCODE = 'SC016';
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 3) Decisão do pedido de alteração (0018): a permissão nova, antes de tudo
-- ---------------------------------------------------------------------

-- Aprovação: aprovar_alteracao_parametro e não o solicitante. Devolve o id do novo valor.
CREATE OR REPLACE FUNCTION aprovar_alteracao_parametro(p_ator uuid, p_alteracao_id uuid, p_motivo text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a parametro_alteracao; t record; v_ator_anterior text := current_setting('safetycar.ator_usuario_id', true);
BEGIN
  -- 0024: a permissão vem antes do motivo e da busca (quem não decide não descobre se o
  -- pedido existe).
  PERFORM exige_permissao(p_ator, 'aprovar_alteracao_parametro');
  PERFORM exige_motivo(p_motivo);
  -- Trava o pedido e depois o parâmetro (sempre nesta ordem).
  SELECT * INTO a FROM parametro_alteracao WHERE id = p_alteracao_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'pedido de alteração inexistente: %', p_alteracao_id USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM parametro_alteracao_decisao WHERE alteracao_id = a.id) THEN
    RAISE EXCEPTION 'pedido % já foi decidido', a.id USING ERRCODE = 'SC020';
  END IF;
  IF a.solicitado_por = p_ator THEN
    RAISE EXCEPTION 'quem pediu a alteração não pode aprová-la' USING ERRCODE = 'SC017';
  END IF;
  PERFORM 1 FROM parametro WHERE chave = a.parametro_chave FOR UPDATE;

  PERFORM set_config('safetycar.ator_usuario_id', p_ator::text, true);
  -- O valor é conferido de novo contra o catálogo de agora (trigger de parametro_valor).
  SELECT * INTO t FROM parametro_trocar_valor(a.parametro_chave, a.valor_novo, 'central_aprovada',
                                              a.referencia_alinhamento, a.motivo, a.solicitado_por,
                                              p_ator, a.id);
  INSERT INTO parametro_alteracao_decisao (alteracao_id, situacao, decidido_por, motivo, inicio_efetivo)
  VALUES (a.id, 'aprovado', p_ator, p_motivo, t.inicio);
  INSERT INTO auditoria (ator_usuario_id, acao, entidade, entidade_id, antes, depois)
  VALUES (p_ator, 'central_parametro_decidido', 'parametro_alteracao', a.id,
          jsonb_build_object('situacao', 'solicitado', 'parametro_chave', a.parametro_chave, 'valor', t.valor_anterior),
          jsonb_build_object('situacao', 'aprovado', 'parametro_chave', a.parametro_chave, 'valor', a.valor_novo,
                             'valor_id', t.valor_id, 'inicio_vigencia', t.inicio, 'motivo', p_motivo));
  PERFORM set_config('safetycar.ator_usuario_id', coalesce(v_ator_anterior, ''), true);
  RETURN t.valor_id;
END $$;

-- Rejeição: aprovar_alteracao_parametro e não o solicitante.
CREATE OR REPLACE FUNCTION rejeitar_alteracao_parametro(p_ator uuid, p_alteracao_id uuid, p_motivo text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a parametro_alteracao; v_ator_anterior text := current_setting('safetycar.ator_usuario_id', true);
BEGIN
  -- 0024: a permissão vem antes do motivo e da busca.
  PERFORM exige_permissao(p_ator, 'aprovar_alteracao_parametro');
  PERFORM exige_motivo(p_motivo);
  SELECT * INTO a FROM parametro_alteracao WHERE id = p_alteracao_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'pedido de alteração inexistente: %', p_alteracao_id USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM parametro_alteracao_decisao WHERE alteracao_id = a.id) THEN
    RAISE EXCEPTION 'pedido % já foi decidido', a.id USING ERRCODE = 'SC020';
  END IF;
  IF a.solicitado_por = p_ator THEN
    RAISE EXCEPTION 'quem pediu a alteração não pode rejeitá-la (cancele)' USING ERRCODE = 'SC017';
  END IF;
  PERFORM set_config('safetycar.ator_usuario_id', p_ator::text, true);
  INSERT INTO parametro_alteracao_decisao (alteracao_id, situacao, decidido_por, motivo)
  VALUES (a.id, 'rejeitado', p_ator, p_motivo);
  INSERT INTO auditoria (ator_usuario_id, acao, entidade, entidade_id, antes, depois)
  VALUES (p_ator, 'central_parametro_decidido', 'parametro_alteracao', a.id,
          jsonb_build_object('situacao', 'solicitado'),
          jsonb_build_object('situacao', 'rejeitado', 'parametro_chave', a.parametro_chave, 'motivo', p_motivo));
  PERFORM set_config('safetycar.ator_usuario_id', coalesce(v_ator_anterior, ''), true);
END $$;

-- ---------------------------------------------------------------------
-- 4) Leituras de parâmetros (0022): administrar_parametros OU aprovar_alteracao_parametro
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION ler_parametro_historico(p_ator uuid, p_chave text, p_limite integer, p_offset integer)
RETURNS TABLE (total integer, id uuid, valor numeric, origem text, referencia_alinhamento text,
               motivo text, alterado_por uuid, aprovado_por uuid, alteracao_id uuid,
               inicio_vigencia timestamptz, fim_vigencia timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM exige_permissao_parametros(p_ator);
  PERFORM exige_paginacao(p_limite, p_offset);
  IF NOT EXISTS (SELECT 1 FROM parametro c WHERE c.chave = p_chave AND c.ativo) THEN
    RAISE EXCEPTION 'parâmetro inexistente ou inativo' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
    WITH base AS (SELECT v.* FROM parametro_valor v WHERE v.parametro_chave = p_chave),
         t AS (SELECT count(*)::integer AS n FROM base),
         pg AS (SELECT * FROM base ORDER BY base.inicio_vigencia DESC, base.id DESC
                 LIMIT p_limite OFFSET p_offset)
    SELECT t.n, pg.id, pg.valor, pg.origem, pg.referencia_alinhamento, pg.motivo,
           pg.alterado_por, pg.aprovado_por, pg.alteracao_id, pg.inicio_vigencia, pg.fim_vigencia
      FROM t LEFT JOIN pg ON true
     ORDER BY pg.inicio_vigencia DESC, pg.id DESC;
END $$;

CREATE OR REPLACE FUNCTION ler_parametro_alteracoes(p_ator uuid, p_limite integer, p_offset integer,
                                         p_situacao text, p_chave text, p_de timestamptz,
                                         p_ate timestamptz)
RETURNS TABLE (total integer, id uuid, parametro_chave text, valor_novo numeric,
               valor_na_criacao numeric, situacao text, solicitado_por uuid,
               solicitado_em timestamptz, decidido_por uuid, decidido_em timestamptz,
               inicio_efetivo timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM exige_permissao_parametros(p_ator);
  PERFORM exige_paginacao(p_limite, p_offset);
  PERFORM exige_situacao_filtro(p_situacao);
  RETURN QUERY
    WITH base AS (
           SELECT a.* FROM vw_parametro_alteracao a
            WHERE (p_situacao IS NULL OR a.situacao = p_situacao)
              AND (p_chave IS NULL OR a.parametro_chave = p_chave)
              AND (p_de IS NULL OR a.solicitado_em >= p_de)
              AND (p_ate IS NULL OR a.solicitado_em < p_ate)),
         t AS (SELECT count(*)::integer AS n FROM base),
         pg AS (SELECT * FROM base ORDER BY base.solicitado_em DESC, base.id DESC
                 LIMIT p_limite OFFSET p_offset)
    SELECT t.n, pg.id, pg.parametro_chave, pg.valor_novo, pg.valor_na_criacao, pg.situacao,
           pg.solicitado_por, pg.solicitado_em, pg.decidido_por, pg.decidido_em,
           pg.inicio_efetivo
      FROM t LEFT JOIN pg ON true
     ORDER BY pg.solicitado_em DESC, pg.id DESC;
END $$;

CREATE OR REPLACE FUNCTION ler_parametro_alteracao(p_ator uuid, p_id uuid)
RETURNS TABLE (id uuid, parametro_chave text, valor_novo numeric, valor_na_criacao numeric,
               situacao text, solicitado_por uuid, solicitado_em timestamptz, decidido_por uuid,
               decidido_em timestamptz, inicio_efetivo timestamptz, motivo text,
               referencia_alinhamento text, motivo_decisao text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM exige_permissao_parametros(p_ator);
  RETURN QUERY
    SELECT a.id, a.parametro_chave, a.valor_novo, a.valor_na_criacao, a.situacao,
           a.solicitado_por, a.solicitado_em, a.decidido_por, a.decidido_em, a.inicio_efetivo,
           a.motivo, a.referencia_alinhamento, a.motivo_decisao
      FROM vw_parametro_alteracao a
     WHERE a.id = p_id;
END $$;

CREATE OR REPLACE FUNCTION ler_parametro_valor(p_ator uuid, p_valor_id uuid)
RETURNS TABLE (chave text, valor numeric, valor_anterior numeric, inicio_vigencia timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM exige_permissao_parametros(p_ator);
  RETURN QUERY
    SELECT n.parametro_chave, n.valor,
           (SELECT a.valor FROM parametro_valor a
             WHERE a.parametro_chave = n.parametro_chave AND a.fim_vigencia = n.inicio_vigencia
               AND a.id <> n.id),
           n.inicio_vigencia
      FROM parametro_valor n
     WHERE n.id = p_valor_id;
END $$;

-- ---------------------------------------------------------------------
-- 5) Regiões (pendência 31)
-- ---------------------------------------------------------------------

-- As regiões (carga IBGE da 0017), em ordem de código, cada uma com as UFs em ordem alfabética.
-- Quem lê: solicitar_reajuste_taxa ou aprovar_reajuste_taxa (quem monta ou decide a definição
-- da primeira tarifa, que aceita região como atalho de escopo).
CREATE FUNCTION ler_regioes(p_ator uuid)
RETURNS TABLE (codigo text, nome text, ufs text[])
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM exige_solicitar_ou_aprovar_taxa(p_ator);
  RETURN QUERY
    SELECT r.codigo, r.nome,
           coalesce(array_agg(u.uf::text ORDER BY u.uf) FILTER (WHERE u.uf IS NOT NULL), '{}'::text[])
      FROM regiao r
      LEFT JOIN regiao_uf u ON u.regiao_codigo = r.codigo
     GROUP BY r.codigo, r.nome
     ORDER BY r.codigo;
END $$;

-- ---------------------------------------------------------------------
-- Privilégios
-- ---------------------------------------------------------------------

REVOKE ALL ON FUNCTION exige_permissao_parametros(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION ler_regioes(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ler_regioes(uuid) TO safetycar_central;
-- As funções redefinidas com CREATE OR REPLACE mantêm os privilégios que já tinham
-- (aprovar_ e rejeitar_alteracao_parametro: só a Central, 0018; ler_parametro_*: só a Central,
-- 0022; exige_leitura_parametros: só o dono, 0022). App: nada novo.

-- Conferência.
DO $$
DECLARE f regprocedure; v_def boolean; v_cfg text[]; v_dono text;
BEGIN
  -- Catálogo: a permissão nova, ativa, sensível e sem autoaprovação.
  IF NOT EXISTS (SELECT 1 FROM permissao_central
                  WHERE codigo = 'aprovar_alteracao_parametro' AND ativo AND sensivel
                    AND NOT permite_autoaprovacao) THEN
    RAISE EXCEPTION '0024: aprovar_alteracao_parametro deveria estar ativa, sensível e sem autoaprovação';
  END IF;
  -- Nenhuma concessão automática.
  IF EXISTS (SELECT 1 FROM permissao_concessao WHERE permissao_codigo = 'aprovar_alteracao_parametro') THEN
    RAISE EXCEPTION '0024: a permissão nova não deveria ter concessão na migração';
  END IF;
  -- As ler_* (as 18 da 0022 e ler_regioes): SECURITY DEFINER, search_path fixo, dono migrator,
  -- executáveis só pela Central; e as decisões redefinidas, também.
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'ler\_%'
           UNION ALL
           SELECT unnest(ARRAY['aprovar_alteracao_parametro(uuid, uuid, text)'::regprocedure,
                               'rejeitar_alteracao_parametro(uuid, uuid, text)'::regprocedure]) LOOP
    SELECT p.prosecdef, p.proconfig, pg_get_userbyid(p.proowner) INTO v_def, v_cfg, v_dono
      FROM pg_proc p WHERE p.oid = f;
    IF NOT v_def OR v_cfg IS NULL OR NOT ('search_path=public, pg_temp' = ANY (v_cfg))
       OR v_dono <> 'safetycar_migrator' THEN
      RAISE EXCEPTION '0024: % deveria ser SECURITY DEFINER, com search_path fixo e dono safetycar_migrator', f;
    END IF;
    IF NOT has_function_privilege('safetycar_central', f, 'EXECUTE')
       OR has_function_privilege('safetycar_app', f, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(p.proacl) a WHERE p.oid = f AND a.grantee = 0) THEN
      RAISE EXCEPTION '0024: % deveria ser executável só pelo safetycar_central', f;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p
       WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'ler\_%') <> 19 THEN
    RAISE EXCEPTION '0024: esperava 19 funções ler_* (18 da 0022 e ler_regioes)';
  END IF;
  FOR f IN SELECT unnest(ARRAY['exige_permissao_parametros(uuid)'::regprocedure,
                               'exige_leitura_parametros(uuid)'::regprocedure]) LOOP
    IF has_function_privilege('safetycar_central', f, 'EXECUTE')
       OR has_function_privilege('safetycar_app', f, 'EXECUTE') THEN
      RAISE EXCEPTION '0024: a auxiliar % deveria ser só do dono', f;
    END IF;
  END LOOP;
  -- A 0023 continua valendo: a Central não lê as regiões direto.
  IF has_table_privilege('safetycar_central', 'regiao', 'SELECT')
     OR has_table_privilege('safetycar_central', 'regiao_uf', 'SELECT') THEN
    RAISE EXCEPTION '0024: a Central não deveria ter SELECT direto em regiao ou regiao_uf';
  END IF;
END $$;
