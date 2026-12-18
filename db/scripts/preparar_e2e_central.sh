#!/usr/bin/env bash
# Banco DESCARTÁVEL para validar à mão, de ponta a ponta, as escritas da Central (etapa 6:
# "Conceder permissão"; etapa 7a: revogar, desativar e ativar; etapa 7b: status da conta e
# cadastrar operador; etapas 8a e 8b: parâmetros, detalhe e alteração direta; etapa 8d: pedidos
# de alteração de parâmetro) SEM mexer no
# banco real nem no seu operador real. A validação manual dessas escritas é SEMPRE aqui, nunca
# no banco real.
#
#   SAFETYCAR_E2E_SUB=<ID do SEU usuário no Keycloak deste ambiente> \
#     bash db/scripts/preparar_e2e_central.sh [--banco safetycar_e2e] [--simular]
#   bash db/scripts/preparar_e2e_central.sh --apagar [--banco safetycar_e2e]
#
# O que faz (sem --simular):
#   1. confere o contêiner, o papel safetycar_central e a variável SAFETYCAR_E2E_SUB (formato
#      UUID; o valor NUNCA é impresso nem passa pela linha de comando: vai ao psql do contêiner
#      por "docker exec -e" e \getenv);
#   2. recusa banco fora de safetycar_e2e* (o real, safetycar, nunca) e banco que já existe;
#   3. pede para DIGITAR o nome do banco antes de criar;
#   4. cria o banco (dono safetycar_migrator), aplica todas as migrações (os GRANTs de banco do
#      app e da Central vêm da 0007 e da 0014, com current_database());
#   5. semente: o administrador (perfil central, e-mail fictício, o SEU sub) com 3 permissões, a
#      concessão inicial de conceder_permissao, administrar_parametros e
#      aprovar_alteracao_parametro (as duas concedidas pelo alvo-revogar, porque ninguém concede
#      a si mesmo: SC017; sem elas, "Alterar valor" e a decisão dos pedidos ficariam
#      inalcançáveis, já que "Conceder permissão" não aparece no próprio cadastro), e operadores
#      fictícios (@exemplo.invalid, 00000000-…), sem login, chamando as funções do banco como
#      migrator (o ator é o administrador, salvo nessa concessão):
#        - operador-alvo: ativo, sem permissões (conceder);
#        - alvo-revogar: ativo, com analisar_cadastros, administrar_parametros (sensível) e
#          conceder_permissao (revogar; depois de revogar a dele, revogar a SUA dá
#          "último titular");
#        - alvo-situacao: ativo, sem permissões (desativar e ativar);
#        - alvo-inativo: desativado, com analisar_cadastros e aprovar_reajuste_taxa (sensível)
#          vigentes (ativar: as que voltam a valer; conceder: "operador inativo");
#        - alvo-status: conta ativa, operador ativo, com analisar_cadastros e
#          aprovar_reajuste_taxa (sensível) (status: suspender, bloquear e desbloquear, com as
#          permissões que deixam de valer e as que voltam);
#        - dois usuários da Central SEM operador (cadastrar operador): sem-operador-1 (conta
#          ativa) e sem-operador-2 (conta suspensa: a revisão avisa que ele só acessa quando ela
#          estiver ativa);
#      e 3 pedidos de alteração de limite_variacao_reajuste, todos pedidos pelo alvo-revogar
#      (quem decide é o administrador, com o SEU login; nenhum segundo login é preciso): um
#      REJEITADO e um CANCELADO (pelo administrador como ator) e, por último, um EM ABERTO. Nenhum
#      é aprovado: o limite continua 20%. Só há um parâmetro sensível e um pedido em aberto por
#      vez: para outro cenário ao vivo de decisão, recrie o banco (--apagar e de novo);
#   6. mostra como subir a API neste banco (API_DB_NOME, só no processo; o .env não muda);
#   7. espera o fim do teste e apaga o banco quando você DIGITAR o nome de novo (Enter vazio
#      mantém; apague depois com --apagar). Se algo falhar no meio, o banco criado é apagado.
#
# --simular: só confere (1 e 2) e mostra o que faria; não cria nada.
# Saída: 0 = feito; 1 = erro ou recusa; 2 = confirmação não conferiu.
set -euo pipefail
source "$(dirname "$0")/_comum.sh"
# O "docker compose exec -T" repassa a entrada padrão ao contêiner: todo comando que não precisa
# dela recebe </dev/null, para não consumir as confirmações digitadas.

BANCO=safetycar_e2e
SIMULAR=0
APAGAR=0

uso() {
  cat >&2 <<'TXT'
Uso:
  SAFETYCAR_E2E_SUB=<id do seu usuário no Keycloak> bash db/scripts/preparar_e2e_central.sh [--banco safetycar_e2e] [--simular]
  bash db/scripts/preparar_e2e_central.sh --apagar [--banco safetycar_e2e]
  --banco    safetycar_e2e ou safetycar_e2e_<sufixo> (minúsculas, dígitos e _)
  --simular  só confere e mostra o que faria (nada é criado)
  --apagar   apaga o banco descartável (pede o nome)
TXT
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --banco) BANCO="${2:-}"; shift 2 ;;
    --simular) SIMULAR=1; shift ;;
    --apagar) APAGAR=1; shift ;;
    -h|--help) uso; exit 0 ;;
    *) echo "ERRO: argumento desconhecido: $1" >&2; uso; exit 1 ;;
  esac
done

# Só bancos descartáveis desta finalidade; nunca o real nem os de outros testes.
if [[ ! "$BANCO" =~ ^safetycar_e2e(_[a-z0-9_]{1,40})?$ ]]; then
  echo "ERRO: banco inválido: '$BANCO'. Use safetycar_e2e ou safetycar_e2e_<sufixo>." >&2
  exit 1
fi

exige_banco_saudavel

existe() {
  [[ "$(psql_como postgres postgres -tA -v banco="$BANCO" <<'SQL'
SELECT count(*) FROM pg_database WHERE datname = :'banco';
SQL
)" == "1" ]]
}

confirmar_nome() {
  local pergunta="$1" resposta
  printf '%s' "$pergunta" >&2
  IFS= read -r resposta || true
  [[ "$resposta" == "$BANCO" ]]
}

apagar_banco() {
  psql_como postgres postgres -c "DROP DATABASE IF EXISTS $BANCO WITH (FORCE);" </dev/null >/dev/null
  echo "== $BANCO apagado"
}

if [[ "$APAGAR" == "1" ]]; then
  if ! existe; then echo "Nada a apagar: $BANCO não existe."; exit 0; fi
  if ! confirmar_nome "Digite o nome do banco para APAGAR ($BANCO): "; then
    echo "Não conferiu. Nada foi apagado." >&2
    exit 2
  fi
  apagar_banco
  exit 0
fi

# A variável do sub: obrigatória e no formato UUID. O valor nunca é impresso.
if [[ -z "${SAFETYCAR_E2E_SUB:-}" ]]; then
  echo "ERRO: defina SAFETYCAR_E2E_SUB com o ID do SEU usuário no Keycloak deste ambiente" >&2
  echo "      (console → Users → seu usuário → Details → ID). Ele não é gravado em arquivo." >&2
  exit 1
fi
if [[ ! "${SAFETYCAR_E2E_SUB,,}" =~ ^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$ ]]; then
  echo "ERRO: SAFETYCAR_E2E_SUB não está no formato UUID (o valor não é mostrado)." >&2
  exit 1
fi
export SAFETYCAR_E2E_SUB="${SAFETYCAR_E2E_SUB,,}"

if [[ "$(psql_como postgres postgres -tA -c "SELECT count(*) FROM pg_roles WHERE rolname = 'safetycar_central'" </dev/null)" != "1" ]]; then
  echo "ERRO: o papel safetycar_central não existe. Rode: bash db/scripts/criar_papeis.sh" >&2
  exit 1
fi
if existe; then
  echo "ERRO: $BANCO já existe. Apague antes: bash db/scripts/preparar_e2e_central.sh --apagar --banco $BANCO" >&2
  exit 1
fi

echo "== Banco descartável: $BANCO"
echo "   - cria o banco e aplica as migrações (o safetycar não é tocado);"
echo "   - administrador: usuário central fictício (admin-e2e@exemplo.invalid) com o SEU sub"
echo "     (da variável SAFETYCAR_E2E_SUB, não mostrado) com 3 permissões: a concessão inicial de"
echo "     conceder_permissao, administrar_parametros e aprovar_alteracao_parametro (as duas"
echo "     concedidas pelo alvo-revogar: ninguém concede a si mesmo); 10 concessões vigentes ao todo;"
echo "   - operadores fictícios, sem login (@exemplo.invalid): operador-alvo (conceder),"
echo "     alvo-revogar (3 permissões), alvo-situacao (desativar/ativar), alvo-inativo e"
echo "     alvo-status (status da conta);"
echo "   - usuários da Central fictícios SEM operador: sem-operador-1 (ativo) e sem-operador-2"
echo "     (suspenso), para cadastrar operador;"
echo "   - pedidos de alteração do limite de variação do reajuste (sensível), pedidos pelo"
echo "     alvo-revogar: 1 rejeitado e 1 cancelado (pelo administrador) e 1 em aberto, por último;"
echo "     nenhum aprovado: o limite continua 20%."
if [[ "$SIMULAR" == "1" ]]; then
  echo "== Simulação: nada foi criado."
  exit 0
fi

if ! confirmar_nome "Digite o nome do banco para CRIAR ($BANCO): "; then
  echo "Não conferiu. Nada foi criado." >&2
  exit 2
fi

CRIADO=0
falhou() {
  local status=$?
  if [[ "$CRIADO" == "1" && "$status" != "0" ]]; then
    echo "== Falhou no meio: apagando $BANCO" >&2
    psql_como postgres postgres -c "DROP DATABASE IF EXISTS $BANCO WITH (FORCE);" </dev/null >/dev/null 2>&1 || true
  fi
}
trap falhou EXIT

psql_como postgres postgres <<SQL
CREATE DATABASE $BANCO OWNER safetycar_migrator TEMPLATE template0 ENCODING 'UTF8';
SQL
CRIADO=1
bash db/scripts/migrar.sh "$BANCO" </dev/null | tail -n 1

# Semente. O sub entra por variável de ambiente do contêiner (-e, sem valor na linha de
# comando) e \getenv; o psql não ecoa comandos (-q) e só o resumo final é impresso.
exec_db -e SAFETYCAR_E2E_SUB -- psql -X -q -v ON_ERROR_STOP=1 -v VERBOSITY=terse \
  -U safetycar_migrator -d "$BANCO" -tA <<'SQL'
\getenv sub SAFETYCAR_E2E_SUB
\set admin '00000000-0000-4000-8000-0000000e2e01'
\set alvo '00000000-0000-4000-8000-0000000e2e02'
\set sub_alvo '00000000-0000-4000-8000-0000000e2f02'
\set revogar '00000000-0000-4000-8000-0000000e2e03'
\set situacao '00000000-0000-4000-8000-0000000e2e04'
\set inativo '00000000-0000-4000-8000-0000000e2e05'
\set status_alvo '00000000-0000-4000-8000-0000000e2e06'
\set sem_op_1 '00000000-0000-4000-8000-0000000e2e07'
\set sem_op_2 '00000000-0000-4000-8000-0000000e2e08'
BEGIN;
INSERT INTO usuario (id, keycloak_sub, email, perfil, status)
VALUES (:'admin', :'sub', 'admin-e2e@exemplo.invalid', 'central', 'ativo');
SELECT 1 FROM conceder_permissao_inicial(:'admin', '[TESTE E2E] administrador do banco descartável') \g /dev/null
INSERT INTO usuario (id, keycloak_sub, email, perfil, status) VALUES
  (:'alvo', :'sub_alvo', 'operador-alvo-e2e@exemplo.invalid', 'central', 'ativo'),
  (:'revogar', '00000000-0000-4000-8000-0000000e2f03', 'revogar-e2e@exemplo.invalid', 'central', 'ativo'),
  (:'situacao', '00000000-0000-4000-8000-0000000e2f04', 'situacao-e2e@exemplo.invalid', 'central', 'ativo'),
  (:'inativo', '00000000-0000-4000-8000-0000000e2f05', 'inativo-e2e@exemplo.invalid', 'central', 'ativo'),
  (:'status_alvo', '00000000-0000-4000-8000-0000000e2f06', 'status-e2e@exemplo.invalid', 'central', 'ativo'),
  (:'sem_op_1', '00000000-0000-4000-8000-0000000e2f07', 'sem-operador-1-e2e@exemplo.invalid', 'central', 'ativo'),
  (:'sem_op_2', '00000000-0000-4000-8000-0000000e2f08', 'sem-operador-2-e2e@exemplo.invalid', 'central', 'suspenso');
SELECT 1 FROM cadastrar_operador(:'admin', :'alvo', '[TESTE E2E] operador-alvo fictício') \g /dev/null
SELECT 1 FROM cadastrar_operador(:'admin', :'revogar', '[TESTE E2E] alvo de revogação') \g /dev/null
SELECT 1 FROM cadastrar_operador(:'admin', :'situacao', '[TESTE E2E] alvo de desativar e ativar') \g /dev/null
SELECT 1 FROM cadastrar_operador(:'admin', :'inativo', '[TESTE E2E] alvo já inativo') \g /dev/null
SELECT 1 FROM cadastrar_operador(:'admin', :'status_alvo', '[TESTE E2E] alvo do status da conta') \g /dev/null
SELECT 1 FROM conceder_permissao(:'admin', :'revogar', 'analisar_cadastros', '[TESTE E2E] para revogar') \g /dev/null
SELECT 1 FROM conceder_permissao(:'admin', :'revogar', 'administrar_parametros', '[TESTE E2E] sensível, para revogar') \g /dev/null
SELECT 1 FROM conceder_permissao(:'admin', :'revogar', 'conceder_permissao', '[TESTE E2E] segundo titular, para revogar') \g /dev/null
-- O administrador não concede a si mesmo (SC017): quem concede é o alvo-revogar, já titular.
SELECT 1 FROM conceder_permissao(:'revogar', :'admin', 'administrar_parametros', '[TESTE E2E] alterar parâmetro comum (8b)') \g /dev/null
SELECT 1 FROM conceder_permissao(:'revogar', :'admin', 'aprovar_alteracao_parametro', '[TESTE E2E] decidir pedidos de parâmetro (8d)') \g /dev/null
SELECT 1 FROM conceder_permissao(:'admin', :'inativo', 'analisar_cadastros', '[TESTE E2E] volta ao ativar') \g /dev/null
SELECT 1 FROM conceder_permissao(:'admin', :'inativo', 'aprovar_reajuste_taxa', '[TESTE E2E] sensível, volta ao ativar') \g /dev/null
SELECT 1 FROM definir_operador_ativo(:'admin', :'inativo', false, '[TESTE E2E] já começa inativo') \g /dev/null
SELECT 1 FROM conceder_permissao(:'admin', :'status_alvo', 'analisar_cadastros', '[TESTE E2E] deixa de valer e volta') \g /dev/null
SELECT 1 FROM conceder_permissao(:'admin', :'status_alvo', 'aprovar_reajuste_taxa', '[TESTE E2E] sensível, deixa de valer e volta') \g /dev/null
-- Pedidos de parâmetro (8d), todos do alvo-revogar (administrar_parametros). Um em aberto por
-- parâmetro (SC024): cada um é decidido antes do próximo, e o em aberto fica por último.
-- Nenhum é aprovado: o limite continua 20%.
SELECT solicitar_alteracao_parametro(:'revogar', 'limite_variacao_reajuste', 25, '[TESTE E2E] pedido que será rejeitado') AS pedido_rejeitado \gset
SELECT 1 FROM rejeitar_alteracao_parametro(:'admin', :'pedido_rejeitado', '[TESTE E2E] rejeitado pelo administrador') \g /dev/null
SELECT solicitar_alteracao_parametro(:'revogar', 'limite_variacao_reajuste', 30, '[TESTE E2E] pedido que será cancelado') AS pedido_cancelado \gset
SELECT 1 FROM cancelar_alteracao_parametro(:'admin', :'pedido_cancelado', '[TESTE E2E] cancelado pelo administrador') \g /dev/null
SELECT 1 FROM solicitar_alteracao_parametro(:'revogar', 'limite_variacao_reajuste', 25, '[TESTE E2E] pedido em aberto, para decidir') \g /dev/null
COMMIT;
SELECT 'operadores: ' || count(*) || ' (inativos: ' || count(*) FILTER (WHERE NOT ativo) || ')' FROM operador_central;
SELECT 'concessões vigentes: ' || count(*) FROM vw_permissao_vigente;
SELECT 'suas permissões (administrador): ' || count(*) || ' (' || string_agg(permissao_codigo, ', ' ORDER BY permissao_codigo) || ')'
  FROM vw_permissao_vigente WHERE operador_id = '00000000-0000-4000-8000-0000000e2e01';
SELECT 'usuários da Central sem operador: ' || count(*) || ' (suspensos: '
       || count(*) FILTER (WHERE u.status = 'suspenso') || ')'
  FROM usuario u
 WHERE u.perfil = 'central' AND u.excluido_em IS NULL
   AND NOT EXISTS (SELECT 1 FROM operador_central o WHERE o.usuario_id = u.id);
SELECT 'pedidos de alteração de parâmetro: ' || count(*)
       || ' (em aberto: ' || count(*) FILTER (WHERE situacao = 'solicitado')
       || ', rejeitados: ' || count(*) FILTER (WHERE situacao = 'rejeitado')
       || ', cancelados: ' || count(*) FILTER (WHERE situacao = 'cancelado')
       || ', aprovados: ' || count(*) FILTER (WHERE situacao = 'aprovado') || ')'
  FROM vw_parametro_alteracao;
SELECT 'limite de variação do reajuste vigente: ' || valor || '%'
  FROM vw_parametro_vigente WHERE chave = 'limite_variacao_reajuste';
SQL

trap - EXIT
cat <<TXT

== Pronto. Para testar (em outro terminal):
   1. pare a API que estiver no ar e suba-a apontando para este banco (só no processo; o .env não muda):
        cd apps/api && API_DB_NOME=$BANCO npm run dev
   2. abra http://localhost:5173/central, entre com a SUA conta (código do autenticador);
   3. Operadores (o seu, ad•••, tem o selo "Você" e 3 permissões: "Administrar permissões",
      "Administrar parâmetros" e "Aprovar alteração de parâmetro"; 10 concessões vigentes ao
      todo); cada um pelo e-mail fictício abreviado:
      - op•••: Conceder permissão;
      - re•••: Revogar (comum, sensível e "Administrar permissões"); depois tente revogar a SUA
        "Administrar permissões": "último titular";
      - si•••: Desativar operador e, em seguida, Ativar operador;
      - in•••: Ativar operador (as permissões que voltam, com a sensível);
      - st•••: Status da conta: Suspender (as que deixam de valer) e Bloquear (mesmo efeito,
        "já sem acesso"); depois Ativo (desbloquear): aviso com as que voltam, com a sensível.
        Ele não tem login: o efeito se confere pelo selo da conta e por "Não efetiva" nas
        permissões;
   4. Operadores → "Cadastrar operador": se••• (2 usuários, e-mail abreviado). Cadastre um: o
      e-mail completo só aparece na revisão, a caixa "Entendo" é obrigatória e o sucesso abre o
      detalhe do novo operador com o aviso. O suspenso mostra o aviso da conta não ativa.
   5. Parâmetros (etapas 8a e 8b; roteiro em docs/DESENVOLVIMENTO.md): o comum "Alerta de
      vencimento de documento" (30 dias) muda direto em "Ver detalhe" → "Alterar valor"; o
      sensível "Limite de variação do reajuste" (20%) tem o selo "Pedido em aberto" e não
      oferece "Pedir alteração" enquanto esse pedido não for decidido.
   6. Pedidos de parâmetro (etapa 8d): 3 pedidos do re••• (1 rejeitado, 1 cancelado, 1 em
      aberto), em "Pedidos de parâmetro": lista, detalhe e decisão de pedidos. Roteiro em
      docs/DESENVOLVIMENTO.md, seção "Roteiro manual da etapa 8d".
   No fim, pare a API e suba-a de novo sem API_DB_NOME (volta ao safetycar).

TXT
if confirmar_nome "Quando terminar o teste, digite o nome do banco para APAGÁ-LO ($BANCO), ou Enter para mantê-lo: "; then
  apagar_banco
else
  echo "== $BANCO mantido. Apague depois com: bash db/scripts/preparar_e2e_central.sh --apagar --banco $BANCO"
fi
