# Plano do frontend (`apps/web`)

Esqueleto do frontend do Safety Car em React + TypeScript + Vite + Tailwind. Plano **aprovado em 2026-11-18** e **implementado em 2026-11-18** (etapas 1 a 6). Uso e decisões de implementação em [`docs/DESENVOLVIMENTO.md`](DESENVOLVIMENTO.md), seção "Frontend" (até 2026-11-20, no README da raiz).

**Ordem:** o backend (`apps/api`) vem primeiro. O frontend só começa quando `GET /saude` existir na API.

## Escopo
1. Pasta `apps/web`, com TypeScript estrito, ESLint, Prettier e testes.
2. Tailwind com a identidade visual da v8 (cores abaixo), fonte Inter e logotipo.
3. Componentes-base: Botão (principal e secundário), Campo de texto (rótulo e erro), Campo de código de 6 dígitos, Indicador de etapas, Cartão de aviso e Selo de status (Aprovado, Em análise, Pendente, Vencido).
4. Layout móvel de 390 px com cabeçalho do logotipo, e layout de painel (menu lateral) para a Central.
5. Rotas vazias, só com o título: `/cadastro`, `/entrar`, `/verificacao` e `/central`.
6. Página `/componentes` de demonstração, apenas em desenvolvimento.
7. Estado de `GET /saude` na página inicial.
8. Acessibilidade: rótulos, foco visível, alvos de pelo menos 44 px e contraste mínimo de 4,5:1.
9. Seção no README e atualização do `CLAUDE.md`.

Fora do escopo: lógica de autenticação, formulários reais e réplica das 17 telas do canvas dos protótipos.

## Bibliotecas aprovadas
Instalação com versões exatas e `package-lock.json` versionado.

| Pacote | Tipo | Motivo |
|---|---|---|
| `react`, `react-dom` (19) | dep | interface |
| `react-router` (v7, modo declarativo) | dep | roteamento com layouts aninhados e `lazy`; o mais conhecido |
| `@fontsource-variable/inter` | dep | Inter hospedada no próprio app: sem Google Fonts (o IP do usuário não vai ao Google, por LGPD) e sem depender de rede externa |
| `vite`, `@vitejs/plugin-react` | dev | build e servidor de desenvolvimento |
| `typescript`, `@types/react`, `@types/react-dom` | dev | tipagem |
| `tailwindcss`, `@tailwindcss/vite` (v4) | dev | estilos; tokens no `@theme` do CSS, sem PostCSS nem `tailwind.config.js` |
| `eslint`, `@eslint/js`, `typescript-eslint`, `globals` | dev | lint |
| `eslint-plugin-react-hooks`, `eslint-plugin-react-refresh` | dev | regras de React |
| `eslint-plugin-jsx-a11y` | dev | falhas de acessibilidade no JSX |
| `prettier`, `eslint-config-prettier`, `prettier-plugin-tailwindcss` | dev | formatação e ordem das classes |
| `vitest`, `jsdom` | dev | testes; reaproveita a configuração do Vite |
| `@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom` | dev | testes de componente |
| `vitest-axe` | dev | auditoria automática de acessibilidade nos componentes |

- **React Hook Form**, com `@hookform/resolvers` e Zod: **só quando houver formulário real** (cadastro). Os campos já aceitam `ref`.
- Sem biblioteca de requisição: um `fetch` com tempo limite basta para o `/saude`.

## Identidade visual e contraste
Cores da v8, com as razões de contraste calculadas:

| Token | Cor | Uso |
|---|---|---|
| `marinho` | `#0B1F3A` | fundo escuro e títulos |
| `limao` | `#D4FF00` | botão principal |
| `fundo` | `#F4F7FB` | fundo claro |
| `texto` | `#14233B` | texto (14,66:1 no fundo) |
| `texto-sec` | `#4A5A73` | texto secundário (6,51:1 no fundo) |
| `borda` | `#C9D3E2` | **só** divisórias e cartões (1,51:1, decorativo) |
| `borda-campo` | `#4A5A73` | borda de campo de formulário (7:1; mínimo 3:1, WCAG 1.4.11) |
| `link` | `#1F4E9E` | links (7,40:1 no fundo) |

Regras aprovadas:
- **Botão principal:** fundo verde-limão com texto azul-marinho (14,24:1).
- **O verde-limão nunca vai sobre fundo claro** como texto, ícone ou anel de foco (1,08:1).
- **Foco:** anel azul-marinho no fundo claro e verde-limão no fundo azul-marinho.
- **Texto sobre o azul-marinho:** branco ou verde-limão. O `#4A5A73` reprova ali (2,36:1).
- **Selos de status:** cores tiradas do CSS da v8 e conferidas, sempre com o texto escrito no selo (a cor nunca é o único sinal).
- **Teste de contraste:** lê o `@theme` do `src/estilos.css` e confere os pares em uso (≥ 4,5:1 para texto e ≥ 3:1 para componentes). Trocar uma cor sem passar no teste quebra o build.

**Logotipo:**
- Origem: `plataforma/static/icon-512.png`, `icon-192.png` e `icon-apple.png` de `docs/Safety_Car_v8_PROJETO_COMPLETO_UNIFICADO.zip`.
- Destino: `docs/marca/`, versionado.
- No app: tamanhos de cerca de 96 px (cabeçalho), 192 px e 512 px (favicon e ícone), gerados com o `System.Drawing` do Windows, sem instalar nada.

## Desenho técnico
- **Estrutura:**
  - `apps/web/` é um pacote independente.
  - Pastas: `src/componentes/`, `src/layouts/`, `src/paginas/` e `src/api/`. Os testes ficam ao lado de cada arquivo (`*.test.tsx`).
- **TypeScript:** `strict`, `noUncheckedIndexedAccess` e `exactOptionalPropertyTypes`.
- **Componentes:**
  - **Botão:** `principal` e `secundario` (contorno). Altura mínima de 44 px, foco visível e estado desabilitado.
  - **CampoTexto:** rótulo sempre visível (`useId`) e dica opcional. O erro marca o campo com `aria-invalid` e é anunciado por `aria-describedby`.
  - **CampoCodigo:**
    - **Um único `<input>`** (`inputMode="numeric"`, `autoComplete="one-time-code"`, 6 dígitos) desenhado como 6 caixas.
    - Assim, colar o código e o preenchimento automático funcionam, e o leitor de tela ouve um campo só.
  - **IndicadorEtapas:** `<ol>` com `aria-current="step"` e o texto "Etapa N de M".
  - **CartaoAviso:**
    - Variantes `info`, `atencao` e `erro`.
    - `role="alert"` só quando o aviso aparece em reação a uma ação.
  - **SeloStatus:** `aprovado`, `em_analise`, `pendente` e `vencido`, os mesmos valores do banco onde se aplicam.
- **Layouts:**
  - **LayoutMovel:** coluna de no máximo 390 px com cabeçalho do logotipo. Vale para `/`, `/cadastro`, `/entrar` e `/verificacao`.
  - **LayoutPainel:** menu lateral para `/central`, que vira gaveta em tela estreita. Substituído na etapa 3 do frontend da Central pelo `LayoutCentral` (`apps/web/src/central/layout`), com o menu montado pelas permissões (ver `docs/DESENVOLVIMENTO.md`).
- **Rotas:**
  - Cada rota tem só o `<h1>` e o `document.title`. Há também uma página 404.
  - `/componentes` é registrada só com `import.meta.env.DEV` e carregada sob demanda. Um teste confere que ela não está no `dist/`.
- **`/saude`:**
  - Proxy do Vite `/api` → `http://127.0.0.1:3000`, removendo o prefixo, sem CORS.
  - Configuração: `VITE_API_BASE` (padrão `/api`) e `API_URL_DEV`.
  - Estados: verificando, ok, banco indisponível (503) e API indisponível (rede ou tempo esgotado), anunciados com `role="status"`.
- **Acessibilidade:** `lang="pt-BR"`, link "Pular para o conteúdo", `:focus-visible` com anel de 2 px e deslocamento, e respeito a `prefers-reduced-motion`.

## Etapas
Um commit por etapa. Ao fim de cada uma, mostrar a saída de `lint`, `test` e `build`.
1. Fundação: Vite, React, TS estrito, ESLint, Prettier, Vitest e um teste mínimo.
2. Identidade: Tailwind, tokens, Inter, logotipo e teste de contraste.
3. Componentes-base, com testes.
4. Layouts, roteamento e `/componentes` (só em desenvolvimento).
5. Estado da API na página inicial.
6. README e `CLAUDE.md`.

## Etapa 9: Reajustes
Etapa do frontend da Central (as etapas 1 a 8d estão no `CLAUDE.md`). Plano de 2026-12-18; a implementação ainda não começou. Telas sobre as rotas `/central/reajustes*` da API (etapa 6a), sem rota nova.

**Ordem:** 9 (Reajustes), depois **9-API** (leituras das regras vigentes e das combinações aceitas, com migração e rota) e depois **10** (Primeira tarifa). Motivo: no banco real todas as regras estão "a definir" (carga da 0012), então a simulação só mostra o problema `a_definir`, o pedido é recusado (`409 valor_a_definir`) e a tela só tem uso real depois da primeira tarifa.

**Regras da API (as reais, não as do desenho de 23/11):**
- Situações: `solicitado`, `aprovado`, `rejeitado` e `cancelado`.
- Reajuste **em lote**, por UF ou nacional: escopo com tipos de parceiro, serviços, UFs, regiões (viram UFs no banco), `incluiNacional`, componentes e `incluiPontosBase`. No corpo do POST, **chave ausente** = todos (o esquema da API não aceita `null`); `ufs` e `regioes` ausentes = todas as regras estaduais. Nas respostas, `null` continua valendo "todos".
- SC024 (`409 pedido_em_aberto`) só recusa lotes em aberto **com regra vigente em comum**; escopos separados podem ficar em aberto ao mesmo tempo.
- Valores sempre **inteiros**: `valorAtual`, `valorNovo` e `valorBase` na unidade da regra (`centavos`, `centavos_por_km` ou `pontos_base`).
- Percentual do reajuste em **pontos-base** (`percentualBp`, 1000 = 10%), assim como `limiteBpNaCriacao` (detalhe) e `limiteVariacaoBp` (simulação). Em **%** só o parâmetro `limite_variacao_reajuste` de `GET /central/parametros` ("20" = 20%).

**Percentual:** campo de texto decimal (vírgula ou ponto, sinal opcional, até 2 casas), convertido a pontos-base **inteiros** na própria string, sem `number` com fração. Válido de 1 a 5000 em módulo, diferente de 0. Por dentro, tudo em pontos-base; o "%" só aparece na formatação.

**Pedir:**
- A simulação (`POST /central/reajustes/simulacao`) é **obrigatória antes da revisão**; mudar qualquer campo descarta o resultado.
- Resumo e tabela da simulação (os componentes da 9-2b: tabela plana, "atual → simulado" e o problema por extenso), com aviso de que o pedido será recusado se houver regra "a definir", futura ou resultado inválido.
- Tipos de parceiro e serviços: "todos" por padrão. ~~Depois da simulação, a tela oferece os que apareceram no resultado para restringir e simular de novo~~: fora (D5 da 9-3a).
- Motivo de exceção **só acima do limite** (`|percentualBp| > limiteVariacaoBp`, comparação inteira). Se `limiteVariacaoBp` vier `null`, a tela **não confirma** o pedido. O banco decide por último (`422 motivo_excecao_exigido` mostra o campo).
- Aviso na revisão: o valor novo é calculado **na aprovação**, sobre a tarifa vigente naquele momento.
- Step-up como na etapa 6; no redirect, `?retomar=pedir_reajuste` sem valor. Escopo e percentual ficam na query da página (D10: limpa no formulário inicial); o motivo, o motivo de exceção e o índice se perdem, com aviso, e nunca vão à URL.

**Decidir:**
- Padrão da 8d (`PainelAcao`, um painel por vez, `ConfirmarTroca`, Decisão oculta enquanto o lote recarrega), com um componente próprio.
- Aprovar e rejeitar com `aprovar_reajuste_taxa`; **quem pediu nunca decide** (SC017). A revisão da aprovação usa `GET /central/reajustes/:id/simulacao` (regras de agora).
- Cancelar (conferido no SQL na 9-4, 0022:465-490): o próprio solicitante com uma das duas permissões de tarifa, ou quem tem `aprovar_reajuste_taxa` (inclusive o lote de outra pessoa); quem só pede e não é o solicitante recebe SC016 (403 uniforme).
- Recusas de aplicabilidade na aprovação (conferido no SQL na 9-4, `reajuste_exigir_aplicavel`, 0015:284-319): SC019 → 422 `escopo_vazio`, SC013 → 409 `valor_a_definir`, SC021 → 409 `regra_futura`, SC022 → 422 `nada_a_alterar`. O limite **não** é conferido de novo (vale o copiado no pedido, 0019:287-288): na aprovação não há SC025 nem motivo de exceção. Lote anterior à 0019 → 22023 (422 `dados_invalidos`, 0019:264-266).
- `?retomar=aprovar_reajuste`, `rejeitar_reajuste` ou `cancelar_reajuste`, sem valor e nunca com o motivo.

**Menu e limite:** o item `reajustes` do `menu.ts` fica pronto na 9-1, com a mesma guarda (`solicitar_reajuste_taxa` ou `aprovar_reajuste_taxa`); "Novo pedido" e `/central/reajustes/novo` só com `solicitar_reajuste_taxa`. Para quem não vê "Parâmetros", o limite aparece na tela de pedir (`limiteVariacaoBp`) e no detalhe (`limiteBpNaCriacao`).

**Cliente e guardas:** guardas à mão, como as de `api/guardas.ts` (o `zod/mini` fica só nos formulários). Cada chamada entra com a tela que a usa, com a guarda dela: 9-1 a lista (`GET /central/reajustes`); 9-2a o detalhe (`GET …/:id`); 9-2b a simulação do lote (`GET …/:id/simulacao`); 9-3a a simulação por escopo (`POST …/simulacao`) e as regiões; 9-3b o pedido; 9-4 aprovar, rejeitar e cancelar. São 8 rotas de reajuste mais `GET /central/regioes`, a 9ª.

**Subetapas** (um commit por subetapa, com `lint`, `test` e `build`):
- **9-0 Semente:** `preparar_e2e_central.sh` com o administrador com 5 permissões (13 concessões vigentes); primeira tarifa fictícia pelas funções da 0017; lotes +10% aprovado, +5% rejeitado, -3% cancelado e +30% com exceção em aberto em `mecanica/bateria`; `chaveiro` fica "a definir". Testa: `--simular` e o resumo no banco descartável; contagens dos roteiros 7 e 8 atualizadas.
- **9-1 Base e lista:** tipos e guarda do resumo e do escopo, `reajustes(filtro)`, formatação inteira (pontos-base, centavos, por km), nomes dos componentes e `/central/reajustes` com filtros na URL (20 por página, sem `limite` na URL). Testa: guardas e cliente antes da rede, formatação, lista, filtros, guarda da rota e `axe`.
- **9-2a Detalhe e regras reajustadas:** `reajuste(id)` no cliente; `/central/reajustes/:id` com a guarda da lista e "Ver reajuste" por linha na lista; percentual, escopo legível, limite copiado, motivos como texto, pessoas e, no aprovado, as regras gravadas (as primeiras 50 e "Mostrar todas as N regras"). Testa: id inválido e 404, cada situação, lote antigo sem percentual, 1.180 regras e `axe`.
- **9-2b Simulação do lote (feita):** `simularLote(id)` no cliente; "Simular com as regras de agora" só no lote em aberto, sob demanda (nada é chamado ao abrir), sem OTP, cancelada ao sair. `TabelaSimulacao` e `ResumoSimulacao` (em `src/central/componentes/`, sem depender do lote) e a lógica pura em `src/central/simulacao.ts`, reaproveitadas na 9-3a e na revisão da aprovação da 9-4.
  - **Tabela plana**, na ordem da API, em vez de agrupada: recolhida, só as regras com problema (até 50) ou, sem problema, as primeiras 50; "Mostrar todas as N regras" alterna, com o foco no botão. A regra "a definir" mostra "A definir" (o banco devolve 0 nos dois valores, que não é zero).
  - **Problemas por extenso:** a_definir "Valor ainda a definir"; regra_futura "Há uma versão futura agendada"; termina_antes_do_inicio "A regra deixa de valer antes de o reajuste começar"; negativo "O valor ficaria negativo"; zeraria "O valor ficaria zero"; acima_10000_pb "O valor passaria de 100%" (qualquer regra em pontos-base: comissão ou cancelamento); sem_alteracao "O valor não muda (arredondamento)".
  - **Desde a 0019, `termina_antes_do_inicio`, `negativo` e `zeraria` não acontecem** (início = instante da simulação; percentual de -50% a +50% sobre valor inteiro >= 0). A guarda os aceita, porque a função ainda os declara; só os testes os mostram.
  - **Recusa prevista** pela ordem de `reajuste_exigir_aplicavel` (escopo vazio, a definir, vigência, resultado inválido, nada muda), só por extenso: **o SQLSTATE (SC019, SC013, SC021, SC022) não vai à tela**, fica no comentário e nos testes.
  - O limite vigente aparece só como informação, com a nota de que a aprovação usa o registrado no pedido.
- **Limite na aprovação:** a aprovação usa o limite **copiado no pedido** (`limiteBpNaCriacao`), não o vigente; o `limiteVariacaoBp` da simulação do lote é só informativo. A simulação da API (`GET …/:id/simulacao`) aceita lote já decidido; a tela só a oferece no lote em aberto.
- **9-3a Percentual, escopo e simulação (feita):** `simularReajuste(corpo)` e `regioes()` no cliente, com as guardas; `/central/reajustes/novo` (`NOVO_REAJUSTE` fora do menu, guarda `solicitar_reajuste_taxa`) e o link "Novo pedido de reajuste" na lista, só com essa permissão. Nada é gravado: a página termina no resultado da simulação.
  - **Percentual** (`formularios/percentual.ts`): campo `type=text`, `inputMode=decimal`, `autoComplete=off`; sinal opcional, até 2 dígitos e até 2 casas (vírgula ou ponto), convertido a pontos-base na própria string. Erros: vazio, formato, zero e faixa (de -50% a +50%).
  - **Escopo** (`formularios/escopoReajuste.ts` e `componentes/reajuste/FormularioEscopo.tsx`): tipos e serviços "Todos" ou "Escolher" (nomes de `formatacao.ts`); abrangência com "Incluir a regra nacional" e "Todas as UFs com regra própria" ou "Escolher UFs e regiões" (regiões da API, UFs agrupadas por região); componentes e "Incluir valores em pontos-base". Erros locais por campo, com o foco no primeiro inválido; nada vai para a rede com erro.
  - **Corpo do POST:** sem `null` e sem a chave de "todos" (omitida); listas sem repetição e ordenadas. Chave canônica (`chaveDoCorpo`) com as listas ordenadas: a mesma escolha em outra ordem dá a mesma chave.
  - **Simulação:** sob demanda ("Simular" e depois "Simular de novo"), sem OTP, "Simulando…" em `role=status` e o botão `aria-disabled` durante a carga. **Qualquer mudança** descarta o resultado, cancela a chamada em andamento (resposta tardia ignorada) e avisa "O escopo mudou: simule de novo.". O resultado reusa `ResumoSimulacao` (com `momento="pedido"`, sem a nota do limite do pedido) e `TabelaSimulacao`.
  - **Linha do limite**, com o percentual do **corpo que gerou a simulação** (não o campo de agora), só em inteiros: acima, "+30% passa do limite vigente de 20%: o pedido vai exigir o motivo da exceção."; dentro, "+5% está dentro do limite vigente de 20%."; limite nulo, "Limite indisponível: o pedido não poderá ser confirmado agora.". Só informa: o motivo da exceção é da 9-3b, e quem decide é o banco (SC025).
  - Nada de percentual nem escopo no `localStorage`, no `sessionStorage` ou na URL; erros só pelo catálogo.
  - **Decisões da 9-3a:**
    - **D1 (opção a):** a limitação da API é aceita e avisada na tela, ao lado de "Incluir a regra nacional": não dá para pedir só a regra nacional quando já existe regra estadual no mesmo tipo e serviço. Sem UF nem região, a API entende "todas as UFs", então o formulário exige "Todas as UFs com regra própria" ou ao menos uma UF ou região; só a nacional entra sozinha quando a combinação não tem regra estadual. **Pendência:** correção na API (um jeito de pedir só a regra nacional), numa etapa própria, junto da 9-API.
    - **D2:** componentes padrão Base, Por km, Mínimo e Cancelamento (em reais). "Não comparecimento", "Comissão da plataforma" e "Incluir valores em pontos-base" começam desmarcados. Marcar a comissão marca os pontos-base; desmarcar os pontos-base desmarca a comissão, com texto visível em `role=status`, e a regra também fica na descrição dos dois controles (`aria-describedby`).
    - **D3:** `regioes` vai como escolhida, sem expandir em UFs (o banco expande).
    - **D4:** `formularioParaUrl` e `lerFormularioDaUrl` estão prontas e testadas (ida e volta, valores inválidos descartados, comissão sem pontos-base corrigida), mas **não ligadas à URL**: isso é da 9-3b.
    - **D5:** "restringir aos que apareceram no resultado" fica fora.
    - **D6:** `ResumoSimulacao` ganhou `momento` (`'pedido'` ou `'aprovacao'`, padrão `'aprovacao'`). No pedido: "O pedido seria recusado agora" e "Se fosse pedido agora, seria recusado: …". O padrão não muda nada da 9-2b (teste com o mesmo HTML).
  - **O que mudou em relação ao plano antigo:** a lista nula como "todos" virou chave ausente; "restringir aos que apareceram" saiu (D5); o escopo na query passa para a 9-3b (D4); o aviso de recusa é do pedido (a `solicitar_reajuste_taxa` faz a mesma checagem, 0019:218), não da aprovação; regiões não são expandidas na tela (D3).
- **9-3b Motivo, exceção, envio e step-up (feita):** ★ `pedirReajuste(corpo)` no cliente (só o 201, com a guarda `reajusteCriado`: id UUID, o mesmo percentual enviado, limite copiado de 100 a 5000 pb e `acimaDoLimite` coerente), textos por ação (`pedir_reajuste`) e a página em três etapas: escolher (a 9-3a), pedir e enviado.
  - **Regiões no banco (conferido no SQL):** com `ufs` ausente e `regioes` presente, o banco usa **só as UFs das regiões** (`reajuste_ufs_escopo`, 0019:71-80; a API troca ausente por nulo em `escritas-reajustes.ts:30-33`), na simulação (0019:168) e no pedido (0019:213); o lote grava as UFs já expandidas e as regiões informadas (0019:225). Por isso a revisão usa `escopoDoCorpo(corpo, regioes)`, que expande como o banco: o texto é o mesmo que o detalhe do lote mostra depois (o `descreverEscopo` sobre o corpo cru diria "todas as UFs").
  - **Continuar para a revisão** só com a simulação pronta e atual, sem recusa prevista (`bloqueioDoPedido`) e com limite (D11). Revisão: percentual, escopo por extenso, a simulação em números, o limite vigente e o aviso de que o valor novo é calculado na aprovação, por outra pessoa, sobre a tarifa daquele momento. "Alterar percentual ou escopo" volta à simulação (mantida), com `ConfirmarTroca` se houver texto digitado.
  - **PainelAcao** (`acao="pedir_reajuste"`): Motivo, **Motivo da exceção** só quando `|percentualBp| > limiteVariacaoBp` (inteiros, com o corpo simulado; igual não exige) e **Índice de referência** opcional → "Revisar" → "Confirmar e pedir". Sem caixa "Entendo" (o pedido pode ser cancelado).
  - **Textos livres como a API:** motivo e exceção de 10 a 500 code points depois do trim; índice de 1 a 100, numa linha; controle (exceto `\n` nos motivos) e UTF-16 malformado recusados antes da rede, conferidos no texto já aparado (a `validarMotivo` passou a conferir o controle depois do trim, como `esquemas.ts:79-88`: tabulação nas pontas agora é aceita). Enviados aparados; exceção e índice só quando há (chave ausente). Nunca na URL, no storage, no título, em aviso dinâmico nem no console; só como texto da revisão.
  - **Recusas:** todas ficam no painel, com o texto da ação (nenhuma conta como tela desatualizada). `valor_a_definir`, `escopo_vazio`, `regra_futura`, `nada_a_alterar` e `dados_invalidos` vencem a simulação ("As regras mudaram desde a simulação: simule de novo para continuar."); `motivo_excecao_exigido` faz aparecer o campo da exceção, com o motivo mantido; `pedido_em_aberto` não vence. 403 e 429 nunca trocam o texto; "Não foi possível confirmar se o pedido foi gravado…" só para rede, tempo esgotado e resposta inválida (um pedido gravado repetido cai no SC024).
  - **Step-up** como na etapa 6 (preventivo, reativo com uma repetição, popup bloqueado). Destino do redirect: `/central/reajustes/novo?<formulário>&retomar=pedir_reajuste`. Na volta: formulário da URL, aviso "Código confirmado", `?retomar` removido com replace, simulação a refazer e os três textos vazios (o painel avisa). Retomada com formulário inválido, com valor ou de outra ação: ignorada.
  - **Decisões da 9-3b:**
    - **D7:** índice de referência incluído: opcional, numa linha, chave omitida se vazio, nunca na URL.
    - **D8:** sucesso na própria página: cartão "Pedido de reajuste enviado" (foco no título, limite registrado no pedido e, se acima, que o pedido leva o motivo da exceção), "Ver reajuste" (`/central/reajustes/:id`; o id só no link) e "Fazer outro pedido" (formulário inicial). A URL é limpa no sucesso.
    - **D9:** `PainelAcao` e `CampoMotivo` ganharam props opcionais, sem mudar o padrão: `camposDepoisDoMotivo`, `desatualizado` (padrão `CODIGOS_DESATUALIZADO`) e `aoErro`; `rotulo`, `aviso` e `textosErro`. Os testes antigos ficaram intactos, mais um teste explícito do padrão.
    - **D10:** a URL espelha o formulário com replace (nunca push), **limpa enquanto o formulário for igual ao inicial** (`urlDoFormulario`); o `?retomar` é preservado até o `useRetomada` removê-lo. O estado é do React; a URL é lida uma vez, ao abrir.
    - **D11:** limite nulo bloqueia já no "Continuar".
  - **O que mudou em relação ao plano antigo:** o percentual e o escopo passaram a ir para a URL só nesta etapa (as funções da D4 ligadas pela D10), e ela fica limpa no formulário inicial; o `pedido_em_aberto`, que nas outras telas conta como tela desatualizada, aqui fica no painel; o limite nulo bloqueia antes do motivo, não só na confirmação; o índice de referência entrou (D7).
- **9-4 Decidir:** aprovar, rejeitar e cancelar no cliente e no detalhe, em três subetapas.
  - **Regras da API (conferidas):** ★ `POST /central/reajustes/:id/aprovacao` (200 `{id, regrasAfetadas, inicioEfetivo, regras}`), `…/rejeicao` e `…/cancelamento` (204), todas com OTP recente e corpo `{motivo}` estrito (10 a 500 code points depois do trim). A API confere a situação antes (404 `nao_encontrado`, 409 `ja_decidido`); quem pediu nunca aprova nem rejeita (SC017 → 403 `acao_sobre_si_mesmo`). `regrasAfetadas` conta **todas** as regras do escopo, inclusive as de valor igual (0019:296-310).
  - **Decisões da 9-4:**
    - **D12:** "Cancelar" também para quem tem `aprovar_reajuste_taxa` no lote de outra pessoa, com aviso de atenção (como o banco permite).
    - **D13:** a aprovação roda a sua própria simulação (`GET …/:id/simulacao`) ao abrir o painel, cancelada ao fechá-lo ou sair; recusa prevista ou simulação pendente impedem o "Revisar"; falha da simulação mostra "Tentar de novo" e mantém o "Revisar" bloqueado. A seção "Simulação com as regras de agora" continua para quem só pede.
    - **D14:** caixa "Entendo" obrigatória só na aprovação.
    - **D15:** resultado ambíguo (rede, tempo esgotado, resposta inválida) em qualquer decisão conta como tela desatualizada: recarrega o lote e avisa que a decisão pode ter sido gravada; **nunca reenvia sozinho**.
    - **D16:** as recusas de aplicabilidade da aprovação ficam no painel, com o texto da ação; a simulação do painel roda de novo **uma vez** (sem laço), com o motivo digitado mantido.
    - **D17:** lote em aberto anterior à 0019 (sem percentual ou sem limite): "Aprovar" não aparece, com a explicação "rejeite ou cancele".
    - **D18:** a guarda da aprovação não exige `regras.length === regrasAfetadas` (como no detalhe da 9-2a).
    - **D19:** a semente do `safetycar_e2e` não muda: uma decisão do lote de bateria por banco preparado (`--apagar` e preparar de novo para testar a outra).
    - Texto do aviso forte da aprovação: "N regras do escopo recebem nova versão agora; M mudam de valor" (M da simulação do painel), nunca "as tarifas mudam para todas as N regras".
  - **9-4a Cliente, erros, retomada e regras da decisão (feita):** `aprovarReajuste(id, {motivo})` (só o 200, com a guarda `aprovacaoReajuste`: o mesmo id, `regrasAfetadas` >= 1, instante e regras pela guarda do detalhe) e `encerrarReajuste(id, 'rejeicao' | 'cancelamento', {motivo})` (só o 204); só UUID no caminho, motivo conferido e aparado antes da rede (`validarMotivo`). Textos por ação em `erros.ts` (`aprovar_reajuste`, `rejeitar_reajuste`, `cancelar_reajuste`: decidido, não encontrado, próprio pedido, as recusas da aprovação apontando a simulação, lote antigo e "talvez gravada" da D15; 403 e 429 nunca trocam). As três ações no `?retomar=`, sem valor. `formularios/decisaoReajuste.ts`: `DECISOES_REAJUSTE`, `TEXTOS_DECISAO_REAJUSTE`, `decisoesDoLote` (quem vê qual botão, D12 e D17, função pura), `ehDesatualizadoNaDecisao` (D15), `avisoDaAprovacao`, `CIENCIA_APROVACAO` e `sucessoDaAprovacao` (prontos para a 9-4c). O nome acessível do "Ver reajuste" do lote antigo virou frase ("Ver reajuste do lote antigo, sem percentual, de …").
  - **9-4b Rejeitar e cancelar (feita):** a seção Decisão no detalhe (padrão da 8d: um painel por vez, `ConfirmarTroca`, Decisão oculta enquanto o lote recarrega, `useCarga` com `manterNaRecarga`), rejeitar e cancelar, aviso do lote de outra pessoa, recarga do lote e do `/eu`. Testa: quem vê o quê, próprio pedido, cancelar de outra pessoa, `ja_decidido`, resultado ambíguo, recarga, retomada e `axe`.
  - **9-4c Aprovar (feita):** simulação do painel (D13 e D16), revisão com o limite registrado no pedido, aviso forte, "Entendo" (D14), lote antigo (D17), sucesso com a tabela das regras. Testa: recusa prevista, cada recusa da API, simulação que falha, resultado ambíguo, sucesso e `axe`.
- **9-5 Roteiro e `CLAUDE.md`:** roteiro manual no `docs/DESENVOLVIMENTO.md` e a entrada da 9 no `CLAUDE.md`.

**Riscos:**
- Simulação sem paginação, de até cerca de 1.180 linhas: a tabela (plana) recolhe em 50 linhas e mostra todas a pedido; teste com 1.180. A API não garante a ordem dos itens (a consulta externa não tem `ORDER BY`): a tela não reordena.
- Mistura de escalas (% e pontos-base) muda valores reais: um único conversor, testes de fronteira e "%" só na formatação.
