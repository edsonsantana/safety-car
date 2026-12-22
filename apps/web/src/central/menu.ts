import type { PermissaoVigente } from './api/tipos.ts';

/**
 * Mapa permissão → item da Central. É a ÚNICA fonte da ordem e da visibilidade do menu, dos
 * atalhos do painel e das guardas de rota (AreaCentral). Só experiência de uso: quem protege é a
 * API (pré-conferência) e o banco (funções ler_* e de ação), rota a rota.
 *
 * Regra: o item aparece só se o operador tem a permissão de LEITURA que a API exige na rota
 * correspondente. Item sem tela ainda: "em breve", desabilitado e sem link (a rota existe, com a
 * guarda, e mostra "Em breve").
 *
 * Fora do menu, de propósito:
 * - analisar_cadastros: não há rota na API (pendência 18);
 * - "Parâmetros" para quem só pede ou aprova reajuste: a API deixa essa pessoa ler a lista
 *   (precisa do limite de variação), mas isso aparecerá dentro da tela de reajuste.
 */

/** Quem vê o item: só a sessão, ou ao menos uma das permissões. */
export type ExigenciaItem = { tipo: 'sessao' } | { tipo: 'alguma'; permissoes: readonly string[] };

export interface ItemMenu {
  /** Identificador estável (testes, chaves). */
  id: string;
  rotulo: string;
  /** Caminho no app (nunca com dado de pessoa). */
  caminho: string;
  exige: ExigenciaItem;
  /** false = "em breve": sem link; a rota mostra a página "Em breve". */
  pronto: boolean;
}

const SESSAO: ExigenciaItem = { tipo: 'sessao' };
const alguma = (...permissoes: string[]): ExigenciaItem => ({ tipo: 'alguma', permissoes });

/** Ordem do menu (e dos atalhos do painel): definida só aqui. */
export const ITENS_MENU: readonly ItemMenu[] = [
  { id: 'painel', rotulo: 'Painel', caminho: '/central', exige: SESSAO, pronto: true },
  {
    id: 'minhas-permissoes',
    rotulo: 'Minhas permissões',
    caminho: '/central/minhas-permissoes',
    exige: SESSAO,
    pronto: true,
  },
  {
    id: 'operadores',
    rotulo: 'Operadores',
    caminho: '/central/operadores',
    // GET /central/usuarios e /central/usuarios/:id (etapa 4, só leitura)
    exige: alguma('conceder_permissao'),
    pronto: true,
  },
  {
    id: 'reajustes',
    rotulo: 'Reajustes',
    caminho: '/central/reajustes',
    // GET /central/reajustes (lista, etapa 9-1): as mesmas permissões da API
    // (PERMISSOES_VER_REAJUSTES).
    exige: alguma('solicitar_reajuste_taxa', 'aprovar_reajuste_taxa'),
    pronto: true,
  },
  {
    id: 'definicoes',
    rotulo: 'Primeira tarifa',
    caminho: '/central/definicoes',
    // GET /central/definicoes
    exige: alguma('solicitar_reajuste_taxa', 'aprovar_reajuste_taxa'),
    pronto: false,
  },
  {
    id: 'parametros',
    rotulo: 'Parâmetros',
    caminho: '/central/parametros',
    // GET /central/parametros (lista, etapa 8a), /parametros/:chave/historico e
    // /parametro-alteracoes (0024). A API deixa quem pede ou aprova reajuste ler a lista, mas o
    // item não aparece para essa pessoa (decidido; ver o topo deste arquivo).
    exige: alguma('administrar_parametros', 'aprovar_alteracao_parametro'),
    pronto: true,
  },
  {
    id: 'pedidos-parametro',
    rotulo: 'Pedidos de parâmetro',
    // Não é /central/parametros/pedidos: "pedidos" tem o formato de uma chave de parâmetro e
    // esconderia o detalhe de um parâmetro com esse nome (a API usa /parametro-alteracoes).
    caminho: '/central/pedidos-parametro',
    // GET /central/parametro-alteracoes (lista, etapa 8d-1): as mesmas permissões de leitura.
    exige: alguma('administrar_parametros', 'aprovar_alteracao_parametro'),
    pronto: true,
  },
];

/**
 * Usuários da Central sem operador (etapa 7b), de onde se cadastra um operador. Fica dentro de
 * "Operadores", com a MESMA exigência (conceder_permissao); não é item próprio do menu.
 */
export const CAMINHO_SEM_OPERADOR = '/central/operadores/sem-operador';

/**
 * Novo pedido de reajuste (etapa 9-3a): fora do menu (entra pela lista de reajustes) e só com
 * solicitar_reajuste_taxa, a permissão do pedido na API. Quem só aprova vê "Acesso restrito".
 */
export const NOVO_REAJUSTE: ItemMenu = {
  id: 'novo-reajuste',
  rotulo: 'Novo pedido de reajuste',
  caminho: '/central/reajustes/novo',
  exige: alguma('solicitar_reajuste_taxa'),
  pronto: true,
};

/**
 * Estado da navegação que o cadastro deixa ao abrir o detalhe do novo operador (o detalhe avisa
 * o cadastro uma vez e limpa o estado). Nenhum dado de pessoa.
 */
export const ESTADO_OPERADOR_CADASTRADO = { aviso: 'operador_cadastrado' } as const;

/** O operador cumpre a exigência do item? (as permissões vêm do GET /central/eu, em memória) */
export function podeVer(item: ItemMenu, permissoes: readonly PermissaoVigente[]): boolean {
  if (item.exige.tipo === 'sessao') return true;
  const codigos = new Set(permissoes.map((p) => p.codigo));
  return item.exige.permissoes.some((codigo) => codigos.has(codigo));
}

/** Itens que o operador vê, na ordem de ITENS_MENU. */
export function itensVisiveis(permissoes: readonly PermissaoVigente[]): ItemMenu[] {
  return ITENS_MENU.filter((item) => podeVer(item, permissoes));
}

/** Item pelo id (para a guarda da rota usar a mesma exigência do menu). */
export function itemMenu(id: string): ItemMenu {
  const item = ITENS_MENU.find((i) => i.id === id);
  if (item === undefined) throw new Error(`item de menu desconhecido: ${id}`);
  return item;
}
