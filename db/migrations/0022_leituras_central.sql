-- 0022 — Leituras da Central por funções que conferem a permissão no banco (aditiva).
--
-- Por quê (pendência 22, opção B, decidida em 01/12/2026): até aqui o safetycar_central lê
-- tabelas e visões direto (0014 a 0019), e quem decide se o operador pode ler é a API
-- (operador_tem_permissao antes da consulta). Com SELECT direto, o papel conseguiria ler sem
-- passar por essa conferência. Esta migração cria as funções de leitura que a API passa a
-- usar; cada uma recebe o ator, confere a permissão efetiva NO BANCO e só então devolve o dado.
--
-- Divisão decidida: esta migração é ADITIVA para as leituras (nenhum SELECT é revogado aqui).
-- O REVOKE do SELECT direto fica na 0023, aplicada só depois da API nova. Ordem de deploy:
-- 0022 -> API nova -> 0023.
--
-- O que muda:
--   1) Funções de leitura ler_* (pendências 22 e 23). Todas:
--      - LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp, dono
--        safetycar_migrator; EXECUTE só para safetycar_central (nem PUBLIC nem safetycar_app);
--      - conferem a permissão ANTES de qualquer busca (SC016): ator nulo, inexistente, inativo
--        ou sem a permissão recebe o mesmo erro, e quem não pode ler não descobre se um id existe;
--      - id inexistente: zero linhas (a API responde 404); no histórico de parâmetro, chave
--        desconhecida: 22023;
--      - listas paginadas: p_limite de 1 a 100 e p_offset de 0 a 999900 (22023 fora disso), e a
--        coluna total, contada à parte, com a página por LEFT JOIN: além do fim volta uma linha
--        só com o total (e o id nulo). É o contrato que a API já usa;
--      - nunca devolvem motivo de concessão ou revogação de permissão; e-mail só nas funções de
--        operadores, com conceder_permissao (pendência 23; o banco não guarda nome).
--   2) Cancelamento exige a permissão (pendência 29): o solicitante precisa de
--      solicitar_reajuste_taxa ou aprovar_reajuste_taxa (reajuste, 0019; definição, 0017), ou de
--      administrar_parametros (parâmetro, 0018). Antes, bastava ser operador ativo.
--   3) Bloco separado: códigos próprios para recusas que juntavam casos (pendências 24 a 26).
--
-- Códigos de erro novos:
--   SC031 operador já está nessa situação (ativar ativo, desativar inativo) — definir_operador_ativo
--   SC032 operador alvo da concessão inexistente ou inativo (antes SC016, o mesmo de "ator sem
--         permissão") — trigger permissao_concessao_validar
--   SC033 usuário já está nesse status — definir_status_usuario_central (antes 22023)

-- ---------------------------------------------------------------------
-- Auxiliares (internas: sem EXECUTE para ninguém além do dono)
-- ---------------------------------------------------------------------

-- Paginação das leituras: limite de 1 a 100 e deslocamento de 0 a 999900 (100 por página,
-- até a página 10000), os mesmos tetos da API.
CREATE FUNCTION exige_paginacao(p_limite integer, p_offset integer) RETURNS void
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  IF p_limite IS NULL OR p_limite < 1 OR p_limite > 100 THEN
    RAISE EXCEPTION 'limite deve ir de 1 a 100' USING ERRCODE = '22023';
  END IF;
  IF p_offset IS NULL OR p_offset < 0 OR p_offset > 999900 THEN
    RAISE EXCEPTION 'deslocamento deve ir de 0 a 999900' USING ERRCODE = '22023';
  END IF;
END $$;

-- Situação de lote ou pedido: nula (sem filtro) ou uma das quatro.
CREATE FUNCTION exige_situacao_filtro(p_situacao text) RETURNS void
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  IF p_situacao IS NOT NULL AND p_situacao NOT IN ('solicitado','aprovado','rejeitado','cancelado') THEN
    RAISE EXCEPTION 'situação inválida' USING ERRCODE = '22023';
  END IF;
END $$;

-- Quem lê os parâmetros: administrar_parametros, solicitar ou aprovar reajuste (quem pede
-- reajuste precisa ver o limite de variação).
CREATE FUNCTION exige_leitura_parametros(p_ator uuid) RETURNS void
LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF p_ator IS NULL OR NOT (operador_tem_permissao(p_ator, 'administrar_parametros')
                            OR operador_tem_permissao(p_ator, 'solicitar_reajuste_taxa')
                            OR operador_tem_permissao(p_ator, 'aprovar_reajuste_taxa')) THEN
    RAISE EXCEPTION 'ator sem permissão de leitura de parâmetros' USING ERRCODE = 'SC016';
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 1) Leituras: permissões (qualquer operador ativo)
-- ---------------------------------------------------------------------

-- Permissões EFETIVAS do próprio ator, em ordem de código.
CREATE FUNCTION ler_permissoes_ator(p_ator uuid)
RETURNS TABLE (codigo text, sensivel boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM exige_operador_ativo(p_ator);
  RETURN QUERY
    SELECT p.permissao_codigo, p.sensivel
      FROM vw_operador_permissao p
     WHERE p.operador_id = p_ator AND p.efetiva
     ORDER BY p.permissao_codigo;
END $$;

-- Catálogo de permissões, inclusive as inativas, em ordem de código.
CREATE FUNCTION ler_catalogo_permissoes(p_ator uuid)
RETURNS TABLE (codigo text, nome text, descricao text, sensivel boolean, ativo boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM exige_operador_ativo(p_ator);
  RETURN QUERY
    SELECT c.codigo, c.nome, c.descricao, c.sensivel, c.ativo
      FROM permissao_central c
     ORDER BY c.codigo;
END $$;

-- ---------------------------------------------------------------------
-- 1) Leituras: operadores e usuários da Central (conceder_permissao)
-- ---------------------------------------------------------------------

-- Operadores, em ordem de criação e id, com e-mail e status do usuário (pendência 23).
CREATE FUNCTION ler_operadores(p_ator uuid, p_limite integer, p_offset integer)
RETURNS TABLE (total integer, usuario_id uuid, ativo boolean, criado_em timestamptz,
               ultimo_acesso_em timestamptz, email text, status text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM exige_permissao(p_ator, 'conceder_permissao');
  PERFORM exige_paginacao(p_limite, p_offset);
  RETURN QUERY
    WITH t AS (SELECT count(*)::integer AS n FROM vw_operador_central),
         pg AS (
           SELECT o.usuario_id, o.ativo, o.criado_em, o.ultimo_acesso_em,
                  u.email::text AS email, u.status
             FROM vw_operador_central o
             JOIN usuario u ON u.id = o.usuario_id
            ORDER BY o.criado_em, o.usuario_id
            LIMIT p_limite OFFSET p_offset)
    SELECT t.n, pg.usuario_id, pg.ativo, pg.criado_em, pg.ultimo_acesso_em, pg.email, pg.status
      FROM t LEFT JOIN pg ON true
     ORDER BY pg.criado_em, pg.usuario_id;
END $$;

-- Um operador; zero linhas se o id não é operador.
CREATE FUNCTION ler_operador(p_ator uuid, p_operador uuid)
RETURNS TABLE (usuario_id uuid, ativo boolean, criado_em timestamptz,
               ultimo_acesso_em timestamptz, email text, status text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM exige_permissao(p_ator, 'conceder_permissao');
  RETURN QUERY
    SELECT o.usuario_id, o.ativo, o.criado_em, o.ultimo_acesso_em, u.email::text, u.status
      FROM vw_operador_central o
      JOIN usuario u ON u.id = o.usuario_id
     WHERE o.usuario_id = p_operador;
END $$;

-- Histórico de concessões de um operador, sem os motivos (texto livre).
CREATE FUNCTION ler_operador_permissoes(p_ator uuid, p_operador uuid)
RETURNS TABLE (codigo text, sensivel boolean, vigente boolean, efetiva boolean,
               concedida_em timestamptz, concedida_por uuid, revogada_em timestamptz,
               revogada_por uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM exige_permissao(p_ator, 'conceder_permissao');
  RETURN QUERY
    SELECT p.permissao_codigo, p.sensivel, p.vigente, p.efetiva, p.concedida_em,
           p.concedida_por, p.revogada_em, p.revogada_por
      FROM vw_operador_permissao p
     WHERE p.operador_id = p_operador
     ORDER BY p.concedida_em, p.concessao_id;
END $$;

-- Usuários da Central (não excluídos) que ainda não são operadores (pendência 23).
CREATE FUNCTION ler_usuarios_centrais_sem_operador(p_ator uuid, p_limite integer, p_offset integer)
RETURNS TABLE (total integer, usuario_id uuid, email text, status text, criado_em timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM exige_permissao(p_ator, 'conceder_permissao');
  PERFORM exige_paginacao(p_limite, p_offset);
  RETURN QUERY
    WITH base AS (
           SELECT u.id, u.email::text AS email, u.status, u.criado_em
             FROM usuario u
            WHERE u.perfil = 'central' AND u.excluido_em IS NULL
              AND NOT EXISTS (SELECT 1 FROM operador_central o WHERE o.usuario_id = u.id)),
         t AS (SELECT count(*)::integer AS n FROM base),
         pg AS (SELECT * FROM base ORDER BY base.criado_em, base.id LIMIT p_limite OFFSET p_offset)
    SELECT t.n, pg.id, pg.email, pg.status, pg.criado_em
      FROM t LEFT JOIN pg ON true
     ORDER BY pg.criado_em, pg.id;
END $$;

-- ---------------------------------------------------------------------
-- 1) Leituras: reajustes (solicitar_reajuste_taxa ou aprovar_reajuste_taxa)
-- ---------------------------------------------------------------------

CREATE FUNCTION ler_reajustes(p_ator uuid, p_limite integer, p_offset integer, p_situacao text,
                              p_de timestamptz, p_ate timestamptz)
RETURNS TABLE (total integer, id uuid, situacao text, percentual_bp integer, tipos_parceiro text[],
               servicos text[], ufs text[], regioes text[], inclui_nacional boolean,
               componentes text[], inclui_pontos_base boolean, solicitado_por uuid,
               solicitado_em timestamptz, decidido_por uuid, decidido_em timestamptz,
               inicio_efetivo timestamptz, regras_afetadas integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM exige_solicitar_ou_aprovar_taxa(p_ator);
  PERFORM exige_paginacao(p_limite, p_offset);
  PERFORM exige_situacao_filtro(p_situacao);
  RETURN QUERY
    WITH base AS (
           SELECT r.* FROM vw_reajuste_taxa r
            WHERE (p_situacao IS NULL OR r.situacao = p_situacao)
              AND (p_de IS NULL OR r.solicitado_em >= p_de)
              AND (p_ate IS NULL OR r.solicitado_em < p_ate)),
         t AS (SELECT count(*)::integer AS n FROM base),
         pg AS (SELECT * FROM base ORDER BY base.solicitado_em DESC, base.id DESC
                 LIMIT p_limite OFFSET p_offset)
    SELECT t.n, pg.id, pg.situacao, pg.percentual_bp, pg.tipos_parceiro, pg.servicos, pg.ufs,
           pg.regioes, pg.inclui_nacional, pg.componentes, pg.inclui_pontos_base,
           pg.solicitado_por, pg.solicitado_em, pg.decidido_por, pg.decidido_em,
           pg.inicio_efetivo, pg.regras_afetadas
      FROM t LEFT JOIN pg ON true
     ORDER BY pg.solicitado_em DESC, pg.id DESC;
END $$;

-- Um lote de reajuste, com os motivos; zero linhas se não existe.
CREATE FUNCTION ler_reajuste(p_ator uuid, p_id uuid)
RETURNS TABLE (id uuid, situacao text, percentual_bp integer, tipos_parceiro text[],
               servicos text[], ufs text[], regioes text[], inclui_nacional boolean,
               componentes text[], inclui_pontos_base boolean, solicitado_por uuid,
               solicitado_em timestamptz, decidido_por uuid, decidido_em timestamptz,
               inicio_efetivo timestamptz, regras_afetadas integer, motivo text,
               motivo_excecao text, indice_referencia text, limite_bp_na_criacao integer,
               motivo_decisao text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM exige_solicitar_ou_aprovar_taxa(p_ator);
  RETURN QUERY
    SELECT r.id, r.situacao, r.percentual_bp, r.tipos_parceiro, r.servicos, r.ufs, r.regioes,
           r.inclui_nacional, r.componentes, r.inclui_pontos_base, r.solicitado_por,
           r.solicitado_em, r.decidido_por, r.decidido_em, r.inicio_efetivo, r.regras_afetadas,
           r.motivo, r.motivo_excecao, r.indice_referencia, r.limite_bp_na_criacao,
           r.motivo_decisao
      FROM vw_reajuste_taxa r
     WHERE r.id = p_id;
END $$;

-- Regras reajustadas pelo lote: valor base (da regra substituída) e valor novo.
CREATE FUNCTION ler_reajuste_regras(p_ator uuid, p_id uuid)
RETURNS TABLE (regra_id uuid, regra_origem_id uuid, tipo_parceiro_codigo text,
               servico_codigo text, uf text, componente text, unidade text, valor_base bigint,
               valor_novo bigint, inicio_vigencia timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM exige_solicitar_ou_aprovar_taxa(p_ator);
  RETURN QUERY
    SELECT g.regra_id, g.regra_origem_id, g.tipo_parceiro_codigo, g.servico_codigo, g.uf::text,
           g.componente, g.unidade, g.valor_base, g.valor_novo, g.inicio_vigencia
      FROM vw_reajuste_taxa_regra g
     WHERE g.reajuste_id = p_id
     ORDER BY g.tipo_parceiro_codigo, g.servico_codigo, g.uf NULLS FIRST, g.componente, g.regra_id;
END $$;

-- ---------------------------------------------------------------------
-- 1) Leituras: definição da primeira tarifa (solicitar ou aprovar reajuste)
-- ---------------------------------------------------------------------

CREATE FUNCTION ler_definicoes(p_ator uuid, p_limite integer, p_offset integer, p_situacao text,
                               p_de timestamptz, p_ate timestamptz)
RETURNS TABLE (total integer, id uuid, situacao text, itens bigint, solicitado_por uuid,
               solicitado_em timestamptz, decidido_por uuid, decidido_em timestamptz,
               inicio_efetivo timestamptz, regras_afetadas integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM exige_solicitar_ou_aprovar_taxa(p_ator);
  PERFORM exige_paginacao(p_limite, p_offset);
  PERFORM exige_situacao_filtro(p_situacao);
  RETURN QUERY
    WITH base AS (
           SELECT d.* FROM vw_definicao_taxa d
            WHERE (p_situacao IS NULL OR d.situacao = p_situacao)
              AND (p_de IS NULL OR d.solicitado_em >= p_de)
              AND (p_ate IS NULL OR d.solicitado_em < p_ate)),
         t AS (SELECT count(*)::integer AS n FROM base),
         pg AS (SELECT * FROM base ORDER BY base.solicitado_em DESC, base.id DESC
                 LIMIT p_limite OFFSET p_offset)
    SELECT t.n, pg.id, pg.situacao, pg.itens, pg.solicitado_por, pg.solicitado_em,
           pg.decidido_por, pg.decidido_em, pg.inicio_efetivo, pg.regras_afetadas
      FROM t LEFT JOIN pg ON true
     ORDER BY pg.solicitado_em DESC, pg.id DESC;
END $$;

-- Um lote de definição, com os motivos; zero linhas se não existe.
CREATE FUNCTION ler_definicao(p_ator uuid, p_id uuid)
RETURNS TABLE (id uuid, situacao text, itens bigint, solicitado_por uuid,
               solicitado_em timestamptz, decidido_por uuid, decidido_em timestamptz,
               inicio_efetivo timestamptz, regras_afetadas integer, motivo text,
               motivo_decisao text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM exige_solicitar_ou_aprovar_taxa(p_ator);
  RETURN QUERY
    SELECT d.id, d.situacao, d.itens, d.solicitado_por, d.solicitado_em, d.decidido_por,
           d.decidido_em, d.inicio_efetivo, d.regras_afetadas, d.motivo, d.motivo_decisao
      FROM vw_definicao_taxa d
     WHERE d.id = p_id;
END $$;

-- Itens gravados de um lote (região já expandida em UFs).
CREATE FUNCTION ler_definicao_itens(p_ator uuid, p_id uuid)
RETURNS TABLE (id uuid, tipo_parceiro_codigo text, servico_codigo text, uf text,
               regiao_codigo text, componente text, unidade text, valor bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM exige_solicitar_ou_aprovar_taxa(p_ator);
  RETURN QUERY
    SELECT i.id, i.tipo_parceiro_codigo, i.servico_codigo, i.uf::text, i.regiao_codigo,
           i.componente, i.unidade, i.valor
      FROM definicao_taxa_item i
     WHERE i.definicao_id = p_id
     ORDER BY i.tipo_parceiro_codigo, i.servico_codigo, i.uf NULLS FIRST, i.componente, i.id;
END $$;

-- Regras criadas pela aprovação de um lote (vazia enquanto não aprovado).
CREATE FUNCTION ler_definicao_regras(p_ator uuid, p_id uuid)
RETURNS TABLE (id uuid, regra_origem_id uuid, tipo_parceiro_codigo text, servico_codigo text,
               uf text, componente text, unidade text, valor bigint, inicio_vigencia timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM exige_solicitar_ou_aprovar_taxa(p_ator);
  RETURN QUERY
    SELECT r.id, r.regra_origem_id, r.tipo_parceiro_codigo, r.servico_codigo, r.uf::text,
           r.componente, r.unidade, r.valor, r.inicio_vigencia
      FROM regra_taxa r
     WHERE r.definicao_id = p_id
     ORDER BY r.tipo_parceiro_codigo, r.servico_codigo, r.uf NULLS FIRST, r.componente, r.id;
END $$;

-- ---------------------------------------------------------------------
-- 1) Leituras: parâmetros
-- ---------------------------------------------------------------------

-- Catálogo ativo com o valor de agora e se há pedido em aberto (só booleano: o id do pedido
-- só sai nas funções de administrar_parametros).
CREATE FUNCTION ler_parametros(p_ator uuid)
RETURNS TABLE (chave text, descricao text, tipo text, minimo numeric, maximo numeric,
               sensivel boolean, valor numeric, vigente_desde timestamptz, pedido_em_aberto boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM exige_leitura_parametros(p_ator);
  RETURN QUERY
    SELECT p.chave, p.descricao, p.tipo, p.minimo, p.maximo, p.sensivel, p.valor,
           p.vigente_desde,
           EXISTS (SELECT 1 FROM vw_parametro_alteracao a
                    WHERE a.parametro_chave = p.chave AND a.situacao = 'solicitado')
      FROM vw_parametro_vigente p
     ORDER BY p.chave;
END $$;

-- Histórico de valores de um parâmetro, do mais recente ao mais antigo. Chave desconhecida ou
-- inativa: 22023.
CREATE FUNCTION ler_parametro_historico(p_ator uuid, p_chave text, p_limite integer, p_offset integer)
RETURNS TABLE (total integer, id uuid, valor numeric, origem text, referencia_alinhamento text,
               motivo text, alterado_por uuid, aprovado_por uuid, alteracao_id uuid,
               inicio_vigencia timestamptz, fim_vigencia timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM exige_permissao(p_ator, 'administrar_parametros');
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

-- Pedidos de alteração de parâmetro, do mais recente ao mais antigo.
CREATE FUNCTION ler_parametro_alteracoes(p_ator uuid, p_limite integer, p_offset integer,
                                         p_situacao text, p_chave text, p_de timestamptz,
                                         p_ate timestamptz)
RETURNS TABLE (total integer, id uuid, parametro_chave text, valor_novo numeric,
               valor_na_criacao numeric, situacao text, solicitado_por uuid,
               solicitado_em timestamptz, decidido_por uuid, decidido_em timestamptz,
               inicio_efetivo timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM exige_permissao(p_ator, 'administrar_parametros');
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

-- Um pedido de alteração, com os motivos; zero linhas se não existe.
CREATE FUNCTION ler_parametro_alteracao(p_ator uuid, p_id uuid)
RETURNS TABLE (id uuid, parametro_chave text, valor_novo numeric, valor_na_criacao numeric,
               situacao text, solicitado_por uuid, solicitado_em timestamptz, decidido_por uuid,
               decidido_em timestamptz, inicio_efetivo timestamptz, motivo text,
               referencia_alinhamento text, motivo_decisao text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM exige_permissao(p_ator, 'administrar_parametros');
  RETURN QUERY
    SELECT a.id, a.parametro_chave, a.valor_novo, a.valor_na_criacao, a.situacao,
           a.solicitado_por, a.solicitado_em, a.decidido_por, a.decidido_em, a.inicio_efetivo,
           a.motivo, a.referencia_alinhamento, a.motivo_decisao
      FROM vw_parametro_alteracao a
     WHERE a.id = p_id;
END $$;

-- Um valor gravado e o anterior (o que terminou quando ele começou). Usada logo depois de
-- alterar_parametro e aprovar_alteracao_parametro, pelo id que elas devolvem: dentro da mesma
-- transação, vw_parametro_vigente ainda mostra o valor antigo (filtra por now()).
CREATE FUNCTION ler_parametro_valor(p_ator uuid, p_valor_id uuid)
RETURNS TABLE (chave text, valor numeric, valor_anterior numeric, inicio_vigencia timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM exige_permissao(p_ator, 'administrar_parametros');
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
-- 2) Cancelamento exige a permissão (pendência 29)
-- ---------------------------------------------------------------------
-- Antes, o próprio solicitante cancelava só por ser operador ativo, mesmo sem a permissão.
-- Agora: o solicitante precisa de solicitar_reajuste_taxa ou aprovar_reajuste_taxa (reajuste e
-- definição) ou de administrar_parametros (parâmetro); quem não é o solicitante continua
-- precisando de aprovar_reajuste_taxa (ou de administrar_parametros, no parâmetro).
-- A permissão vem ANTES de qualquer busca (e antes de exige_motivo): quem não tem nenhuma das
-- permissões recebe SC016 mesmo com um id inexistente, e não descobre se o lote existe.
-- O resto do corpo é o mesmo das versões anteriores (0019, 0017 e 0018).

CREATE OR REPLACE FUNCTION cancelar_reajuste_taxa(p_ator uuid, p_reajuste_id uuid, p_motivo text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_solicitante uuid; v_ator_anterior text := current_setting('safetycar.ator_usuario_id', true);
BEGIN
  -- 0022: a permissão antes de qualquer busca (antes, só exige_operador_ativo, e depois da busca).
  PERFORM exige_solicitar_ou_aprovar_taxa(p_ator);
  PERFORM exige_motivo(p_motivo);
  SELECT solicitado_por INTO v_solicitante FROM reajuste_taxa WHERE id = p_reajuste_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'reajuste inexistente: %', p_reajuste_id USING ERRCODE = '22023';
  END IF;
  IF p_ator IS DISTINCT FROM v_solicitante THEN
    PERFORM exige_permissao(p_ator, 'aprovar_reajuste_taxa');
  END IF;
  IF EXISTS (SELECT 1 FROM reajuste_taxa_decisao WHERE reajuste_id = p_reajuste_id) THEN
    RAISE EXCEPTION 'reajuste % já foi decidido', p_reajuste_id USING ERRCODE = 'SC020';
  END IF;
  PERFORM set_config('safetycar.ator_usuario_id', p_ator::text, true);
  INSERT INTO reajuste_taxa_decisao (reajuste_id, situacao, decidido_por, motivo)
  VALUES (p_reajuste_id, 'cancelado', p_ator, p_motivo);
  INSERT INTO auditoria (ator_usuario_id, acao, entidade, entidade_id, antes, depois)
  VALUES (p_ator, 'central_reajuste_cancelado', 'reajuste_taxa', p_reajuste_id,
          jsonb_build_object('situacao', 'solicitado'),
          jsonb_build_object('situacao', 'cancelado', 'motivo', p_motivo));
  PERFORM set_config('safetycar.ator_usuario_id', coalesce(v_ator_anterior, ''), true);
END $$;

CREATE OR REPLACE FUNCTION cancelar_definicao_taxa(p_ator uuid, p_definicao_id uuid, p_motivo text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_solicitante uuid; v_ator_anterior text := current_setting('safetycar.ator_usuario_id', true);
BEGIN
  -- 0022: a permissão antes de qualquer busca (antes, só exige_operador_ativo, e depois da busca).
  PERFORM exige_solicitar_ou_aprovar_taxa(p_ator);
  PERFORM exige_motivo(p_motivo);
  SELECT solicitado_por INTO v_solicitante FROM definicao_taxa WHERE id = p_definicao_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'lote de definição inexistente: %', p_definicao_id USING ERRCODE = '22023';
  END IF;
  IF p_ator IS DISTINCT FROM v_solicitante THEN
    PERFORM exige_permissao(p_ator, 'aprovar_reajuste_taxa');
  END IF;
  IF EXISTS (SELECT 1 FROM definicao_taxa_decisao WHERE definicao_id = p_definicao_id) THEN
    RAISE EXCEPTION 'lote de definição % já foi decidido', p_definicao_id USING ERRCODE = 'SC020';
  END IF;
  PERFORM set_config('safetycar.ator_usuario_id', p_ator::text, true);
  INSERT INTO definicao_taxa_decisao (definicao_id, situacao, decidido_por, motivo)
  VALUES (p_definicao_id, 'cancelado', p_ator, p_motivo);
  INSERT INTO auditoria (ator_usuario_id, acao, entidade, entidade_id, antes, depois)
  VALUES (p_ator, 'central_definicao_taxa_cancelada', 'definicao_taxa', p_definicao_id,
          jsonb_build_object('situacao', 'solicitado'),
          jsonb_build_object('situacao', 'cancelado', 'motivo', p_motivo));
  PERFORM set_config('safetycar.ator_usuario_id', coalesce(v_ator_anterior, ''), true);
END $$;

CREATE OR REPLACE FUNCTION cancelar_alteracao_parametro(p_ator uuid, p_alteracao_id uuid, p_motivo text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a parametro_alteracao; v_ator_anterior text := current_setting('safetycar.ator_usuario_id', true);
BEGIN
  -- 0022: administrar_parametros antes de qualquer busca, também para o solicitante (antes,
  -- bastava ser operador ativo, conferido depois da busca).
  PERFORM exige_permissao(p_ator, 'administrar_parametros');
  PERFORM exige_motivo(p_motivo);
  SELECT * INTO a FROM parametro_alteracao WHERE id = p_alteracao_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'pedido de alteração inexistente: %', p_alteracao_id USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM parametro_alteracao_decisao WHERE alteracao_id = a.id) THEN
    RAISE EXCEPTION 'pedido % já foi decidido', a.id USING ERRCODE = 'SC020';
  END IF;
  PERFORM set_config('safetycar.ator_usuario_id', p_ator::text, true);
  INSERT INTO parametro_alteracao_decisao (alteracao_id, situacao, decidido_por, motivo)
  VALUES (a.id, 'cancelado', p_ator, p_motivo);
  INSERT INTO auditoria (ator_usuario_id, acao, entidade, entidade_id, antes, depois)
  VALUES (p_ator, 'central_parametro_decidido', 'parametro_alteracao', a.id,
          jsonb_build_object('situacao', 'solicitado'),
          jsonb_build_object('situacao', 'cancelado', 'parametro_chave', a.parametro_chave, 'motivo', p_motivo));
  PERFORM set_config('safetycar.ator_usuario_id', coalesce(v_ator_anterior, ''), true);
END $$;

-- ---------------------------------------------------------------------
-- 3) Códigos próprios para recusas que juntavam casos (pendências 24, 25 e 26)
-- ---------------------------------------------------------------------
-- Bloco separado, decidido junto com a 0022. A API já pré-confere esses casos dentro da
-- transação; os códigos novos valem para as corridas e para quem chama as funções direto.

-- Pendência 24: repetir a situação (ativar quem está ativo, desativar quem está inativo) não
-- faz UPDATE sem efeito nem grava evento duplicado: SC031. O operador é travado (FOR UPDATE)
-- antes da conferência, depois do catálogo (mesma ordem de locks da 0016).
CREATE OR REPLACE FUNCTION definir_operador_ativo(p_ator uuid, p_operador uuid, p_ativo boolean, p_motivo text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_atual boolean; v_ator_anterior text := current_setting('safetycar.ator_usuario_id', true);
BEGIN
  PERFORM exige_motivo(p_motivo);
  PERFORM exige_permissao(p_ator, 'conceder_permissao');
  IF p_operador = p_ator THEN
    RAISE EXCEPTION 'ninguém altera o próprio cadastro de operador' USING ERRCODE = 'SC017';
  END IF;
  IF p_ativo IS NULL THEN
    RAISE EXCEPTION 'ativo é obrigatório' USING ERRCODE = '22023';
  END IF;
  -- Catálogo antes do operador (mesma ordem do trigger de concessão): o trigger do último
  -- titular roda depois com o lock já obtido.
  IF NOT p_ativo THEN
    PERFORM 1 FROM permissao_central WHERE codigo = 'conceder_permissao' FOR UPDATE;
  END IF;
  SELECT ativo INTO v_atual FROM operador_central WHERE usuario_id = p_operador FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'operador % inexistente', p_operador USING ERRCODE = '22023';
  END IF;
  IF v_atual = p_ativo THEN
    RAISE EXCEPTION 'operador % já está %', p_operador, CASE WHEN p_ativo THEN 'ativo' ELSE 'inativo' END
      USING ERRCODE = 'SC031';
  END IF;
  PERFORM set_config('safetycar.ator_usuario_id', p_ator::text, true);
  UPDATE operador_central SET ativo = p_ativo WHERE usuario_id = p_operador;
  INSERT INTO auditoria (ator_usuario_id, acao, entidade, entidade_id, depois)
  VALUES (p_ator, CASE WHEN p_ativo THEN 'central_ativar_operador' ELSE 'central_desativar_operador' END,
          'operador_central', p_operador, jsonb_build_object('motivo', p_motivo));
  PERFORM set_config('safetycar.ator_usuario_id', coalesce(v_ator_anterior, ''), true);
END $$;

-- Pendência 25: no trigger de concessão, o alvo inexistente ou inativo passa a SC032; o SC016
-- fica só para "quem concede não tem conceder_permissao". O resto é o corpo da 0014.
CREATE OR REPLACE FUNCTION permissao_concessao_validar() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_ativo boolean;
BEGIN
  NEW.concedida_em := clock_timestamp();
  NEW.papel_bd := session_user;

  -- O trigger BEFORE roda antes dos CHECKs: a regra "inicial só de conceder_permissao"
  -- (ck_concessao_inicial_so_conceder) é conferida aqui primeiro, antes de qualquer lock.
  IF NEW.origem = 'inicial' AND NEW.permissao_codigo IS DISTINCT FROM 'conceder_permissao' THEN
    RAISE EXCEPTION 'concessão inicial só serve para conceder_permissao (recebido: %)', NEW.permissao_codigo
      USING ERRCODE = '23514';
  END IF;

  -- Um único lock por linha do catálogo, já no modo final: FOR UPDATE na concessão inicial
  -- (serializa as iniciais; a segunda espera e termina em SC018) e FOR SHARE nas demais.
  -- Nunca FOR SHARE seguido de FOR UPDATE na mesma linha (duas iniciais simultâneas dariam 40P01).
  IF NEW.origem = 'inicial' THEN
    SELECT ativo INTO v_ativo FROM permissao_central WHERE codigo = NEW.permissao_codigo FOR UPDATE;
  ELSE
    SELECT ativo INTO v_ativo FROM permissao_central WHERE codigo = NEW.permissao_codigo FOR SHARE;
  END IF;
  IF v_ativo IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'permissão "%" inexistente ou inativa', NEW.permissao_codigo USING ERRCODE = '22023';
  END IF;

  -- Serializa as concessões do mesmo operador.
  SELECT ativo INTO v_ativo FROM operador_central WHERE usuario_id = NEW.operador_id FOR UPDATE;
  IF v_ativo IS DISTINCT FROM true THEN
    -- 0022: SC032 (antes SC016, o mesmo código de "ator sem permissão").
    RAISE EXCEPTION 'operador % inexistente ou inativo', NEW.operador_id USING ERRCODE = 'SC032';
  END IF;

  IF NEW.origem = 'inicial' THEN
    -- (Lock FOR UPDATE já obtido acima; o CHECK garante que a inicial é de conceder_permissao.)
    IF EXISTS (SELECT 1 FROM permissao_concessao c
                WHERE c.permissao_codigo = 'conceder_permissao'
                  AND NOT EXISTS (SELECT 1 FROM permissao_revogacao r WHERE r.concessao_id = c.id)) THEN
      RAISE EXCEPTION 'já existe concessão vigente de conceder_permissao; a concessão inicial não se aplica'
        USING ERRCODE = 'SC018';
    END IF;
  ELSE
    IF NEW.concedida_por = NEW.operador_id THEN
      RAISE EXCEPTION 'ninguém concede permissão a si mesmo' USING ERRCODE = 'SC017';
    END IF;
    IF NOT operador_tem_permissao(NEW.concedida_por, 'conceder_permissao') THEN
      RAISE EXCEPTION 'operador % não tem a permissão conceder_permissao vigente', NEW.concedida_por
        USING ERRCODE = 'SC016';
    END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM permissao_concessao c
              WHERE c.operador_id = NEW.operador_id AND c.permissao_codigo = NEW.permissao_codigo
                AND NOT EXISTS (SELECT 1 FROM permissao_revogacao r WHERE r.concessao_id = c.id)) THEN
    RAISE EXCEPTION 'operador % já tem a permissão "%" vigente', NEW.operador_id, NEW.permissao_codigo
      USING ERRCODE = 'SC018';
  END IF;
  RETURN NEW;
END $$;

-- Pendência 26 (parte do status): "já nesse status" passa a SC033; o 22023 fica para usuário
-- inexistente ou fora da Central e para status atual fora de ativo, suspenso ou bloqueado.
-- O resto é o corpo da 0020.
CREATE OR REPLACE FUNCTION definir_status_usuario_central(p_ator uuid, p_usuario uuid, p_status text, p_motivo text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_atual text; v_perfil text; v_ator_anterior text := current_setting('safetycar.ator_usuario_id', true);
BEGIN
  PERFORM exige_motivo(p_motivo);
  PERFORM exige_permissao(p_ator, 'conceder_permissao');
  IF p_usuario = p_ator THEN
    RAISE EXCEPTION 'ninguém altera o próprio status' USING ERRCODE = 'SC017';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('ativo', 'suspenso', 'bloqueado') THEN
    RAISE EXCEPTION 'status inválido para esta função: % (use ativo, suspenso ou bloqueado)', p_status
      USING ERRCODE = '22023';
  END IF;
  -- Catálogo antes do usuário (mesma ordem das demais funções da 0016).
  PERFORM 1 FROM permissao_central WHERE codigo = 'conceder_permissao' FOR UPDATE;
  SELECT status, perfil INTO v_atual, v_perfil FROM usuario WHERE id = p_usuario FOR UPDATE;
  IF NOT FOUND OR v_perfil <> 'central' THEN
    RAISE EXCEPTION 'usuário % inexistente ou fora da Central', p_usuario USING ERRCODE = '22023';
  END IF;
  IF v_atual = p_status THEN
    -- 0022: SC033 (antes 22023, o mesmo código de "inexistente").
    RAISE EXCEPTION 'usuário % já está %; nada a alterar', p_usuario, p_status USING ERRCODE = 'SC033';
  END IF;
  IF v_atual NOT IN ('ativo', 'suspenso', 'bloqueado') THEN
    RAISE EXCEPTION 'usuário % está %; esta função não o altera', p_usuario, v_atual USING ERRCODE = '22023';
  END IF;
  PERFORM set_config('safetycar.ator_usuario_id', p_ator::text, true);
  UPDATE usuario SET status = p_status WHERE id = p_usuario;   -- o trigger aplica a SC023
  INSERT INTO auditoria (ator_usuario_id, acao, entidade, entidade_id, antes, depois)
  VALUES (p_ator, 'central_definir_status_usuario', 'usuario', p_usuario,
          jsonb_build_object('status', v_atual),
          jsonb_build_object('status', p_status, 'motivo', p_motivo));
  PERFORM set_config('safetycar.ator_usuario_id', coalesce(v_ator_anterior, ''), true);
END $$;

-- ---------------------------------------------------------------------
-- Privilégios
-- ---------------------------------------------------------------------

-- Auxiliares: só o dono (chamadas de dentro das funções SECURITY DEFINER).
REVOKE ALL ON FUNCTION
  exige_paginacao(integer, integer),
  exige_situacao_filtro(text),
  exige_leitura_parametros(uuid)
FROM PUBLIC;

-- Leituras: só a Central.
REVOKE ALL ON FUNCTION
  ler_permissoes_ator(uuid),
  ler_catalogo_permissoes(uuid),
  ler_operadores(uuid, integer, integer),
  ler_operador(uuid, uuid),
  ler_operador_permissoes(uuid, uuid),
  ler_usuarios_centrais_sem_operador(uuid, integer, integer),
  ler_reajustes(uuid, integer, integer, text, timestamptz, timestamptz),
  ler_reajuste(uuid, uuid),
  ler_reajuste_regras(uuid, uuid),
  ler_definicoes(uuid, integer, integer, text, timestamptz, timestamptz),
  ler_definicao(uuid, uuid),
  ler_definicao_itens(uuid, uuid),
  ler_definicao_regras(uuid, uuid),
  ler_parametros(uuid),
  ler_parametro_historico(uuid, text, integer, integer),
  ler_parametro_alteracoes(uuid, integer, integer, text, text, timestamptz, timestamptz),
  ler_parametro_alteracao(uuid, uuid),
  ler_parametro_valor(uuid, uuid)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  ler_permissoes_ator(uuid),
  ler_catalogo_permissoes(uuid),
  ler_operadores(uuid, integer, integer),
  ler_operador(uuid, uuid),
  ler_operador_permissoes(uuid, uuid),
  ler_usuarios_centrais_sem_operador(uuid, integer, integer),
  ler_reajustes(uuid, integer, integer, text, timestamptz, timestamptz),
  ler_reajuste(uuid, uuid),
  ler_reajuste_regras(uuid, uuid),
  ler_definicoes(uuid, integer, integer, text, timestamptz, timestamptz),
  ler_definicao(uuid, uuid),
  ler_definicao_itens(uuid, uuid),
  ler_definicao_regras(uuid, uuid),
  ler_parametros(uuid),
  ler_parametro_historico(uuid, text, integer, integer),
  ler_parametro_alteracoes(uuid, integer, integer, text, text, timestamptz, timestamptz),
  ler_parametro_alteracao(uuid, uuid),
  ler_parametro_valor(uuid, uuid)
TO safetycar_central;
-- (As funções redefinidas com CREATE OR REPLACE mantêm os privilégios que já tinham.)
-- App: nada novo.

-- Conferência: cada ler_* é SECURITY DEFINER com search_path fixo, do migrator, executável
-- pela Central e por mais ninguém (nem PUBLIC nem o app); as auxiliares, só pelo dono.
DO $$
DECLARE f regprocedure; v_def boolean; v_cfg text[]; v_dono text;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'ler\_%' LOOP
    SELECT p.prosecdef, p.proconfig, pg_get_userbyid(p.proowner) INTO v_def, v_cfg, v_dono
      FROM pg_proc p WHERE p.oid = f;
    IF NOT v_def OR v_cfg IS NULL OR NOT ('search_path=public, pg_temp' = ANY (v_cfg))
       OR v_dono <> 'safetycar_migrator' THEN
      RAISE EXCEPTION '0022: % deveria ser SECURITY DEFINER, com search_path fixo e dono safetycar_migrator', f;
    END IF;
    IF NOT has_function_privilege('safetycar_central', f, 'EXECUTE')
       OR has_function_privilege('safetycar_app', f, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(p.proacl) a WHERE p.oid = f AND a.grantee = 0) THEN
      RAISE EXCEPTION '0022: % deveria ser executável só pelo safetycar_central', f;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p
       WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'ler\_%') <> 18 THEN
    RAISE EXCEPTION '0022: esperava 18 funções ler_*';
  END IF;
  FOR f IN SELECT unnest(ARRAY['exige_paginacao(integer, integer)'::regprocedure,
                               'exige_situacao_filtro(text)'::regprocedure,
                               'exige_leitura_parametros(uuid)'::regprocedure]) LOOP
    IF has_function_privilege('safetycar_central', f, 'EXECUTE')
       OR has_function_privilege('safetycar_app', f, 'EXECUTE') THEN
      RAISE EXCEPTION '0022: a auxiliar % deveria ser só do dono', f;
    END IF;
  END LOOP;
END $$;
