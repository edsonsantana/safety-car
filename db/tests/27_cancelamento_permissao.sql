-- 27 — Regras da 0022, como safetycar_migrator:
--   - pendência 29: cancelar exige a permissão também do próprio solicitante (reajuste,
--     definição e parâmetro);
--   - pendência 24: repetir a situação do operador dá SC031, sem evento duplicado;
--   - pendência 25: concessão a operador inexistente ou inativo dá SC032 (o SC016 fica para o ator);
--   - pendência 26: status igual dá SC033 (o 22023 fica para inexistente e fora da Central).
-- Dados fictícios: e-mails @exemplo.invalid e uuids 00000000-…; ROLLBACK no fim.
--
-- id (…0000000f2a0N)  situação
-- 01 A   conceder_permissao (inicial)
-- 02 S   solicitar_reajuste_taxa (perde e ganha permissões ao longo do arquivo)
-- 03 P   aprovar_reajuste_taxa
-- 04 M   administrar_parametros (perde a permissão)
-- 05 N   administrar_parametros
-- 06 Z   sem permissão
-- 07 C   sem permissão (alvo de ativar e desativar)
-- 08 E   solicitar_reajuste_taxa (pede definições e perde a permissão)
-- 09 U   central ativo, sem cadastro de operador
-- 10 T   tomador

INSERT INTO usuario (id, keycloak_sub, email, perfil, status) VALUES
  ('00000000-0000-4000-8000-0000000f2a01', gen_random_uuid(), 'canc-a@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000f2a02', gen_random_uuid(), 'canc-s@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000f2a03', gen_random_uuid(), 'canc-p@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000f2a04', gen_random_uuid(), 'canc-m@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000f2a05', gen_random_uuid(), 'canc-n@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000f2a06', gen_random_uuid(), 'canc-z@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000f2a07', gen_random_uuid(), 'canc-c@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000f2a08', gen_random_uuid(), 'canc-e@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000f2a09', gen_random_uuid(), 'canc-u@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000f2a10', gen_random_uuid(), 'canc-t@exemplo.invalid', 'tomador', 'ativo');

CREATE FUNCTION pg_temp.u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT ('00000000-0000-4000-8000-0000000f2a' || CASE p
    WHEN 'A' THEN '01' WHEN 'S' THEN '02' WHEN 'P' THEN '03' WHEN 'M' THEN '04' WHEN 'N' THEN '05'
    WHEN 'Z' THEN '06' WHEN 'C' THEN '07' WHEN 'E' THEN '08' WHEN 'U' THEN '09' WHEN 'T' THEN '10'
    ELSE 'ff' END)::uuid
$f$;

SELECT conceder_permissao_inicial(pg_temp.u('A'), '[TESTE] administrador');
SELECT cadastrar_operador(pg_temp.u('A'), pg_temp.u(x), '[TESTE] equipe')
  FROM unnest(ARRAY['S','P','M','N','Z','C','E']) x;
SELECT conceder_permissao(pg_temp.u('A'), pg_temp.u('S'), 'solicitar_reajuste_taxa', '[TESTE] S');
SELECT conceder_permissao(pg_temp.u('A'), pg_temp.u('E'), 'solicitar_reajuste_taxa', '[TESTE] E');
SELECT conceder_permissao(pg_temp.u('A'), pg_temp.u('P'), 'aprovar_reajuste_taxa', '[TESTE] P');
SELECT conceder_permissao(pg_temp.u('A'), pg_temp.u(x), 'administrar_parametros', '[TESTE] parâmetros')
  FROM unnest(ARRAY['M','N']) x;

CREATE TEMP TABLE v (k text PRIMARY KEY, id uuid);
CREATE FUNCTION pg_temp.id(p text) RETURNS uuid LANGUAGE sql AS $f$ SELECT id FROM v WHERE k = p $f$;
CREATE FUNCTION pg_temp.eventos(p_acao text, p_entidade uuid) RETURNS bigint LANGUAGE sql AS $f$
  SELECT count(*) FROM auditoria WHERE acao = p_acao AND entidade_id = p_entidade
$f$;

-- ---------- Pendência 29: reajuste ----------
INSERT INTO regra_taxa (tipo_parceiro_codigo, servico_codigo, uf, componente, unidade, valor, situacao) VALUES
  ('chaveiro', 'pneu',    NULL, 'base', 'centavos', 10000, 'definido'),
  ('chaveiro', 'bateria', NULL, 'base', 'centavos', 20000, 'definido');
CREATE FUNCTION pg_temp.pede_reajuste(p_ator text, p_servico text) RETURNS uuid LANGUAGE sql AS $f$
  SELECT solicitar_reajuste_taxa(pg_temp.u(p_ator), 5, '{chaveiro}', ARRAY[p_servico], NULL, NULL, true,
                                 '{base}', false, '[TESTE] reajuste')
$f$;

INSERT INTO v SELECT 'R_COM', pg_temp.pede_reajuste('S', 'pneu');
SELECT pg_temp.aceita($$SELECT cancelar_reajuste_taxa(pg_temp.u('S'), pg_temp.id('R_COM'), '[TESTE] desisti')$$,
  'reajuste: o solicitante com solicitar_reajuste_taxa cancela o próprio lote');
INSERT INTO v SELECT 'R_SEM', pg_temp.pede_reajuste('S', 'pneu');
INSERT INTO v SELECT 'R_APR', pg_temp.pede_reajuste('S', 'bateria');
SELECT revogar_permissao(pg_temp.u('A'), pg_temp.u('S'), 'solicitar_reajuste_taxa', '[TESTE] perdeu');
SELECT pg_temp.espera_erro($$SELECT cancelar_reajuste_taxa(pg_temp.u('S'), pg_temp.id('R_SEM'), '[TESTE] desisti')$$,
  'SC016', 'reajuste: o solicitante que perdeu a permissão não cancela o próprio lote (antes da 0022, cancelava)');
SELECT pg_temp.confere(pg_temp.eventos('central_reajuste_cancelado', pg_temp.id('R_SEM')) = 0,
  'reajuste: a recusa não grava evento');
SELECT pg_temp.aceita($$SELECT cancelar_reajuste_taxa(pg_temp.u('P'), pg_temp.id('R_SEM'), '[TESTE] cancelado pelo aprovador')$$,
  'reajuste: quem aprova continua cancelando o lote de outro');
SELECT conceder_permissao(pg_temp.u('A'), pg_temp.u('S'), 'aprovar_reajuste_taxa', '[TESTE] S agora aprova');
SELECT pg_temp.aceita($$SELECT cancelar_reajuste_taxa(pg_temp.u('S'), pg_temp.id('R_APR'), '[TESTE] desisti')$$,
  'reajuste: o solicitante que tem aprovar_reajuste_taxa (e não mais solicitar) cancela o próprio lote');
SELECT pg_temp.espera_erro($$SELECT cancelar_reajuste_taxa(pg_temp.u('Z'), pg_temp.id('R_APR'), '[TESTE]')$$,
  'SC016', 'reajuste: quem não pediu nem aprova não cancela (inalterado)');
SELECT pg_temp.espera_erro($$SELECT cancelar_reajuste_taxa(pg_temp.u('Z'), pg_temp.u('?'), '[TESTE]')$$,
  'SC016', 'reajuste: sem permissão e com id inexistente, SC016 (e não 22023): não revela se o lote existe');

-- ---------- Pendência 29: definição ----------
CREATE FUNCTION pg_temp.pede_definicao(p_componente text) RETURNS uuid LANGUAGE sql AS $f$
  SELECT solicitar_definicao_taxa(pg_temp.u('E'),
    format('[{"tipo_parceiro":"mecanica","servico":"bateria","componente":"%s","valor":100,"uf":"PR"}]', p_componente)::jsonb,
    '[TESTE] definição')
$f$;
INSERT INTO v SELECT 'D_COM', pg_temp.pede_definicao('base');
SELECT pg_temp.aceita($$SELECT cancelar_definicao_taxa(pg_temp.u('E'), pg_temp.id('D_COM'), '[TESTE] desisti')$$,
  'definição: o solicitante com solicitar_reajuste_taxa cancela o próprio lote');
INSERT INTO v SELECT 'D_SEM', pg_temp.pede_definicao('minimo');
SELECT revogar_permissao(pg_temp.u('A'), pg_temp.u('E'), 'solicitar_reajuste_taxa', '[TESTE] perdeu');
SELECT pg_temp.espera_erro($$SELECT cancelar_definicao_taxa(pg_temp.u('E'), pg_temp.id('D_SEM'), '[TESTE] desisti')$$,
  'SC016', 'definição: o solicitante que perdeu a permissão não cancela o próprio lote (antes da 0022, cancelava)');
SELECT pg_temp.aceita($$SELECT cancelar_definicao_taxa(pg_temp.u('P'), pg_temp.id('D_SEM'), '[TESTE] cancelado pelo aprovador')$$,
  'definição: quem aprova continua cancelando o lote de outro');
SELECT pg_temp.espera_erro($$SELECT cancelar_definicao_taxa(pg_temp.u('Z'), pg_temp.u('?'), '[TESTE]')$$,
  'SC016', 'definição: sem permissão e com id inexistente, SC016 (e não 22023): não revela se o lote existe');

-- ---------- Pendência 29: parâmetro ----------
INSERT INTO v SELECT 'P_COM', solicitar_alteracao_parametro(pg_temp.u('N'), 'limite_variacao_reajuste', 22, '[TESTE] pedido');
SELECT pg_temp.aceita($$SELECT cancelar_alteracao_parametro(pg_temp.u('N'), pg_temp.id('P_COM'), '[TESTE] desisti')$$,
  'parâmetro: o solicitante com administrar_parametros cancela o próprio pedido');
INSERT INTO v SELECT 'P_SEM', solicitar_alteracao_parametro(pg_temp.u('M'), 'limite_variacao_reajuste', 25, '[TESTE] pedido');
SELECT revogar_permissao(pg_temp.u('A'), pg_temp.u('M'), 'administrar_parametros', '[TESTE] perdeu');
SELECT pg_temp.espera_erro($$SELECT cancelar_alteracao_parametro(pg_temp.u('M'), pg_temp.id('P_SEM'), '[TESTE] desisti')$$,
  'SC016', 'parâmetro: o solicitante que perdeu administrar_parametros não cancela (antes da 0022, cancelava)');
SELECT pg_temp.aceita($$SELECT cancelar_alteracao_parametro(pg_temp.u('N'), pg_temp.id('P_SEM'), '[TESTE] cancelado por N')$$,
  'parâmetro: outro titular de administrar_parametros cancela o pedido');
SELECT pg_temp.espera_erro($$SELECT cancelar_alteracao_parametro(pg_temp.u('Z'), pg_temp.u('?'), '[TESTE]')$$,
  'SC016', 'parâmetro: sem permissão e com id inexistente, SC016 (e não 22023): não revela se o pedido existe');

-- ---------- Pendência 24: repetir a situação do operador ----------
SELECT pg_temp.espera_erro($$SELECT definir_operador_ativo(pg_temp.u('A'), pg_temp.u('C'), true, '[TESTE] de novo')$$,
  'SC031', 'ativar quem já está ativo: SC031');
SELECT pg_temp.confere(pg_temp.eventos('central_ativar_operador', pg_temp.u('C')) = 0,
  'a repetição não grava evento de ativação');
SELECT pg_temp.aceita($$SELECT definir_operador_ativo(pg_temp.u('A'), pg_temp.u('C'), false, '[TESTE] afastado')$$,
  'desativar quem está ativo é aceito');
SELECT pg_temp.espera_erro($$SELECT definir_operador_ativo(pg_temp.u('A'), pg_temp.u('C'), false, '[TESTE] de novo')$$,
  'SC031', 'desativar quem já está inativo: SC031');
SELECT pg_temp.confere(pg_temp.eventos('central_desativar_operador', pg_temp.u('C')) = 1,
  'um só evento de desativação, apesar da repetição');
SELECT pg_temp.espera_erro($$SELECT definir_operador_ativo(pg_temp.u('A'), pg_temp.u('?'), true, '[TESTE]')$$,
  '22023', 'operador inexistente continua 22023');

-- ---------- Pendência 25: alvo da concessão inexistente ou inativo ----------
SELECT pg_temp.espera_erro($$SELECT conceder_permissao(pg_temp.u('A'), pg_temp.u('C'), 'solicitar_reajuste_taxa', '[TESTE]')$$,
  'SC032', 'concessão a operador inativo: SC032');
SELECT pg_temp.espera_erro($$SELECT conceder_permissao(pg_temp.u('A'), pg_temp.u('U'), 'solicitar_reajuste_taxa', '[TESTE]')$$,
  'SC032', 'concessão a central que não é operador: SC032');
SELECT pg_temp.espera_erro($$SELECT conceder_permissao(pg_temp.u('Z'), pg_temp.u('N'), 'solicitar_reajuste_taxa', '[TESTE]')$$,
  'SC016', 'quem concede sem conceder_permissao continua SC016');
SELECT pg_temp.aceita($$SELECT definir_operador_ativo(pg_temp.u('A'), pg_temp.u('C'), true, '[TESTE] retorno')$$,
  'C volta a ativo');
SELECT pg_temp.aceita($$SELECT conceder_permissao(pg_temp.u('A'), pg_temp.u('C'), 'solicitar_reajuste_taxa', '[TESTE]')$$,
  'concessão a operador ativo é aceita');

-- ---------- Pendência 26: status igual ----------
SELECT pg_temp.espera_erro($$SELECT definir_status_usuario_central(pg_temp.u('A'), pg_temp.u('C'), 'ativo', '[TESTE]')$$,
  'SC033', 'status igual: SC033');
SELECT pg_temp.espera_erro($$SELECT definir_status_usuario_central(pg_temp.u('A'), pg_temp.u('?'), 'suspenso', '[TESTE]')$$,
  '22023', 'usuário inexistente continua 22023');
SELECT pg_temp.espera_erro($$SELECT definir_status_usuario_central(pg_temp.u('A'), pg_temp.u('T'), 'suspenso', '[TESTE]')$$,
  '22023', 'usuário fora da Central continua 22023');
SELECT pg_temp.aceita($$SELECT definir_status_usuario_central(pg_temp.u('A'), pg_temp.u('C'), 'suspenso', '[TESTE] suspenso')$$,
  'mudar o status é aceito');
SELECT pg_temp.espera_erro($$SELECT definir_status_usuario_central(pg_temp.u('A'), pg_temp.u('C'), 'suspenso', '[TESTE] de novo')$$,
  'SC033', 'suspender de novo: SC033');
