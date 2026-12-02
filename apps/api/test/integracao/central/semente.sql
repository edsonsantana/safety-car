-- Dados fictícios para os testes de integração da Central (db/scripts/testar_api_central.sh).
-- Roda como safetycar_migrator SÓ no banco descartável safetycar_api_teste (o script recusa
-- outro banco). E-mails @exemplo.invalid e UUIDs 00000000-…; nenhum dado real.
--
-- id (…00000a0a0N)  sub (…00000a0b0N)  situação
-- 01                01                 central ativo, operador ativo, conceder_permissao (inicial)
-- 02                02                 central ativo, operador ativo, sem permissão
-- 03                03                 central suspenso, operador ativo
-- 04                04                 central ativo, sem cadastro de operador
-- 05                05                 operador ativo, só solicitar_reajuste_taxa
-- 06                06                 operador ativo, só aprovar_reajuste_taxa
-- 07                07                 operador ativo, conceder_permissao e solicitar_reajuste_taxa REVOGADAS
-- 08                08                 operador ativo, sem permissão: ALVO das escritas (etapa 5)
-- 09                09                 central ativo, sem cadastro de operador: ALVO do cadastro (etapa 5)
-- 10                10                 operador ativo, só aprovar_reajuste_taxa: segundo aprovador (6a)
-- 11                11                 operador ativo, solicitar E aprovar_reajuste_taxa: autoaprovação (6a)
-- 12                12                 operador ativo, só administrar_parametros: altera, pede e cancela; não decide (6c, 0024)
-- 13                13                 operador ativo, só aprovar_alteracao_parametro: aprova e rejeita; não pede nem cancela (0024)
--
-- As escritas da etapa 5 rodam DEPOIS das leituras e devolvem 08 ao estado inicial (ativo, sem
-- permissão vigente). O cadastro de 09 como operador não se desfaz (operador não é excluído):
-- por isso ele fica no fim e as leituras contam 9 operadores (com os 10 e 11 da 6a).
-- As escritas de reajuste (6a) rodam depois das da etapa 5, sobre chaveiro × bateria; o lote 3
-- (em aberto, chaveiro × pneu) não é decidido por elas.
--
-- Definições da primeira tarifa (etapa 6b), pelas funções da 0017, em mecanica × combustivel no
-- Sul (combinação da carga 0012, com as regras nacionais "a definir"). Em ordem: D1 aprovado por
-- 06 (PR, base), D2 rejeitado por 06 (PR, minimo), D3 cancelado por 05 (PR, por_km) e D4 em
-- aberto (região sul, nao_comparecimento: 3 itens). As escritas de definição da integração usam
-- mecanica × bateria (RJ), guincho × guincho_leve (ES) e, no teste de desempenho, só UFs do
-- Nordeste e do Norte: nenhuma colide com estes lotes nem com os reajustes.
--
-- Reajustes (etapa 4, leituras), sobre duas regras fictícias de chaveiro × pneu (nacional e SP),
-- fora da carga inicial da 0012, como no teste 18 do banco. Criados pelas funções da Central, na
-- ordem: 1) +10% aprovado por 06; 2) +5% cancelado por 05; 3) -3% em aberto.
\set ON_ERROR_STOP on

DO $$
BEGIN
  IF current_database() <> 'safetycar_api_teste' THEN
    RAISE EXCEPTION 'semente da Central só roda no banco safetycar_api_teste (atual: %)', current_database();
  END IF;
END $$;

INSERT INTO usuario (id, keycloak_sub, email, perfil, status) VALUES
  ('00000000-0000-4000-8000-0000000a0a01', '00000000-0000-4000-8000-0000000a0b01', 'api-central-01@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000a0a02', '00000000-0000-4000-8000-0000000a0b02', 'api-central-02@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000a0a03', '00000000-0000-4000-8000-0000000a0b03', 'api-central-03@exemplo.invalid', 'central', 'suspenso'),
  ('00000000-0000-4000-8000-0000000a0a04', '00000000-0000-4000-8000-0000000a0b04', 'api-central-04@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000a0a05', '00000000-0000-4000-8000-0000000a0b05', 'api-central-05@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000a0a06', '00000000-0000-4000-8000-0000000a0b06', 'api-central-06@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000a0a07', '00000000-0000-4000-8000-0000000a0b07', 'api-central-07@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000a0a08', '00000000-0000-4000-8000-0000000a0b08', 'api-central-08@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000a0a09', '00000000-0000-4000-8000-0000000a0b09', 'api-central-09@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000a0a10', '00000000-0000-4000-8000-0000000a0b10', 'api-central-10@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000a0a11', '00000000-0000-4000-8000-0000000a0b11', 'api-central-11@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000a0a12', '00000000-0000-4000-8000-0000000a0b12', 'api-central-12@exemplo.invalid', 'central', 'ativo'),
  ('00000000-0000-4000-8000-0000000a0a13', '00000000-0000-4000-8000-0000000a0b13', 'api-central-13@exemplo.invalid', 'central', 'ativo');

SELECT conceder_permissao_inicial('00000000-0000-4000-8000-0000000a0a01', '[TESTE] administrador da integração');
INSERT INTO operador_central (usuario_id) VALUES
  ('00000000-0000-4000-8000-0000000a0a02'),
  ('00000000-0000-4000-8000-0000000a0a03');

-- Etapa 4: operadores com permissões de reajuste e um com as permissões revogadas.
SELECT cadastrar_operador('00000000-0000-4000-8000-0000000a0a01', u::uuid, '[TESTE] equipe da integração')
  FROM unnest(ARRAY['00000000-0000-4000-8000-0000000a0a05',
                    '00000000-0000-4000-8000-0000000a0a06',
                    '00000000-0000-4000-8000-0000000a0a07',
                    '00000000-0000-4000-8000-0000000a0a08',
                    '00000000-0000-4000-8000-0000000a0a10',
                    '00000000-0000-4000-8000-0000000a0a11']) u;
-- 6a: segundo aprovador (10) e um operador que pede e aprova (11), para a recusa de autoaprovação.
SELECT conceder_permissao('00000000-0000-4000-8000-0000000a0a01', '00000000-0000-4000-8000-0000000a0a10',
                          'aprovar_reajuste_taxa', '[TESTE] segundo aprovador');
SELECT conceder_permissao('00000000-0000-4000-8000-0000000a0a01', '00000000-0000-4000-8000-0000000a0a11',
                          p, '[TESTE] pede e aprova')
  FROM unnest(ARRAY['solicitar_reajuste_taxa', 'aprovar_reajuste_taxa']) p;
SELECT conceder_permissao('00000000-0000-4000-8000-0000000a0a01', '00000000-0000-4000-8000-0000000a0a05',
                          'solicitar_reajuste_taxa', '[TESTE] solicitante');
SELECT conceder_permissao('00000000-0000-4000-8000-0000000a0a01', '00000000-0000-4000-8000-0000000a0a06',
                          'aprovar_reajuste_taxa', '[TESTE] aprovador');
SELECT conceder_permissao('00000000-0000-4000-8000-0000000a0a01', '00000000-0000-4000-8000-0000000a0a07',
                          p, '[TESTE] concedida para revogar')
  FROM unnest(ARRAY['conceder_permissao', 'solicitar_reajuste_taxa']) p;
SELECT revogar_permissao('00000000-0000-4000-8000-0000000a0a01', '00000000-0000-4000-8000-0000000a0a07',
                         p, '[TESTE] revogada')
  FROM unnest(ARRAY['conceder_permissao', 'solicitar_reajuste_taxa']) p;

-- Regras fictícias já definidas (como no teste 18 do banco).
INSERT INTO regra_taxa (tipo_parceiro_codigo, servico_codigo, uf, componente, unidade, valor, situacao) VALUES
  ('chaveiro', 'pneu', NULL, 'base', 'centavos', 10000, 'definido'),
  ('chaveiro', 'pneu', 'SP', 'base', 'centavos', 12000, 'definido'),
  -- 6a: escopo LIVRE de lote em aberto (o lote 3 cobre todo chaveiro × pneu), para as escritas.
  -- chaveiro × bateria não está na carga da 0012, então não há regra "a definir" no escopo.
  ('chaveiro', 'bateria', NULL, 'base', 'centavos', 20000, 'definido'),
  ('chaveiro', 'bateria', 'RJ', 'base', 'centavos', 30000, 'definido');

-- 1) +10%, aprovado por 06: 100,00 → 110,00 e 120,00 → 132,00.
SELECT aprovar_reajuste_taxa('00000000-0000-4000-8000-0000000a0a06',
         solicitar_reajuste_taxa('00000000-0000-4000-8000-0000000a0a05', 10, '{chaveiro}', '{pneu}', NULL, NULL,
                                 true, '{base}', false, '[TESTE] lote aprovado', NULL, 'índice fictício'),
         '[TESTE] aprovado');
-- 2) +5%, cancelado pelo próprio solicitante.
SELECT cancelar_reajuste_taxa('00000000-0000-4000-8000-0000000a0a05',
         solicitar_reajuste_taxa('00000000-0000-4000-8000-0000000a0a05', 5, '{chaveiro}', '{pneu}', NULL, NULL,
                                 true, '{base}', false, '[TESTE] lote cancelado'),
         '[TESTE] cancelado');
-- 3) -3%, em aberto.
SELECT solicitar_reajuste_taxa('00000000-0000-4000-8000-0000000a0a05', -3, '{chaveiro}', '{pneu}', NULL, NULL,
                               true, '{base}', false, '[TESTE] lote em aberto');

-- Etapa 6b: lotes de definição da primeira tarifa (ver o cabeçalho).
SELECT aprovar_definicao_taxa('00000000-0000-4000-8000-0000000a0a06',
         solicitar_definicao_taxa('00000000-0000-4000-8000-0000000a0a05',
           '[{"tipo_parceiro":"mecanica","servico":"combustivel","componente":"base","valor":8000,"uf":"PR"}]',
           '[TESTE] definição aprovada'),
         '[TESTE] aprovada');
SELECT rejeitar_definicao_taxa('00000000-0000-4000-8000-0000000a0a06',
         solicitar_definicao_taxa('00000000-0000-4000-8000-0000000a0a05',
           '[{"tipo_parceiro":"mecanica","servico":"combustivel","componente":"minimo","valor":3000,"uf":"PR"}]',
           '[TESTE] definição rejeitada'),
         '[TESTE] rejeitada');
SELECT cancelar_definicao_taxa('00000000-0000-4000-8000-0000000a0a05',
         solicitar_definicao_taxa('00000000-0000-4000-8000-0000000a0a05',
           '[{"tipo_parceiro":"mecanica","servico":"combustivel","componente":"por_km","valor":250,"uf":"PR"}]',
           '[TESTE] definição cancelada'),
         '[TESTE] cancelada');
SELECT solicitar_definicao_taxa('00000000-0000-4000-8000-0000000a0a05',
         '[{"tipo_parceiro":"mecanica","servico":"combustivel","componente":"nao_comparecimento","valor":1500,"regiao":"sul"}]',
         '[TESTE] definição em aberto');

-- Etapa 6c: operadores 12 (só administrar_parametros) e 13 (só aprovar_alteracao_parametro, desde
-- a 0024: a decisão do pedido de parâmetro sensível tem permissão própria), e um histórico
-- fictício de parâmetros. O limite de variação do reajuste NÃO muda aqui (os testes da 6a contam
-- com 20%), e nenhum pedido fica em aberto (bloquearia os pedidos da integração com SC024).
SELECT cadastrar_operador('00000000-0000-4000-8000-0000000a0a01', u::uuid, '[TESTE] equipe de parâmetros')
  FROM unnest(ARRAY['00000000-0000-4000-8000-0000000a0a12',
                    '00000000-0000-4000-8000-0000000a0a13']) u;
SELECT conceder_permissao('00000000-0000-4000-8000-0000000a0a01', '00000000-0000-4000-8000-0000000a0a12',
                          'administrar_parametros', '[TESTE] parâmetros');
SELECT conceder_permissao('00000000-0000-4000-8000-0000000a0a01', '00000000-0000-4000-8000-0000000a0a13',
                          'aprovar_alteracao_parametro', '[TESTE] decide parâmetros');
-- Parâmetro comum, direto: alerta_documento_dias 30 → 45.
SELECT alterar_parametro('00000000-0000-4000-8000-0000000a0a12', 'alerta_documento_dias', 45,
                         '[TESTE] alerta mais cedo', '[TESTE] referência fictícia');
-- Parâmetro sensível: um pedido rejeitado pelo 13 e um cancelado pelo próprio 12.
SELECT rejeitar_alteracao_parametro('00000000-0000-4000-8000-0000000a0a13',
         solicitar_alteracao_parametro('00000000-0000-4000-8000-0000000a0a12', 'limite_variacao_reajuste', 30,
                                       '[TESTE] pedido rejeitado'),
         '[TESTE] rejeitado');
SELECT cancelar_alteracao_parametro('00000000-0000-4000-8000-0000000a0a12',
         solicitar_alteracao_parametro('00000000-0000-4000-8000-0000000a0a12', 'limite_variacao_reajuste', 15,
                                       '[TESTE] pedido cancelado'),
         '[TESTE] cancelado');
