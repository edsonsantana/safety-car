# Safety Car

Plataforma de assistência rodoviária conectada (guincho, mecânica e serviços correlatos): o tomador solicita socorro, o parceiro aceita e compartilha a posição, e a Central acompanha. Projeto em parceria com o Adailton. Idioma do projeto: português do Brasil.

## Estado atual
- Documentação: o produto em `docs/COMO_FUNCIONA.md` (para o sócio e interessados; descreve comportamento, sem tabelas); o guia de desenvolvimento, que era o README da raiz, em `docs/DESENVOLVIMENTO.md`. O `README.md` é só a apresentação e o mapa dos documentos.
- Protótipo v8 (Python/SQLite, HTML/JS) e documentação servem de referência; o desenvolvimento na stack definitiva está começando.
- Protótipo 1 (cadastro, verificação de e-mail, 2FA e login) aprovado.
- Modelo de dados de referência: `docs/safety_car_modelo_dados_v1.sql`. A tarefa atual está descrita em `docs/PROMPT_BANCO_INICIAL.md`, que prevalece sobre o SQL v1 em caso de conflito.
- **Banco inicial concluído e testado** (PostgreSQL 16 + PostGIS 3.6 em Docker): migrações `db/migrations/0001` a `0007` (extensões, núcleo, tomador, parceiro tipificado, geo, antifraude base e permissões) e testes em `db/tests` (`bash db/scripts/testar.sh`). Documentação, decisões e pendências em `docs/BANCO_DE_DADOS.md`.
  - Papéis: `safetycar_migrator` (aplica migrações) e `safetycar_app` (DML, sem DDL). A `0001` roda como superusuário (PostGIS).
  - Migração aplicada não se edita: o `migrar.sh` confere o sha256. Toda migração nova declara os GRANTs do `safetycar_app` (não há default privileges).
  - Já decidido nesta fase: `tipo_parceiro` com `exige_viatura` e `permite_viatura` (guincho exige; mecânica e chaveiro permitem; seguros não); registro Susep exigido na aprovação; CNPJ numérico e alfanumérico com DV; área de atuação por centro + raio.
  - Fora do Git até revisão: zips, docx, pdf, html, png, `files/` e `docs/README.md` (README do protótipo v5, com senhas de demonstração).
- **Dados do SNV/DNIT** (arquivos `202610A`) em `docs/SNV`: inventário, hashes e observações no `docs/SNV/README.md`, o único arquivo versionado da pasta. Os zips dos shapefiles passam de 50 MB; a planilha e o manual ficam fora por decisão (licença registrada). Origem, data, versão e licença foram preenchidas pelo Edson no README. Nenhuma decisão sobre distância rodoviária foi tomada.
- **Parametrização do modelo de negócio** (migrações `0008` a `0013`, testes `09` a `15`):
  - `0008`: CPF do tomador obrigatório no cadastro (NOT NULL); CPF do responsável de PJ/MEI exigido na aprovação (sem UNIQUE).
  - `0009`: níveis de verificação (catálogo, requisitos por nível e perfil, nível mínimo por serviço e perfil); o nível atual de tomador e parceiro só muda pelo histórico (`nivel_verificacao_historico`, somente inserção).
  - `0010`: `regra_taxa` por tipo de parceiro, serviço e UF (nula = nacional), em inteiros (centavos, centavos/km, pontos-base); vigência sem sobreposição (`btree_gist`) e imutável (só o fim é definido; mudança = nova linha); `base_distancia` padrão `linha_reta`.
  - `0011`: `politica_garantia` (pré-autorização ou Pix; fixo ou percentual; por serviço e nível) e `provedor_pagamento` (capacidades e ambiente, **sem credenciais**).
  - `0012`: o app **só lê** a parametrização; **alteração só por migração**, sempre auditada (`auditoria.papel_bd`, `safetycar.ator_usuario_id`). Carga inicial toda `a_definir`; os requisitos por nível são **proposta**.
  - "A definir" nunca vale como zero nem como nível: as consultas (`nivel_minimo_servico`, `regra_taxa_vigente`, `politica_garantia_vigente`) recusam com SC013.
  - `0013`: nível 0 "cadastro incompleto". Tomador e parceiro nascem no 0 e só sobem por linha no histórico. O 0 não cumpre o mínimo de nenhum serviço, não tem requisitos nem garantia (CHECK `>= 1`; garantia no 0 dá 22023). Origem `migracao` no histórico. O comentário da 0003 sobre os níveis está superado.
- **Operadores e permissões da Central** (migração `0014`, testes `16` e `17`):
  - Catálogo `permissao_central` (`conceder_permissao`, `aprovar_reajuste_taxa`; extensível por migração), `operador_central` e histórico somente de inserção (`permissao_concessao`, `permissao_revogacao`). A permissão vigente é derivada do histórico; `operador_tem_permissao()` responde "tem agora?".
  - Autorização pela alternativa B: as ações sensíveis são funções SECURITY DEFINER executáveis **só** pelo papel `safetycar_central`, nunca pelo `safetycar_app`. O ator é verificado no banco. **O backend da Central usa um pool de conexão separado e tira o ator do JWT do Keycloak, nunca do corpo da requisição.**
  - Ninguém concede permissão a si mesmo. A primeira concessão de `conceder_permissao` é feita à mão pelo migrator (`conceder_permissao_inicial`), só quando não há concessão vigente dela. Recuperação: `revogar_permissao_manual` e depois `conceder_permissao_inicial`.
  - O app não executa `operador_tem_permissao`, para não sondar quem é aprovador. `auditoria.papel_bd` passou a ser `session_user`.
  - Senha do papel em `SAFETYCAR_CENTRAL_PASSWORD`, só no `.env`. Em volume antigo, o papel é criado com `bash db/scripts/criar_papeis.sh`.
  - Primeiro administrador: `bash db/scripts/primeiro_administrador.sh --email … --sub …` (`--simular` antes; grava só se for digitado o nome do banco). Roda **uma vez por ambiente** (trabalho, casa), cada um com o `keycloak_sub` do seu próprio Keycloak. Teste: `bash db/scripts/testar_primeiro_administrador.sh` (bancos descartáveis). **Já foi rodado no `safetycar`** (conferido em 01/12/2026: 1 operador, 1 concessão de `conceder_permissao`, 0 pedidos de parâmetro).
- **Reajuste de taxas em lote** (migração `0015`, testes `18` e `19`):
  - `reajuste_taxa` (lote) e `reajuste_taxa_decisao`, ambos somente de inserção; `regra_taxa` ganhou `reajuste_id` e `regra_origem_id`. Funções da Central: simular, solicitar, aprovar, rejeitar e cancelar.
  - **Regras atualizadas pela 0019** (ver abaixo): só percentual, início imediato, limite de variação, `solicitar_reajuste_taxa` para pedir. Aprova quem tem `aprovar_reajuste_taxa`, nunca o próprio solicitante.
  - A aprovação calcula sobre as regras vigentes naquele momento e, numa só transação, encerra as antigas e cria as novas no mesmo instante. Não há reajuste parcial.
  - Locks: `pg_advisory_xact_lock(150001)` e depois `FOR UPDATE`. O início é lido com `clock_timestamp()` depois dos locks, nunca no passado.
  - Faixa de ±5000 pb; por km só no percentual; pontos-base só com `inclui_pontos_base`; a regra nacional só com `inclui_nacional` (vale para todas as UFs).
  - Arredondamento ao centavo com `numeric`, uma vez, sobre o valor final: 0,5 ou mais sobe.
  - Recusas: "a definir" (SC013), escopo vazio (SC019), lote decidido (SC020), regra futura (SC021), resultado inválido ou nada a alterar (SC022). Valor igual entra como nova versão.
  - O chamado (fase seguinte) guardará o `regra_taxa.id` de cada componente e os valores usados; a regra antiga continua consultável por data e por id.
  - Fora do escopo: tela de administração e busca automática de índice (IPCA).
- **Permissões da Central ampliadas** (migração `0016`, testes `20`, cenários 7a e 7b de concorrência), primeira etapa do desenho `docs/CENTRAL_PERMISSOES_TARIFAS_PARAMETROS.md` (0016 a 0019; o que já existia prevalece):
  - Códigos mantidos: `conceder_permissao` = "administrar permissões"; `aprovar_reajuste_taxa` = "aprovar tarifa". Novos: `solicitar_reajuste_taxa` (exigida só a partir da 0019), `analisar_cadastros` (ainda **não** imposta pelo banco) e `administrar_parametros`. Coluna `sensivel`, informativa para a API exigir OTP; o banco não valida 2FA.
  - Último titular efetivo de `conceder_permissao` não é revogado nem desativado (SC023), por função ou escrita direta. A revogação manual do migrator continua liberada (recuperação).
  - Eventos `central_permissao_concedida`, `central_permissao_revogada` e `central_acesso` (`registrar_acesso_central`); visões `vw_operador_permissao` e `vw_operador_central` (último acesso), só para a Central.
  - O risco de o app alterar `usuario.status` e inserir eventos `central_*` foi resolvido na 0020.
- **Regiões e primeira tarifa** (migração `0017`, testes `21`, cenários 8 e 9 de concorrência):
  - `regra_taxa` segue por UF ou nacional; `regiao`/`regiao_uf` (IBGE) são só atalho de escopo, expandido em UFs.
  - Primeira tarifa por **lote de definição** (itens em jsonb, cada um com exatamente um alvo: `uf`, `regiao` ou `nacional: true`). Pede quem tem `solicitar_reajuste_taxa`; aprova ou rejeita, numa só decisão, quem tem `aprovar_reajuste_taxa` e não é o solicitante. Simula quem tem uma das duas.
  - Regra "a definir" é encerrada e substituída; escopo sem regra ganha regra nova; regra já definida recusa (SC028, use o reajuste); outro lote em aberto no mesmo escopo recusa (SC024). Valor 0 é aceito como definido. Combinação tipo × serviço nova só por migração.
  - Mesmo advisory lock do reajuste (150001) na solicitação e na aprovação.
- **Parâmetros de negócio** (migração `0018`, testes `22`, cenários 10 e 11 de concorrência):
  - `parametro` (catálogo, só por migração: tipo `percentual` ou `dias`, faixa, sensível) e `parametro_valor` (histórico com vigência imutável, sem sobreposição, um valor em aberto). Carga: `limite_variacao_reajuste` = 20 (1 a 50, sensível; CHECK impede máximo acima do teto de 50%) e `alerta_documento_dias` = 30 (1 a 180, comum).
  - Comum: `alterar_parametro` direto, com `administrar_parametros`. Sensível: pedido de quem tem `administrar_parametros` e decisão de outro operador com a mesma permissão; um pedido em aberto por parâmetro (SC024). Fora da faixa ou do tipo: SC026; caminho errado: SC027; valor igual ao vigente é recusado.
  - Sem valor: SC013 em `parametro_vigente`. O app só lê `vw_parametro_vigente` (sem operador nem motivo).
- **Reajuste conforme o desenho** (migração `0019`, testes `18` e `19` reescritos, cenários de concorrência 2 a 6 adaptados e 12):
  - Só **percentual** (até 2 casas, ±50% de teto absoluto); início **imediato** na aprovação. O tipo "valor" e o início agendado saíram; as assinaturas antigas de simular, solicitar e aprovar foram removidas (DROP).
  - Limite de variação: o parâmetro `limite_variacao_reajuste` é **copiado no pedido** (`limite_bp_na_criacao`); acima dele, exige `motivo_excecao` (SC025). A aprovação usa o limite copiado, não o de agora.
  - Solicitar exige `solicitar_reajuste_taxa`; simular, ela ou `aprovar_reajuste_taxa`. Quem pede nunca aprova nem rejeita (sem exceção de autoaprovação; CHECK no catálogo).
  - Sem dois lotes em aberto com regra vigente em comum (SC024). Região como atalho de escopo (`regioes`). `vw_reajuste_taxa_regra` mostra valor base e valor novo.
- **Endurecimento de permissões** (migração `0020`, testes `24`, cenário de concorrência 13; teste 13 e teste de integração da API ajustados):
  - O app (`session_user = safetycar_app`) não cria usuário central, não promove ninguém a central e, num usuário central, só altera `ultimo_login_em` (SC029). Fecha a tomada de identidade pela troca de `keycloak_sub`.
  - Último titular de `conceder_permissao` também não sai de `ativo`, não é excluído e não muda de perfil, por qualquer escritor (SC023).
  - Central: `cadastrar_usuario_central` (e-mail só em `usuario`, nunca na auditoria), `definir_status_usuario_central` e `registrar_mfa_central`. `mfa_ativado_em` é espelho: **a Central não decide 2FA por ele**, e sim pelo OTP/`acr` do token.
  - Auditoria: o app perde o SELECT e não grava direto `central_`, `migrator_` nem `parametrizacao_` (SC030; as linhas de trigger, com `pg_trigger_depth() > 1`, continuam). `vw_operador_central` só conta acesso gravado pela Central ou pelo migrator.
  - Testes: `_app.sql` com `-- @como_app` prepara dados como postgres antes de virar o app.
  - Com migração própria, ainda a planejar: REVOKE geral de EXECUTE (pendência 16) e decisões da Central gravadas pelo app (pendência 18).
- **Ator da Central** (migração `0021`, testes `25_ator_central_*`), etapa 1 da API da Central (etapas 1 a 5, 6 (6a, 6b e 6c), a etapa 2 da 0024 e a 7-0 feitas): `ator_central(keycloak_sub)` devolve o `usuario.id` só de usuário central ativo (sem `excluido_em`) com operador ativo, e NULL nos outros casos. SECURITY DEFINER, `search_path` fixo, STABLE, **sem STRICT** (com STRICT, `ator_central(NULL)` pularia a checagem de EXECUTE); EXECUTE só do `safetycar_central`. Só identificação: a permissão continua no `operador_tem_permissao` e nas funções. Já aplicada no `safetycar` (conferido em 01/12/2026: até a 0021).
  - **Etapa 2 (base da Central) feita e testada** (131 unitários, 10 de integração): módulo `apps/api/src/central` (pool `safetycar_central`, `azp` e `acr` por variável, 403 uniforme, OTP recente pronto para as rotas ★, SQLSTATE→HTTP com log só de função e SQLSTATE, limite em memória para uma instância), rotas `GET /central/eu` e `POST /central/sessao`. `API_CENTRAL_DB_SENHA` é obrigatória na subida. Integração em `bash db/scripts/testar_api_central.sh` (banco descartável `safetycar_api_teste`). Detalhes em `docs/DESENVOLVIMENTO.md`.
  - **Etapa 4 (leituras) feita e testada** (199 unitários, 19 de integração da Central): `GET /central/permissoes` e `/permissoes/catalogo` (só sessão), `/usuarios` e `/usuarios/:id` (`conceder_permissao`), `/reajustes` e `/reajustes/:id` (`solicitar_reajuste_taxa` ou `aprovar_reajuste_taxa`). Autorização então pela opção A (na API); **desde a 0022 e a 0023, opção B** (no banco, pelas `ler_*`; ver abaixo). Paginação de até 100 por página e 10000 páginas, com o total contado à parte. Toda rota nova precisa de permissão ou entra na lista `SO_SESSAO` do `test/unit/central/cobertura-rotas.test.ts`.
  - **Etapa 5 (escritas de permissões e operadores) feita e testada** (248 unitários, 29 de integração da Central). Todas as rotas são ★ e exigem `conceder_permissao`:
    - conceder (`POST /central/usuarios/:id/permissoes`) e revogar (`…/permissoes/:codigo/revogacao`);
    - desativar e ativar operador (`…/desativacao`, `…/ativacao`, com `definir_operador_ativo`);
    - status do usuário (`PUT …/status`, com `definir_status_usuario_central`, só para operadores);
    - cadastrar operador (`…/operador`, com `cadastrar_operador`, só para usuário central que já existe).
  - Regras das escritas:
    - Ordem das checagens: sessão, permissão (403), OTP recente (401 com `max_age`), tipo do corpo (415, só `application/json`), corpo (400) e uma transação com pré-checagens de leitura e a função do banco. Nada de DML direto.
    - O ator vem só do token.
    - Motivo de 10 a 500 code points depois do trim, sem controle exceto `\n`, nunca logado.
    - Dentro de `/central`, o corpo é guardado como texto e só é interpretado no handler.
    - Toda rota que não é GET é ★, salvo a lista `ESCRITA_SEM_OTP` do teste de cobertura.
  - Fora da etapa 5:
    - `cadastrar_usuario_central`;
    - `registrar_mfa_central`;
    - a revogação da própria permissão sem `conceder_permissao`.
  - Desde a 0022, a Central vê `usuario.status` (pendência 23 resolvida).
  - Pendências 24 a 28 do `docs/BANCO_DE_DADOS.md` (repetição sem recusa e SQLSTATE ambíguos): 24 a 27 resolvidas na 0022, com a 29; a 28 segue aberta (decisão de produto).
  - **Etapa 6 dividida:** 6a (reajuste de taxa), 6b (definição da primeira tarifa, com corpo de até 32 KiB só em `POST /central/definicoes`) e 6c (parâmetros, com o valor como texto decimal ou inteiro seguro, nunca float).
  - **Etapa 6a (reajuste de taxa) feita e testada** (289 unitários, 40 de integração da Central). Funções da 0019, pelas rotas:
    - ★ pedir: `POST /central/reajustes`, com `solicitar_reajuste_taxa`;
    - ★ aprovar e rejeitar: `…/:id/aprovacao` e `…/:id/rejeicao`, com `aprovar_reajuste_taxa`;
    - ★ cancelar: `…/:id/cancelamento`, com qualquer das duas;
    - simulações: `POST /central/reajustes/simulacao` e `GET …/:id/simulacao`, com qualquer das duas, sem OTP recente e no limite de leitura (`config.limiteCentral`).
  - Regras do reajuste na API:
    - `percentualBp` inteiro de -5000 a 5000, diferente de 0, enviado ao banco sem float.
    - O limite de variação (SC025) e a recusa de autoaprovação (SC017) ficam no banco; o `motivoExcecao` não é autoaprovação.
    - A aprovação devolve as regras gravadas (ids, origem, valor base e novo).
    - Leituras novas com as colunas listadas, nunca `SELECT *`.
    - A semente da 6a ganhou os operadores 10 e 11: o 10 é o segundo aprovador e o 11 pede e aprova. Ids com dois dígitos. Desde a 6c, a semente vai até o 13 e as leituras contam 11 operadores.
  - Pendência 29 (cancelamento pelo solicitante sem permissão) e a lista da etapa 6 estão no `docs/BANCO_DE_DADOS.md`.
  - **Etapa 6b (definição da primeira tarifa) feita e testada** (344 unitários, 48 de integração da Central). Funções da 0017, com as mesmas permissões do reajuste: ★ `POST /central/definicoes` (solicitar), `…/:id/aprovacao` e `…/:id/rejeicao` (aprovar), `…/:id/cancelamento` (qualquer das duas); simulações `POST /central/definicoes/simulacao` e `GET …/:id/simulacao` sem OTP recente e no limite de leitura; leituras `GET /central/definicoes` e `/:id`.
    - Corpo de até 32 KiB **só** em `POST /central/definicoes` e na simulação por itens (lido antes do token); as outras rotas continuam com 8 KiB.
    - Tetos: 100 itens e 500 regras no pior caso (região = 9 UFs), na solicitação e na simulação. Aprovar 469 regras levou ~0,3 s.
    - Itens em camelCase, convertidos para o jsonb do banco só em `itensParaBanco`; valor inteiro seguro, sem float. Quem pede nunca decide (SC017). **A aprovação é irreversível** (depois, só reajuste).
    - Itens e regras lidos pelas `ler_*` desde a 0022. `GET /central/regioes` feita com a 0024 (pendência 31 resolvida).
  - **Etapa 6c (parâmetros) feita e testada** (397 unitários, 55 de integração da Central). Funções da 0018: ★ `PUT /central/parametros/:chave` (comum, direto), ★ `POST /central/parametro-alteracoes` (sensível, pedido) e ★ `…/:id/aprovacao`, `…/rejeicao` e `…/cancelamento`; leituras do histórico e dos pedidos. `GET /central/parametros` aceita também `solicitar_reajuste_taxa` ou `aprovar_reajuste_taxa`, com `pedidoEmAberto` só booleano. Permissões por rota mudaram na 0024 (abaixo).
    - O caminho (direto ou pedido) é do catálogo (`sensivel`); errado, `409 caminho_incorreto`. Quem pede nunca decide (SC017).
    - Valor em texto decimal ou inteiro seguro, nunca float (`$n::numeric` e `::text`); os limites são do banco (SC026). "Valor igual" comparado no SQL. O percentual do parâmetro é em % (20 = 20%); o reajuste usa pontos-base.
    - Semente: operadores 12 e 13; as leituras contam 11 operadores. Desde a 0024, o 12 só tem `administrar_parametros` e o 13 só `aprovar_alteracao_parametro`.
    - A leitura direta de `parametro_valor` saiu com a 0022 e a 0023 (abaixo).
  - Plano aprovado da API da Central, nesta ordem: 1) 0021; 2) base da Central (pool `safetycar_central`, `azp` da Central por variável, 2FA no login e OTP recente de 10 min nas rotas sensíveis, erros SC→HTTP, limite de requisições em memória, válido para uma instância); 3) realm e OTP (client `safetycar-central`, conferência de `acr`/`amr`/`auth_time` com token real); 4) leituras; 5) escritas de usuários e permissões; 6) escritas de reajuste, definição e parâmetros. E-mail e status de operadores entraram na 0022, restritos a `conceder_permissao` (o nome fica só no Keycloak); `registrar_mfa_central` fica fora desta fase.
- **Leituras da Central pelo banco** (migrações `0022` e `0023`; o banco vai de `0001` a `0024`). Testes `26_leituras*`, `27_cancelamento_permissao` e `28_revoke_central`.
  - **A Central lê só pelas funções `ler_*`** (18 na 0022; 19 desde a 0024): SECURITY DEFINER, `search_path` fixo, EXECUTE só dela, permissão conferida no banco antes de qualquer busca (SC016). A **0023** tirou dela o SELECT direto nas 24 relações da 0014 a 0019 (bloco `DO` com o privilégio efetivo).
  - **0022 a 0024 ainda não aplicadas no `safetycar`** (o banco real está na 0021).
  - **Deploy:** parar a API; `migrar.sh` aplica 0022, 0023 e 0024; subir a API nova (não sobe sem a 0022, sentinela `ler_reajustes`, nem sem a 0024, sentinela `ler_regioes`); depois conceder `aprovar_alteracao_parametro` pela Central a quem vai decidir.
  - Na API: as rotas mantêm a pré-conferência (403 antes de 400); e-mail e status do usuário só com `conceder_permissao` (rotas de operadores e a nova `GET /central/usuarios/sem-operador`), nunca no log; SC031 e SC033 → `409 situacao_ja_aplicada`, SC032 → `409 operador_inativo`. `testar_api_central.sh` exige `SAFETYCAR_MIGRATOR_PASSWORD` (as conferências dos testes leem como migrator).
  - Também na 0022: cancelamento exige a permissão também do solicitante (pendência 29) e códigos próprios SC031 a SC033 (pendências 24 a 26). `ler_parametros` filtra por `now()`: o valor recém-gravado se lê por `ler_parametro_valor`.
  - Pendências abertas: 16 (inclui `regra_taxa_vigente` e `parametro_vigente`, INVOKER, que dão 42501 para a Central), 18, 28 e 32 (marca de autoaprovação, opcional). A 30 e a 31 foram resolvidas na 0024.
- **Decisão de parâmetro com permissão própria e regiões** (migração `0024`, testes `29_parametro_aprovacao*`; API e semente na etapa 2). Contagens: 423 unitários (desde a 7-0), 60 de integração da Central, 1504 verificações do banco, 39 de concorrência e 42 do primeiro administrador.
  - Catálogo com **6 permissões, 4 sensíveis**: `aprovar_alteracao_parametro` (sensível, sem autoaprovação por CHECK). **Ninguém a recebe na migração**: a concessão é explícita e auditada.
  - Parâmetros: **pede e altera** com `administrar_parametros`; **decide** (aprova e rejeita) com `aprovar_alteracao_parametro`; **cancela** com `administrar_parametros`; **lê** histórico e pedidos com qualquer das duas. SC017 incondicional, mesmo com as duas. Um parâmetro sensível só muda com **dois titulares**, um de cada (a tela deve avisar).
  - Quem hoje só tem `administrar_parametros` recebe SC016 ao decidir até ganhar a permissão nova. Revogar `administrar_parametros` de quem deve só decidir é manual e auditado.
  - Na decisão, a permissão vem antes do motivo e da busca: sem ela, motivo vazio dá SC016 (antes, 22023).
  - `ler_regioes` (19ª `ler_*`), para quem pede ou aprova reajuste; `GET /central/regioes` sem OTP recente, no limite de leitura, `{"itens":[{codigo,nome,ufs}]}`.
  - SC017 de parâmetro coberto no unitário e no teste 29 do banco; na integração, o 12 recebe `403 acesso_negado` ao decidir o próprio pedido.
- **Keycloak de desenvolvimento** no `docker-compose.yml` (26.8.2, `start-dev`, só em 127.0.0.1), com banco próprio (`keycloak-db`). O realm `safetycar-dev` é versionado em `keycloak/realms/safetycar-dev.json`, **sem usuários, senhas nem segredos**. O client `safetycar-web` é público, com PKCE S256 e `aud=safetycar-api`. Detalhes em `docs/KEYCLOAK.md`.
- **Esqueleto do backend** em `apps/api` (Node 24 + TypeScript estrito; Fastify, `pg`, Zod, `jose` e pino-pretty em dev; testes com `node:test`). Rotas: `GET /saude` (SELECT 1) e `GET /me` (ver Login abaixo).
  - Conecta só como `safetycar_app`: a configuração recusa `safetycar_migrator` e `postgres`, e a subida recusa papel superusuário ou com CREATE no schema `public`.
  - Configuração por variáveis de ambiente (`API_*` e `KEYCLOAK_*`, lidas do `.env` da raiz), validada na subida.
  - Log sem dados pessoais: sem corpo, query, cabeçalhos, IP, token nem `keycloak_sub`; o `detail` dos erros do PostgreSQL é removido.
  - SQL puro parametrizado, sem ORM nem construtor de consultas (decidido; reavaliar quando houver consultas reais).
- **Esqueleto do frontend** em `apps/web` (React 19 + TypeScript estrito; Vite 8, Tailwind 4, React Router 7 declarativo; testes com Vitest, Testing Library e `vitest-axe`), conforme `docs/PLANO_FRONTEND.md`. Fora da Central, ainda sem formulários reais.
  - Componentes-base em `src/componentes` (Botao, CampoTexto, CampoCodigo, IndicadorEtapas, CartaoAviso, SeloStatus); layouts móvel (390 px) e de painel em `src/layouts`; rotas vazias `/cadastro`, `/entrar`, `/verificacao` e `/central`; `/componentes` só em desenvolvimento (o build confere que ela não vai para o `dist/`).
  - Cores só pelos tokens do `@theme` em `src/estilos.css`; o teste de contraste roda no build. Verde-limão nunca sobre fundo claro.
  - A página inicial mostra o estado do `GET /saude` via proxy do Vite (`/api` → `API_URL_DEV`). Variáveis `VITE_*` vão para o navegador: nunca segredo nelas.
  - ESLint 10 com `overrides` relaxando só o peer do `eslint-plugin-jsx-a11y`. Zod (`zod/mini`) só na Central, desde a etapa 6; React Hook Form ainda não entrou (decidir com o primeiro formulário do app).
- **Login com Keycloak** (`oidc-client-ts`, PKCE S256, tokens só em memória; F5 por renovação silenciosa em `/renovar-sessao.html`): telas de entrada (`/`), "Entrando…" (`/entrando`) e Acesso restrito, com rotas por perfil. O perfil vem do `GET /me` da API (`usuario.perfil`/`status` pelo `keycloak_sub`; o `GET /eu` foi removido): 200 para ativo e pendente; o mesmo 403 para sem registro, suspenso, bloqueado e excluído. A API exige `azp = safetycar-web`. Keycloak na porta 8180 em desenvolvimento. Passo a passo do client e pendências (canal de "Falar com a Central", cadastro) em `docs/DESENVOLVIMENTO.md`.
- **Frontend da Central** em `apps/web/src/central` (plano aprovado; etapas na ordem 1, 2, 3, 5, 4, 6, 7-0, 7a, 7b, 8a, 8b, 8c e 8d). Abrir só em `http://localhost:5173`.
  - **Etapa 1 (feita):** cliente da API (`api/cliente.ts`: Bearer, `no-store`, sem cookies, sem seguir redirecionamento, uma renovação no 401 de token), guardas de formato, catálogo de mensagens por código (a mensagem da API nunca vai à tela; todo 403 com o mesmo texto) e a regra do ESLint contra `innerHTML`, `outerHTML`, `dangerouslySetInnerHTML` e afins (teste no `npm run lint`).
  - **Etapa 2 (feita):** sessão própria pelo client `safetycar-central` (PKCE, `acr_values=otp`, token só em memória, `stateStore` com prefixo `safetycar.central.oidc.`), sem depender do login do app nem do `GET /me`. Acesso pelo `GET /central/eu`; `POST /central/sessao` uma vez por login; F5 pelo iframe em `/renovar-sessao.html` (serve aos dois clients); Sair encerra o SSO inteiro. Conferida à mão com o Keycloak local: login com OTP, F5, renovação depois de 11 min e Sair.
  - **Etapa 3 (feita, a revisar):** `LayoutCentral` (cabeçalho com Sair, menu em gaveta no celular, foco e landmarks), menu por permissão definido só em `menu.ts`, guarda por rota (`ExigePermissao`, "Acesso restrito" uniforme dentro do layout), rotas "em breve" com a guarda (hoje só reajustes e primeira tarifa; operadores e parâmetros ficaram prontos na 4 e na 8a), painel sem chamada nova e "Minhas permissões" (catálogo como texto, selo "Sensível", aviso dos dois portadores de parâmetro sensível, `recarregar` silencioso ao abrir). Fora do menu: `analisar_cadastros` e "Parâmetros" para quem só pede ou aprova reajuste.
  - Pendência 32 do `docs/BANCO_DE_DADOS.md`: marca de autoaprovação por permissão (migração 0025, opcional).
  - **Etapa 5 (feita, a revisar):** segurança do navegador. Fonte única em `apps/web/seguranca.ts`; plugin do Vite aplica os cabeçalhos por caminho no dev e no preview. CSP do build sem `unsafe-*` nem `data:`; `connect-src` e `frame-src` com a origem do Keycloak (e a da API, se `VITE_API_BASE` for absoluta) tiradas das variáveis; `frame-ancestors 'none'` no app e `'self'` só em `/renovar-sessao.html`; `Referrer-Policy: no-referrer`, `Permissions-Policy` com `geolocation=(self)`, `COOP same-origin-allow-popups`. Dev: só `'unsafe-inline'` em script e style e o WebSocket do HMR, nunca `unsafe-eval`. O build exige `VITE_KEYCLOAK_URL` e `VITE_KEYCLOAK_REALM` (`.env` ou processo; erro só com o nome) e carrega a origem do Keycloak do ambiente em que foi feito. `vite preview` na 5173 (`strictPort`). Exemplo de produção em `docs/producao/nginx-safetycar-web.conf.exemplo` (HSTS, `upgrade-insecure-requests`, `no-store` nos HTML, cache longo em `/assets`), conferido por teste.
  - **Etapa 4 (feita, a revisar):** Operadores, só leitura. Lista em `/central/operadores?pagina=N` (20 por página; `?pagina` inválida vira 1 com `replace`; "Anterior/Próxima" desabilitados como texto `aria-disabled`; foco no título ao trocar de página) e detalhe em `/central/operadores/:id?pagina=N` (UUID conferido antes de qualquer chamada; "Voltar" pela página de origem validada na URL; "Ver quem concedeu/revogou" como link com nome acessível único, sem e-mail nem UUID na tela; nenhum botão de ação). E-mail mascarado na lista (`privacidade.ts`) e completo só no detalhe; nunca no título, na URL, no console nem no storage. Cargas com `useCarga` (cancelamento, "carregando" derivado, "tentar de novo"). Mesma guarda do menu (`conceder_permissao`).
  - **Etapa 6 (feita, a revisar):** step-up e a primeira escrita, **Conceder permissão** (no detalhe do operador, só com `conceder_permissao`). Formulário com Zod 4.6.7 (`zod/mini`, só no pacote da Central, conferido no `verificar-dist`), revisão em dois passos, aviso reforçado para `conceder_permissao` e sensíveis, um envio por vez; motivo só no estado (nunca log, storage, URL, título nem aviso). Step-up: preventivo pelo `/eu` (o próprio clique abre o popup, `window.open` síncrono) ou reativo pelo `401 otp_recente_exigido` ("Confirmar código"); `max_age=600`, `acr_values=otp`; repete UMA vez; outra conta no popup (sub diferente) descarta a sessão e mostra "Sessão encerrada". Retorno do popup pela mesma `/renovar-sessao.html` (nada muda no Keycloak). Popup bloqueado: redirect com aviso de perda do motivo e retomada pela URL (desde a 7a, `?retomar=conceder:<codigo>`, validado contra as oferecidas e removido da URL). O `POST /central/sessao` não roda de novo depois do popup. Banco descartável para validar com sucesso: `db/scripts/preparar_e2e_central.sh`.
  - **Etapa 7-0 (feita, a revisar):** `GET /central/eu` devolve também `operadorId` (o `usuario.id` do próprio operador; sem `sub`, e-mail nem nome; o 403 não muda). O guarda do web exige o campo (UUID, em minúsculas): API e web sobem juntos. Usado no selo "Você" (7a), nas seções ocultas para o próprio operador (7a e 7b) e no "quem pede não decide" (8d).
  - **Etapa 7a (feita, a revisar):** revogar permissão, desativar e ativar operador, no detalhe, só com `conceder_permissao`. Componentes comuns em `src/central/componentes/acao/` (`PainelAcao`, `CampoMotivo`, `RevisaoAcao`, `EstadoDoEnvio`, `useRetomada`) e `formularios/motivo.ts`; a concessão usa o `PainelAcao`. Um painel aberto por vez, dentro da página (a concessão é o padrão; trocar com motivo digitado pede confirmação; nada abre durante um envio). Revogar a própria permissão: aviso forte e a caixa "Entendo" obrigatória; depois, detalhe e `/eu` recarregados (sem "Administrar permissões", a guarda mostra "Acesso restrito"). "Situação do operador" não aparece para o próprio operador; ativar lista o que volta a valer. Textos por ação (`mensagemDaAcao`); `409` de tela desatualizada recarrega o detalhe. Retomada do redirect só por `?retomar=<acao>[:<valor>]` (o `?conceder=` saiu). Selo "Você" na lista e no detalhe. Validação manual só no banco descartável (sementes `re•••`, `si•••`, `in•••` no `preparar_e2e_central.sh`), nunca no real.
  - **Etapa 7b (feita, a revisar):** sem rota nova na API. **Status da conta** no detalhe (seção própria, oculta para o próprio operador; só entre ativo, suspenso e bloqueado; suspenso e bloqueado com o mesmo efeito de acesso, Keycloak intacto; aviso forte ao desbloquear ou reativar, com as permissões que voltam a valer). **Cadastrar operador** em `/central/operadores/sem-operador` (e-mail abreviado na lista, completo só na revisão; caixa "Entendo" obrigatória, irreversível; sucesso abre o detalhe do novo operador com aviso pelo estado da navegação). "Conceder permissão" oculto no próprio detalhe; o cartão "Próximas entregas" saiu. `?retomar=` aceita `status:<status>` e `cadastrar:<uuid>`, com o valor conferido por ação. `ja_e_operador` conta como tela desatualizada. Validação manual só no banco descartável (sementes `st•••` e dois `se•••` sem operador). Pendência 28 segue aberta.
  - **Etapas 8a e 8b (feitas, a revisar):** "Parâmetros" no menu (`administrar_parametros` ou `aprovar_alteracao_parametro`): lista com os selos "Comum", "Sensível" e "Pedido em aberto" e o aviso dos dois titulares; detalhe em `/central/parametros/:chave` com histórico (20 por página). O **caminho vem do catálogo**: o comum (`alerta_documento_dias`) muda direto ("Alterar valor", ★ `PUT`, só com `administrar_parametros`). Valor **sempre em texto decimal** (vírgula ou ponto, nunca `number`), com formato, casas, faixa e "igual ao vigente" conferidos antes da rede.
  - **Etapa 8c (feita, a revisar):** o sensível (`limite_variacao_reajuste`) só muda por **pedido** (mesmo painel, ★ `POST /central/parametro-alteracoes`, aviso de que o valor não muda agora). Com pedido em aberto, o painel some. Sem `administrar_parametros` (quem só decide), o detalhe não tem painel, só a nota de que o pedido é feito por quem tem "Administrar parâmetros".
  - **Etapa 8d (8d-0 a 8d-4, feita, a revisar):** "Pedidos de parâmetro" em `/central/pedidos-parametro` (situação, parâmetro e período na URL; filtro inválido descartado com `replace`) e detalhe em `…/:id` (id conferido antes da API; 404 e id inválido dão o mesmo "Pedido não encontrado."). Decisão, um painel por vez: aprovar e rejeitar com `aprovar_alteracao_parametro`, **nunca o próprio pedido** (a tela explica quem decide); cancelar com `administrar_parametros`, com aviso se o pedido é de outra pessoa. A aprovação mostra o valor vigente agora e avisa se ele mudou desde o pedido. `ja_decidido` e `pedido_em_aberto` contam como tela desatualizada. Step-up como na 6; `?retomar=` aceita `alterar_parametro:<valor>` e `pedir_parametro:<valor>` (texto com ponto) e `aprovar_parametro`, `rejeitar_parametro` e `cancelar_parametro`, nunca o motivo. Semente do `safetycar_e2e` (8d-0): o administrador com 3 permissões e 3 pedidos fictícios do `re•••` (rejeitado, cancelado e em aberto), o que dá uma decisão ao vivo por banco. Roteiros da 8a/8b e da 8d no `docs/DESENVOLVIMENTO.md`. Web: 1200 testes.
- **Tema de login do Keycloak** `safetycar` em `keycloak/themes/safetycar/login` (pai `keycloak.v2`, montado só leitura). Só CSS, mensagens pt-BR e recursos próprios (logo, Inter e Playfair com licença OFL): **nenhum `.ftl` sobrescrito**, nenhum script nem URL externa, CSP do Keycloak intacta. Celular escuro (verde-limão); desktop em duas colunas com o formulário claro e **botão #0B1F3A com texto branco** (limão só em fundo escuro). Erro de login genérico. Realm existente: escolher o tema no console. Detalhes, checklist e upgrade em `docs/KEYCLOAK.md`.

## Comandos
```bash
docker compose up -d                                # banco, Keycloak e banco do Keycloak
bash db/scripts/criar_papeis.sh                     # só em volume antigo: cria safetycar_central (idempotente)
bash db/scripts/criar_papeis.sh --verificar         # login de cada papel com a senha do .env (ok/FALHOU), só leitura
bash db/scripts/criar_papeis.sh --sincronizar       # ALTER ROLE só nos papéis cuja senha diverge do .env (pede confirmação)
bash db/scripts/testar_senhas.sh                    # à parte: testa os dois modos num contêiner descartável, removido no fim
bash db/scripts/migrar.sh                           # migrações no banco safetycar
bash db/scripts/testar.sh                           # testes do banco (recria safetycar_teste)
bash db/scripts/testar_concorrencia.sh              # à parte: duas sessões simultâneas (0014 a 0020) em safetycar_conc, apagado no fim
bash db/scripts/primeiro_administrador.sh --email … --sub … [--simular]  # 1º administrador da Central, uma vez por ambiente
bash db/scripts/testar_primeiro_administrador.sh    # à parte: testa o script acima em bancos descartáveis, apagados no fim
bash db/scripts/testar_api_central.sh               # à parte: integração da API da Central em safetycar_api_teste, apagado no fim
SAFETYCAR_E2E_SUB=… bash db/scripts/preparar_e2e_central.sh [--simular]  # banco descartável safetycar_e2e para validar escritas da Central à mão (--apagar)
node --test keycloak/tests/tema.test.mjs            # estrutura e contraste do tema de login
bash keycloak/scripts/conferir_tema.sh              # tema montado e em uso no Keycloak local (só leitura)
cd apps/api && npm ci                               # dependências da API
npm run dev | test | test:integracao | lint | build  # em apps/api
cd apps/web && npm ci                               # dependências do frontend
npm run dev | test | lint | build | preview         # em apps/web (build: contraste, dist/ e cabeçalhos; preview na 5173)
```

## Terminologia
- **tomador**: quem solicita o serviço. Usuário e Motorista (nomes da v8) são tomadores.
- **parceiro**: entidade única, com nome e **tipificação** (guincho, mecânica, chaveiro, seguros etc.). Pode ter mais de um tipo. Cobre o que na v8 era Prestador e Parceiro de Seguros.
- **central**: operação interna do Safety Car.
- Perfis de usuário: `tomador`, `parceiro`, `central`.

## Stack
- Banco: **PostgreSQL com PostGIS** (decidido). Dados geográficos em `geography(Point, 4326)`.
- Autenticação: **Keycloak** (decidido; confirmação com o Adailton pendente). Senha, TOTP e códigos de recuperação ficam lá; o banco da aplicação guarda só o vínculo `keycloak_sub`.
- Backend: **Node.js com TypeScript**.
- Frontend: **React com TypeScript, Vite e Tailwind**.
- Não instalar bibliotecas (frameworks, ORMs etc.) sem perguntar.
- Waze e Google Maps servem apenas como navegação externa (não fornecem telemetria). Distâncias calculadas no banco são geodésicas (linha reta), não rota viária.

## Regras de segurança (inegociáveis)
- 2FA por aplicativo autenticador (TOTP), compatível com Google e Microsoft Authenticator.
- CPF e chave Pix cifrados na aplicação; busca e unicidade por hash (HMAC com chave fora do repositório).
- Nunca armazenar número de cartão: apenas token do processador de pagamento.
- Nenhum segredo, chave ou senha no código ou no Git. Usar variáveis de ambiente (`.env` fora do Git).
- Nenhuma conta ou senha de demonstração em ambiente compartilhado.
- Valores controlados em texto com CHECK; tabela de auditoria somente de inserção.
- Posição de GPS com mais de 180 segundos não é apresentada como atual.
- Nunca sugerir a um usuário em socorro que uma apólice nova cobre o evento que já ocorreu.
- Ambulância: fluxo apenas fictício; em urgência, 192 (SAMU) e 193 (Bombeiros).

## Decisões já tomadas
- 2FA incentivado para o tomador; obrigatório para parceiro e Central (proposta, a confirmar).
- Garantia por pré-autorização no cartão e Pix pré-pago.
- CPF obrigatório **no cadastro** do tomador (decidido, migração 0008). Para parceiro PJ e MEI, o CPF do responsável é exigido na aprovação do credenciamento.
- Valores de parametrização (taxas, garantia, níveis mínimos) mudam só por migração nova, nunca pelo app. Exceção: reajuste de taxas em lote, solicitado e aprovado pela Central nas funções da 0015 (nunca pelo app).
- Aprovações sensíveis são feitas por quem tem a permissão correspondente vigente (por exemplo, `aprovar_reajuste_taxa`), e não por um "administrador" fixo. Quem solicita não aprova o próprio pedido; a exceção (`permite_autoaprovacao`) está desligada e só muda por migração.
- Verificação do celular obrigatória.
- Migrar do protótipo Python/SQLite.
- Módulo de seguros na Fase 1 (escopo a definir).
- Identidade visual da v8.
- Protótipos 1 a 3 (cadastro e 2FA, verificação de identidade e documentos do parceiro, painel da Central) feitos no canvas; as perguntas de validação estão na seção 15 do documento de alinhamento.

## Decisões pendentes (NÃO assumir; perguntar)
Confirmação do Keycloak com o Adailton, confirmação da regra de 2FA, canal de verificação do celular (SMS ou WhatsApp), escopo do módulo de seguros, processador de pagamento, regras de cancelamento e **valores** de taxas e garantia (a estrutura existe, tudo `a_definir`), requisitos de cada nível (carregados como proposta) e nível mínimo por serviço, distância rodoviária na cobrança (o SNV é publicado sob a licença Creative Commons Atribuição-SemDerivações 3.0: uso com citação da fonte, sem redistribuir versão modificada do dado; depende ainda dos termos do provedor externo, se houver), motor de rotas e tempo de chegada (serviço externo ou pgRouting), retenção de histórico de GPS e base legal.

## Como trabalhar neste repositório
- Para qualquer mudança que toque mais de um arquivo, propor um plano antes de editar.
- Migração já aplicada não se edita; cria-se uma nova.
- Commits pequenos, com mensagem em português descrevendo o porquê.
- Não rodar comandos destrutivos nem instalar dependências sem pedir confirmação.
- Em dúvida de regra de negócio, perguntar em vez de inventar.
