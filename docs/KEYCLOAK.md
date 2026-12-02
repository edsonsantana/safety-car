# Keycloak (desenvolvimento)

O Keycloak guarda a senha, o TOTP e os códigos de recuperação. O banco da aplicação guarda só o vínculo `usuario.keycloak_sub`. A confirmação do Keycloak com o Adailton continua pendente (ver `CLAUDE.md`).

Esta configuração é **só para desenvolvimento local**: `start-dev`, HTTP sem TLS e portas apenas em 127.0.0.1. Produção vai exigir `start` com TLS, um hostname real e outra gestão de segredos.

## Como subir

```bash
cp .env.example .env     # se ainda não existir; troque TODOS os valores
docker compose up -d     # sobe db, keycloak-db e keycloak
docker compose ps        # espere "healthy" no keycloak (a primeira subida leva cerca de 1 min)
```

Os endereços abaixo usam a porta de desenvolvimento 8180, que é a `KEYCLOAK_PORTA` do `.env.example`; troque pela sua se for outra. Sem a variável, o `docker-compose.yml` publica na 8080.

- **Console de administração:** http://localhost:8180/admin. O usuário e a senha são `KEYCLOAK_ADMIN_USUARIO` e `KEYCLOAK_ADMIN_SENHA` do `.env`. Esse administrador do realm `master` só é criado na **primeira** subida: mudar o `.env` depois não muda a senha.
- **Descoberta OIDC do realm:** http://localhost:8180/realms/safetycar-dev/.well-known/openid-configuration
- **Recomeçar o Keycloak do zero** apaga usuários e configurações feitas no console, mas não toca no banco de negócio:
  ```bash
  docker compose rm -sf keycloak keycloak-db
  docker volume rm safetycar_keycloak_pgdata
  docker compose up -d
  ```
- **Trocar a porta:** a porta publicada é `KEYCLOAK_PORTA` (8180 no `.env.example`; 8080 se a variável faltar). No Windows a 8080 costuma estar reservada pelo sistema (erro *"forbidden by its access permissions"*); confira com `netsh interface ipv4 show excludedportrange protocol=tcp`. Ao trocar, ajuste **também** o `KEYCLOAK_ISSUER` da API (ex.: `http://localhost:8180/realms/safetycar-dev`) e o `VITE_KEYCLOAK_URL` do frontend (ex.: `http://localhost:8180`): nem o Node nem o Vite expandem `${KEYCLOAK_PORTA}` no `.env`. Depois, `docker compose up -d` recria o contêiner com o novo `KC_HOSTNAME`; o realm e os usuários não são afetados (o hostname não fica no banco). As redirect URIs do realm não mudam: apontam para o Vite (5173), não para o Keycloak.

## Contêineres

| Serviço | Imagem (tag fixada) | Digest (verificado em 2026-11-18) | Porta |
|---|---|---|---|
| `keycloak` | `quay.io/keycloak/keycloak:26.8.2` | `sha256:c68e286cacd87b942ac1939a0a1481461109d6acd3a57dc496969a319a76bbf0` | `127.0.0.1:${KEYCLOAK_PORTA}` → 8080 |
| `keycloak-db` | `postgres:16-alpine` (16.16) | `sha256:81e77a4833487b8132fe4b00bedd39dc3f74b8641e387f19312a48f7de218c2e` | nenhuma (rede interna do compose) |

- **Banco do Keycloak:** é próprio, separado do banco de negócio (`db`), no volume `safetycar_keycloak_pgdata`. Os dois nunca se misturam, e recriar um não afeta o outro.
- **Credenciais:** só no `.env` (`KEYCLOAK_DB_PASSWORD`, `KEYCLOAK_ADMIN_USUARIO` e `KEYCLOAK_ADMIN_SENHA`). O `.env.example` tem valores fictícios.
- **`KC_HOSTNAME=http://localhost:${KEYCLOAK_PORTA}`:** fixa o `iss` dos tokens em `http://localhost:${KEYCLOAK_PORTA}/realms/safetycar-dev`, que é o valor esperado pela API (`KEYCLOAK_ISSUER`). Acessar por `127.0.0.1` em vez de `localhost` não muda o `iss`.
- **Healthcheck:** consulta `/health/ready` na porta de gerenciamento (9000), que não é publicada.

## Realm `safetycar-dev`

Arquivo versionado em `keycloak/realms/safetycar-dev.json`. A importação acontece na subida (`--import-realm`) **só se o realm ainda não existir**. Por isso, mudar o JSON depois exige recriar o Keycloak (ver acima) ou aplicar a mudança no console.

**O arquivo não contém usuários, senhas nem segredos de cliente.** Os usuários de teste são criados no console do seu Keycloak local e ficam fora do Git.

| Configuração | Valor | Motivo |
|---|---|---|
| Cadastro pelo próprio Keycloak | desligado | o cadastro será feito pelo app (fluxo ainda não definido) |
| Login | por e-mail (e-mail como nome de usuário, sem duplicidade) | igual ao protótipo 1 |
| Política de senha | `length(12) and notUsername and notEmail` | **proposta, a confirmar** |
| Proteção contra força bruta | ligada: 5 falhas, espera crescente de 1 a 15 min | |
| Token de acesso | 5 min | |
| Sessão | 30 min ociosa, 10 h no máximo | |
| Idioma | pt-BR | |
| Tema de login | `safetycar` | identidade do Safety Car (ver [Tema de login](#tema-de-login-safetycar)) |
| **OTP** | TOTP, HmacSHA1, 6 dígitos, 30 s, janela 1, código não reutilizável | compatível com Google Authenticator e Microsoft Authenticator (regra de segurança do projeto) |
| 2FA obrigatório | **só na Central** (client `safetycar-central`, fluxo `browser-central`); tomador e parceiro sem mudança | Central decidida; para parceiro, a regra continua proposta, a confirmar |
| Mapa ACR → nível (`acr.loa.map`) | **nenhum no realm**; só no client `safetycar-central` | o `acr` dos tokens do `safetycar-web` não muda |

### Client `safetycar-web`

É o cliente do frontend (`apps/web`), que usa o `oidc-client-ts` (Authorization Code com PKCE S256, tokens só em memória). Passo a passo no console e funcionamento do login: [`docs/DESENVOLVIMENTO.md`](DESENVOLVIMENTO.md#login-keycloak-no-app-e-na-api).

| Configuração | Valor |
|---|---|
| Tipo | **público** (`publicClient: true`), **sem segredo** |
| Fluxo | Authorization Code com **PKCE obrigatório, método S256** |
| Implicit, Direct Access Grants (senha direta), Service Account, Device, CIBA | desligados |
| Root URL e Home URL | `http://localhost:5173` (servidor de desenvolvimento do Vite) |
| Valid redirect URIs | **exatas**, sem curinga: `http://localhost:5173/entrando` (retorno do login) e `http://localhost:5173/renovar-sessao.html` (renovação silenciosa, iframe oculto) |
| Valid post logout redirect URIs | `http://localhost:5173/` |
| Web origins | `http://localhost:5173` (CORS da troca do código pelo token, feita pelo navegador) |
| Front channel logout | ligado |
| Use refresh tokens | ligado (o refresh token fica só na memória do app) |
| Lightweight access token | desligado |
| `fullScopeAllowed` | `false`: o token não carrega papéis que o client não pediu |
| Mapeador `audiencia-safetycar-api` | acrescenta `aud: "safetycar-api"` ao **token de acesso**. É o valor que a API exige (`KEYCLOAK_AUDIENCE`) |

A API não é um client do Keycloak: ela só **valida** tokens. Confere a assinatura via JWKS, `iss`, `aud`, `exp` e `azp`, que deve ser `safetycar-web` nas rotas do app e `safetycar-central` em `/central`. Por isso não existe segredo de cliente nenhum.

### Client `safetycar-central`

É o client da interface da Central (`/central` no `apps/web`, login próprio; ver `docs/DESENVOLVIMENTO.md`, "Central (`/central`): login próprio"). A API só aceita em `/central` tokens com `azp = safetycar-central` (`KEYCLOAK_CENTRAL_CLIENT_ID`) e com `acr` exatamente igual a `otp` (`KEYCLOAK_CENTRAL_ACR`).

| Configuração | Valor | Por quê |
|---|---|---|
| Tipo e fluxo | público, sem segredo; Authorization Code com PKCE S256; Implicit, Direct Access Grants, Service Account, Device e CIBA desligados | igual ao `safetycar-web` |
| Valid redirect URIs | exatas: `http://localhost:5173/central/entrando` e `http://localhost:5173/renovar-sessao.html` | só localhost, em desenvolvimento |
| Post logout redirect e Web origins | `http://localhost:5173/central` e `http://localhost:5173` | |
| **ACR to LoA Mapping** (`acr.loa.map`, no client) | `senha` = 1, `otp` = 2 | o nível 2 (senha + OTP) aparece no token como `acr: "otp"`. Fica no client, e não no realm, para não mudar o `acr` dos tokens do `safetycar-web` |
| **Minimum ACR value** e **Default ACR values** | `otp` | todo login por este client precisa chegar ao nível 2; não há token da Central só com senha |
| **Authentication flow override (Browser)** | `browser-central` | o fluxo com OTP vale **só** para este client; o realm e o `safetycar-web` continuam no fluxo `browser` padrão |
| Client scopes | só `basic` (`sub`, `auth_time`), `acr` e `web-origins`, todos padrão. **Sem** `email`, `profile`, `roles` e **sem** nenhum opcional | o token da Central não leva e-mail, nome nem papéis |
| `fullScopeAllowed` | `false` | |
| Mapeador `audience-safetycar-api` | `aud: "safetycar-api"` no token de acesso | o que a API exige (`KEYCLOAK_AUDIENCE`) |
| Mapeador `amr` (*Authentication Method Reference*) | `amr` no token de acesso e no ID token, por exemplo `["pwd","otp"]` | informativo: **a API não exige o `amr`**, só o `acr` e o `auth_time`. O mapeador só preenche a lista se **cada passo do fluxo** tiver o valor de referência configurado (*Username Password Form* = `pwd`, *OTP Form* = `otp`); sem isso, o `amr` vem `[]` |

### Fluxo `browser-central`

```
browser-central                         (fluxo principal, só para o safetycar-central)
├─ Cookie                               ALTERNATIVE  sessão já aberta no navegador
└─ browser-central formularios          ALTERNATIVE
   ├─ browser-central nivel 1           CONDITIONAL
   │  ├─ Condition - Level of Authentication   REQUIRED  nível 1, max age 36000 s
   │  └─ Username Password Form                REQUIRED  amr "pwd"
   └─ browser-central nivel 2           CONDITIONAL
      ├─ Condition - Level of Authentication   REQUIRED  nível 2, max age 36000 s
      └─ OTP Form                              REQUIRED  amr "otp"
```

- **Max age 36000 s (10 h, a sessão máxima do realm) nos dois níveis.** Depois do login com OTP, a sessão aberta vale para reabrir a Central (F5, renovação silenciosa) sem pedir o código de novo.
- O "OTP recente de 10 min" das ações sensíveis **não** fica no fluxo: quem decide é a API, pelo `auth_time` do token (até 600 s). Para renovar o `auth_time`, a interface pede nova autenticação com `max_age=600` (ver [Step-up](#step-up-otp-recente-para-ação-sensível)).
- **OTP Form obrigatório:** quem ainda não tem autenticador cadastrado é levado a cadastrá-lo (tela do QR) no primeiro login pela Central.
- As referências de `amr` (`pwd` e `otp`) ficam na configuração de cada passo (chaves `default.reference.value` e `default.reference.maxAge`). O mapeador `amr` só lista um método se o passo tiver essa referência; **sem ela, o `amr` vem `[]`**, como no token conferido em 30/11/2026. É só informativo: a API não depende dele.

### Aplicar num realm que já existe (pelo console)

O JSON só é importado num volume **novo**. Num realm que já existe, por exemplo com um usuário que não pode ser perdido, faça os passos abaixo no console, http://localhost:8180/admin (troque 8180 pela sua `KEYCLOAK_PORTA`), no realm **safetycar-dev**.

**Nenhum passo apaga nada:** só se acrescentam um fluxo e um client. Cuidados:
- **Não** clique em *Bind flow* no fluxo novo. Isso trocaria o login do realm inteiro, inclusive do `safetycar-web`.
- **Não** altere nem apague o fluxo `browser`.
- **Não** reimporte o realm nem recrie o volume.

Os nomes dos menus são os do console da versão 26 em inglês. Se o console estiver em português, os itens ficam nas mesmas posições.

**1. Mapa ACR → nível:** fica no client da Central, no passo 3. **Não** preencha o *ACR to LoA Mapping* de *Realm settings*: ele mudaria o `acr` dos tokens do `safetycar-web`.

**2. Fluxo `browser-central`**
1. *Authentication* → *Create flow*. Name `browser-central`, Flow type *Basic flow* → *Create*.
2. *Add execution* (ou *Add step*) → **Cookie** → requirement **Alternative**.
3. *Add sub-flow*: name `browser-central formularios`, tipo *Generic* → requirement **Alternative**.
4. Dentro de `browser-central formularios`, pelo menu ⋮ ou pelo botão **+** da linha → *Add sub-flow* `browser-central nivel 1` → requirement **Conditional**.
5. Dentro de `browser-central nivel 1`:
   - *Add condition* → **Condition - Level of Authentication** → **Required**. Na engrenagem (⚙): Alias `central-nivel-1`, Level of Authentication `1`, Max Age `36000` → *Save*.
   - *Add step* → **Username Password Form** → **Required**. Na engrenagem: *Authentication Reference* `pwd`. Opcional para a API, mas sem ele o `amr` do token vem vazio.
6. Ainda dentro de `browser-central formularios`: *Add sub-flow* `browser-central nivel 2` → requirement **Conditional**.
7. Dentro de `browser-central nivel 2`:
   - *Add condition* → **Condition - Level of Authentication** → **Required**. Na engrenagem: Alias `central-nivel-2`, Level `2`, Max Age `36000` → *Save*.
   - *Add step* → **OTP Form** → **Required**. Na engrenagem: *Authentication Reference* `otp` (mesma observação: só para o `amr`).
8. Confira o desenho com a árvore em [Fluxo `browser-central`](#fluxo-browser-central). **Não** clique em *Bind flow*.

**3. Client `safetycar-central`**
1. *Clients* → *Create client*.
   - *Client type* **OpenID Connect**, *Client ID* `safetycar-central`, *Name* `Safety Car (Central)` → *Next*.
   - *Client authentication* **Off** (client público). Só **Standard flow** ligado; *Direct access grants* e os demais desligados → *Next*.
   - *Root URL* `http://localhost:5173`; *Home URL* `http://localhost:5173/central`.
   - *Valid redirect URIs*: `http://localhost:5173/central/entrando` e `http://localhost:5173/renovar-sessao.html`.
   - *Valid post logout redirect URIs* `http://localhost:5173/central`; *Web origins* `http://localhost:5173` → *Save*.
2. Aba *Advanced*:
   - *Advanced settings* → *Proof Key for Code Exchange Code Challenge Method* **S256**; *ACR to LoA Mapping*: acrescente `senha` = `1` e `otp` = `2`; *Minimum ACR value* `otp`; *Default ACR Values* `otp` → *Save* da seção. Preencha o mapa **antes** do *Minimum ACR value*: o `otp` só tem sentido com o mapa.
   - *Authentication flow overrides* → *Browser Flow* **browser-central** → *Save* da seção.
3. Aba *Client scopes*:
   - Deixe só `basic`, `acr` e `web-origins`, todos como **Default**. Os demais (`profile`, `email`, `roles` e **todos** os opcionais: `address`, `phone`, `offline_access`, `microprofile-jwt`, `organization`) saem pelo ⋮ → *Remove*. Isso só desliga os escopos **neste client**, sem apagá-los do realm.
   - Abra `safetycar-central-dedicated`:
     - aba *Mappers* → *Configure a new mapper* (ou *Add mapper* → *By configuration*) → **Audience**. Name `audience-safetycar-api`, *Included Custom Audience* `safetycar-api`, *Add to access token* **On**, *Add to ID token* **Off** → *Save*;
     - de novo, *Add mapper* → *By configuration* → **Authentication Method Reference (AMR)**. Name `amr`, *Add to access token* e *Add to ID token* **On** → *Save*;
     - aba *Scope* → *Full scope allowed* **Off**.

**4. Usuário da Central**
- Em *Users*, o seu usuário fica como está.
- Se ele ainda não tem autenticador, o primeiro login pelo `safetycar-central` já pede o cadastro (tela do QR). Para pedir antes, use *Required user actions* = *Configure OTP*.
- O vínculo com a Central, no banco, continua pelo `bash db/scripts/primeiro_administrador.sh --email … --sub …`. O `--sub` é o *ID* do usuário nesta tela.

**5. API**
- No `.env`, `KEYCLOAK_CENTRAL_CLIENT_ID=safetycar-central` e `KEYCLOAK_CENTRAL_ACR=otp`. Os dois já são o padrão da API; o `otp` foi conferido com token real em 30/11/2026.

### Conferir com um token real

A tela da Central (`/central`) já faz esse login; o script continua útil para ver as claims sem abrir o app. O script `keycloak/scripts/verificar_token_central.mjs` (Node 24, sem dependências) faz o login com PKCE, sem senha de administrador, e mostra **só** as claims de autenticação. Na raiz do repositório, com o **Vite parado** (o script usa a porta 5173):

**Modo recomendado (`--abrir`):** o script abre o Chrome numa **janela anônima** já na tela de login, e não é preciso copiar nada.

```bash
set +H   # só se você ainda for colar no Git Bash algum comando com "!"
KC=http://localhost:8180 node keycloak/scripts/verificar_token_central.mjs --abrir   # KC: troque pela sua KEYCLOAK_PORTA
```

`KC` tem padrão `http://localhost:8080` e `REALM`, `safetycar-dev`.

1. O Chrome abre em janela anônima, que não aproveita outra sessão. Entre com e-mail, senha e o código do autenticador.
2. O navegador volta para `http://localhost:5173/central/entrando`, onde o script está escutando. A página diz "Pronto" e a janela pode ser fechada.
3. Leia a saída no terminal.

Detalhes do `--abrir`:
- O script procura o `chrome.exe` em `Program Files`, `Program Files (x86)` e `%LOCALAPPDATA%` (instalação só do usuário) e o chama **direto**, com `--incognito` e a URL como argumento, sem passar pelo `cmd`. A URL só tem parâmetros públicos (`client_id`, `redirect_uri`, `code_challenge` do PKCE, `state`); o *verifier* fica só na memória do script.
- Se não achar o Chrome, ou se ele não abrir, o script imprime a URL, como no modo alternativo abaixo.

**Alternativa (sem `--abrir`):** o script só imprime a URL. Abra-a numa janela anônima de qualquer navegador. Para copiá-la no Git Bash, **só selecione o texto** (ou use Ctrl+Insert): lá, Ctrl+C interrompe o processo. O script ignora o primeiro Ctrl+C e avisa; o segundo, em até 5 s, encerra. Ao sair, ele sempre diz o motivo.

**Por que o receptor existe:** o `code` que o Keycloak devolve vale cerca de **1 minuto** e serve uma única vez. Copiá-lo à mão da barra de endereço e colar no terminal costumava estourar o prazo. O script escuta só em `127.0.0.1:5173`, atende só `/central/entrando`, confere o `state` (um retorno com outro `state` é ignorado), troca o `code` pelo token com o *verifier* do PKCE e encerra depois de uma troca ou de 5 minutos.

Ele **nunca imprime** o token, o `code`, o `sub`, o e-mail nem o nome; das demais claims, só os **nomes**. A saída tem esta forma:

```text
{
  azp: 'safetycar-central',
  aud: 'safetycar-api',
  acr: 'otp',
  amr: [],
  auth_time: '2026-11-30T…Z',
  idade_s: 7,
  claims: [ 'acr', 'amr', 'aud', 'auth_time', 'azp', … ]
}
```

O esperado:

| Claim | Valor | Se vier diferente |
|---|---|---|
| `azp` | `safetycar-central` | o login foi por outro client |
| `aud` | contém `safetycar-api` | falta o mapeador Audience (passo 3) |
| `acr` | `otp` | se vier outro valor, confira o *ACR to LoA Mapping*, o *Minimum ACR value* e o *Default ACR Values* do client (passo 3). O valor que aparecer **num login que pediu o OTP** é o que vai em `KEYCLOAK_CENTRAL_ACR` |
| `auth_time` e `idade_s` | o horário do login, com poucos segundos de idade | falta o escopo `basic` |
| `amr` | `[]` ou `["pwd","otp"]` | informativo; vem `[]` se os passos do fluxo não tiverem o *Authentication Reference* (passo 2). Vazio não impede nada |
| `claims` | sem `email`, `name`, `given_name`, `family_name`, `preferred_username` nem `realm_access` | sobrou um escopo além de `basic`, `acr` e `web-origins` (passo 3) |

- Se o navegador não chegar ao receptor (página "não foi possível conectar"), abra de novo a mesma URL de retorno trocando `localhost` por `127.0.0.1` na barra de endereço, ainda dentro dos 5 minutos e do minuto de validade do `code`.
- Erro `invalid_grant` na troca: o `code` venceu ou já foi usado. Rode o script de novo.
- Para testar a API com um token real, use a tela da Central (`/central`, painel e "Verificar sessão"): o script não entrega o token de propósito. Os testes de integração (`bash db/scripts/testar_api_central.sh`) já cobrem `/central/eu` com tokens assinados localmente.
- Uma alternativa sem login é *Clients* → `safetycar-central` → *Client scopes* → *Evaluate* → escolha o usuário → *Generated access token*. Ela mostra as claims, mas **não** passa pelo fluxo. O `acr` e o `auth_time` dali não provam o OTP. Use só para conferir `aud`, a ausência de e-mail e o `amr` configurado.

### Step-up: OTP recente para ação sensível

A API só libera as ações sensíveis (★) com `auth_time` de até 600 s. Se o login for mais antigo, ela responde `401 otp_recente_exigido` com `WWW-Authenticate: Bearer …, error="insufficient_user_authentication", acr_values="otp", max_age=600`. A interface então pede nova autenticação, com o mesmo endereço do login e mais dois parâmetros:

- `max_age=600`: se o último login tem mais de 10 minutos, o Keycloak pede **e-mail, senha e o código** de novo, e o token novo traz um `auth_time` novo.
- `acr_values=otp`: garante o nível 2. Já é o padrão do client, mas deixa o pedido explícito.

Para conferir sem esperar 10 minutos, rode o script com `--max-age 0`: a URL de login leva `max_age=0&acr_values=otp`.

```bash
KC=http://localhost:8180 node keycloak/scripts/verificar_token_central.mjs --abrir --max-age 0
```

A sessão do primeiro login precisa existir. Com `--abrir`, **deixe aberta a janela anônima do primeiro login**: o Chrome abre a URL nova na mesma sessão anônima, que só some quando todas as janelas anônimas são fechadas. Sem `--abrir`, cole a URL na mesma janela anônima. O Keycloak deve pedir a senha e o código de novo, e o `auth_time` do token novo deve ser posterior ao do primeiro.

Faça também a prova contrária: o script **sem** `--max-age`, ainda com a janela anônima aberta. Ele entra direto, pela sessão, e o `auth_time` não muda. É esse token que, depois de 10 minutos, a API recusa nas ações sensíveis.

### Checklist depois de aplicar

- [ ] Login pelo app (`safetycar-web`, http://localhost:5173 → ENTRAR) continua igual: um usuário sem autenticador entra só com senha, e o `GET /me` responde como antes.
- [ ] Login pelo `safetycar-central` **sempre** pede o código; sem autenticador cadastrado, abre a tela do QR.
- [ ] Token da Central com `azp`, `aud`, `acr` e `auth_time` como na tabela acima; sem e-mail nem nome.
- [ ] Step-up com `--abrir --max-age 0` (`max_age=0` na URL): senha e código pedidos de novo e `auth_time` novo.
- [ ] O `acr` dos tokens do `safetycar-web` continua `"1"` (login com senha) ou `"0"` (sessão reaproveitada): o mapa ACR fica só no client da Central.

## Como conferir

Lendo a configuração do próprio Keycloak, com um token de administrador do realm `master`:

```bash
set -a; . ./.env; set +a
TOKEN=$(curl -s -d grant_type=password -d client_id=admin-cli \
  --data-urlencode "username=$KEYCLOAK_ADMIN_USUARIO" --data-urlencode "password=$KEYCLOAK_ADMIN_SENHA" \
  "http://localhost:${KEYCLOAK_PORTA:-8180}/realms/master/protocol/openid-connect/token" | python -c "import json,sys;print(json.load(sys.stdin)['access_token'])")
curl -s -H "Authorization: Bearer $TOKEN" "http://localhost:${KEYCLOAK_PORTA:-8180}/admin/realms/safetycar-dev/clients?clientId=safetycar-web"
curl -s -H "Authorization: Bearer $TOKEN" "http://localhost:${KEYCLOAK_PORTA:-8180}/admin/realms/safetycar-dev/users/count"   # 0 depois da importação
```

## Usuário de teste local

Pelo console: realm **safetycar-dev** → *Users* → *Create user*. Use um e-mail fictício (por exemplo, `teste@exemplo.invalid`) e defina a senha em *Credentials*. Esse usuário existe só no seu volume local. Nunca o registre no Git nem em ambiente compartilhado.

## Tema de login `safetycar`

As telas que o Keycloak hospeda (e-mail e senha, código do autenticador, cadastro do autenticador com QR, troca de senha, esqueci a senha e erro) usam o tema `keycloak/themes/safetycar/login/`. Ele é montado **somente leitura** em `/opt/keycloak/themes/safetycar`. O app nunca toca em senha.

### Estrutura

| Arquivo | O que faz |
|---|---|
| `theme.properties` | `parent=keycloak.v2`, o tema de login padrão da 26 (PatternFly 5). Acrescenta `css/safetycar.css` depois do CSS do pai. `darkMode=false`, porque a identidade é fixa; isso também tira o script de modo escuro do pai |
| `resources/css/safetycar.css` | todo o visual. As cores são variáveis `--sc-*` no `:root`; os ícones são SVG embutidos (`data:`) |
| `resources/img/logo-icone.png` | cópia do `apps/web/public/logo-icone.png` |
| `resources/fonts/` | Inter (variável, latin) e Playfair Display 700 (latin), copiadas dos pacotes `@fontsource` do `apps/web`, com as licenças OFL |
| `messages/messages_pt_BR.properties` | só os textos que mudam: cabeçalho, mensagem genérica de credencial inválida, OTP, QR, erro e outros |

- **Nenhum template `.ftl` é sobrescrito.** Cada `.ftl` copiado teria de ser reconciliado a cada upgrade do Keycloak. O que dependeria de template sai por outros meios:
  - **Cabeçalho:** a mensagem `loginTitleHtml` traz `<span class="sc-nome">` e `<span class="sc-lema">`, que o `kcSanitize` aceita.
  - **Logo:** pseudo-elemento no CSS.
  - **Variações por tela:** o `<body data-page-id="login-…">`. Por exemplo, o logo de 130 px em `login-login-otp` e `login-error`.
- **OTP:** o tema pai já põe `inputmode="numeric"` e `autocomplete="one-time-code"` no campo. Ele fica único, grande e com espaçamento entre os dígitos, sem caixas separadas e sem JavaScript.
- **Celular** (até 959 px):
  - fundo #07162D com dois painéis diagonais e cartão translúcido;
  - campos em pílula com borda verde-limão;
  - botão verde-limão com texto #0B1F3A;
  - links brancos e "Criar conta" em #D4FF00.
- **Desktop** (a partir de 960 px):
  - painel azul de 560 px com nome, logo de 260 px e uma frase neutra, que serve a tomador, parceiro e Central;
  - formulário sobre #F4F7FB, com campos retangulares;
  - **botão azul-marinho #0B1F3A com texto branco**: o verde-limão fica só nos fundos escuros (regra do projeto);
  - rótulos #14233B e links #0B1F3A sublinhados.
- **Ícones e autofill:** o ícone fica no `::before` e a borda no `::after` do contêiner do campo, acima do input. O autofill do navegador é neutralizado com uma sombra interna da cor do campo e `-webkit-text-fill-color`, sem transições longas nem JavaScript. Assim, ele não cobre nem o ícone nem a borda.
- **Mensagem de erro de login genérica:** "E-mail ou senha inválidos." também no bloqueio temporário. Assim, a tela não revela se o e-mail existe.
- **Segurança:** o tema não acrescenta nenhum script nem recurso externo, e a CSP do Keycloak (`frame-src 'self'; frame-ancestors 'self'; object-src 'none';`) não foi relaxada. Os scripts inline que restam são do template do próprio Keycloak.

### Ativar

- **Volume novo:** o `safetycar-dev.json` já traz `"loginTheme": "safetycar"`.
- **Realm já existente:**
  1. `docker compose up -d keycloak`: recria o contêiner com o volume do tema. Usuários e configuração ficam no `keycloak-db` e não são afetados.
  2. Console → realm **safetycar-dev** → *Realm settings* → *Themes* → *Login theme* = **safetycar** → *Save*.
  3. *Realm settings* → *Localization*: confira *Internationalization* **On**, *Default locale* **pt-BR** e só o pt-BR suportado.

No `start-dev`, o cache de temas fica desligado: mudanças no CSS ou nas mensagens aparecem ao recarregar a página.

### Testar

```bash
node --test keycloak/tests/tema.test.mjs   # estrutura, sem Keycloak rodando
bash keycloak/scripts/conferir_tema.sh     # no Keycloak local: só leitura
```

- **`tema.test.mjs`** confere:
  - o tema pai e as propriedades;
  - que os arquivos referenciados existem e que não há URL externa nem `@import`;
  - que não há nenhum `.ftl`;
  - que as mensagens estão em UTF-8 e sem script;
  - que as fontes têm licença;
  - o **contraste de 4,5:1** de cada par de texto, calculado das variáveis do `:root`, com o cartão translúcido composto sobre o fundo e sobre cada painel diagonal;
  - que o desktop não usa verde-limão e tem o botão #0B1F3A com texto branco;
  - o `loginTheme` no realm.
- **`conferir_tema.sh`** confere:
  - que o tema está montado e o volume é somente leitura;
  - que a página de login está em pt-BR e usa o tema;
  - que não há o script de modo escuro;
  - que a CSP está idêntica;
  - que não há nenhum host externo;
  - que cada CSS, script, fonte e imagem responde 200 com o tipo certo.

**Checklist manual.** Use um usuário fictício `@exemplo.invalid`. Confira cada tela em 390 px e em 1280 px: no teclado (foco visível em campos, botões e links), com zoom de 200 %, e confira que nenhum texto fica em inglês.
- [ ] **E-mail e senha:** a tela de entrada do app (`http://localhost:5173`) → ENTRAR.
- [ ] **Erro de login:** senha errada. Esperado: caixa vermelho-clara com ícone, "E-mail ou senha inválidos.", os dois campos com borda vermelha.
- [ ] **Cadastro do autenticador (QR):** *Users* → usuário → *Required user actions* = *Configure OTP*. No próximo login, confira os passos numerados, o QR sobre fundo branco e o link "Não consegue ler o código QR?", que mostra a chave.
- [ ] **Código do autenticador:** depois de cadastrado, no login seguinte. Esperado: campo único, numérico, centralizado, e o logo de 130 px.
- [ ] **Troca de senha:** *Required user actions* = *Update Password*.
- [ ] **Esqueci a senha:** fica desligada no realm. Para ver a tela, ligue temporariamente *Realm settings* → *Login* → *Forgot password* e desligue depois. Sem SMTP, o envio falha.
- [ ] **Página de erro:** abra a URL de login com `redirect_uri=http://localhost:5173/nao-existe`.

### Upgrade do Keycloak

O tema depende das classes do PatternFly 5 (`pf-v5-c-*`) e da estrutura do `template.ftl` do `keycloak.v2`: `#kc-header-wrapper`, `data-page-id`, `#kc-totp-settings` e `.kc-qr-code`. Ao trocar a versão da imagem:
1. Rode os dois testes.
2. Repasse o checklist.
3. Se o pai mudou de PatternFly (por exemplo, para o v6), revise o `safetycar.css`.

### Pendências do tema

- O favicon ainda é o do Keycloak. Falta um `.ico` do Safety Car.
- A borda dos campos no desktop (#C9D3E2 sobre #F4F7FB) foi a aprovada no protótipo, mas tem contraste baixo para limite de componente (WCAG 1.4.11 pede 3:1). O rótulo acima e o foco forte compensam. Reavaliar na revisão de acessibilidade.
