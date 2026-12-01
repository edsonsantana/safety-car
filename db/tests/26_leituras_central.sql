-- 26 — Funções de leitura da Central (0022) pelo papel safetycar_central.
-- Preparação como postgres até "-- @como_central"; depois, a sessão é safetycar_central.
-- Para cada função: permitido, negado (SC016), ator nulo, ator inexistente, id inexistente e,
-- nas listas, os limites da paginação. Dados fictícios: e-mails @exemplo.invalid e uuids
-- 00000000-…; ROLLBACK no fim. Os ids criados aqui passam para a parte da Central por
-- set_config de sessão (a tabela temporária do postgres não seria legível por ela).
--
-- id (…0000000f1a0N)  situação
-- 01 A   operador, conceder_permissao (inicial)
-- 02 S   operador, solicitar_reajuste_taxa
-- 03 P   operador, aprovar_reajuste_taxa
-- 04 M   operador, administrar_parametros
-- 05 Z   operador, sem permissão
-- 06 X   operador INATIVO, com solicitar_reajuste_taxa
-- 07 U   central ativo, sem cadastro de operador
-- 08 W   central suspenso, sem cadastro de operador
-- 09 T   tomador

INSERT INTO usuario (id, keycloak_sub, email, perfil, status) VALUES
  ('00000000-0000-4000-8000-0000000f1a01', '00000000-0000-4000-8000-0000000f1b01', 'leit-a@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000f1a02', '00000000-0000-4000-8000-0000000f1b02', 'leit-s@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000f1a03', '00000000-0000-4000-8000-0000000f1b03', 'leit-p@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000f1a04', '00000000-0000-4000-8000-0000000f1b04', 'leit-m@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000f1a05', '00000000-0000-4000-8000-0000000f1b05', 'leit-z@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000f1a06', '00000000-0000-4000-8000-0000000f1b06', 'leit-x@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000f1a07', '00000000-0000-4000-8000-0000000f1b07', 'leit-u@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000f1a08', '00000000-0000-4000-8000-0000000f1b08', 'leit-w@exemplo.invalid', 'central', 'suspenso'),
  ('00000000-0000-4000-8000-0000000f1a09', '00000000-0000-4000-8000-0000000f1b09', 'leit-t@exemplo.invalid', 'tomador', 'ativo');

SELECT conceder_permissao_inicial('00000000-0000-4000-8000-0000000f1a01', '[TESTE] administrador');
SELECT cadastrar_operador('00000000-0000-4000-8000-0000000f1a01', u::uuid, '[TESTE] equipe')
  FROM unnest(ARRAY['00000000-0000-4000-8000-0000000f1a02', '00000000-0000-4000-8000-0000000f1a03',
                    '00000000-0000-4000-8000-0000000f1a04', '00000000-0000-4000-8000-0000000f1a05',
                    '00000000-0000-4000-8000-0000000f1a06']) u;
SELECT conceder_permissao('00000000-0000-4000-8000-0000000f1a01', '00000000-0000-4000-8000-0000000f1a02', 'solicitar_reajuste_taxa', '[TESTE] S');
SELECT conceder_permissao('00000000-0000-4000-8000-0000000f1a01', '00000000-0000-4000-8000-0000000f1a03', 'aprovar_reajuste_taxa', '[TESTE] P');
SELECT conceder_permissao('00000000-0000-4000-8000-0000000f1a01', '00000000-0000-4000-8000-0000000f1a04', 'administrar_parametros', '[TESTE] M');
SELECT conceder_permissao('00000000-0000-4000-8000-0000000f1a01', '00000000-0000-4000-8000-0000000f1a06', 'solicitar_reajuste_taxa', '[TESTE] X');
SELECT definir_operador_ativo('00000000-0000-4000-8000-0000000f1a01', '00000000-0000-4000-8000-0000000f1a06', false, '[TESTE] afastado');

-- Reajuste aprovado (R1), sobre regras fictícias definidas.
INSERT INTO regra_taxa (tipo_parceiro_codigo, servico_codigo, uf, componente, unidade, valor, situacao) VALUES
  ('chaveiro', 'pneu', NULL, 'base', 'centavos', 10000, 'definido'),
  ('chaveiro', 'pneu', 'SP', 'base', 'centavos', 12000, 'definido');
SELECT set_config('teste.r1', solicitar_reajuste_taxa('00000000-0000-4000-8000-0000000f1a02', 10, '{chaveiro}', '{pneu}',
  NULL, NULL, true, '{base}', false, '[TESTE] reajuste')::text, false);
SELECT aprovar_reajuste_taxa('00000000-0000-4000-8000-0000000f1a03', current_setting('teste.r1')::uuid, '[TESTE] aprovado');

-- Definições: D1 aprovada (PR, minimo) e D2 em aberto (PR, base).
SELECT set_config('teste.d1', solicitar_definicao_taxa('00000000-0000-4000-8000-0000000f1a02',
  '[{"tipo_parceiro":"mecanica","servico":"bateria","componente":"minimo","valor":3000,"uf":"PR"}]',
  '[TESTE] definição aprovada')::text, false);
SELECT aprovar_definicao_taxa('00000000-0000-4000-8000-0000000f1a03', current_setting('teste.d1')::uuid, '[TESTE] aprovada');
SELECT set_config('teste.d2', solicitar_definicao_taxa('00000000-0000-4000-8000-0000000f1a02',
  '[{"tipo_parceiro":"mecanica","servico":"bateria","componente":"base","valor":9000,"uf":"PR"}]',
  '[TESTE] definição em aberto')::text, false);

-- Parâmetros: alteração direta do comum (30 → 45) e pedido em aberto do sensível.
SELECT set_config('teste.v1', alterar_parametro('00000000-0000-4000-8000-0000000f1a04', 'alerta_documento_dias', 45,
  '[TESTE] alerta', '[TESTE] referência')::text, false);
SELECT set_config('teste.p1', solicitar_alteracao_parametro('00000000-0000-4000-8000-0000000f1a04',
  'limite_variacao_reajuste', 25, '[TESTE] pedido')::text, false);

-- Tamanho do catálogo, contado aqui (como postgres): desde a 0023 a Central não lê
-- permissao_central direto.
SELECT set_config('teste.n_catalogo', (SELECT count(*) FROM permissao_central)::text, false);

-- @como_central

SELECT pg_temp.confere(session_user = 'safetycar_central', 'sessão como safetycar_central');

CREATE FUNCTION pg_temp.u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT ('00000000-0000-4000-8000-0000000f1a' || CASE p
    WHEN 'A' THEN '01' WHEN 'S' THEN '02' WHEN 'P' THEN '03' WHEN 'M' THEN '04' WHEN 'Z' THEN '05'
    WHEN 'X' THEN '06' WHEN 'U' THEN '07' WHEN 'W' THEN '08' WHEN 'T' THEN '09' ELSE 'ff' END)::uuid
$f$;
CREATE FUNCTION pg_temp.g(p text) RETURNS uuid LANGUAGE sql STABLE AS $f$
  SELECT current_setting('teste.' || p)::uuid
$f$;
-- Mensagem do erro de um comando (para conferir que não traz e-mail).
CREATE FUNCTION pg_temp.mensagem(p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE v text;
BEGIN
  EXECUTE p_sql;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v = MESSAGE_TEXT;
  RETURN v;
END $f$;

-- ---------- Recusa uniforme: ator nulo, inexistente, inativo e sem a permissão ----------
-- Cada função, com quatro atores que não podem ler: SC016, antes de qualquer busca.
CREATE TEMP TABLE chamadas (nome text, sql text);
INSERT INTO chamadas VALUES
  ('ler_permissoes_ator',          'SELECT * FROM ler_permissoes_ator(%s)'),
  ('ler_catalogo_permissoes',      'SELECT * FROM ler_catalogo_permissoes(%s)'),
  ('ler_operadores',               'SELECT * FROM ler_operadores(%s, 20, 0)'),
  ('ler_operador',                 'SELECT * FROM ler_operador(%s, ''00000000-0000-4000-8000-0000000f1a02'')'),
  ('ler_operador_permissoes',      'SELECT * FROM ler_operador_permissoes(%s, ''00000000-0000-4000-8000-0000000f1a02'')'),
  ('ler_usuarios_centrais_sem_operador', 'SELECT * FROM ler_usuarios_centrais_sem_operador(%s, 20, 0)'),
  ('ler_reajustes',                'SELECT * FROM ler_reajustes(%s, 20, 0, NULL, NULL, NULL)'),
  ('ler_reajuste',                 format('SELECT * FROM ler_reajuste(%%s, %L)', current_setting('teste.r1'))),
  ('ler_reajuste_regras',          format('SELECT * FROM ler_reajuste_regras(%%s, %L)', current_setting('teste.r1'))),
  ('ler_definicoes',               'SELECT * FROM ler_definicoes(%s, 20, 0, NULL, NULL, NULL)'),
  ('ler_definicao',                format('SELECT * FROM ler_definicao(%%s, %L)', current_setting('teste.d1'))),
  ('ler_definicao_itens',          format('SELECT * FROM ler_definicao_itens(%%s, %L)', current_setting('teste.d1'))),
  ('ler_definicao_regras',         format('SELECT * FROM ler_definicao_regras(%%s, %L)', current_setting('teste.d1'))),
  ('ler_parametros',               'SELECT * FROM ler_parametros(%s)'),
  ('ler_parametro_historico',      'SELECT * FROM ler_parametro_historico(%s, ''alerta_documento_dias'', 20, 0)'),
  ('ler_parametro_alteracoes',     'SELECT * FROM ler_parametro_alteracoes(%s, 20, 0, NULL, NULL, NULL, NULL)'),
  ('ler_parametro_alteracao',      format('SELECT * FROM ler_parametro_alteracao(%%s, %L)', current_setting('teste.p1'))),
  ('ler_parametro_valor',          format('SELECT * FROM ler_parametro_valor(%%s, %L)', current_setting('teste.v1')));

SELECT pg_temp.espera_erro(format(c.sql, 'NULL::uuid'), 'SC016', c.nome || ': ator nulo')
  FROM chamadas c ORDER BY c.nome;
SELECT pg_temp.espera_erro(format(c.sql, quote_literal(pg_temp.u('?'))), 'SC016', c.nome || ': ator inexistente')
  FROM chamadas c ORDER BY c.nome;
SELECT pg_temp.espera_erro(format(c.sql, quote_literal(pg_temp.u('X'))), 'SC016', c.nome || ': operador inativo')
  FROM chamadas c ORDER BY c.nome;
SELECT pg_temp.espera_erro(format(c.sql, quote_literal(pg_temp.u('U'))), 'SC016', c.nome || ': central que não é operador')
  FROM chamadas c ORDER BY c.nome;
-- Sem a permissão específica (Z é operador ativo sem nenhuma). As duas de permissões aceitam
-- qualquer operador ativo e ficam fora desta lista.
SELECT pg_temp.espera_erro(format(c.sql, quote_literal(pg_temp.u('Z'))), 'SC016', c.nome || ': operador sem a permissão')
  FROM chamadas c WHERE c.nome NOT IN ('ler_permissoes_ator', 'ler_catalogo_permissoes') ORDER BY c.nome;

-- ---------- Permissões ----------
SELECT pg_temp.confere(
  ARRAY(SELECT codigo FROM ler_permissoes_ator(pg_temp.u('S'))) = ARRAY['solicitar_reajuste_taxa'],
  'ler_permissoes_ator: as permissões efetivas do próprio ator');
SELECT pg_temp.confere(NOT EXISTS (SELECT 1 FROM ler_permissoes_ator(pg_temp.u('Z'))),
  'ler_permissoes_ator: operador sem permissão recebe lista vazia, não erro');
SELECT pg_temp.confere(
  (SELECT count(*) FROM ler_catalogo_permissoes(pg_temp.u('Z'))) = current_setting('teste.n_catalogo')::bigint
  AND (SELECT sensivel FROM ler_catalogo_permissoes(pg_temp.u('Z')) WHERE codigo = 'conceder_permissao'),
  'ler_catalogo_permissoes: o catálogo inteiro, para qualquer operador ativo');

-- ---------- Operadores e usuários (conceder_permissao) ----------
SELECT pg_temp.confere(
  (SELECT count(*) FROM ler_operadores(pg_temp.u('A'), 100, 0)) = 6
  AND (SELECT DISTINCT total FROM ler_operadores(pg_temp.u('A'), 100, 0)) = 6,
  'ler_operadores: os 6 operadores, com o total');
SELECT pg_temp.confere(
  (SELECT email = 'leit-x@exemplo.invalid' AND status = 'ativo' AND NOT ativo
     FROM ler_operadores(pg_temp.u('A'), 100, 0) WHERE usuario_id = pg_temp.u('X')),
  'ler_operadores: e-mail e status do usuário, e a situação do operador (X inativo)');
SELECT pg_temp.confere(
  (SELECT count(*) = 1 AND bool_and(usuario_id IS NULL) AND bool_and(total = 6)
     FROM ler_operadores(pg_temp.u('A'), 10, 100)),
  'ler_operadores: além do fim, uma linha só com o total verdadeiro');
SELECT pg_temp.confere(
  ARRAY(SELECT usuario_id FROM ler_operadores(pg_temp.u('A'), 2, 0))
    || ARRAY(SELECT usuario_id FROM ler_operadores(pg_temp.u('A'), 2, 2))
    || ARRAY(SELECT usuario_id FROM ler_operadores(pg_temp.u('A'), 2, 4))
  = ARRAY(SELECT usuario_id FROM ler_operadores(pg_temp.u('A'), 100, 0)),
  'ler_operadores: páginas de 2 reproduzem a lista inteira, na mesma ordem');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_operadores(pg_temp.u('A'), 0, 0)$$, '22023', 'ler_operadores: limite 0');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_operadores(pg_temp.u('A'), 101, 0)$$, '22023', 'ler_operadores: limite 101');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_operadores(pg_temp.u('A'), 20, -1)$$, '22023', 'ler_operadores: deslocamento negativo');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_operadores(pg_temp.u('A'), 20, 999901)$$, '22023', 'ler_operadores: deslocamento acima de 999900');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_operadores(pg_temp.u('A'), NULL, 0)$$, '22023', 'ler_operadores: limite nulo');
SELECT pg_temp.confere(
  (SELECT count(*) FROM ler_operador(pg_temp.u('A'), pg_temp.u('S'))) = 1
  AND (SELECT email FROM ler_operador(pg_temp.u('A'), pg_temp.u('S'))) = 'leit-s@exemplo.invalid',
  'ler_operador: um operador, com e-mail');
SELECT pg_temp.confere(NOT EXISTS (SELECT 1 FROM ler_operador(pg_temp.u('A'), pg_temp.u('U')))
  AND NOT EXISTS (SELECT 1 FROM ler_operador(pg_temp.u('A'), pg_temp.u('?'))),
  'ler_operador: central que não é operador e id inexistente dão zero linhas');
SELECT pg_temp.confere(
  (SELECT count(*) = 1 AND bool_and(vigente) AND NOT bool_or(efetiva)
     FROM ler_operador_permissoes(pg_temp.u('A'), pg_temp.u('X'))),
  'ler_operador_permissoes: concessão vigente, mas não efetiva, do operador inativo');
SELECT pg_temp.confere(
  ARRAY(SELECT usuario_id FROM ler_usuarios_centrais_sem_operador(pg_temp.u('A'), 20, 0) ORDER BY usuario_id)
    = ARRAY[pg_temp.u('U'), pg_temp.u('W')]
  AND (SELECT status FROM ler_usuarios_centrais_sem_operador(pg_temp.u('A'), 20, 0) WHERE usuario_id = pg_temp.u('W')) = 'suspenso',
  'ler_usuarios_centrais_sem_operador: U e W (suspenso), sem o tomador nem os operadores');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_usuarios_centrais_sem_operador(pg_temp.u('A'), 101, 0)$$, '22023',
  'ler_usuarios_centrais_sem_operador: limite 101');

-- E-mail nunca em mensagem de erro: a recusa só cita o ator, por id.
SELECT pg_temp.confere(
  pg_temp.mensagem($$SELECT * FROM ler_operador(pg_temp.u('Z'), pg_temp.u('S'))$$) NOT LIKE '%@%'
  AND pg_temp.mensagem($$SELECT * FROM ler_operadores(pg_temp.u('S'), 20, 0)$$) NOT LIKE '%@%'
  AND pg_temp.mensagem($$SELECT * FROM ler_usuarios_centrais_sem_operador(pg_temp.u('P'), 20, 0)$$) NOT LIKE '%@%',
  'as recusas das leituras de operadores não trazem e-mail na mensagem');

-- ---------- Reajustes (solicitar ou aprovar) ----------
SELECT pg_temp.confere(
  (SELECT total = 1 AND situacao = 'aprovado' AND regras_afetadas = 2
     FROM ler_reajustes(pg_temp.u('S'), 20, 0, NULL, NULL, NULL))
  AND (SELECT count(*) FROM ler_reajustes(pg_temp.u('P'), 20, 0, NULL, NULL, NULL)) = 1,
  'ler_reajustes: o lote aprovado, para quem solicita e para quem aprova');
SELECT pg_temp.confere(
  (SELECT count(*) = 1 AND bool_and(id IS NULL) AND bool_and(total = 0)
     FROM ler_reajustes(pg_temp.u('S'), 20, 0, 'cancelado', NULL, NULL)),
  'ler_reajustes: filtro de situação sem resultado dá total 0');
SELECT pg_temp.confere(
  (SELECT total FROM ler_reajustes(pg_temp.u('S'), 20, 0, NULL, now() - interval '1 day', now() + interval '1 day')) = 1,
  'ler_reajustes: período [de, ate) inclui o lote');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_reajustes(pg_temp.u('S'), 20, 0, 'recusado', NULL, NULL)$$, '22023',
  'ler_reajustes: situação fora das quatro');
SELECT pg_temp.confere(
  (SELECT motivo = '[TESTE] reajuste' AND motivo_decisao = '[TESTE] aprovado' AND limite_bp_na_criacao = 2000
     FROM ler_reajuste(pg_temp.u('P'), pg_temp.g('r1'))),
  'ler_reajuste: o lote com os motivos e o limite copiado');
SELECT pg_temp.confere(NOT EXISTS (SELECT 1 FROM ler_reajuste(pg_temp.u('P'), pg_temp.u('?'))),
  'ler_reajuste: lote inexistente dá zero linhas');
SELECT pg_temp.confere(
  ARRAY(SELECT ARRAY[coalesce(uf, '-'), valor_base::text, valor_novo::text]
          FROM ler_reajuste_regras(pg_temp.u('S'), pg_temp.g('r1')))
  = ARRAY[ARRAY['-', '10000', '11000'], ARRAY['SP', '12000', '13200']],
  'ler_reajuste_regras: valor base e valor novo, nacional antes da UF');

-- ---------- Definição (solicitar ou aprovar) ----------
SELECT pg_temp.confere(
  ARRAY(SELECT situacao FROM ler_definicoes(pg_temp.u('S'), 20, 0, NULL, NULL, NULL)) = ARRAY['solicitado', 'aprovado'],
  'ler_definicoes: do mais recente para o mais antigo');
SELECT pg_temp.confere(
  (SELECT motivo = '[TESTE] definição em aberto' AND itens = 1 FROM ler_definicao(pg_temp.u('P'), pg_temp.g('d2'))),
  'ler_definicao: o lote com o motivo e a contagem de itens');
SELECT pg_temp.confere(NOT EXISTS (SELECT 1 FROM ler_definicao(pg_temp.u('P'), pg_temp.u('?'))),
  'ler_definicao: lote inexistente dá zero linhas');
SELECT pg_temp.confere(
  (SELECT uf = 'PR' AND valor = 9000 FROM ler_definicao_itens(pg_temp.u('S'), pg_temp.g('d2'))),
  'ler_definicao_itens: o item gravado');
SELECT pg_temp.confere(
  (SELECT count(*) = 1 AND bool_and(uf = 'PR' AND valor = 3000 AND regra_origem_id IS NULL)
     FROM ler_definicao_regras(pg_temp.u('P'), pg_temp.g('d1')))
  AND NOT EXISTS (SELECT 1 FROM ler_definicao_regras(pg_temp.u('P'), pg_temp.g('d2'))),
  'ler_definicao_regras: a regra criada pelo lote aprovado; nenhuma para o lote em aberto');

-- ---------- Parâmetros ----------
-- ler_parametros lê vw_parametro_vigente, que filtra por now() (o início da transação). Este
-- arquivo roda numa transação só, e o 45 começou depois (clock_timestamp): aqui ainda vale o 30.
-- Na API, cada requisição é uma transação própria e vê o 45; o valor recém-gravado, dentro da
-- mesma transação, é lido por ler_parametro_valor (abaixo).
SELECT pg_temp.confere(
  ARRAY(SELECT ARRAY[chave, valor::text, pedido_em_aberto::text] FROM ler_parametros(pg_temp.u('S')))
  = ARRAY[ARRAY['alerta_documento_dias', '30', 'false'], ARRAY['limite_variacao_reajuste', '20', 'true']],
  'ler_parametros: valores vigentes no início da transação e pedido em aberto como booleano');
SELECT pg_temp.confere(
  (SELECT count(*) FROM ler_parametros(pg_temp.u('P'))) = 2 AND (SELECT count(*) FROM ler_parametros(pg_temp.u('M'))) = 2,
  'ler_parametros: quem aprova reajuste e quem administra parâmetros também leem');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_parametros(pg_temp.u('A'))$$, 'SC016',
  'ler_parametros: conceder_permissao sozinha não basta');
SELECT pg_temp.confere(
  ARRAY(SELECT ARRAY[valor::text, origem] FROM ler_parametro_historico(pg_temp.u('M'), 'alerta_documento_dias', 20, 0))
  = ARRAY[ARRAY['45', 'central_direta'], ARRAY['30', 'migracao']],
  'ler_parametro_historico: do mais recente para o mais antigo');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_parametro_historico(pg_temp.u('M'), 'nao_existe', 20, 0)$$, '22023',
  'ler_parametro_historico: chave desconhecida');
SELECT pg_temp.espera_erro($$SELECT * FROM ler_parametro_historico(pg_temp.u('S'), 'nao_existe', 20, 0)$$, 'SC016',
  'ler_parametro_historico: sem a permissão, SC016 antes de olhar a chave');
SELECT pg_temp.confere(
  (SELECT total = 1 AND situacao = 'solicitado' AND valor_novo = 25 AND valor_na_criacao = 20
     FROM ler_parametro_alteracoes(pg_temp.u('M'), 20, 0, NULL, 'limite_variacao_reajuste', NULL, NULL)),
  'ler_parametro_alteracoes: o pedido em aberto, filtrado pela chave');
SELECT pg_temp.confere(
  (SELECT motivo = '[TESTE] pedido' FROM ler_parametro_alteracao(pg_temp.u('M'), pg_temp.g('p1')))
  AND NOT EXISTS (SELECT 1 FROM ler_parametro_alteracao(pg_temp.u('M'), pg_temp.u('?'))),
  'ler_parametro_alteracao: o pedido com o motivo; inexistente dá zero linhas');
SELECT pg_temp.confere(
  (SELECT chave = 'alerta_documento_dias' AND valor = 45 AND valor_anterior = 30
     FROM ler_parametro_valor(pg_temp.u('M'), pg_temp.g('v1'))),
  'ler_parametro_valor: o valor gravado e o anterior');

-- ---------- Depois da 0023 ----------
-- A 0022 era aditiva; a 0023 tirou o SELECT direto (a lista completa está em 28_revoke_central.sql).
SELECT pg_temp.confere(NOT has_table_privilege('safetycar_central', 'vw_reajuste_taxa', 'SELECT'),
  'depois da 0023, a Central só lê pelas funções ler_* (sem SELECT direto)');
-- As auxiliares não são da Central.
SELECT pg_temp.espera_erro($$SELECT exige_paginacao(20, 0)$$, '42501', 'a Central não executa a auxiliar exige_paginacao');
