-- 29 — Aprovação de parâmetro sensível com permissão própria e ler_regioes (0024), pelo papel
-- safetycar_central. Preparação como postgres até "-- @como_central".
-- Dados fictícios: e-mails @exemplo.invalid e uuids 00000000-…; ROLLBACK no fim.
--
-- id (…0000000f4a0N)  quem   permissões
-- 01                 A      conceder_permissao (inicial)
-- 02                 M      administrar_parametros (pede)
-- 03                 D      nenhuma no início; recebe aprovar_alteracao_parametro no meio do teste
-- 04                 B      administrar_parametros e aprovar_alteracao_parametro
-- 05                 R      solicitar_reajuste_taxa
-- 06                 X      nenhuma
-- 07                 Q      aprovar_reajuste_taxa
-- 08                 N      administrar_parametros (não é o solicitante; não decide)

INSERT INTO usuario (id, keycloak_sub, email, perfil, status)
SELECT ('00000000-0000-4000-8000-0000000f4a0' || n)::uuid, gen_random_uuid(),
       'apr-' || n || '@exemplo.invalid', 'central', 'ativo'
  FROM generate_series(1, 8) n;
SELECT conceder_permissao_inicial('00000000-0000-4000-8000-0000000f4a01', '[TESTE] administrador');
SELECT cadastrar_operador('00000000-0000-4000-8000-0000000f4a01', ('00000000-0000-4000-8000-0000000f4a0' || n)::uuid,
                          '[TESTE] equipe')
  FROM generate_series(2, 8) n;
SELECT conceder_permissao('00000000-0000-4000-8000-0000000f4a01', ('00000000-0000-4000-8000-0000000f4a0' || n)::uuid,
                          p, '[TESTE] equipe')
  FROM (VALUES (2, 'administrar_parametros'), (4, 'administrar_parametros'), (4, 'aprovar_alteracao_parametro'),
               (5, 'solicitar_reajuste_taxa'), (7, 'aprovar_reajuste_taxa'), (8, 'administrar_parametros')) AS t(n, p);

-- @como_central

SELECT pg_temp.confere(session_user = 'safetycar_central', 'sessão como safetycar_central');
CREATE FUNCTION pg_temp.u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT ('00000000-0000-4000-8000-0000000f4a0' ||
          CASE p WHEN 'A' THEN '1' WHEN 'M' THEN '2' WHEN 'D' THEN '3' WHEN 'B' THEN '4'
                 WHEN 'R' THEN '5' WHEN 'X' THEN '6' WHEN 'Q' THEN '7' ELSE '8' END)::uuid
$f$;
CREATE TEMP TABLE v (k text PRIMARY KEY, id uuid);
CREATE FUNCTION pg_temp.id(p text) RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT id FROM v WHERE k = p $f$;

-- ---------- Pedido aberto antes de alguém ter a permissão nova ----------
INSERT INTO v (k, id)
SELECT 'P1', solicitar_alteracao_parametro(pg_temp.u('M'), 'limite_variacao_reajuste', 22, '[TESTE] ajuste');
SELECT pg_temp.confere(pg_temp.id('P1') IS NOT NULL, 'M (administrar_parametros) pede a alteração P1');

-- ---------- Só administrar_parametros: não decide ----------
SELECT pg_temp.espera_erro($$SELECT aprovar_alteracao_parametro(pg_temp.u('N'), pg_temp.id('P1'), '[TESTE] de acordo')$$,
  'SC016', 'só administrar_parametros: não aprova');
SELECT pg_temp.espera_erro($$SELECT rejeitar_alteracao_parametro(pg_temp.u('N'), pg_temp.id('P1'), '[TESTE] não')$$,
  'SC016', 'só administrar_parametros: não rejeita');
SELECT pg_temp.espera_erro($$SELECT aprovar_alteracao_parametro(pg_temp.u('N'), gen_random_uuid(), '[TESTE] de acordo')$$,
  'SC016', 'sem a permissão, id inexistente também dá SC016 (não descobre se existe)');
SELECT pg_temp.espera_erro($$SELECT aprovar_alteracao_parametro(pg_temp.u('N'), pg_temp.id('P1'), '')$$,
  'SC016', 'sem a permissão, motivo vazio também dá SC016 (a permissão vem antes do motivo)');
SELECT pg_temp.espera_erro($$SELECT rejeitar_alteracao_parametro(pg_temp.u('N'), gen_random_uuid(), '')$$,
  'SC016', 'rejeição: sem a permissão, SC016 antes do motivo e da busca');
SELECT pg_temp.espera_erro($$SELECT aprovar_alteracao_parametro(pg_temp.u('D'), pg_temp.id('P1'), '[TESTE] de acordo')$$,
  'SC016', 'D ainda sem a permissão nova: não aprova');
SELECT pg_temp.espera_erro($$SELECT aprovar_alteracao_parametro(NULL, pg_temp.id('P1'), '[TESTE] de acordo')$$,
  'SC016', 'ator nulo: SC016');
SELECT pg_temp.espera_erro($$SELECT aprovar_alteracao_parametro(pg_temp.u('X'), pg_temp.id('P1'), '[TESTE] de acordo')$$,
  'SC016', 'operador sem permissão: SC016');
SELECT pg_temp.espera_erro($$SELECT aprovar_alteracao_parametro(gen_random_uuid(), pg_temp.id('P1'), '[TESTE] de acordo')$$,
  'SC016', 'ator inexistente: SC016');

-- ---------- Concessão explícita da permissão nova ----------
SELECT pg_temp.aceita($$SELECT conceder_permissao(pg_temp.u('A'), pg_temp.u('D'), 'aprovar_alteracao_parametro',
  '[TESTE] decide parâmetros')$$, 'A concede aprovar_alteracao_parametro a D');
SELECT pg_temp.confere(
  (SELECT array_agg(codigo ORDER BY codigo) FROM ler_permissoes_ator(pg_temp.u('D'))) = ARRAY['aprovar_alteracao_parametro'],
  'D tem só aprovar_alteracao_parametro');

-- ---------- Só aprovar_alteracao_parametro: decide, mas não pede, não altera, não cancela ----------
SELECT pg_temp.espera_erro($$SELECT solicitar_alteracao_parametro(pg_temp.u('D'), 'limite_variacao_reajuste', 30, '[TESTE] x')$$,
  'SC016', 'só a permissão nova: não pede alteração');
SELECT pg_temp.espera_erro($$SELECT alterar_parametro(pg_temp.u('D'), 'alerta_documento_dias', 40, '[TESTE] x')$$,
  'SC016', 'só a permissão nova: não altera parâmetro comum');
SELECT pg_temp.espera_erro($$SELECT cancelar_alteracao_parametro(pg_temp.u('D'), pg_temp.id('P1'), '[TESTE] x')$$,
  'SC016', 'só a permissão nova: não cancela (rejeita)');
SELECT pg_temp.confere(
  (SELECT count(*) = 2 FROM ler_parametros(pg_temp.u('D')))
  AND (SELECT pedido_em_aberto FROM ler_parametros(pg_temp.u('D')) WHERE chave = 'limite_variacao_reajuste'),
  'só a permissão nova: lê os parâmetros, com o pedido em aberto');
SELECT pg_temp.confere(
  (SELECT count(*) = 1 AND bool_and(id = pg_temp.id('P1') AND total = 1)
     FROM ler_parametro_alteracoes(pg_temp.u('D'), 20, 0, 'solicitado', NULL, NULL, NULL)),
  'só a permissão nova: vê o id do pedido em aberto');
SELECT pg_temp.confere(
  (SELECT valor_novo = 22 AND motivo = '[TESTE] ajuste' AND situacao = 'solicitado'
     FROM ler_parametro_alteracao(pg_temp.u('D'), pg_temp.id('P1'))),
  'só a permissão nova: lê o pedido, com o motivo');
SELECT pg_temp.confere(
  (SELECT valor = 20 FROM ler_parametro_historico(pg_temp.u('D'), 'limite_variacao_reajuste', 1, 0)),
  'só a permissão nova: lê o histórico do parâmetro');
SELECT pg_temp.espera_erro($$SELECT aprovar_alteracao_parametro(pg_temp.u('D'), pg_temp.id('P1'), '')$$,
  '22023', 'com a permissão, motivo vazio: 22023');
SELECT pg_temp.espera_erro($$SELECT aprovar_alteracao_parametro(pg_temp.u('D'), gen_random_uuid(), '[TESTE] de acordo')$$,
  '22023', 'com a permissão, pedido inexistente: 22023');

INSERT INTO v (k, id)
SELECT 'V1', aprovar_alteracao_parametro(pg_temp.u('D'), pg_temp.id('P1'), '[TESTE] de acordo');
SELECT pg_temp.confere(
  (SELECT chave = 'limite_variacao_reajuste' AND valor = 22 AND valor_anterior = 20
     FROM ler_parametro_valor(pg_temp.u('D'), pg_temp.id('V1'))),
  'D aprova o pedido aberto antes da concessão: 20 → 22, lido por ler_parametro_valor');
SELECT pg_temp.confere(
  (SELECT situacao = 'aprovado' AND decidido_por = pg_temp.u('D')
     FROM ler_parametro_alteracao(pg_temp.u('M'), pg_temp.id('P1'))),
  'o pedido P1 aparece aprovado por D');

-- ---------- As duas permissões: decide os pedidos dos outros, nunca o próprio ----------
INSERT INTO v (k, id)
SELECT 'P2', solicitar_alteracao_parametro(pg_temp.u('B'), 'limite_variacao_reajuste', 24, '[TESTE] mais');
SELECT pg_temp.espera_erro($$SELECT aprovar_alteracao_parametro(pg_temp.u('B'), pg_temp.id('P2'), '[TESTE] de acordo')$$,
  'SC017', 'as duas permissões: não aprova o próprio pedido');
SELECT pg_temp.espera_erro($$SELECT rejeitar_alteracao_parametro(pg_temp.u('B'), pg_temp.id('P2'), '[TESTE] não')$$,
  'SC017', 'as duas permissões: não rejeita o próprio pedido');
SELECT pg_temp.aceita($$SELECT rejeitar_alteracao_parametro(pg_temp.u('D'), pg_temp.id('P2'), '[TESTE] não agora')$$,
  'D rejeita o pedido de B');
INSERT INTO v (k, id)
SELECT 'P3', solicitar_alteracao_parametro(pg_temp.u('M'), 'limite_variacao_reajuste', 26, '[TESTE] outra');
INSERT INTO v (k, id)
SELECT 'V3', aprovar_alteracao_parametro(pg_temp.u('B'), pg_temp.id('P3'), '[TESTE] de acordo');
SELECT pg_temp.confere(
  (SELECT valor = 26 AND valor_anterior = 22 FROM ler_parametro_valor(pg_temp.u('B'), pg_temp.id('V3'))),
  'as duas permissões: B aprova o pedido de M (22 → 26)');

-- ---------- Permissão revogada e operador inativo ----------
INSERT INTO v (k, id)
SELECT 'P4', solicitar_alteracao_parametro(pg_temp.u('M'), 'limite_variacao_reajuste', 28, '[TESTE] mais uma');
SELECT pg_temp.aceita($$SELECT revogar_permissao(pg_temp.u('A'), pg_temp.u('D'), 'aprovar_alteracao_parametro',
  '[TESTE] troca de função')$$, 'A revoga a permissão de D');
SELECT pg_temp.espera_erro($$SELECT aprovar_alteracao_parametro(pg_temp.u('D'), pg_temp.id('P4'), '[TESTE] de acordo')$$,
  'SC016', 'permissão revogada: não aprova');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_parametro_alteracao(pg_temp.u('D'), pg_temp.id('P4'))$$,
  'SC016', 'permissão revogada: não lê mais o pedido');
SELECT pg_temp.aceita($$SELECT definir_operador_ativo(pg_temp.u('A'), pg_temp.u('B'), false, '[TESTE] afastamento')$$,
  'A desativa B');
SELECT pg_temp.espera_erro($$SELECT rejeitar_alteracao_parametro(pg_temp.u('B'), pg_temp.id('P4'), '[TESTE] não')$$,
  'SC016', 'operador inativo: não rejeita');
SELECT pg_temp.aceita($$SELECT cancelar_alteracao_parametro(pg_temp.u('M'), pg_temp.id('P4'), '[TESTE] desisto')$$,
  'o solicitante (administrar_parametros) continua cancelando');

-- ---------- Leituras: quem não tem nenhuma das duas não lê os pedidos ----------
SELECT pg_temp.espera_erro($$SELECT * FROM ler_parametro_alteracoes(pg_temp.u('R'), 20, 0, NULL, NULL, NULL, NULL)$$,
  'SC016', 'só solicitar_reajuste_taxa: não lê os pedidos de parâmetro');
SELECT pg_temp.confere(
  (SELECT count(*) = 2 FROM ler_parametros(pg_temp.u('R'))),
  'só solicitar_reajuste_taxa: continua lendo os parâmetros (o limite de variação)');

-- ---------- ler_regioes ----------
SELECT pg_temp.confere(
  (SELECT array_agg(codigo ORDER BY codigo) FROM ler_regioes(pg_temp.u('R')))
    = ARRAY['centro_oeste', 'nordeste', 'norte', 'sudeste', 'sul']
  AND (SELECT count(*) = 27 AND count(DISTINCT u) = 27
         FROM ler_regioes(pg_temp.u('R')) r, unnest(r.ufs) u),
  'ler_regioes (solicitar reajuste): 5 regiões e 27 UFs, sem repetir');
SELECT pg_temp.confere(
  (SELECT nome = 'Sul' AND ufs = ARRAY['PR', 'RS', 'SC'] FROM ler_regioes(pg_temp.u('Q')) WHERE codigo = 'sul')
  AND (SELECT ufs = ARRAY['DF', 'GO', 'MS', 'MT'] FROM ler_regioes(pg_temp.u('Q')) WHERE codigo = 'centro_oeste'),
  'ler_regioes (aprovar reajuste): UFs em ordem alfabética');
SELECT pg_temp.confere(
  (SELECT array_agg(codigo) FROM ler_regioes(pg_temp.u('R')))
    = ARRAY['centro_oeste', 'nordeste', 'norte', 'sudeste', 'sul'],
  'ler_regioes devolve em ordem de código');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_regioes(pg_temp.u('M'))$$,
  'SC016', 'ler_regioes: só administrar_parametros não lê');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_regioes(pg_temp.u('X'))$$,
  'SC016', 'ler_regioes: operador sem permissão não lê');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_regioes(NULL)$$,
  'SC016', 'ler_regioes: ator nulo');
SELECT pg_temp.espera_erro($$SELECT count(*) FROM regiao$$,
  '42501', 'a Central continua sem SELECT direto em regiao');

-- ---------- Auditoria (conferida como postgres) ----------
RESET SESSION AUTHORIZATION;
SELECT pg_temp.confere(
  (SELECT count(*) = 1 FROM auditoria
    WHERE acao = 'central_parametro_decidido' AND papel_bd = 'safetycar_central'
      AND ator_usuario_id = '00000000-0000-4000-8000-0000000f4a03' AND depois ->> 'situacao' = 'aprovado')
  AND (SELECT count(*) = 1 FROM auditoria
        WHERE acao = 'central_parametro_decidido' AND papel_bd = 'safetycar_central'
          AND ator_usuario_id = '00000000-0000-4000-8000-0000000f4a03' AND depois ->> 'situacao' = 'rejeitado'),
  'a aprovação e a rejeição de D estão na auditoria, gravadas pela Central');
SELECT pg_temp.confere(
  EXISTS (SELECT 1 FROM auditoria
           WHERE acao = 'central_permissao_concedida' AND papel_bd = 'safetycar_central'
             AND ator_usuario_id = '00000000-0000-4000-8000-0000000f4a01'
             AND depois ->> 'permissao_codigo' = 'aprovar_alteracao_parametro'),
  'a concessão da permissão nova está na auditoria');
SELECT pg_temp.confere(
  NOT EXISTS (SELECT 1 FROM auditoria WHERE depois::text LIKE '%@exemplo.invalid%'),
  'nenhum e-mail na auditoria');
