# Safety Car

Plataforma de assistência rodoviária conectada (guincho, mecânica e serviços correlatos). Contexto, terminologia e regras do projeto estão em [`CLAUDE.md`](../CLAUDE.md).

## Banco de dados local

PostgreSQL 16 + PostGIS em Docker. O `psql` roda dentro do contêiner, então nada é instalado no computador. No Windows, use o Git Bash. Documentação completa: [`docs/BANCO_DE_DADOS.md`](BANCO_DE_DADOS.md).

```bash
cp .env.example .env          # troque TODOS os valores por senhas fortes (.env não vai para o Git)
docker compose up -d          # sobe o banco, o Keycloak e o banco do Keycloak
docker compose ps             # espere o status "healthy"
bash db/scripts/migrar.sh     # aplica as migrações no banco "safetycar"
bash db/scripts/testar.sh     # recria "safetycar_teste" do zero e roda todos os testes
```

Conexão a partir do computador: `127.0.0.1:5432` (ou `DB_PORTA`), banco `safetycar`, usuário `safetycar_app` e a senha do `.env`.

Para recomeçar do zero (**apaga os dados locais do banco e do Keycloak**): `docker compose down -v` e depois `docker compose up -d`.

O `docker compose` exige todas as variáveis marcadas como obrigatórias no `.env`, inclusive as do Keycloak. Ao atualizar o repositório em outro computador, compare o seu `.env` com o `.env.example`.

## Keycloak (desenvolvimento)

Sobe junto com o `docker compose up -d`. O console fica em http://localhost:8180/admin (porta `KEYCLOAK_PORTA` do `.env`; usuário e senha `KEYCLOAK_ADMIN_*`). O realm `safetycar-dev` é importado de `keycloak/realms/safetycar-dev.json`, que não tem usuários nem segredos. Detalhes em [`docs/KEYCLOAK.md`](KEYCLOAK.md).

## API (`apps/api`)

Node.js 24 + TypeScript (Fastify, `pg`, Zod e `jose`). Ela valida os tokens do Keycloak e conecta ao banco com **dois pools separados**: o do app, **sempre** como `safetycar_app`, e o da Central (rotas `/central`), **sempre** como `safetycar_central`. Lê o `.env` da raiz e falha na subida, com a lista do que falta, se alguma variável estiver ausente ou inválida. Desde a etapa 2 da Central, `API_CENTRAL_DB_SENHA` é obrigatória.

```bash
cd apps/api
npm ci                        # instala as dependências do package-lock.json
npm run dev                   # sobe em http://127.0.0.1:3000 e reinicia ao salvar (log legível com pino-pretty)
npm test                      # testes unitários (não precisam de Docker)
npm run test:integracao       # testes contra o banco real (docker compose up -d + migrações)
npm run lint                  # tsc, ESLint e Prettier
npm run build                 # gera dist/ (npm start roda o dist/)
bash db/scripts/testar_api_central.sh  # (na raiz) integração da Central num banco descartável
```

| Rota | Autenticação | Resposta |
|---|---|---|
| `GET /saude` | pública | `200 {"status":"ok","banco":"ok"}`, ou `503` se o banco não responde |
| `GET /me` | `Authorization: Bearer <token de acesso do realm safetycar-dev>` | `200 {"perfil":"tomador\|parceiro\|central","status":"ativo"}` ou `200 {…,"status":"pendente"}`; `403 acesso_restrito` sem registro, suspenso, bloqueado ou excluído (mesma resposta para todos); `401` sem token ou com token inválido; `503` se o Keycloak não fornece as chaves ou o banco não responde |

- **Log:** JSON, uma linha por requisição (método, rota, status e duração). Não registra corpo, query, cabeçalhos, IP, token nem `keycloak_sub`. Chaves como `cpf`, `email` e `celular` são trocadas por `[removido]`.
- **Erros:** formato único `{"erro":{"codigo","mensagem"}}`. Um `500` responde só com mensagem genérica.
- **`npm audit`:** sem vulnerabilidades (conferido em 2026-11-21; o ReDoS do `picomatch` apontado antes já não aparece).

### API da Central (`/central`)

Módulo próprio em `apps/api/src/central`. Usa o pool do `safetycar_central` e aceita **só** tokens do client da Central. Hoje tem a base (etapa 2), as leituras (etapa 4), as escritas de permissões e operadores (etapa 5), o reajuste de taxa (etapa 6a), a definição da primeira tarifa (etapa 6b), os parâmetros (etapa 6c) e, com a 0024, a decisão de parâmetro com permissão própria e `GET /central/regioes`.

| Variável | Padrão | Uso |
|---|---|---|
| `API_CENTRAL_DB_USUARIO` | `safetycar_central` | papel do pool da Central; qualquer outro é recusado. O pool do app, por sua vez, recusa o `safetycar_central` |
| `API_CENTRAL_DB_SENHA` | (obrigatória) | mesmo valor de `SAFETYCAR_CENTRAL_PASSWORD` |
| `KEYCLOAK_CENTRAL_CLIENT_ID` | `safetycar-central` | `azp` exigido em `/central`; precisa ser diferente de `KEYCLOAK_CLIENT_ID`. O client nasce na etapa do realm |
| `KEYCLOAK_CENTRAL_ACR` | `otp` | valor **exato** do `acr` de nível 2 (senha + OTP): o nome do nível no `acr.loa.map` do client da Central. Conferido com token real em 30/11/2026 |

Na subida, a API confere que o pool da Central é o `safetycar_central`, sem superusuário nem DDL e sem SELECT em `usuario`, e que ele executa `ator_central` (migração 0021), as leituras `ler_*` (migração 0022, pela sentinela `SENTINELA_0022`, `ler_reajustes`) e `ler_regioes` (migração 0024, pela sentinela `SENTINELA_0024`, `ler_regioes(uuid)`). Sem a 0024, a API não sobe: as decisões de parâmetro negariam a todos e `GET /central/regioes` daria `500`. Ela **não** confere a ausência de SELECT direto: isso é da 0023, conferido pelo bloco `DO` dela e pelos testes de banco.

**Deploy da 0022 a 0024** (em cada ambiente, trabalho e casa). O `safetycar` real está na **0021**, e o primeiro administrador **já foi rodado** nele (1 operador, 1 concessão de `conceder_permissao`, 0 pedidos de parâmetro):
1. **Parar a API.** A API antiga lê tabelas e visões direto e quebra (`42501`) depois da 0023; a API nova não sobe sem a 0022 e a 0024.
2. `bash db/scripts/migrar.sh`: aplica **todas** as pendentes, em ordem (0022, 0023 e 0024).
3. **Subir a API nova.**
4. **Conceder `aprovar_alteracao_parametro` pela Central** (`POST /central/usuarios/:id/permissoes`, com motivo) a quem vai decidir os pedidos de parâmetro sensível. A 0024 não concede a ninguém: até essa concessão, ninguém aprova nem rejeita (SC016, `403`). Como quem pede nunca decide, é preciso um segundo operador.

Reverter a 0023 ou a 0024 é uma migração nova (migração aplicada não se edita).

**Cada requisição** a `/central`:
1. Token válido do client da Central. Sem token ou com token inválido, inclusive um token do `safetycar-web`: `401`.
2. `acr` **exatamente igual** a `KEYCLOAK_CENTRAL_ACR`, e `auth_time` presente. Qualquer outro valor, inclusive `"1"` (só senha), `"0"` (SSO) e o número do nível no lugar do nome, recebe `401 segundo_fator_exigido` com `WWW-Authenticate: Bearer …, error="insufficient_user_authentication", acr_values="otp"` (RFC 9470). Nesse caso o banco não é consultado.
3. O ator vem do `sub` por `ator_central`, **nunca** do corpo nem da URL. Sem ator: `403 acesso_negado`, a mesma resposta para quem não tem registro, não é operador, está inativo, não tem a permissão ou recebeu SC016.
4. Limite por ator.
5. Nas rotas com permissão: a API pergunta ao banco, com `operador_tem_permissao`, se o ator tem a permissão **efetiva agora** (concessão sem revogação, com operador, usuário e permissão ativos). Sem ela: o mesmo `403 acesso_negado`, **antes** de validar a entrada e de consultar qualquer dado. Assim, quem não tem a permissão não descobre se um id existe.
6. Nas ações sensíveis (★, hoje todas as escritas menos `POST /central/sessao` e as simulações `POST /central/reajustes/simulacao` e `POST /central/definicoes/simulacao`, que só leem): depois da permissão, OTP recente, com `auth_time` de até 600 s. Fora disso, `401 otp_recente_exigido` com `max_age=600`. Até aqui o banco só respondeu `ator_central` e `operador_tem_permissao`: nenhum dado foi lido e nada foi escrito. **As leituras não exigem OTP recente.**
7. Nas escritas, depois do OTP: tipo do corpo (`415`), corpo e parâmetros (`400`) e, por fim, **uma transação** com as pré-checagens e a função do banco.

| Rota | Permissão | Resposta |
|---|---|---|
| `GET /central/eu` | só a sessão | `200 {"operadorId":"<uuid>","permissoes":[{"codigo","sensivel"}],"otp":{"recente":true,"validoAte":"<ISO>"}}`. `operadorId` é o `usuario.id` do próprio operador (o ator, o mesmo id da URL do detalhe), para a tela reconhecer "este é você" (etapa 7-0). Com o OTP vencido, `recente:false` e `validoAte:null`. Sem `sub`, e-mail nem nome. Quem não é operador ativo recebe o mesmo `403`, sem id |
| `POST /central/sessao` | só a sessão | `204`, sem corpo. Grava o `central_acesso` (último acesso). A repetição do mesmo login (mesmo `sub` e `auth_time`) é ignorada; se a gravação falhar, a próxima chamada grava |
| `GET /central/permissoes` | só a sessão | `200 {"itens":[{"codigo","sensivel"}]}`: as permissões efetivas do próprio ator (`ler_permissoes_ator`), em ordem de código. O mesmo dado do `/eu` |
| `GET /central/permissoes/catalogo` | só a sessão | `200 {"itens":[{"codigo","nome","descricao","sensivel","ativo"}]}`: o catálogo de permissões (`ler_catalogo_permissoes`), inclusive as inativas, em ordem de código |
| `GET /central/usuarios` | `conceder_permissao` | página de operadores (`ler_operadores`): `{"id","ativo","criadoEm","ultimoAcessoEm","email","status"}`, em ordem de `criado_em` e id. `ativo` é a situação do **operador**; `status`, a do **usuário** (ativo, suspenso, bloqueado...) |
| `GET /central/usuarios/:id` | `conceder_permissao` | o operador, com `email` e `status`, e o histórico de concessões (`ler_operador` e `ler_operador_permissoes`): `permissoes:[{"codigo","sensivel","vigente","efetiva","concedidaEm","concedidaPor","revogadaEm","revogadaPor"}]`, em ordem de concessão. **Sem** os motivos de concessão e revogação. Id que não é operador: `404` |
| `GET /central/usuarios/sem-operador` | `conceder_permissao` | página de usuários da Central (não excluídos) que ainda não são operadores (`ler_usuarios_centrais_sem_operador`): `{"id","email","status","criadoEm"}`. Mesma paginação das outras listas |
| `GET /central/reajustes` | `solicitar_reajuste_taxa` **ou** `aprovar_reajuste_taxa` | página de lotes (`ler_reajustes`): `{"id","situacao","percentualBp","escopo","solicitadoPor","solicitadoEm","decididoPor","decididoEm","inicioEfetivo","regrasAfetadas"}`, do mais recente para o mais antigo (`solicitado_em` e id). Filtros `?situacao` (`solicitado`, `aprovado`, `rejeitado` ou `cancelado`) e `?de`/`?ate` (ISO 8601 com fuso, período `[de, ate)` sobre `solicitado_em`) |
| `GET /central/reajustes/:id` | idem | o lote com `motivo`, `motivoExcecao`, `indiceReferencia`, `limiteBpNaCriacao`, `motivoDecisao` e `regras:[{"regraId","regraOrigemId","tipoParceiro","servico","uf","componente","unidade","valorBase","valorNovo","inicioVigencia"}]` (`ler_reajuste` e `ler_reajuste_regras`; valores em centavos, centavos/km ou pontos-base) |
| `POST /central/reajustes/simulacao` | `solicitar_reajuste_taxa` **ou** `aprovar_reajuste_taxa` | **só leitura, sem OTP recente**, limite de leitura. Corpo: o escopo do pedido, sem textos. `200 {"limiteVariacaoBp","itens":[{"regraId","tipoParceiro","servico","uf","componente","unidade","situacao","inicioVigencia","fimVigencia","valorAtual","valorNovo","problema"}]}` (`simular_reajuste_taxa`) |
| `GET /central/reajustes/:id/simulacao` | idem | o lote já pedido, simulado com as regras de **agora**. Mesma resposta. Lote inexistente: `404` |
| ★ `POST /central/reajustes` | `solicitar_reajuste_taxa` | corpo `{"percentualBp","tiposParceiro"?,"servicos"?,"ufs"?,"regioes"?,"incluiNacional","componentes","incluiPontosBase","motivo","motivoExcecao"?,"indiceReferencia"?}` → `solicitar_reajuste_taxa`. `201 {"id","percentualBp","limiteBpNaCriacao","acimaDoLimite"}` |
| ★ `POST /central/reajustes/:id/aprovacao` | `aprovar_reajuste_taxa` | corpo `{"motivo"}` → `aprovar_reajuste_taxa`. `200 {"id","regrasAfetadas","inicioEfetivo","regras":[…]}`, com as regras **gravadas** (as mesmas do `GET /central/reajustes/:id`), lidas na mesma transação |
| ★ `POST /central/reajustes/:id/rejeicao` | `aprovar_reajuste_taxa` | corpo `{"motivo"}` → `rejeitar_reajuste_taxa`. `204` |
| ★ `POST /central/reajustes/:id/cancelamento` | `solicitar_reajuste_taxa` **ou** `aprovar_reajuste_taxa` | corpo `{"motivo"}` → `cancelar_reajuste_taxa`. `204`. O banco aceita o próprio solicitante ou quem tem `aprovar_reajuste_taxa`; quem só tem solicitar e não pediu o lote recebe `403` |
| `GET /central/definicoes` | `solicitar_reajuste_taxa` **ou** `aprovar_reajuste_taxa` | página de lotes de definição (`ler_definicoes`): `{"id","situacao","itens","solicitadoPor","solicitadoEm","decididoPor","decididoEm","inicioEfetivo","regrasAfetadas"}`, do mais recente para o mais antigo. Mesmos filtros de `/central/reajustes` |
| `GET /central/definicoes/:id` | idem | o lote com `motivo`, `motivoDecisao`, `itensGravados:[{"id","tipoParceiro","servico","uf","regiao","componente","unidade","valor"}]` (`ler_definicao_itens`, já com a região expandida em UFs) e, se aprovado, `regras:[{"regraId","regraOrigemId","tipoParceiro","servico","uf","componente","unidade","valor","inicioVigencia"}]` (`ler_definicao_regras`) |
| `POST /central/definicoes/simulacao` | idem | **só leitura, sem OTP recente**, limite de leitura, corpo de até **32 KiB**. Corpo `{"itens":[…]}`. `200 {"itens":[{"tipoParceiro","servico","uf","regiao","abrangencia","componente","unidade","valorNovo","regraAtualId","situacaoAtual","unidadeAtual","valorAtual","fimAtual","acao","problema"}]}` (`simular_definicao_taxa`). `acao`: `criar` ou `definir`; `problema`: `duplicado`, `ja_definida`, `regra_futura` ou nulo |
| `GET /central/definicoes/:id/simulacao` | idem | o lote já pedido, simulado com as regras de **agora**. Mesma resposta. Lote inexistente: `404` |
| ★ `POST /central/definicoes` | `solicitar_reajuste_taxa` | corpo de até **32 KiB**: `{"itens":[{"tipoParceiro","servico","componente","unidade"?,"valor","uf"\|"regiao"\|"nacional":true}],"motivo"}` → `solicitar_definicao_taxa`. `201 {"id","situacao","itens"}`, com `itens` já expandidos em UFs |
| ★ `POST /central/definicoes/:id/aprovacao` | `aprovar_reajuste_taxa` | corpo `{"motivo"}` → `aprovar_definicao_taxa`. `200 {"id","regrasAfetadas","inicioEfetivo","regras":[…]}`, com as regras criadas, lidas na mesma transação. **Irreversível** |
| ★ `POST /central/definicoes/:id/rejeicao` | `aprovar_reajuste_taxa` | corpo `{"motivo"}` → `rejeitar_definicao_taxa`. `204` |
| ★ `POST /central/definicoes/:id/cancelamento` | `solicitar_reajuste_taxa` **ou** `aprovar_reajuste_taxa` | corpo `{"motivo"}` → `cancelar_definicao_taxa`. `204`. Como no reajuste: o banco aceita o próprio solicitante ou quem aprova; quem só solicita e não pediu o lote recebe `403` |
| `GET /central/regioes` | `solicitar_reajuste_taxa` **ou** `aprovar_reajuste_taxa` | **sem OTP recente**, limite de leitura (0024). `200 {"itens":[{"codigo","nome","ufs":[…]}]}` (`ler_regioes`): as 5 regiões em ordem de código, cada uma com as UFs em ordem alfabética. É o atalho de região do lote de definição |
| `GET /central/parametros` | `administrar_parametros`, `aprovar_alteracao_parametro`, `solicitar_reajuste_taxa` **ou** `aprovar_reajuste_taxa` | `200 {"itens":[{"chave","descricao","tipo","minimo","maximo","sensivel","caminho","valor","vigenteDesde","pedidoEmAberto"}]}` (`ler_parametros`), em ordem de chave. `caminho`: `direto` (comum) ou `pedido` (sensível). `pedidoEmAberto` é **booleano**: o id do pedido só sai nas rotas abaixo. `valor`, `minimo` e `maximo` em **texto decimal** |
| `GET /central/parametros/:chave/historico` | `administrar_parametros` **ou** `aprovar_alteracao_parametro` | página de versões (`ler_parametro_historico`): `{"id","valor","origem","referenciaAlinhamento","motivo","alteradoPor","aprovadoPor","alteracaoId","inicioVigencia","fimVigencia"}`, da mais recente para a mais antiga. Chave fora do formato: `400`; desconhecida: `404` |
| `GET /central/parametro-alteracoes` | `administrar_parametros` **ou** `aprovar_alteracao_parametro` | página de pedidos (`ler_parametro_alteracoes`): `{"id","chave","valorNovo","valorNaCriacao","situacao","solicitadoPor","solicitadoEm","decididoPor","decididoEm","inicioEfetivo"}`, do mais recente para o mais antigo. Filtros `?situacao`, `?chave`, `?de` e `?ate` |
| `GET /central/parametro-alteracoes/:id` | `administrar_parametros` **ou** `aprovar_alteracao_parametro` | o pedido com `motivo`, `referenciaAlinhamento` e `motivoDecisao` |
| ★ `PUT /central/parametros/:chave` | `administrar_parametros` | corpo `{"valor","motivo","referenciaAlinhamento"?}` → `alterar_parametro` (só parâmetro **comum**). `200 {"chave","valor","valorAnterior","inicioVigencia","valorId"}` |
| ★ `POST /central/parametro-alteracoes` | `administrar_parametros` | corpo `{"chave","valor","motivo","referenciaAlinhamento"?}` → `solicitar_alteracao_parametro` (só parâmetro **sensível**). `201 {"id","chave","valorNovo","valorNaCriacao","situacao"}` |
| ★ `POST /central/parametro-alteracoes/:id/aprovacao` | `aprovar_alteracao_parametro` (0024) | corpo `{"motivo"}` → `aprovar_alteracao_parametro`. `200 {"id","chave","valor","valorAnterior","inicioVigencia","valorId"}`: vale na hora |
| ★ `POST /central/parametro-alteracoes/:id/rejeicao` | `aprovar_alteracao_parametro` (0024) | corpo `{"motivo"}` → `rejeitar_alteracao_parametro`. `204` |
| ★ `POST /central/parametro-alteracoes/:id/cancelamento` | `administrar_parametros` | corpo `{"motivo"}` → `cancelar_alteracao_parametro`. `204`. Quem só decide não cancela: rejeita |
| ★ `POST /central/usuarios/:id/permissoes` | `conceder_permissao` | corpo `{"codigo","motivo"}` → `conceder_permissao`. `201 {"concessaoId","codigo"}` |
| ★ `POST /central/usuarios/:id/permissoes/:codigo/revogacao` | `conceder_permissao` | corpo `{"motivo"}` → `revogar_permissao`. `201 {"revogacaoId","codigo"}` |
| ★ `POST /central/usuarios/:id/desativacao` e `/ativacao` | `conceder_permissao` | corpo `{"motivo"}` → `definir_operador_ativo`. `204`. Tira o operador da operação (ou o devolve); o usuário continua existindo |
| ★ `PUT /central/usuarios/:id/status` | `conceder_permissao` | corpo `{"status":"ativo"\|"suspenso"\|"bloqueado","motivo"}` → `definir_status_usuario_central`. `204`. Só para quem já é operador |
| ★ `POST /central/usuarios/:id/operador` | `conceder_permissao` | corpo `{"motivo"}` → `cadastrar_operador`: um usuário **central que já existe** passa a ser operador. `201 {"id"}` |

- **Leituras:**
  - **Paginação:** `?pagina` vai de 1 a 10000 (padrão 1) e `?limite` de 1 a 100 (padrão 20), só com dígitos. A resposta é `{"pagina","limite","total","itens"}`.
  - **Total:** vem de uma contagem separada, na mesma instrução da página (um só snapshot). Por isso, além do fim, a resposta é `itens: []` com o `total` verdadeiro, e não `0`.
  - **Entrada:** parâmetro desconhecido, fora da faixa ou do formato, e `:id` que não é UUID recebem `400 requisicao_invalida`, sem dizer qual campo. O id é aceito em maiúsculas e normalizado.
  - **Dados pessoais:** **e-mail e status do usuário só nas rotas de operadores e de usuários sem operador**, que exigem `conceder_permissao` (pendência 23, 0022). Nunca vão para o log: os testes, unitários e de integração, conferem que o log não tem `@`. O banco não guarda nome (fica no Keycloak). Nenhuma leitura devolve senha, hash ou token.
- **Autorização das leituras (opção B, 0022 e 0023):** a Central lê **só** pelas funções `ler_*` da 0022, que conferem a permissão no banco antes de buscar; a 0023 tirou dela o SELECT direto. As rotas **mantêm** a pré-conferência (`exigePermissao`, com `operador_tem_permissao`) antes de validar id e query: o `403` continua vindo antes do `400`. A função do banco é a regra; a pré-conferência só escolhe a mensagem (se a função recusar mesmo assim, SC016 dá o mesmo `403`).
- **`ler_parametros` filtra por `now()`**, como a visão: dentro de uma transação que acabou de alterar um parâmetro, ainda mostra o valor antigo. O valor recém-gravado (`PUT /central/parametros/:chave` e aprovação) se lê por `ler_parametro_valor`.
- **Testes de banco da 0022 e da 0023:** `26_leituras.sql` (forma e privilégios das `ler_*`), `26_leituras_app.sql` (o app recebe `42501`), `26_leituras_central.sql` (permitido, negado, nulo, inexistente, paginação), `27_cancelamento_permissao.sql` (cancelamento com permissão e SC031 a SC033) e `28_revoke_central.sql` (as 24 recusas de SELECT, e as leituras e ações funcionando).
- **Testes de banco da 0024:** `29_parametro_aprovacao.sql` (catálogo e privilégios), `29_parametro_aprovacao_app.sql` (o app recebe `42501`) e `29_parametro_aprovacao_central.sql` (decisão com a permissão nova, SC017 com as duas permissões, SC016 antes do motivo e da busca, leituras e `ler_regioes`). São **19 funções `ler_*`**.
- **Contagens (0024, etapa 2):** 422 testes unitários, 60 de integração da Central, 1504 verificações do banco, 39 de concorrência e 42 do primeiro administrador.
- **Escritas (etapa 5):**
  - **Ator:** sempre o do token (`ator_central`), nunca o do corpo ou da URL. Um campo `ator` no corpo é campo desconhecido: `400`.
  - **Só pelas funções do banco** (SECURITY DEFINER, 0014, 0016 e 0020), nunca por INSERT ou UPDATE direto. Cada requisição é **uma transação** (`emTransacao` em `src/central/banco.ts`): `BEGIN`, pré-checagens de leitura, a função e `COMMIT`. Qualquer erro ou recusa faz `ROLLBACK`.
  - **Pré-checagens:** servem só para dar a resposta certa onde o SQLSTATE da função é ambíguo ou falta (pendências 24 a 26 do `docs/BANCO_DE_DADOS.md`). Quem garante a regra é a função: numa corrida, vale o erro dela.
    - Alvo que não é operador: `404`.
    - Concessão a operador inativo: `409 operador_inativo`.
    - Código fora do catálogo: `422` na concessão (vem no corpo) e `404` na revogação (vem na URL).
    - Ativar quem já está ativo, ou desativar quem já está inativo: `409 situacao_ja_aplicada`, porque a função não recusa a repetição e gravaria o evento de novo.
    - Cadastrar quem já é operador: `409 ja_e_operador`.
  - **Respostas do banco:**
    - SC017 (sobre si mesmo): `403 acao_sobre_si_mesmo`.
    - SC018 (já concedida, ou revogar o que não está vigente): `409 permissao_em_conflito`.
    - SC023 (último titular de `conceder_permissao`): `409 ultimo_titular`.
    - Em `PUT …/status`, o `22023` da função vira `409 situacao_ja_aplicada`: já está nesse status, ou o status atual não é ativo, suspenso nem bloqueado.
    - Em `POST …/operador`, o SC001 (usuário inexistente ou que não é central) vira `404`, e o `23505` vira `409 ja_e_operador`.
  - **Corpo:**
    - Só `application/json`, com no máximo `charset=utf-8`. Qualquer outro tipo, ou corpo sem tipo, recebe `415 tipo_nao_suportado`.
    - O módulo da Central guarda o corpo como texto e só o interpreta no handler, **depois** da sessão, da permissão e do OTP. Assim a ordem das checagens vale também para JSON malformado, e o erro do `JSON.parse`, que repete um trecho do corpo, não vai para o log.
    - Corpo acima de 8 KiB: `413`, barrado antes de ler o token. **Exceção:** `POST /central/definicoes` e `POST /central/definicoes/simulacao` aceitam até **32 KiB** (lote de até 100 itens), pelo `bodyLimit` da rota, que no Fastify 5 vence o do parser do módulo. Nenhuma outra rota muda: o teste `cobertura-rotas.test.ts` manda 20 KiB a todas e confere `413` em todas as outras.
    - **O corpo é lido antes do token**, como em toda a Central: um cliente sem token pode fazer o servidor ler até 32 KiB nessas duas rotas antes de receber o `401` (8 KiB nas outras).
    - Esquemas Zod estritos: campo desconhecido, JSON malformado, `null` e lista recebem `400 requisicao_invalida`.
  - **Motivo:** obrigatório, de 10 a 500 **caracteres Unicode (code points)** contados **depois do trim**. Um emoji conta 1, e não 2 unidades UTF-16. São recusados caracteres de controle (exceto a quebra de linha `\n`; tab, NUL e C1 dão `400`) e UTF-16 malformado.
    - **O motivo não pode ter dado pessoal** (nome, e-mail, CPF, telefone). Ele vai para o histórico e para a auditoria (`depois ->> 'motivo'`), e a tela deve avisar isso. Ver a pendência 20 do `docs/BANCO_DE_DADOS.md`.
    - **O motivo nunca vai para o log**, nem no sucesso, nem na recusa, nem no erro do banco, nem no JSON malformado. Os testes conferem.
  - **Auditoria:** cada ação grava **um** evento `central_*` pela própria função, com `papel_bd = safetycar_central`, o ator e o motivo:
    - `central_permissao_concedida` e `central_permissao_revogada`;
    - `central_ativar_operador` e `central_desativar_operador`;
    - `central_definir_status_usuario`;
    - `central_cadastrar_operador`.

    As escritas em `permissao_concessao`, `permissao_revogacao` e `operador_central` também deixam a linha automática do trigger (`parametrizacao_*`). As recusas não gravam nada. A auditoria não recebe e-mail.
  - **`PUT /central/usuarios/:id/status` e a visão do status:** desde a 0022 a Central vê o `status` do usuário em `GET /central/usuarios` e `/usuarios/:id` (pendência 23). `ativo` continua sendo a situação do **operador**; um operador suspenso aparece com `ativo: true` e `status: "suspenso"`, e não entra na Central, porque `ator_central` devolve NULL.
  - **Cadastro de operador:** só serve para um usuário central **que já existe**. Criar o usuário (`cadastrar_usuario_central`, com e-mail e `keycloak_sub`) ficou fora desta etapa, e, desde a 0022, a Central lista os usuários centrais que ainda não são operadores em `GET /central/usuarios/sem-operador` (com `conceder_permissao`). O cadastro não se desfaz: operador não é excluído, só desativado.
  - **Fora desta etapa:** a revogação da própria permissão por quem **não** tem `conceder_permissao`, que o banco permite (pendência 28); `cadastrar_usuario_central`; e `registrar_mfa_central`.
  - **Idempotência:** não há chave de idempotência. A repetição de uma ação já aplicada recebe `409` com código estável e não grava evento. Quem não tem a permissão recebe o `403` uniforme antes de qualquer consulta, e por isso não descobre se o id existe.
- **Reajuste de taxa (etapa 6a)**, pelas funções da 0019 (`src/central/reajuste.ts` e `rotas/escritas-reajustes.ts`):
  - **Permissões:** pedir exige `solicitar_reajuste_taxa`; aprovar e rejeitar exigem `aprovar_reajuste_taxa`; cancelar e simular aceitam qualquer das duas. `conceder_permissao` não serve para nenhuma dessas rotas.
  - **Quem pede nunca decide:** o banco recusa com SC017 (`403 acao_sobre_si_mesmo`), mesmo para quem tem as duas permissões. Não há exceção de autoaprovação desde a 0019 (CHECK no catálogo). O `motivoExcecao` **não** é autoaprovação: ele serve para passar do limite de variação.
  - **Percentual em pontos-base inteiros** (`percentualBp`, 1000 = 10%), de -5000 a 5000 e diferente de 0. Número com fração ou em texto recebe `400`. Vai ao banco como `inteiro::numeric / 100`, sem passar por float.
  - **Limite de variação:** quem confere é o banco, não a API. Ele copia o parâmetro `limite_variacao_reajuste` no pedido (`limiteBpNaCriacao`) e, acima dele, sem `motivoExcecao`, recusa com SC025 (`422 motivo_excecao_exigido`). A aprovação usa o limite copiado.
  - **Escopo:** lista ausente quer dizer sem filtro (todos), como nas funções do banco. Lista presente não pode ser vazia nem repetir itens. UF e região inválidas recebem `422` do banco (`22023`).
  - **Recusas do banco:**
    - lote em aberto sobreposto: `409 pedido_em_aberto` (SC024);
    - regra "a definir" no escopo: `409 valor_a_definir` (SC013);
    - escopo vazio: `422 escopo_vazio` (SC019);
    - resultado inválido ou nada a alterar: `422 nada_a_alterar` (SC022);
    - regra futura: `409 regra_futura` (SC021).
  - **Decisões:** a pré-checagem (`vw_reajuste_taxa.situacao`) responde `404` para lote inexistente e `409 ja_decidido` para lote já decidido. Numa corrida, a segunda decisão espera o lock do banco e recebe o mesmo `409` (SC020). Há uma decisão só por lote; os testes cobrem aprovação e rejeição simultâneas.
  - **Regras afetadas:** a aprovação devolve, lidos na mesma transação, os ids das regras novas, da regra substituída (`regraOrigemId`) e os valores base e novo. É o que o banco gravou em `regra_taxa` (`reajuste_id`, `regra_origem_id`, `valor`), e o chamado vai usar esses ids.
  - **Simulações:** são só leitura (funções STABLE), sem OTP recente, e consomem o limite de **leitura** (120/min), não as 20 escritas. Por isso a rota declara `config: { limiteCentral: 'leitura' }`, lido por `limiteDaRota` em `acesso.ts`. A simulação por corpo usa POST só por levar corpo, e continua exigindo a permissão (`403` sem ela). `limiteVariacaoBp` vem de `vw_parametro_vigente`.
  - **Textos livres:** `motivo` e `motivoExcecao` seguem a regra do motivo, de 10 a 500 code points. `indiceReferencia` vai de 1 a 100, sem quebra de linha. Nenhum deles vai para o log. Vão para o lote e para a auditoria, e por isso **não podem ter dado pessoal**.
  - **Leituras novas:** colunas listadas uma a uma, nunca `SELECT *`. O teste `reajuste-sql.test.ts` confere isso.
  - **Auditoria:** um evento por ação, gravado pela função: `central_reajuste_solicitado`, `central_reajuste_aprovado`, `central_reajuste_rejeitado` e `central_reajuste_cancelado`.
- **Definição da primeira tarifa (etapa 6b)**, pelas funções da 0017 (`src/central/definicao.ts` e `rotas/definicoes.ts`):
  - **Permissões**, conferidas pelo banco (linhas da `db/migrations/0017_regioes_definicao_taxa.sql`):
    - pedir: `solicitar_reajuste_taxa` (linha 450);
    - aprovar e rejeitar: `aprovar_reajuste_taxa` (linhas 483 e 550);
    - cancelar: o próprio solicitante ou `aprovar_reajuste_taxa` (581 a 584). A API exige uma das duas, como na 6a (pendência 29);
    - simular: qualquer das duas (`exige_solicitar_ou_aprovar_taxa`, linhas 402 a 406).
  - **Quem pede nunca decide:** SC017 do banco (linhas 498 e 558), `403 acao_sobre_si_mesmo`, mesmo com as duas permissões. Não há exceção.
  - **A aprovação é irreversível.** Ela encerra as regras "a definir" e cria as definidas no mesmo instante. Uma regra definida só muda depois por **reajuste**; um valor errado não se desfaz pela definição. A tela de aprovação precisa deixar isso claro.
  - **Itens** em camelCase. A API os converte para o jsonb do banco (`tipo_parceiro`, `servico` etc.) num ponto só, `itensParaBanco` em `definicao.ts`, com teste do jsonb exato. Cada item tem **exatamente um** alvo: `uf`, `regiao` ou `nacional: true`. A unidade é opcional, exceto no cancelamento (`centavos` ou `pontos_base`), e precisa servir ao componente.
  - **Valor sem float:** inteiro seguro de 0 a 10^12, na unidade (pontos-base até 10000). Decimal, texto, negativo e `1e400` (que o `JSON.parse` transforma em `Infinity`) recebem `400`. O jsonb é montado só com inteiros, sem ponto nem expoente.
  - **Tetos**, na solicitação e na simulação: até **100 itens** e até **500 regras no pior caso**, contando 1 por item com `uf` ou `nacional` e 9 por item com `regiao`. A API não copia a tabela de UFs: usa o 9, e o teste de integração confere que nenhuma região do banco passa disso. Uma aprovação de 469 regras (55 itens) levou cerca de **0,3 s** na integração, longe do `statement_timeout` de 5 s.
  - **UF e região:** a API confere só o formato. Quem diz se existem é o banco.
  - **Recusas do banco:**
    - regra já definida no escopo: `409 regra_ja_definida` (SC028, use o reajuste);
    - lote de definição em aberto no mesmo escopo: `409 pedido_em_aberto` (SC024);
    - regra futura: `409 regra_futura` (SC021);
    - tipo ou serviço inexistente, combinação fora da carga, região inexistente e escopo repetido depois de expandir a região: `422 dados_invalidos` (`22023`), **sem dizer qual item**. A interface deve simular antes de pedir: a simulação diz o problema de cada item.
  - **Decisões:** a pré-checagem (`vw_definicao_taxa.situacao`) responde `404` e `409 ja_decidido`, como no reajuste.
  - **Itens e regras:** o detalhe lê `ler_definicao_itens` e `ler_definicao_regras`, e a aprovação devolve as regras por `ler_definicao_regras` (0022); antes, eram leituras diretas de tabela.
  - **Textos livres:** o `motivo` segue a regra do motivo e nunca vai para o log. A `abrangencia` da simulação é texto do banco, não do operador.
  - **Auditoria:** um evento por ação, gravado pela função (0017, linhas 464, 536, 565 e 593), com `entidade = 'definicao_taxa'`: `central_definicao_taxa_solicitada`, `central_definicao_taxa_aprovada`, `central_definicao_taxa_rejeitada` e `central_definicao_taxa_cancelada`. As recusas não gravam nada. O teste de integração confere, como migrator, um evento de pedido e um de decisão por lote, com `papel_bd = safetycar_central`, o motivo e nenhum e-mail.
- **Parâmetros (etapa 6c)**, pelas funções da 0018 (`src/central/parametros.ts` e `rotas/parametros.ts`):
  - **Permissões (desde a 0024, pendência 30):**
    - **pede e altera:** `administrar_parametros` (`PUT` do comum e `POST` do pedido do sensível);
    - **decide** (aprovação e rejeição): `aprovar_alteracao_parametro`. A pré-conferência dá o `403` uniforme antes do OTP, do `415` e do `400`; no banco, a permissão vem antes do motivo e da busca;
    - **cancela:** `administrar_parametros`, também para quem pediu (0022, pendência 29). Quem só decide não cancela: rejeita;
    - **lê** o histórico e os pedidos: `administrar_parametros` **ou** `aprovar_alteracao_parametro`. `GET /central/parametros` aceita também `solicitar_reajuste_taxa` ou `aprovar_reajuste_taxa`, porque quem pede reajuste precisa ver o limite de variação.
  - **Aviso para a tela:** um parâmetro sensível só muda com **dois titulares**, um de cada permissão. Com um só, o pedido fica parado até ser cancelado. A 0024 não concede `aprovar_alteracao_parametro` a ninguém: quem hoje só tem `administrar_parametros` recebe `403` (SC016) ao decidir até ganhar a permissão nova. Se alguém deve ficar só decidindo, revogar `administrar_parametros` é manual, pela Central, com motivo e auditoria.
  - **O caminho é do catálogo** (`parametro.sensivel`), não da API. Um parâmetro **comum** (hoje `alerta_documento_dias`) é alterado direto, pelo `PUT`. Um **sensível** (hoje `limite_variacao_reajuste`) só muda por pedido e aprovação de **outro** operador. Pelo caminho errado: `409 caminho_incorreto` (SC027).
  - **Quem pede nunca aprova nem rejeita:** SC017 do banco, `403 acao_sobre_si_mesmo`, **incondicional**, mesmo com as duas permissões. Cobertura: no unitário (`parametros.test.ts`, operador fictício com as duas) e no teste 29 do banco (`29_parametro_aprovacao_central.sql`). Na integração ninguém tem as duas, então o 12, ao tentar decidir o próprio pedido, recebe `403 acesso_negado` da pré-conferência.
  - **Motivo vazio sem a permissão de decidir:** no banco, desde a 0024, dá **SC016** (antes, `22023`), porque a permissão é conferida primeiro. Na API a resposta não muda: a pré-conferência já devolvia `403` a quem não tem a permissão, e o motivo inválido de quem tem continua barrado no esquema (`400`).
  - **Valor em texto, nunca float.** Entra como **texto decimal** (`^-?\d{1,9}(\.\d{1,6})?$`) ou **número JSON inteiro seguro**, e vai ao banco como `$n::numeric`. Número JSON com fração (`20.5`) recebe `400`. O texto `"1e2"` recebe `400`. Já o **número** `1e2` do JSON chega como 100 (é o `JSON.parse` que converte) e é aceito como o inteiro 100. Na saída, `valor`, `minimo` e `maximo` são sempre texto decimal (`numeric::text`).
  - **Os limites são do banco:** a API confere só o formato. Tipo, mínimo, máximo e casas decimais (`dias` inteiro; `percentual` com até 2 casas) ficam no catálogo, e fora deles a resposta é `422 valor_fora_da_faixa` (SC026). O `GET /central/parametros` devolve tipo, mínimo e máximo para a tela validar antes.
  - **O percentual do parâmetro é em %:** `limite_variacao_reajuste = 20` quer dizer 20%. O reajuste usa **pontos-base** (`percentualBp`, 1000 = 10%). A tela não pode misturar as duas escalas.
  - **Pré-checagens na transação:** chave desconhecida dá `404` (depois da permissão); caminho errado, `409 caminho_incorreto`; pedido inexistente, `404`; pedido decidido, `409 ja_decidido`. Valor igual ao vigente dá `422 nada_a_alterar`. A comparação é feita **no SQL**, com `::numeric` (`"60.0"` é igual a `60`), nunca em JS. O banco confere tudo de novo com o parâmetro travado.
  - **Outras recusas do banco:** pedido em aberto para o mesmo parâmetro, `409 pedido_em_aberto` (SC024). O `22023` que sobrar vira `422 dados_invalidos`.
  - **Valor gravado:** o `PUT` e a aprovação devolvem o valor novo e o anterior por `ler_parametro_valor` (0022), pelo id que a função devolve. Dentro da mesma transação, `ler_parametros` ainda mostra o valor **antigo**, porque filtra por `now()` (o início da transação), e o novo começa em `clock_timestamp()`.
  - **Pedidos de reajuste já feitos não mudam:** o reajuste copia o limite **no pedido** (`limiteBpNaCriacao`). Trocar `limite_variacao_reajuste` só vale para pedidos novos.
  - **Rotas dos pedidos** em `/central/parametro-alteracoes`, e não em `/central/parametros/alteracoes`, para que nenhuma chave de parâmetro colida com um segmento fixo.
  - **Textos livres:** `motivo` (10 a 500 code points) e `referenciaAlinhamento` (1 a 200, sem quebra de linha) nunca vão para o log. Vão para o histórico e para a auditoria, e por isso **não podem ter dado pessoal**. O histórico mostra os dois.
  - **Sem simulação:** a 0018 não tem função de simulação, então todas as escritas de parâmetros são ★ e `ESCRITA_SEM_OTP` não muda. O teste de cobertura confere que nenhuma rota de parâmetro declara `limiteCentral`.
  - **Auditoria**, gravada pelas funções (0018, linhas 315, 349, 385, 414 e 442): `central_parametro_alterado` (entidade `parametro_valor`), `central_parametro_solicitado` e `central_parametro_decidido` (entidade `parametro_alteracao`). O **mesmo** `central_parametro_decidido` serve para aprovar, rejeitar e cancelar, com a `situacao` no `depois`; é diferente da definição, que tem um nome por decisão. O teste de integração confere tudo como migrator.
- **Toda rota nova da Central** precisa de permissão, a não ser que entre na lista `SO_SESSAO` de `test/unit/central/cobertura-rotas.test.ts`. Esse teste lê as rotas do próprio Fastify e falha se alguma responder a um operador sem permissões. Toda rota que **não é GET** é tratada como ★ (exige permissão e OTP recente), a não ser que esteja em `ESCRITA_SEM_OTP`. Hoje essa lista tem três rotas: `POST /central/sessao`, `POST /central/reajustes/simulacao` e `POST /central/definicoes/simulacao`. O teste confere que as simulações continuam exigindo a permissão, e que fora do GET só essas rotas podem declarar `config.limiteCentral = 'leitura'`. A lista `CORPO_32_KIB`, no mesmo arquivo, tem as únicas rotas com corpo de até 32 KiB: `POST /central/definicoes` e `POST /central/definicoes/simulacao`. O teste manda 20 KiB a toda rota que aceita corpo e exige `413` fora dessa lista. Acrescentar uma rota a qualquer das três listas é decisão de revisão.

- **Erros do banco:** cada SQLSTATE vira uma resposta fixa, e a mensagem do PostgreSQL, que traz UUIDs e valores, nunca é repassada.
  - `403`: SC016 e SC017.
  - `409`: SC013, SC018, SC020, SC021, SC023, SC024, SC027, SC028, `23505`, `40P01`, `40001` e `55P03` (estes três como `tente_novamente`). Desde a 0022: **SC031 e SC033** dão `409 situacao_ja_aplicada`, e **SC032** dá `409 operador_inativo`, as mesmas respostas das pré-checagens, que continuam.
  - As escritas trocam alguns SQLSTATE por uma resposta específica da rota (ver "Escritas" acima). O log continua só com a função e o SQLSTATE.
  - `422`: SC012, SC019, SC022, SC025, SC026, `22023`, `22P02` e `23514`.
  - `503`: `57014` e falha de conexão.
  - `500`: qualquer outro, inclusive SC029 e SC030.
  - O log registra **só o nome da função e o SQLSTATE**.
- **Limite de requisições, em memória: vale para UMA instância.**
  - Por ator, 120 leituras e 20 escritas por minuto. Sem declaração na rota, GET conta como leitura e os demais métodos como escrita, inclusive as ★. A rota pode declarar o limite (`config.limiteCentral`), como a simulação, que é POST e conta como leitura. Por IP, 30 respostas `401`/`403` por minuto; atingido esse limite, o IP recebe `429` antes de o token ser lido.
  - O `429` vem com `retry-after`.
  - O IP é guardado como pseudônimo (HMAC com chave aleatória do processo) e nunca vai para o log.
  - Com mais de uma instância, ou atrás de proxy (hoje `trustProxy` está desligado, e o IP visto é o do proxy), o limite precisa ir para um armazenamento compartilhado ou para o proxy.
  - O registro de sessões do `POST /central/sessao` também fica em memória.
- `cache-control: no-store` em toda resposta de `/central`, inclusive nos erros e no `404` de caminho inexistente. Sem CORS: em desenvolvimento, o Vite serve tudo na mesma origem.
- **Testes de integração:** `bash db/scripts/testar_api_central.sh`.
  - O script recria o banco descartável `safetycar_api_teste`, aplica as migrações, carrega a semente fictícia como migrator, roda `npm run test:integracao:central` e apaga o banco no fim.
  - Ele recusa o `safetycar`, e o teste em Node recusa qualquer `API_DB_NOME` que não seja `safetycar_api_teste`.
  - Precisa de `API_CENTRAL_DB_SENHA` e, desde a 0022, de **`SAFETYCAR_MIGRATOR_PASSWORD`** no `.env`: o script só confere que existem, sem ler nem imprimir os valores. As conferências diretas dos testes (auditoria, tabelas e visões) leem como `safetycar_migrator`, porque a Central não lê mais direto. Os tokens são assinados com chaves locais, sem Keycloak.
  - A semente fictícia (`apps/api/test/integracao/central/semente.sql`) tem os usuários 01 a 09: administrador; sem permissão; suspenso; sem cadastro de operador; só solicitar reajuste; só aprovar; com as permissões revogadas; 08, operador sem permissão, **alvo das escritas**; e 09, central sem cadastro de operador, **alvo do cadastro**. Desde a 6a, também os usuários 10 (segundo aprovador de reajuste) e 11 (pede **e** aprova reajuste, para provar a recusa de autoaprovação). Os ids e subs usam dois dígitos (`…0a0a01` a `…0a0a11`). Tem também três lotes de reajuste (aprovado, cancelado e em aberto) sobre chaveiro × pneu e, para as escritas da 6a, regras fictícias de chaveiro × bateria (nacional 200,00 e RJ 300,00), fora da carga da 0012 e de qualquer lote em aberto. Os e-mails são `@exemplo.invalid` e os UUIDs, `00000000-…`.
  - **Ordem:** as escritas rodam **depois** das leituras, no mesmo arquivo (o `node:test` roda os testes de um arquivo em ordem), e devolvem o 08 ao estado da semente: ativo e sem permissão vigente. Só o cadastro do 09 como operador não tem volta; por isso ele fica para depois das leituras, que contam **11 operadores**: 01, 02, 03, 05, 06, 07 e 08, mais os 10, 11, 12 e 13 (o 04 e o 09 não são operadores nesse momento). Depois vêm, nesta ordem, as escritas de reajuste (6a), de definição (6b) e de parâmetros (6c). As da 6a mudam os valores de chaveiro × bateria (aprovação de +10%), deixam seus lotes decididos e não tocam o lote 3 em aberto.
  - Desde a 6c, a semente tem os operadores **12** e **13**. Desde a 0024, o **12** tem só `administrar_parametros` (altera, pede e cancela; não decide) e o **13** só `aprovar_alteracao_parametro` (aprova e rejeita; não altera, não pede nem cancela). A integração confere os dois lados (`403 acesso_negado`) e que `GET /central/regioes` dá `200` para quem pede ou aprova reajuste e `403` para o 12 e o 13. Há também um histórico fictício: `alerta_documento_dias` de 30 para 45, direto, e dois pedidos de `limite_variacao_reajuste`, um rejeitado e um cancelado. Nenhum pedido fica em aberto, e o limite **não** muda na semente, porque os testes da 6a contam com 20%. A seção da 6c roda depois das outras escritas (só a de regiões, que só lê, vem depois dela): aprova a troca do limite para 25,5 e, no fim, o devolve a 20 por outro pedido aprovado. As leituras contam **11** operadores.
  - Desde a 6b, a semente tem quatro lotes de definição em `mecanica × combustivel` no Sul, criados pelas funções da 0017: aprovado (PR), rejeitado, cancelado e em aberto (região sul). As escritas de definição usam outras combinações (`mecanica × bateria`, `guincho × guincho_leve`) e, no teste de desempenho, só UFs do Nordeste e do Norte, para não colidir: a aprovação é permanente no banco descartável.
  - A auditoria das escritas é conferida como `safetycar_migrator`. Sem a senha dele, o script recusa rodar (antes, esse teste era pulado).

## Frontend (`apps/web`)

React 19 + TypeScript + Vite + Tailwind 4, com a identidade visual da v8. Plano em [`docs/PLANO_FRONTEND.md`](PLANO_FRONTEND.md). Login pelo Keycloak (seção abaixo); ainda sem formulários reais.

```bash
cd apps/web
npm ci                        # instala as dependências do package-lock.json
npm run dev                   # sobe na porta 5173: abra http://localhost:5173 (não 127.0.0.1; ver Login); /api vai para a API pelo proxy
npm test                      # testes de componente (Vitest + Testing Library + axe)
npm run lint                  # tsc, ESLint (com jsx-a11y), Prettier, regra contra HTML por texto e testes da CSP
npm run build                 # contraste, dist/ (exige VITE_KEYCLOAK_URL e VITE_KEYCLOAK_REALM) e conferência do dist/ e dos cabeçalhos
npm run preview               # serve o dist/ com a CSP de produção, na porta 5173 (pare o npm run dev antes)
```

| Rota | Layout | Acesso | Conteúdo |
|---|---|---|---|
| `/` | escuro (entrada) | pública | tela de entrada: ENTRAR (Keycloak) e "Criar conta"; quem já entrou vai ao próprio início |
| `/entrando` | escuro | pública | retorno do Keycloak ("Entrando…") e erro com "Tentar de novo" |
| `/acesso-restrito` | escuro | com sessão | Acesso restrito: "Ir para o meu início" (só com perfil ativo) e "Sair" |
| `/tomador`, `/parceiro` | móvel (390 px) | perfil correspondente, ativo | só o título e "Sair" |
| `/central/*` | Central (menu lateral, gaveta em tela estreita) | sessão própria da Central (client `safetycar-central`), não o login do app | painel, "Minhas permissões" e itens "em breve" por permissão (ver "Central (`/central`): login próprio") |
| `/cadastro`, `/verificacao` | móvel | pública | só o título |
| `/entrar` | | | redireciona para `/` (o login agora é no Keycloak) |
| `/componentes` | móvel | pública | componentes-base e estado do `GET /saude`, **só em desenvolvimento** |

- **Configuração:** o Vite lê o `.env` da raiz. `VITE_API_BASE` (padrão `/api`) vai para o navegador, portanto **nunca** segredo em variável `VITE_*`. `API_URL_DEV` (padrão `http://127.0.0.1:3000`) é o destino do proxy; o proxy remove o prefixo `/api`, então não há CORS.
- **Cores:** só os tokens do `@theme` em `src/estilos.css` (a paleta padrão do Tailwind foi removida), inclusive `fundo-escuro` (#07162D), `anel` (#12335F) e `texto-claro` (#B9C8E0) das telas de entrada. O fundo com os dois painéis diagonais é a classe `fundo-diagonais` (CSS puro). O `src/estilos.test.ts` confere o contraste de cada par em uso (4,5:1 para texto e 3:1 para componentes) e roda no build. O verde-limão nunca vai sobre fundo claro como texto ou botão; a única exceção é a barra decorativa à esquerda do aviso em Acesso restrito, do desenho aprovado.
- **Acessibilidade:** `lang="pt-BR"`, link "Pular para o conteúdo", foco visível (anel azul-marinho no claro e verde-limão no azul-marinho), alvos de pelo menos 44 px e respeito a `prefers-reduced-motion`. Cada componente tem teste com o `vitest-axe`.
- **Fontes, logo e ícones:** Inter no corpo e Playfair Display 700 (subconjunto latino) só no nome da marca, ambas servidas pelo próprio app (`@fontsource`, sem Google Fonts). O logo das telas de entrada é `public/logo-icone.png`, cópia de `docs/Imagens/logo-icone.png`. Os ícones originais da v8 estão em `docs/marca/`.
- **Botão principal:** pílula verde-limão com texto azul-marinho em caixa-alta (`Botao` e `classesBotao('principal')`), só sobre fundo escuro.
- **Segurança do navegador (CSP e cabeçalhos):** ver a seção abaixo.
- **ESLint 10:** o `eslint-plugin-jsx-a11y` ainda não declara suporte; o `overrides` do `package.json` só relaxa esse peer (as regras foram conferidas funcionando).
- **`npm audit`:** sem vulnerabilidades (conferido em 2026-12-03). Antes, uma crítica no `cross-spawn` 7.0.6 (injeção de comando no Windows ao executar arquivos `.bat`, GHSA-ghv9-86vm-4v8m), dependência só de desenvolvimento, puxada pelo `eslint`; corrigida com `npm audit fix` (sem `--force`), que levou o lock para a 7.1.2, dentro da faixa `^7.0.6` que o `eslint` já declara. O `package.json` não mudou, e o `cross-spawn` nunca entrou no `dist/`. Licenças das dependências do login: `oidc-client-ts` 3.5.0 (Apache-2.0, com `jwt-decode` 4.0.0, MIT) e `@fontsource/playfair-display` 5.3.0 (fonte sob OFL-1.1).

### Segurança do navegador (CSP e cabeçalhos)

A fonte única é o `apps/web/seguranca.ts`: a CSP e os demais cabeçalhos, com as origens tiradas das variáveis `VITE_*` (nenhuma origem de produção fixa). Um plugin do Vite aplica os cabeçalhos **por caminho** no `vite dev` e no `vite preview`; o exemplo de produção é o [`docs/producao/nginx-safetycar-web.conf.exemplo`](producao/nginx-safetycar-web.conf.exemplo), e um teste confere que ele bate com o `seguranca.ts`.

**CSP do build** (produção e `vite preview`):

| Diretiva | Valor | Por quê |
|---|---|---|
| `default-src` | `'self'` | base fechada |
| `script-src` | `'self'` | só os módulos do `dist/assets`; **sem** `'unsafe-inline'` nem `'unsafe-eval'` (o build não tem script inline nem `eval`; conferido no `dist/`) |
| `style-src` | `'self'` | Tailwind e fontes saem como arquivos; React e `oidc-client-ts` mexem em estilo só por CSSOM, que a CSP não bloqueia |
| `img-src`, `font-src` | `'self'` | arquivos próprios; nada como `data:` (`build.assetsInlineLimit: 0`) |
| `connect-src` | `'self'`, a origem do Keycloak e a da API se `VITE_API_BASE` for absoluta | `/api` (mesma origem), `.well-known` e token do Keycloak |
| `frame-src` | `'self'` e a origem do Keycloak | o iframe da renovação vai ao Keycloak e volta para `/renovar-sessao.html` |
| `frame-ancestors` | `'none'` no app; `'self'` só em `/renovar-sessao.html` | só por cabeçalho (não funciona em `<meta>`) |
| `object-src` | `'none'` | |
| `base-uri`, `form-action` | `'self'` | o app não posta formulário; login e saída são navegações GET ao Keycloak |

Em produção (só no exemplo de nginx) entram também `upgrade-insecure-requests` e o HSTS, que não funcionam em `http://localhost`.

**Demais cabeçalhos:** `X-Content-Type-Options: nosniff`; `Referrer-Policy: no-referrer` (o `?code=` e o `state` do retorno do login não vazam); `Permissions-Policy` com tudo fechado, menos `geolocation=(self)` (tomador e parceiro vão usar); `Cross-Origin-Opener-Policy: same-origin-allow-popups` (o popup do step-up, etapa 6, precisa do `opener`); `Cross-Origin-Resource-Policy: same-origin`; `X-Frame-Options` `DENY` (ou `SAMEORIGIN` na renovação). Sem `Cross-Origin-Embedder-Policy` (quebraria o iframe do Keycloak) e sem cabeçalho `Server`.

**Dev (`vite dev`), separado:** a mesma CSP com **só** três acréscimos: `'unsafe-inline'` no `script-src` (preâmbulo do React Refresh) e no `style-src` (CSS injetado como `<style>`), e `ws://localhost:5173` e `ws://127.0.0.1:5173` no `connect-src` (HMR). **Nunca** `'unsafe-eval'`. O teste falha se o build tiver algum desses acréscimos.

**Build e `dist/`:**
- `vite build` (e `vite preview`) exigem `VITE_KEYCLOAK_URL` (só a origem, `http(s)`, sem `/realms`) e `VITE_KEYCLOAK_REALM`, do `.env` **ou** do ambiente do processo (o do processo vence). Faltou ou está fora do formato: o build para, com o **nome** da variável, sem o valor. `VITE_API_BASE` relativa (padrão `/api`) não acrescenta origem.
- **O build carrega a origem do Keycloak do ambiente em que foi feito**: refaça o build em cada ambiente (casa 8180, trabalho 8080).
- `build.sourcemap: false` e `build.assetsInlineLimit: 0`.
- `scripts/verificar-dist.test.js` (no `npm run build`): sem `.map` nem `sourceMappingURL`, sem `.env`, sem `data:`, HTML sem script inline, `<style>`, `style=` ou `on…=`, e só nomes `VITE_*` no bundle (os nomes vêm do `.env.example`; o `.env` não é lido). Também sobe o `vite preview` numa porta livre, confere os cabeçalhos em `/`, `/central`, `/central/entrando`, `/renovar-sessao.html` e num arquivo de `/assets`, e fecha o servidor no fim, sem imprimir as origens.
- `scripts/seguranca.test.js` (no `npm run lint`): as diretivas exatas, as proibições (`unsafe-*`, `data:`, curinga), as origens derivadas das variáveis (valores fictícios), a variante de dev e a coerência do exemplo de nginx.

**`vite preview` na porta 5173** (`strictPort`): as redirect URIs do realm só aceitam `localhost:5173`, então o build servido usa a mesma porta (pare o `npm run dev` antes). Nada muda no Keycloak.

**Roteiro manual** (build servido, console aberto, procurando "Content Security Policy"): `npm run build` e `npm run preview`; em `http://localhost:5173/central`, login com OTP, F5 (iframe), espera da renovação por refresh com "Verificar sessão" e Sair, sem nenhuma violação de CSP. No DevTools → *Network* → documento → *Response Headers*, a CSP e os demais cabeçalhos aparecem (sem token). Repetir o login no `npm run dev` para conferir a variante de dev.

**Depois:** Trusted Types (`require-trusted-types-for 'script'`), coleta de violações (`report-to`) e a hospedagem de produção (servidor real, com o Keycloak no mesmo site do app).

## Login (Keycloak no app e na API)

O Keycloak guarda só a identidade (senha, TOTP, recuperação). O **perfil** (`tomador`, `parceiro`, `central`) e o **status** vêm sempre do banco, em `usuario.perfil` e `usuario.status`, ligados ao token por `usuario.keycloak_sub` = `sub`. Nada além do `sub` é lido do token.

### Como funciona

1. **ENTRAR** (`/`) leva ao Keycloak com Authorization Code + **PKCE S256**, pelo client público `safetycar-web` (sem segredo). Biblioteca: `oidc-client-ts`, escolhida por ser OIDC padrão: se o provedor mudar (a confirmação do Keycloak com o Adailton está pendente), o app só troca as variáveis.
2. O Keycloak volta para **`/entrando`**, que troca o código pelo token e chama o **`GET /me`** da API.
3. Com `status: "ativo"`, o usuário segue para o destino ou para o próprio início (`/tomador`, `/parceiro`, `/central`; a Central tem login próprio, abaixo). Com `pendente`, ou com `403` (sem registro, suspenso, bloqueado, excluído), vai para **Acesso restrito**.
4. As rotas protegidas conferem o perfil. Isso é só experiência de uso: quem protege os dados é a API, rota a rota.
5. **Sair** apaga a sessão da memória e encerra a sessão no Keycloak (`end_session` com `id_token_hint`), voltando para `/`.

**Onde ficam os tokens:** só em memória (`InMemoryWebStorage`), nunca em `localStorage` ou `sessionStorage`. O `sessionStorage` guarda apenas o `state`, o `nonce` e o verificador PKCE durante a ida ao Keycloak (a memória se perde no redirecionamento), e a biblioteca os apaga no retorno.

**F5 (recarregar a página):** a memória é perdida. Na abertura, o app tenta uma **renovação silenciosa**: um iframe oculto com `prompt=none` em `/renovar-sessao.html`, que usa o cookie de sessão do próprio Keycloak. Se funcionar, o usuário vê "Entrando…" por um instante e continua onde estava; se não (sessão expirada, `login_required`, 2FA pendente), volta à tela de entrada. Com o app aberto, a renovação usa o refresh token em memória. Custos:
- uma ida ao Keycloak a cada F5;
- a sessão do app dura o mesmo que a sessão SSO do realm (30 min ociosa, 10 h no máximo);
- em produção, o Keycloak precisa estar no **mesmo site** do app (ex.: `auth.dominio` e `app.dominio`); se não, os navegadores bloqueiam o cookie no iframe e todo F5 vira um novo login. O `monitorSession` (iframe de check-session) fica desligado pelo mesmo motivo.

**API:** valida o token com `jose` contra o JWKS do realm: assinatura RS256, `iss` = `KEYCLOAK_ISSUER`, `aud` contém `KEYCLOAK_AUDIENCE`, `azp` = `KEYCLOAK_CLIENT_ID`, `exp`, `typ` = `Bearer` e `sub` em formato uuid. Consulta o banco como `safetycar_app`. O `GET /me` não devolve e-mail, id nem `sub`, responde com `no-store`, e o log não registra `sub` nem token.

### Central (`/central`): login próprio

A área `/central/*` (código em `apps/web/src/central`, carregado sob demanda) tem **sessão própria**, pelo client `safetycar-central`, e **não depende** do login do app nem do `GET /me` (decidido no plano do frontend da Central).
- **Entrada:** `/central` sem sessão mostra "Entrar na Central". O login vai ao Keycloak com PKCE S256 e `acr_values=otp`; o fluxo `browser-central` pede senha **e** o código do autenticador. O retorno é `/central/entrando`, que só aceita destino sob `/central` (`destinoSeguroCentral`) e troca a entrada do histórico (o `?code=` não fica).
- **Acesso:** decidido pelo **`GET /central/eu`**. `200` abre o painel; `403` mostra "Acesso restrito", sem dizer o motivo; `401 segundo_fator_exigido` mostra "Confirme o código do autenticador"; `401` de token, mesmo depois de uma renovação, volta à entrada (sem redirecionar sozinho); falha de rede, `5xx` ou `429` mostram "Central indisponível", com o texto do catálogo.
- **Último acesso:** depois de cada login (não de um F5), a tela chama `POST /central/sessao` uma vez. Uma falha não impede a entrada.
- **Tokens:** só em memória, como no app. O `stateStore` usa o prefixo `safetycar.central.oidc.`, para os dois clients conviverem na mesma origem.
- **Renovação:** no F5, iframe com `prompt=none` em `/renovar-sessao.html`, a mesma página do app: ela só repassa a URL de retorno à janela que a abriu, sem depender do client (há teste). Com a página aberta, a renovação usa o refresh token, um pouco antes de o token de 5 minutos vencer. Num `401` de token, o cliente da API renova uma vez e repete a chamada.
- **Sair:** encerra a sessão no Keycloak (o SSO inteiro, decidido), inclusive a do app no mesmo navegador, e volta para `/central`.
- **Layout (`src/central/layout/LayoutCentral.tsx`):** cabeçalho (marca, "Central" e **Sair**), menu lateral e conteúdo (`banner`, `navigation "Menu da Central"`, `main`). Em tela estreita o menu vira gaveta: ao abrir, o foco vai ao primeiro item; Esc ou um clique fora fecham e devolvem o foco ao botão; escolher um item fecha.
- **"Este é você" (etapa 7-0):** o guarda do `/central/eu` exige `operadorId` em formato UUID (guardado em minúsculas); uma resposta sem ele, de uma API anterior à 7-0, é `resposta_invalida` ("Central indisponível"). Por isso a API deve ser atualizada junto com o web. Nenhuma tela usa o id ainda: a 7a usa para o aviso forte ao revogar a própria permissão e para esconder o que o banco recusaria sobre si mesmo (SC017).
- **Menu por permissão (`src/central/menu.ts`, a única fonte da ordem e do mapa):** as permissões vêm do `GET /central/eu`, em memória. É só experiência de uso: quem protege é a API e o banco.

  | Item | Caminho | Aparece com |
  |---|---|---|
  | Painel | `/central` | sessão |
  | Minhas permissões | `/central/minhas-permissoes` | sessão |
  | Operadores | `/central/operadores` e `/central/operadores/:id` | `conceder_permissao` |
  | Reajustes (em breve) | `/central/reajustes` | `solicitar_reajuste_taxa` ou `aprovar_reajuste_taxa` |
  | Primeira tarifa (em breve) | `/central/definicoes` | `solicitar_reajuste_taxa` ou `aprovar_reajuste_taxa` |
  | Parâmetros (em breve) | `/central/parametros` | `administrar_parametros` ou `aprovar_alteracao_parametro` |

  Item sem tela aparece como "em breve": sem link e fora da tabulação. Fora do menu, por decisão: `analisar_cadastros` (não há rota na API) e "Parâmetros" para quem só pede ou aprova reajuste (o limite de variação aparecerá na tela de reajuste).
- **Guarda por rota (`ExigePermissao`):** cada rota "em breve" existe e usa a mesma exigência do item. Com a permissão, mostra "Em breve", sem chamar a API; sem ela, "Acesso restrito" dentro do layout, com o texto uniforme do catálogo ("Você não tem acesso a isto."), sem dizer qual permissão falta.
- **Painel:** até quando o código confirmado vale para as ações sensíveis (`otp.validoAte`), quando a sessão foi verificada, quantas permissões o operador tem e atalhos pelo mesmo mapa do menu. Nenhuma chamada nova ao abrir. "Verificar sessão" consulta o `/central/eu` de novo com o token atual, inclusive o renovado.
- **Minhas permissões:** as permissões efetivas do `/eu`, com nome e descrição do `GET /central/permissoes/catalogo` (só texto do React, nunca HTML) e o selo "Sensível". Ao abrir, uma consulta do catálogo e um `recarregar()` do `/eu`, que é silencioso: o acesso não passa por "verificando", a tela não desmonta e não há laço (testado, também no StrictMode). Avisos fixos: parâmetro sensível exige dois portadores, um com `administrar_parametros` e outro com `aprovar_alteracao_parametro`; quem pede nunca decide; nada é concedido ali.
- **Operadores (etapa 4, só leitura):**
  - **Lista** (`/central/operadores?pagina=N`, `GET /central/usuarios`, 20 por página): tabela com `caption` e cabeçalhos de coluna, rolagem horizontal no celular, selos escritos de status do usuário e situação do operador, cadastro e último acesso ("Nunca"). Paginação num `nav` rotulado; "Anterior" na primeira página e "Próxima" na última são texto `aria-disabled`, fora da tabulação. Ao trocar de página, o foco vai ao título da lista e o status diz "Página X de Y". `?pagina` ausente ou inválida (ou com outro parâmetro) vira `?pagina=1` com `replace`, sem chamar a API com valor inválido. Além do fim: aviso e link para a última. Cada carga é cancelada ao trocar de página ou sair (`useCarga`).
  - **Detalhe** (`/central/operadores/:id?pagina=N`, `GET /central/usuarios/:id` e o catálogo): `:id` que não é UUID dá "Não encontrado." sem nenhuma chamada, como o `404`. Dados, permissões vigentes (com "Não efetiva" quando não vale agora) e histórico de revogadas, pelos nomes do catálogo (o código, se faltar), com o selo "Sensível". "Concessão inicial" e "Revogação manual" quando não há operador (garantido por CHECK desde a 0014: `concedida_por` nulo ⇔ origem `inicial`, de `conceder_permissao_inicial`; `revogada_por` nulo ⇔ origem `manual`, de `revogar_permissao_manual`, ambas só do migrator); senão, "Ver quem concedeu" ou "Ver quem revogou", link para o detalhe dessa pessoa, com nome acessível único (a permissão e a data, só para leitor de tela) e sem e-mail nem UUID na tela. "Voltar para operadores" usa a página de origem que vem na URL (`?pagina=N`, validada; sem ela ou inválida, a 1), sem estado de navegação. Aviso fixo "Somente leitura"; nenhum botão de ação (as escritas chegam com o step-up, etapa 6).
  - **Dado de pessoa (o e-mail, o único que a API entrega):** **mascarado na lista** (`mascararEmail`: os 2 primeiros caracteres, ou 1 se a parte local for curta, `•••` e o domínio; nunca a parte local inteira) e **completo só no detalhe**. Nunca em `document.title` ("Operadores", "Operador"), na URL (só o UUID, no `href`), no console nem no storage; os testes conferem o título, o texto da lista e o storage.
  - **Erros:** `403`, `401`, `429` (com o tempo), `5xx` e rede pelo catálogo de mensagens, com "Tentar de novo"; nunca o texto da API. Sem `conceder_permissao`, a guarda mostra "Acesso restrito" antes de qualquer chamada.
  - **Lacunas da API (sem endpoint novo):** "quem concedeu" é só UUID (resolvido com o link); não há busca nem filtro (no futuro, filtro de status por query e busca por e-mail por `POST`, para o e-mail não ir na URL); o `/eu` não traz o id do próprio operador ("este é você" fica para a etapa 6).
- **Conceder permissão (etapa 6, a primeira escrita) e o step-up (OTP recente):**
  - **Onde:** no detalhe do operador, só com `conceder_permissao`. O formulário oferece as permissões **ativas** do catálogo que o operador **não** tem vigentes; motivo de 10 a 500 caracteres (code points, depois do `trim`, sem controle além de `\n`), com o aviso fixo de que não pode ter dado pessoal. Validação no navegador com as mesmas regras da API (**Zod 4.6.7 na forma `zod/mini`**, só no pacote da Central; o `verificar-dist` confere). Confirmação em dois passos na própria página: "Revisar" (resumo, foco no título; aviso reforçado para `conceder_permissao` e para permissão sensível) e "Confirmar e conceder". Um envio por vez (botão desabilitado e trava contra cliques rápidos).
  - **Envio:** `POST /central/usuarios/:id/permissoes {codigo, motivo}` (`concederPermissao` no cliente). O `201` só vale com `concessaoId` UUID e o `codigo` igual ao enviado. Sucesso: "Permissão concedida.", o detalhe é recarregado e o formulário limpo. Erros pelo catálogo de mensagens (`409 permissao_em_conflito` e `operador_inativo`, `403 acao_sobre_si_mesmo` e `acesso_negado`, `422`, `404`, `429` com o tempo; `401` de token como nas leituras).
  - **O motivo** fica só no estado do formulário: nunca no log, no storage, na URL, no título nem em aviso ao leitor de tela; some no sucesso (os testes conferem).
  - **Step-up (código do autenticador recente):** antes de enviar, se o `/central/eu` diz que o código venceu (ou vence em menos de 60 s), o **próprio clique** em "Confirmar e conceder" abre o popup do Keycloak (`signinPopup` com `max_age=600` e `acr_values=otp`, `window.open` síncrono, sem `await` antes). Se a API responde `401 otp_recente_exigido`, a tela mostra "Confirmar código"; o clique abre o popup e, confirmado, a ação é **repetida uma única vez** (um segundo `401` desses não entra em laço: volta a pedir o clique). O código volta à janela que abriu o popup (`postMessage`, ou `BroadcastChannel` se o COOP isolar o popup) e é trocado pelo token ali; o token fica só na memória dessa janela.
  - **Página de retorno do popup:** a mesma `/renovar-sessao.html` da renovação silenciosa, já registrada no realm (**nada muda no Keycloak**). Num iframe ela chama o callback silencioso; numa janela de topo, o do popup.
  - **Outra conta no popup:** o `sub` do usuário novo é comparado com o da sessão **antes** de o token chegar ao provedor: enquanto o popup está pendente, o `userLoaded` que ele dispara não é publicado; o token só sai pelo resultado, depois da comparação. Diferente: a sessão local é descartada, nada é repetido e a tela "Sessão encerrada" (texto do catálogo) só oferece "Sair".
  - **"Sair" depois da conta trocada:** o `signoutRedirect` do `oidc-client-ts` tira o `id_token_hint` do usuário guardado; como a sessão local já foi descartada, iria sem dica, e o Keycloak pediria confirmação de logout (com o risco de a outra conta continuar logada no navegador). Por isso o `id_token` da outra conta fica só em memória, só para esse "Sair", vai como `id_token_hint` e é esquecido em seguida.
  - **Sair da tela no meio:** ao desmontar, o popup é abortado e o tempo-limite limpo; nenhum envio começa depois. Se o popup confirmar mesmo assim, o token novo pode ser guardado, mas a ação não é enviada. Um envio já em andamento não é cancelado no servidor; só o resultado é ignorado.
  - **Exceção no envio:** vira erro com o texto genérico do catálogo (nada da exceção nem do motivo na tela); a trava de envio é sempre liberada.
  - **Popup bloqueado ou com falha:** "Tentar de novo" ou "Continuar nesta janela" (redirect com `max_age=600`). Antes de sair, o aviso: **o motivo digitado será perdido**. Volta ao detalhe com `?retomar=conceder:<codigo>` (desde a 7a; o antigo `?conceder=` deixou de existir), que só vale se o código estiver entre as permissões oferecidas, é lido uma vez e sai da URL com `replace`; a tela abre com a permissão escolhida e "Código confirmado. Digite o motivo de novo". "Cancelar" (e um tempo-limite de 5 minutos) abortam o popup aberto.
  - **`POST /central/sessao` depois do step-up por popup: não roda de novo** (decidido). O contrato é "uma vez por login" (o último acesso): o popup confirma o código dentro da mesma sessão da página, não abre outra. Na alternativa por redirect, a volta passa por `/central/entrando`, como um login, e registra o acesso (a API só ignora o mesmo `sub` + `auth_time`; o `auth_time` é novo): um evento a mais, inofensivo.
  - **Recusa a si mesmo não grava nada:** o SC017 vem do trigger `BEFORE INSERT` de `permissao_concessao` (0022), antes da linha e antes do `INSERT` de auditoria da própria função; tudo roda na transação única da API (`ROLLBACK` no erro), sem transação autônoma. A integração (`testar_api_central.sh`) confere `403 acao_sobre_si_mesmo` e que nenhuma ação recusada deixou evento.
- **Validar a concessão de ponta a ponta sem mexer no operador real:**
  - **No banco real (seguro, nada é gravado):** conceda a **você mesmo** uma permissão que você não tem. Com o código vencido, isso exercita o popup e a repetição; o banco recusa com `403 acao_sobre_si_mesmo` e desfaz a transação. Bloqueando popups no navegador, exercita também o redirect e o aviso de perda do motivo.
  - **Com sucesso, num banco descartável:** `bash db/scripts/preparar_e2e_central.sh` (ver o roteiro abaixo). Ele aceita só `safetycar_e2e*` (nunca o `safetycar`), lê o **seu** `sub` da variável `SAFETYCAR_E2E_SUB` (nunca da linha de comando, nunca impresso nem gravado em arquivo), tem `--simular`, cria e migra o banco (os GRANTs de banco do app e da Central vêm da 0007 e da 0014, com `current_database()`), cria um administrador com e-mail fictício e o seu `sub` e um operador-alvo fictício, e apaga o banco no fim quando você digita o nome (ou depois, com `--apagar`). A API aponta para ele só no processo: `API_DB_NOME=safetycar_e2e npm run dev` em `apps/api` (o `--env-file` do Node não sobrescreve variável já definida; o `.env` não muda).
- **Roteiro manual da etapa 6** (motivos sempre fictícios; console aberto, sem violação de CSP):
  1. **Banco real, popup:** API e web normais. Entre na Central e espere o código vencer (10 minutos depois do login). Operadores → o seu próprio operador → Conceder permissão → "Analisar cadastros", motivo fictício → Revisar → Confirmar e conceder. Esperado: o popup do Keycloak pede senha e código; depois, "Esta ação não pode ser feita sobre você mesmo…" (`POST …/permissoes` 403). Nada é gravado.
  2. **Banco real, redirect:** bloqueie popups para `localhost:5173` no navegador e repita. Esperado: "O navegador bloqueou a janela…" → "Continuar nesta janela" (aviso de que o motivo será perdido) → Keycloak → volta ao mesmo detalhe com a permissão já escolhida, "Código confirmado" e a URL sem `?retomar`.
  3. **Banco descartável, sucesso:** `SAFETYCAR_E2E_SUB=<seu ID no Keycloak> bash db/scripts/preparar_e2e_central.sh --simular`, depois sem `--simular` (digite o nome do banco). Pare a API e suba `cd apps/api && API_DB_NOME=safetycar_e2e npm run dev`. Na Central: Operadores → o operador-alvo (`op•••@exemplo.invalid`) → conceda "Analisar cadastros". Esperado: "Permissão concedida." e a permissão em "vigentes". Conceda "Administrar permissões" e confira o aviso reforçado na revisão.
  4. **Fim:** pare a API, suba-a de novo sem `API_DB_NOME` e digite o nome do banco no script para apagá-lo.
- **Etapa 7a: revogar permissão, desativar e ativar operador** (no detalhe do operador, só com `conceder_permissao`):
  - **Componentes comuns** (`src/central/componentes/acao/`): `PainelAcao` (editar → revisar → confirmar, sobre o `useAcaoComCodigo`), `CampoMotivo` (aviso de dado pessoal e contador), `RevisaoAcao` (resumo, avisos reforçados, caixa "Entendo" opcional, foco no título), `EstadoDoEnvio` (estados do envio e do código) e `useRetomada`. O motivo e as suas regras ficam em `formularios/motivo.ts`. A concessão da etapa 6 passou a usar o `PainelAcao`, sem mudar o comportamento.
  - **Um painel aberto por vez, dentro da página (sem modal):** a concessão é o painel padrão; "Revogar" (um botão por permissão vigente, com nome acessível "Revogar <permissão>"), "Desativar operador" e "Ativar operador" abrem os outros, e "Fechar" volta à concessão. Abrir outro painel com motivo digitado pede confirmação ("Descartar e abrir" ou "Continuar editando"); durante um envio, nada mais abre.
  - **Revogar:** também em operador inativo (a API aceita). Aviso reforçado para permissão sensível e para "Administrar permissões". **A própria permissão** (o operador aberto é o do `operadorId` do `/eu`): selo "Você", aviso forte e a caixa "Entendo que perco esta permissão agora e que não posso devolvê-la a mim mesmo." obrigatória antes de "Confirmar e revogar" (o banco permite revogar a própria; a própria "Administrar permissões" de quem é o único titular dá `409 ultimo_titular`). Depois do sucesso, o detalhe **e o `/eu`** são recarregados em silêncio: se a pessoa perdeu "Administrar permissões", a guarda da rota mostra "Acesso restrito".
  - **Situação do operador** (seção própria, que **não aparece para o próprio operador**, porque o banco recusaria com SC017): desativar lista as permissões que **deixam de valer** (as efetivas agora; elas continuam registradas); ativar lista as vigentes que **voltam a valer** (as de permissão ativa no catálogo), com aviso reforçado se houver sensível, e avisa se a conta do usuário não está ativa (aí elas só valem quando a conta voltar a ativo). Os textos dizem que o corte é na Central, não no Keycloak, e que isso é diferente do status da conta (seção "Status da conta", 7b).
  - **Erros:** textos por ação em `erros.ts` (`mensagemDaAcao`): `ultimo_titular` ao revogar e ao desativar, `situacao_ja_aplicada` ("já estava inativo/ativo"), `acao_sobre_si_mesmo` ao desativar e ativar, `permissao_em_conflito` e `nao_encontrado` ao revogar. `429` e o `403` uniforme nunca mudam por ação. **Tela desatualizada** (`permissao_em_conflito`, `situacao_ja_aplicada`, `operador_inativo`): o texto da ação aparece no detalhe ("Os dados foram atualizados.") e o detalhe é recarregado.
  - **Avisos de sucesso** no detalhe (o painel é remontado na recarga): "Permissão concedida.", "Permissão revogada.", "Operador desativado.", "Operador ativado.".
  - **Volta do redirect do step-up: `?retomar=<acao>[:<valor>]`** (`conceder:<codigo>`, `revogar:<codigo>`, `desativar`, `ativar`). Só vale se a ação estiver disponível na tela e o valor entre os oferecidos (conceder: as permissões oferecidas; revogar: as vigentes; desativar: operador ativo e que não é você; ativar: inativo e que não é você). É lido uma vez e sai da URL com `replace`, valendo ou não; nunca leva o motivo.
  - **Cliente:** `escrever(...)` comum (só UUID e código no caminho, motivo só no corpo); `revogarPermissao` (só `201` com `revogacaoId` UUID e o `codigo` igual ao enviado) e `definirOperadorAtivo` (só `204`).
  - **Selo "Você"** na lista (ao lado do e-mail abreviado) e no detalhe.
  - **Validação manual de revogar, desativar e ativar: SEMPRE no banco descartável, nunca no banco real** (no real só há o seu operador; revogar a sua própria permissão, que não seja a única "Administrar permissões", **grava**). O `preparar_e2e_central.sh` semeia, além do administrador e do `op•••` (conceder): `re•••` (ativo, com "Analisar cadastros", "Administrar parâmetros", sensível, "Administrar permissões" e, desde a 9-0, "Solicitar reajuste de taxas"), `si•••` (ativo, sem permissões) e `in•••` (inativo, com "Analisar cadastros" e "Aprovar reajuste de taxas", sensível, vigentes). Todos com e-mail `@exemplo.invalid` e ids `00000000-0000-4000-8000-0000000e2e0N`, criados pelas funções do banco, como migrator, com o administrador fictício como ator.
- **Roteiro manual da etapa 7a** (no banco descartável; motivos sempre fictícios; console aberto, sem violação de CSP):
  1. Suba o banco descartável e a API nele, como no roteiro da etapa 6 (passo 3). Na lista, o seu operador (`ad•••`) tem o selo "Você".
  2. **`re•••`:** revogue "Analisar cadastros" (sem aviso reforçado), depois "Administrar parâmetros" (aviso de sensível) e "Administrar permissões" (aviso próprio). Esperado: "Permissão revogada." e a permissão no histórico.
  3. **Último titular:** abra o seu próprio operador e revogue a sua "Administrar permissões". Esperado: aviso forte, a caixa "Entendo" obrigatória e, ao confirmar, "Não é possível revogar: este operador é o único…" (nada gravado).
  4. **`si•••`:** "Desativar operador" (lista do que deixa de valer: nenhuma), confirme; depois "Ativar operador". Esperado: "Operador desativado." e "Operador ativado.".
  5. **`in•••`:** "Ativar operador". Esperado: na revisão, "Voltam a valer: Analisar cadastros, Aprovar reajuste de taxas (sensível)" e o aviso de sensível.
  6. **Um painel por vez:** digite um motivo em "Conceder permissão" e clique em "Revogar …" de outra permissão. Esperado: "Há um motivo digitado", com "Descartar e abrir" e "Continuar editando".
  7. **Tela desatualizada:** abra o mesmo operador em duas abas, desative numa e tente desativar na outra. Esperado: "O operador já estava inativo." e "Os dados foram atualizados.", e o detalhe recarregado.
  8. **Redirect:** com popups bloqueados e o código vencido, "Continuar nesta janela" numa revogação volta ao mesmo painel, com "Código confirmado" e a URL sem `?retomar`.
- **Etapa 7b: status da conta e cadastrar operador** (só com `conceder_permissao`; nenhuma rota nova na API: `PUT /central/usuarios/:id/status`, `GET /central/usuarios/sem-operador` e `POST /central/usuarios/:id/operador` já existiam):
  - **Status da conta** (seção "Status da conta" no detalhe, que **não aparece para o próprio operador**: o banco recusaria com SC017). Botão "Alterar status da conta" abre um painel com "Novo status" (só os outros dois entre ativo, suspenso e bloqueado; conta pendente ou excluída: "não muda por aqui", sem botão). Suspenso e bloqueado têm **o mesmo efeito de acesso** (a Central devolve 403, "Acesso restrito"; as permissões deixam de valer sem ser revogadas); os textos dizem que **o Keycloak não muda**. Suspender ou bloquear uma conta ativa lista as que deixam de valer e avisa sobre "Administrar permissões"; **desbloquear ou reativar** (→ ativo) mostra aviso forte com as permissões vigentes que **voltam a valer**, inclusive as sensíveis (e, se o operador está inativo, que elas só valem quando ele for ativado). Sucesso: "Status da conta alterado para <status>." e o detalhe recarregado.
  - **Cadastrar operador** (`/central/operadores/sem-operador?pagina=N`, link "Cadastrar operador" na lista de operadores, mesma guarda): usuários da Central sem operador, 20 por página, com **e-mail abreviado** e o status da conta; um botão "Cadastrar" por linha (nome acessível único, com a linha). O painel mostra o e-mail abreviado; o **completo só na revisão**. O cadastro é **irreversível** (só se desfaz desativando): aviso e a caixa "Entendo que o cadastro não pode ser desfeito…" **obrigatória** antes de "Confirmar e cadastrar". Conta não ativa: a revisão avisa. Sucesso: vai para o detalhe do novo operador (`?pagina=1`) com o aviso "Operador cadastrado…", passado pelo estado da navegação (sem dado de pessoa) e limpo em seguida (F5 não repete).
  - **"Conceder permissão" não aparece no detalhe do próprio operador** (o banco recusava com SC017 depois de todo o formulário); revogar a própria continua. O cartão "Próximas entregas" saiu.
  - **Erros:** `status`: `ultimo_titular` (suspender ou bloquear a única conta com "Administrar permissões" valendo), `situacao_ja_aplicada` (já estava nesse status: tela desatualizada, o detalhe é recarregado), `acao_sobre_si_mesmo`, `nao_encontrado`. `cadastrar`: `ja_e_operador` (outra pessoa cadastrou antes: entrou em `CODIGOS_DESATUALIZADO`, a lista é recarregada e o painel fecha), `nao_encontrado`.
  - **`?retomar=`** aceita também `status:<ativo|suspenso|bloqueado>` (só se a seção estiver disponível e o status entre os oferecidos) e `cadastrar:<uuid em minúsculas>` (só na lista de usuários sem operador e só se o id estiver na página). O formato do valor é conferido por ação; o motivo nunca vai.
  - **Cliente:** `usuariosSemOperador` (paginação comum com a lista de operadores, `lerPagina`), `definirStatusUsuario` (`PUT`, só `204`; status fora dos três nem vai à rede) e `cadastrarOperador` (só `201` com o `id` igual ao enviado). Componentes extraídos: `ConfirmarTroca` (um painel por vez) e `Paginacao`.
  - **Validação manual de status e cadastro: SEMPRE no banco descartável, nunca no banco real.** O `preparar_e2e_central.sh` semeia também `st•••` (`status-e2e@exemplo.invalid`, conta e operador ativos, com "Analisar cadastros" e "Aprovar reajuste de taxas", sensível) e dois usuários da Central **sem operador**: `sem-operador-1-e2e@exemplo.invalid` (ativo) e `sem-operador-2-e2e@exemplo.invalid` (suspenso), ids `…0000000e2e06` a `…0000000e2e08`.
- **Roteiro manual da etapa 7b** (no banco descartável; motivos sempre fictícios; console aberto, sem violação de CSP):
  1. Suba o banco descartável e a API nele, como no roteiro da etapa 6 (passo 3). No seu próprio detalhe (`ad•••`, "Você"): sem "Conceder permissão", sem "Situação do operador" e sem "Status da conta".
  2. **`st•••`:** "Alterar status da conta" → Suspenso. Esperado: na revisão, "Deixam de valer: Analisar cadastros, Aprovar reajuste de taxas (sensível)" e o texto do Keycloak; depois, "Status da conta alterado para Suspenso." e as permissões como "Não efetiva".
  3. Bloqueado: "Deixam de valer: Nenhuma (já sem acesso)." Depois Ativo (desbloquear): aviso "desbloquear devolve o acesso" com as duas permissões.
  4. **Tela desatualizada:** em duas abas, suspenda numa e tente suspender na outra. Esperado: "A conta já estava nesse status…" e "Os dados foram atualizados.".
  5. **Cadastrar:** Operadores → "Cadastrar operador". Esperado: 2 usuários `se•••`, sem e-mail completo na tela. Cadastre o primeiro: o e-mail completo só na revisão, "Confirmar e cadastrar" desabilitado até marcar "Entendo"; ao confirmar, o detalhe do novo operador com "Operador cadastrado…" e nenhuma permissão. F5: o aviso não volta.
  6. O segundo (suspenso): a revisão avisa que a conta não está ativa. **Não é preciso cadastrá-lo** (o cadastro não se desfaz; num banco descartável, tanto faz).
  7. **Redirect:** com popups bloqueados e o código vencido, "Continuar nesta janela" num cadastro volta à lista com o painel do mesmo usuário aberto, "Código confirmado" e a URL sem `?retomar`.
- **Semente para parâmetros (8a a 8d):** o administrador do banco descartável (`ad•••`, o seu `sub`) começa com **5 permissões**: "Administrar permissões" (concessão inicial), "Administrar parâmetros", "Aprovar alteração de parâmetro" e, desde a 9-0, "Solicitar reajuste de taxas" e "Aprovar reajuste de taxas". As quatro últimas são concedidas pelo `re•••`, porque ninguém concede permissão a si mesmo (SC017) e "Conceder permissão" não aparece no próprio cadastro. Sem elas, "Alterar valor", a decisão dos pedidos e os reajustes ficariam inalcançáveis. São 13 concessões vigentes ao todo (10 antes da 9-0). Os valores vêm da carga da 0018: `alerta_documento_dias` = 30 (comum, de 1 a 180) e `limite_variacao_reajuste` = 20 (sensível). Banco criado antes desta mudança: apague com `--apagar` e crie de novo.
- **Pedidos de parâmetro na semente (8d):** quem pede é o `re•••`, fictício e sem login; quem decide é você, com o seu login (opção B do plano da 8d: nenhum segundo usuário no Keycloak). São 3 pedidos em `limite_variacao_reajuste`, nesta ordem: um **rejeitado** e um **cancelado** (decididos pelo administrador como ator) e um **em aberto**, por último. Nenhum é aprovado: o limite continua 20%. Só há um parâmetro sensível e um pedido em aberto por vez (SC024). Por isso, cada banco permite um único cenário ao vivo de decisão sobre o pedido fictício (aprovar **ou** rejeitar); para o outro, recrie o banco (`--apagar` e de novo). Enquanto o pedido em aberto não for decidido, "Pedir alteração" (8c) não aparece no limite.
- **Semente para reajustes (9-0):** valores **fictícios**, sem relação com preço real.
  - **Primeira tarifa** pelas funções da 0017, pedida pelo `re•••` e aprovada pelo administrador: `guincho`/`guincho_leve` e `mecanica`/`bateria` nacionais (base, por km, mínimo e cancelamento em centavos; comissão em pontos-base) e `guincho_leve` em SP e MG (base, por km, mínimo e cancelamento). O `nao_comparecimento` desses dois serviços, o `chaveiro` e as outras combinações continuam "a definir": simular sobre eles mostra o problema `a_definir`, e pedir dá `409 valor_a_definir`.
  - **Lotes de reajuste**, todos pedidos pelo `re•••`, nesta ordem: **+10% aprovado** (pelo administrador) em `guincho_leve` nacional, SP e MG; **+5% rejeitado** (SP); **-3% cancelado** (MG, pelo administrador); e, por último, **+30% em aberto** em `mecanica`/`bateria` nacional, com motivo de exceção (acima do limite de 20%), para você decidir. O em aberto não tem regra em comum com `guincho_leve` (SC024), que fica livre para o pedido do roteiro.
  - **Resumo:** o fim do script mostra as regras vigentes (definidas e "a definir") e os lotes por situação, com as regras reajustadas. O roteiro manual da etapa 9 será escrito na 9-5.
- **Roteiro manual da etapa 8d** (no banco descartável; motivos sempre fictícios; console aberto, sem violação de CSP):
  - **Pré-requisitos:**
    - Banco descartável: `SAFETYCAR_E2E_SUB=<seu ID no Keycloak> bash db/scripts/preparar_e2e_central.sh --simular`, depois sem `--simular` (digite o nome do banco). O resumo final deve mostrar "pedidos de alteração de parâmetro: 3 (em aberto: 1, rejeitados: 1, cancelados: 1, aprovados: 0)" e "limite de variação do reajuste vigente: 20%".
    - API nesse banco: pare a que estiver no ar e suba `cd apps/api && API_DB_NOME=safetycar_e2e npm run dev`. No log de início ("API no ar"), confira que `banco:` termina em `/safetycar_e2e`; se terminar em `/safetycar`, pare: é o banco real.
    - App só em `http://localhost:5173`, numa **janela anônima** (sem extensões). Entre na Central com a sua conta (`ad•••`, 5 permissões desde a 9-0).
    - **Uma decisão ao vivo sobre o pedido da semente por banco:** há um só pedido em aberto (do `re•••`, sem login). Os cenários 1 a 5 usam o mesmo banco, nesta ordem; cada parte do cenário 6 pede o banco recriado (`--apagar` e de novo).
    - Nas anotações do teste, **nunca registre e-mail, ID (nem o da URL do pedido) ou código do autenticador**. Os exemplos abaixo usam só `@exemplo.invalid` e UUIDs de zeros.
  1. **Lista de pedidos** (o banco não muda):
     - Menu "Pedidos de parâmetro". Esperado: "Lista de pedidos", "Página 1 de 1. 3 pedidos." e três linhas "Limite de variação do reajuste", do mais recente para o mais antigo: "20% → 25%" com "Em aberto", "20% → 30%" com "Cancelado" e "20% → 25%" com "Rejeitado". Em "Pedido por", "Ver operador" (você tem "Administrar permissões"); nenhum e-mail nem UUID na tela. "Anterior" e "Próxima" aparecem como texto, sem link.
     - **Filtros:** Situação "Em aberto" → "Filtrar". Esperado: "Pedidos encontrados", "Página 1 de 1. 1 pedido." e a URL `?pagina=1&situacao=solicitado`. Parâmetro "Limite de variação do reajuste" acrescenta `&chave=limite_variacao_reajuste`. "Pedidos a partir de" e "Até (o dia entra no filtro)" com o dia em que o banco foi criado: os 3 pedidos (sem situação); a partir do dia seguinte: "Nenhum pedido encontrado.".
     - **Período invertido:** "Pedidos a partir de" num dia e "Até" no dia anterior → "Filtrar". Esperado: "A data final não pode ser anterior à inicial." e a URL sem mudança. Pela URL (`?pagina=1&de=2026-12-31&ate=2026-12-01`): as duas datas são descartadas e a URL vira `?pagina=1`, sem erro.
     - **"Limpar":** com filtros aplicados, "Limpar". Esperado: os campos zerados ("Todas", "Todos", datas vazias), "Lista de pedidos" e a URL `?pagina=1`.
     - **Paginação:** com 3 pedidos há uma página só (20 por página). `?pagina=2` → "Esta página não existe." e o link "Ir para a última página"; `?pagina=abc` e `?situacao=xyz` são ignorados e a URL vira `?pagina=1`.
  2. **Detalhe** (o banco não muda):
     - **Em aberto:** "Ver pedido" na linha "Em aberto". Esperado: "Pedido de parâmetro", "Voltar para os pedidos", o foco em "Limite de variação do reajuste", Situação "Em aberto", Valor "20% → 25%", "Pedido por" com "Ver operador", "Motivo do pedido" "[TESTE E2E] pedido em aberto, para decidir", Referência "—" e a seção "Decisão" com "Aprovar pedido", "Rejeitar pedido" e "Cancelar pedido". O mesmo detalhe abre por Parâmetros → "Limite de variação do reajuste" → "Ver o pedido em aberto"; "Ver pedidos deste parâmetro" abre a lista com `?pagina=1&chave=limite_variacao_reajuste`.
     - **Cancelado:** Situação "Cancelado", Valor "20% → 30%", "Decidido por" "Você", "Decidido em", "Motivo da decisão" "[TESTE E2E] cancelado pelo administrador" e **sem** a seção "Decisão".
     - **Rejeitado:** Situação "Rejeitado", Valor "20% → 25%", "Decidido por" "Você", "Motivo da decisão" "[TESTE E2E] rejeitado pelo administrador", sem "Decisão".
     - **Id inválido:** `/central/pedidos-parametro/abc` → "Pedido não encontrado." sem nenhuma chamada no *Network*; `/central/pedidos-parametro/00000000-0000-0000-0000-000000000000` → `GET /central/parametro-alteracoes/…` com 404 e o mesmo "Pedido não encontrado.".
  3. **Aprovar** (grava; é a decisão ao vivo deste banco):
     - No pedido em aberto, "Aprovar pedido". Esperado: o painel "Aprovar pedido" (foco no título), o aviso de dado pessoal do motivo, o contador "0 de 500 caracteres (mínimo 10).", "Revisar" e "Fechar".
     - **Recusas do motivo (nada vai à API):** vazio → "Revisar": "O motivo precisa ter pelo menos 10 caracteres."; com 9 caracteres, o mesmo texto; com 501 (o contador mostra "501 de 500…"): "O motivo pode ter no máximo 500 caracteres.". Completar o motivo até 10 caracteres apaga o erro, sem clicar em "Revisar".
     - **Troca de painel:** com um motivo digitado, clique em "Rejeitar pedido". Esperado: "Há um motivo digitado", com "Abrir "Rejeitar pedido" descarta o motivo digitado em "Aprovar pedido"." e os botões "Descartar e abrir" e "Continuar editando". "Continuar editando" mantém o painel e o motivo; "Descartar e abrir" abre "Rejeitar pedido" com o motivo vazio. Volte a "Aprovar pedido" (sem motivo, abre direto).
     - **Revisão:** motivo válido → "Revisar". Esperado: "Revisar a aprovação" com Parâmetro, "Valor vigente agora" 20%, "Valor novo" 25%, "Começa a valer" "Assim que você confirmar." e o motivo; o aviso "Atenção: o valor muda na hora" ("O valor vigente passa de 20% para 25% assim que você confirmar."); **sem** "O valor vigente mudou desde o pedido"; "A decisão e o motivo ficam registrados no pedido e na auditoria."; "Confirmar e aprovar" e "Voltar", sem caixa "Entendo".
     - **Conclusão:** "Confirmar e aprovar" (com o código vencido, o popup pede senha e código antes). Esperado: "Pedido aprovado. O valor passou de 20% para 25%.", o painel fechado, Situação "Aprovado", "Decidido por" "Você", "Começou a valer em" e a seção "Decisão" ausente.
     - **Histórico:** Parâmetros. Esperado: o limite com 25%, sem o selo "Pedido em aberto". No detalhe, a versão de 25% com "Aprovada por pedido" e "Vigente", "Pedido por" com "Ver operador", "Aprovado por" "Você" e o link "Ver pedido", que abre o pedido aprovado; a versão de 20% ("Carga inicial") com início e fim.
  4. **Pedido próprio** (grava um pedido seu):
     - No detalhe do limite (25%), "Pedir alteração" com "Valor pedido" 30 e um motivo → "Confirmar e pedir a alteração". Esperado: "Pedido registrado. O valor só muda quando outra pessoa aprovar." e o selo "Pedido em aberto".
     - "Ver o pedido em aberto". Esperado: Valor "25% → 30%", "Pedido por" "Você" e, em "Decisão", a frase "Você pediu esta alteração; outra pessoa com "Aprovar alteração de parâmetro" precisa decidir." com **só** "Cancelar pedido" (sem "Aprovar pedido" nem "Rejeitar pedido", mesmo com a permissão). Não cancele ainda: o cenário 5 usa este pedido.
  5. **Step-up por redirect** (no pedido próprio do cenário 4):
     - Espere o código vencer: o Painel mostra "…não pedem o código até HH:MM."; depois dessa hora, "Verificar sessão" mostra "A confirmação recente do código venceu…".
     - No *Console* da aba do app, `window.open = () => null` (simula o popup bloqueado; vale só até a página recarregar).
     - No pedido próprio, "Cancelar pedido", um motivo → "Revisar". Esperado: "Revisar o cancelamento", "Pedido por" "Você" e o aviso "O valor vigente não muda" ("O seu pedido é encerrado como cancelado e o valor atual continua valendo.").
     - "Confirmar e cancelar o pedido". Esperado: "O navegador bloqueou a janela de confirmação do código. Tente de novo ou continue nesta janela." e "…**O motivo digitado será perdido** e precisará ser digitado de novo; a ação escolhida é mantida." (se o `/eu` em memória ainda dava o código como válido, antes aparece "Confirmar código"; o clique leva ao mesmo aviso).
     - "Continuar nesta janela" → Keycloak (senha e código). Esperado: volta ao mesmo pedido com o painel "Cancelar pedido" aberto, "Código confirmado" ("Digite o motivo de novo para concluir o cancelamento."), o **motivo vazio** e a URL `…/pedidos-parametro/<id>?pagina=1`, **sem `?retomar`**. O motivo nunca aparece na URL.
     - Motivo de novo → "Revisar" → "Confirmar e cancelar o pedido". Esperado: "Pedido cancelado. O valor vigente não mudou.", Situação "Cancelado" e "Decidido por" "Você".
  6. **Rejeitar e cancelar o pedido de outra pessoa** (cada parte num banco recriado: pare a API, `--apagar`, crie de novo e suba a API):
     - **Rejeitar:** no pedido em aberto, "Rejeitar pedido", um motivo → "Revisar". Esperado: "Revisar a rejeição" com "Valor pedido" 25% e "Pedido por" "Outra pessoa", e o aviso "O valor vigente não muda" ("O pedido é encerrado como rejeitado e o valor atual continua valendo. Um novo pedido pode ser feito depois."). "Confirmar e rejeitar" → "Pedido rejeitado. O valor vigente não mudou."; o limite continua 20% e "Pedir alteração" volta a aparecer.
     - **Cancelar o de outra pessoa** (banco recriado de novo): "Cancelar pedido", um motivo → "Revisar". Esperado: "Pedido por" "Outra pessoa" e o aviso "Atenção: o pedido é de outra pessoa" ("Você estaria cancelando o pedido de outra pessoa…"). "Confirmar e cancelar o pedido" → "Pedido cancelado. O valor vigente não mudou."; o limite continua 20%.
     - **Opcional, tela desatualizada (na mesma decisão):** antes de confirmar, abra o mesmo pedido numa segunda aba e deixe a revisão pronta; confirme na primeira e depois na segunda. Esperado na segunda: "Este pedido já foi decidido ou cancelado." e "Os dados foram atualizados.", com o pedido recarregado.
  7. **Fim:** pare a API, suba-a de novo sem `API_DB_NOME` (confira `banco:` terminando em `/safetycar`) e digite o nome do banco no script para apagá-lo (ou `--apagar`).
  - **Observações conhecidas:**
    - **Ruído no Console fora da janela anônima:** extensões do navegador injetam scripts e geram erros e violações de CSP que não são do app (a origem é `chrome-extension://…` ou similar). Na janela anônima, sem extensões, o Console deve ficar limpo.
    - **Motivo perdido no redirect, por projeto:** "Continuar nesta janela" sai da página e o motivo nunca vai na URL, no storage nem no log; a volta mantém só a ação (`?retomar=…`, lido uma vez e removido) e pede o motivo de novo.
- **Roteiro manual das etapas 8a e 8b** (no banco descartável; motivos sempre fictícios; console aberto, sem violação de CSP):
  1. Suba o banco descartável e a API nele, como no roteiro da etapa 6 (passo 3). No seu detalhe (`ad•••`, "Você"): 5 permissões vigentes (3 antes da 9-0).
  2. **Lista:** menu "Parâmetros". Esperado: "2 parâmetros.", o aviso dos dois titulares, "Alerta de vencimento de documento" com 30 dias e selo "Comum", e "Limite de variação do reajuste" com 20% e os selos "Sensível" e "Pedido em aberto" (o pedido da semente da 8d).
  3. **Detalhe do comum:** "Ver detalhe" no alerta. Esperado: os dados, o histórico com a versão de 30 dias ("Carga inicial", "Vigente") e o botão "Alterar valor".
  4. **Recusas na tela (nada vai à API):** "Alterar valor" com 30 → "O novo valor é igual ao vigente…"; com 181 ou 0 → "O valor está fora da faixa permitida."; com 4,5 → "…dias inteiros…".
  5. **Alterar de 30 para 45 dias:** valor 45 e um motivo. Esperado: na revisão, "30 dias → 45 dias", o aviso "Nada é apagado…" e **nenhuma** caixa "Entendo". Ao confirmar: "Valor alterado de 30 dias para 45 dias.", o valor vigente 45 dias sem "Carregando…" e, no histórico, a versão nova ("Alteração direta", "Vigente", "Alterado por: Você") e a de 30 com início e fim.
  6. **Sensível:** volte à lista e abra o limite. Esperado: "Já existe um pedido em aberto para este parâmetro; ele precisa ser decidido antes de um novo." e nenhum botão (o pedido em aberto é o da semente da 8d).
  7. **Redirect:** com popups bloqueados e o código vencido (mais de 10 min), altere o alerta de 45 para 60 e use "Continuar nesta janela". Esperado: volta ao detalhe com o painel aberto, "Código confirmado", "Novo valor" 60, o motivo vazio e a URL sem `?retomar`. O motivo nunca aparece na URL.
- **Autoaprovação:** o catálogo da API não traz `permite_autoaprovacao`; a tela mostra um aviso geral (decidido). A marca por permissão fica como pendência 32 do `docs/BANCO_DE_DADOS.md` (migração 0025, opcional).
- **Realm:** nenhuma mudança. O client `safetycar-central` já registra `http://localhost:5173/central/entrando` e `http://localhost:5173/renovar-sessao.html`, o post logout `http://localhost:5173/central` e o web origin `http://localhost:5173` (ver [`docs/KEYCLOAK.md`](KEYCLOAK.md#client-safetycar-central)). Num Keycloak já existente, confira esses valores no console de cada ambiente; o `VITE_KEYCLOAK_URL` de cada um aponta para a porta dele (8180 ou 8080).

### Configuração

Variáveis no `.env` da raiz (valores de desenvolvimento no `.env.example`; nenhuma é segredo):

| Variável | Quem usa | Desenvolvimento |
|---|---|---|
| `KEYCLOAK_PORTA` | Docker | `8180` |
| `KEYCLOAK_ISSUER` | API | `http://localhost:8180/realms/safetycar-dev` |
| `KEYCLOAK_AUDIENCE` | API | `safetycar-api` |
| `KEYCLOAK_CLIENT_ID` | API (`azp`) | `safetycar-web` |
| `VITE_KEYCLOAK_URL` | navegador | `http://localhost:8180` |
| `VITE_KEYCLOAK_REALM` | navegador | `safetycar-dev` |
| `VITE_KEYCLOAK_CLIENT_ID` | navegador | `safetycar-web` |
| `VITE_KEYCLOAK_CENTRAL_CLIENT_ID` | navegador (Central) | `safetycar-central` (também é o padrão, sem a variável) |
| `VITE_CADASTRO_HABILITADO` | navegador | `false`: mostra "Criar conta, em breve", sem link. Com `true`, "Criar conta" abre o cadastro do Keycloak (`prompt=create`), o que exige "User registration" ligado no realm |

### Client `safetycar-web` no console

O `keycloak/realms/safetycar-dev.json` já traz esta configuração para volumes novos. Num Keycloak já existente, o realm não é reimportado: confira no console, em http://localhost:8180/admin → realm **safetycar-dev** → *Clients* → **safetycar-web**:

1. **Settings → Capability config:** *Client authentication* **Off** (público). Só *Standard flow* marcado; *Direct access grants*, *Implicit flow*, *Service accounts*, *OAuth 2.0 Device Authorization Grant* e *OIDC CIBA Grant* desmarcados.
2. **Settings → Access settings:**
   - *Root URL* e *Home URL*: `http://localhost:5173`
   - *Valid redirect URIs* (exatamente estas duas, sem `/*`): `http://localhost:5173/entrando` e `http://localhost:5173/renovar-sessao.html`
   - *Valid post logout redirect URIs*: `http://localhost:5173/`
   - *Web origins*: `http://localhost:5173`
3. **Advanced → Advanced settings:** *Proof Key for Code Exchange Code Challenge Method* = **S256**.
4. **Settings → Logout settings:** *Front channel logout* **On**.
5. **Advanced → OpenID Connect Compatibility Modes:** *Use refresh tokens* **On**; *Always use lightweight access token* **Off**.
6. **Client scopes → safetycar-web-dedicated → Mappers:** o mapeador `audiencia-safetycar-api` (*Included Custom Audience* `safetycar-api`, *Add to access token* **On**).

Abra o app sempre em **`http://localhost:5173`**. Para o OIDC, `127.0.0.1:5173` é outra origem, e o Keycloak recusaria o retorno.

### Rodar e testar o login

```bash
docker compose up -d && bash db/scripts/migrar.sh
cd apps/api && npm run dev        # num terminal
cd apps/web && npm run dev        # em outro; abra http://localhost:5173
```

Para entrar, o usuário precisa existir no Keycloak **e** ter uma linha em `usuario` com o mesmo `keycloak_sub` (o `sub` do usuário, visto em *Users* → *Details* → *ID*) e `status = 'ativo'`. Sem a linha, o login termina em Acesso restrito (ainda não há provisionamento de usuários). Use só dados fictícios (`@exemplo.invalid`) e nada disso vai para o Git.

### Pendências desta etapa

- **"Falar com a Central"** não aparece em Acesso restrito até haver um canal definido (telefone, WhatsApp ou e-mail).
- **Cadastro pelo app:** "Criar conta" está pronto, mas desligado (`VITE_CADASTRO_HABILITADO=false` e cadastro desligado no realm). Falta decidir o fluxo e o provisionamento da linha em `usuario`.
- **Tema do Keycloak:** feito (tema de login `safetycar`). Ativação, testes e checklist em [`docs/KEYCLOAK.md`](KEYCLOAK.md#tema-de-login-safetycar).
- **Pendente × restrito:** a API já separa `pendente` (200) de sem registro, suspenso, bloqueado e excluído (o mesmo 403), mas o app ainda trata os dois como Acesso restrito, com o mesmo texto ("Sua conta ainda não foi liberada para esta área.").
