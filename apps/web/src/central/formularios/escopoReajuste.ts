import {
  COMPONENTES_TAXA,
  type ComponenteTaxa,
  type CorpoSimulacaoReajuste,
  type EscopoReajuste,
  type Regiao,
} from '../api/tipos.ts';
import { SERVICOS_CONHECIDOS, TIPOS_PARCEIRO_CONHECIDOS } from '../formatacao.ts';
import {
  type ErroPercentual,
  lerPercentual,
  MENSAGEM_PERCENTUAL,
  percentualParaTexto,
} from './percentual.ts';

/**
 * Formulário de um NOVO reajuste (etapa 9-3a): percentual e escopo, sem motivo (9-3b).
 * Tudo aqui é puro: o estado, a validação antes da rede, o corpo do POST (chave ausente =
 * "todos"; nunca null nem lista vazia), a chave canônica (para descartar a simulação quando o
 * formulário muda) e a ida e volta pela URL (D4: pronta, mas só ligada à URL na 9-3b). Nada vai
 * para localStorage nem sessionStorage.
 */

/** "Todos" ou os escolhidos (escolhidos sem efeito enquanto todos = true). */
export interface Escolha {
  todos: boolean;
  escolhidos: string[];
}

export interface FormularioReajuste {
  /** Texto digitado, como está no campo. */
  percentual: string;
  tipos: Escolha;
  servicos: Escolha;
  /** A regra nacional (uf nula) entra só com true. */
  incluiNacional: boolean;
  /** true = todas as UFs com regra própria (ufs e regiões ausentes no corpo). */
  todasUfs: boolean;
  ufs: string[];
  /** Enviadas como vieram (D3): o banco as expande em UFs. */
  regioes: string[];
  componentes: ComponenteTaxa[];
  incluiPontosBase: boolean;
}

/** Componentes em reais marcados por padrão (D2); não comparecimento e comissão começam fora. */
export const COMPONENTES_PADRAO: readonly ComponenteTaxa[] = [
  'base',
  'por_km',
  'minimo',
  'cancelamento',
];

export const FORMULARIO_INICIAL: FormularioReajuste = {
  percentual: '',
  tipos: { todos: true, escolhidos: [] },
  servicos: { todos: true, escolhidos: [] },
  incluiNacional: true,
  todasUfs: true,
  ufs: [],
  regioes: [],
  componentes: [...COMPONENTES_PADRAO],
  incluiPontosBase: false,
};

const COMISSAO: ComponenteTaxa = 'comissao_plataforma';

/** O que a regra comissão ↔ pontos-base mudou sozinha (para o texto visível, D2). */
export type AjustePontosBase = 'pontos_base_incluidos' | 'comissao_retirada';

export const TEXTO_AJUSTE_PONTOS_BASE: Readonly<Record<AjustePontosBase, string>> = {
  pontos_base_incluidos:
    'A comissão da plataforma é em pontos-base: "Incluir valores em pontos-base" foi marcado.',
  comissao_retirada:
    'Sem os valores em pontos-base, a comissão da plataforma não entra: ela foi desmarcada.',
};

/** Ordem fixa dos componentes (a do CHECK da 0010). */
const ordenarComponentes = (lista: readonly ComponenteTaxa[]): ComponenteTaxa[] =>
  COMPONENTES_TAXA.filter((c) => lista.includes(c));

/** Marca ou desmarca um componente; marcar a comissão marca os pontos-base (D2). */
export function alternarComponente(
  f: FormularioReajuste,
  componente: ComponenteTaxa,
  marcado: boolean,
): { formulario: FormularioReajuste; ajuste?: AjustePontosBase } {
  const componentes = ordenarComponentes(
    marcado ? [...f.componentes, componente] : f.componentes.filter((c) => c !== componente),
  );
  if (marcado && componente === COMISSAO && !f.incluiPontosBase) {
    return {
      formulario: { ...f, componentes, incluiPontosBase: true },
      ajuste: 'pontos_base_incluidos',
    };
  }
  return { formulario: { ...f, componentes } };
}

/** Marca ou desmarca os pontos-base; desmarcar tira a comissão (D2). */
export function alternarPontosBase(
  f: FormularioReajuste,
  marcado: boolean,
): { formulario: FormularioReajuste; ajuste?: AjustePontosBase } {
  if (!marcado && f.componentes.includes(COMISSAO)) {
    return {
      formulario: {
        ...f,
        incluiPontosBase: false,
        componentes: f.componentes.filter((c) => c !== COMISSAO),
      },
      ajuste: 'comissao_retirada',
    };
  }
  return { formulario: { ...f, incluiPontosBase: marcado } };
}

/** Marca ou desmarca um item de uma lista, sem repetir. */
export function alternarItem(lista: readonly string[], item: string, marcado: boolean): string[] {
  const sem = lista.filter((x) => x !== item);
  return marcado ? [...sem, item] : sem;
}

export type CampoFormulario = 'percentual' | 'tipos' | 'servicos' | 'abrangencia' | 'componentes';

export type ErroFormulario =
  | ErroPercentual
  | 'tipos_vazio'
  | 'servicos_vazio'
  | 'abrangencia_vazia'
  | 'componentes_vazio'
  | 'comissao_sem_pontos_base';

export const MENSAGEM_FORMULARIO: Readonly<Record<ErroFormulario, string>> = {
  ...MENSAGEM_PERCENTUAL,
  tipos_vazio: 'Escolha ao menos um tipo de parceiro.',
  servicos_vazio: 'Escolha ao menos um serviço.',
  abrangencia_vazia: 'Escolha ao menos uma UF ou região.',
  componentes_vazio: 'Escolha ao menos um componente.',
  comissao_sem_pontos_base:
    'A comissão da plataforma só entra com "Incluir valores em pontos-base".',
};

/** Ordem dos campos na tela: o primeiro com erro recebe o foco. */
export const ORDEM_CAMPOS: readonly CampoFormulario[] = [
  'percentual',
  'tipos',
  'servicos',
  'abrangencia',
  'componentes',
];

export type ValidacaoFormulario =
  | { ok: true; corpo: CorpoSimulacaoReajuste }
  | { ok: false; erros: Partial<Record<CampoFormulario, ErroFormulario>> };

/** Lista sem repetição, em ordem alfabética (o corpo já sai canônico). */
const unicaOrdenada = (lista: readonly string[]) => [...new Set(lista)].sort();

/** Confere tudo antes da rede e monta o corpo do POST, já canônico. */
export function validarFormulario(f: FormularioReajuste): ValidacaoFormulario {
  const erros: Partial<Record<CampoFormulario, ErroFormulario>> = {};
  const percentual = lerPercentual(f.percentual);
  if (!percentual.ok) erros.percentual = percentual.erro;
  const tipos = unicaOrdenada(f.tipos.escolhidos);
  if (!f.tipos.todos && tipos.length === 0) erros.tipos = 'tipos_vazio';
  const servicos = unicaOrdenada(f.servicos.escolhidos);
  if (!f.servicos.todos && servicos.length === 0) erros.servicos = 'servicos_vazio';
  const ufs = unicaOrdenada(f.ufs);
  const regioes = unicaOrdenada(f.regioes);
  // "Só a regra nacional" não existe na API (D1): sem UF nem região, é erro.
  if (!f.todasUfs && ufs.length === 0 && regioes.length === 0) {
    erros.abrangencia = 'abrangencia_vazia';
  }
  const componentes = ordenarComponentes(f.componentes);
  if (componentes.length === 0) erros.componentes = 'componentes_vazio';
  else if (componentes.includes(COMISSAO) && !f.incluiPontosBase) {
    erros.componentes = 'comissao_sem_pontos_base';
  }
  if (!percentual.ok || Object.keys(erros).length > 0) return { ok: false, erros };

  // Chave ausente = "todos": nada de null nem lista vazia.
  const corpo: CorpoSimulacaoReajuste = {
    percentualBp: percentual.bp,
    ...(f.tipos.todos ? {} : { tiposParceiro: tipos }),
    ...(f.servicos.todos ? {} : { servicos }),
    ...(!f.todasUfs && ufs.length > 0 ? { ufs } : {}),
    ...(!f.todasUfs && regioes.length > 0 ? { regioes } : {}),
    incluiNacional: f.incluiNacional,
    componentes,
    incluiPontosBase: f.incluiPontosBase,
  };
  return { ok: true, corpo };
}

/**
 * Chave canônica de um corpo: as chaves numa ordem fixa e as listas ordenadas, para que a mesma
 * escolha, em outra ordem, dê a mesma chave.
 */
export function chaveDoCorpo(c: CorpoSimulacaoReajuste): string {
  const lista = (l: readonly string[] | undefined) => (l === undefined ? null : [...l].sort());
  return JSON.stringify([
    c.percentualBp,
    lista(c.tiposParceiro),
    lista(c.servicos),
    lista(c.ufs),
    lista(c.regioes),
    c.incluiNacional,
    ordenarComponentes(c.componentes),
    c.incluiPontosBase,
  ]);
}

// ---------------------------------------------------------------------------------------------
// URL (D4): serializar e ler o formulário. Pronto e testado na 9-3a; ligado à URL na 9-3b (D10).
// Só o percentual (em pontos-base) e o escopo; nunca motivo nem texto livre.
// ---------------------------------------------------------------------------------------------

const UF = /^[A-Z]{2}$/;
const CODIGO = /^[a-z][a-z0-9_]{0,62}$/;

/** Formulário → query canônica (parâmetros numa ordem fixa, listas ordenadas). */
export function formularioParaUrl(f: FormularioReajuste): string {
  const p = new URLSearchParams();
  const percentual = lerPercentual(f.percentual);
  if (percentual.ok) p.set('bp', String(percentual.bp));
  const lista = (nome: string, valores: readonly string[]) => {
    const unicos = unicaOrdenada(valores);
    if (unicos.length > 0) p.set(nome, unicos.join(','));
  };
  if (!f.tipos.todos) lista('tipos', f.tipos.escolhidos);
  if (!f.servicos.todos) lista('servicos', f.servicos.escolhidos);
  p.set('nacional', f.incluiNacional ? '1' : '0');
  if (!f.todasUfs) {
    lista('ufs', f.ufs);
    lista('regioes', f.regioes);
  }
  p.set('componentes', ordenarComponentes(f.componentes).join(','));
  p.set('pb', f.incluiPontosBase ? '1' : '0');
  return p.toString();
}

/** Itens válidos de uma lista da URL ("a,b"), sem repetição; ausente = undefined. */
function listaDaUrl(
  p: URLSearchParams,
  nome: string,
  valido: (item: string) => boolean,
): string[] | undefined {
  const bruto = p.get(nome);
  if (bruto === null) return undefined;
  const itens = unicaOrdenada(bruto.split(',').filter(valido));
  return itens.length > 0 ? itens : undefined;
}

const booleanoDaUrl = (p: URLSearchParams, nome: string, padrao: boolean) => {
  const v = p.get(nome);
  return v === '1' ? true : v === '0' ? false : padrao;
};

/**
 * Query → formulário. O que não vale (código desconhecido, UF fora do formato, percentual fora
 * da faixa) é ignorado e cai no padrão; a regra comissão ↔ pontos-base é reaplicada.
 */
export function lerFormularioDaUrl(p: URLSearchParams): FormularioReajuste {
  const bpBruto = p.get('bp');
  const bp = bpBruto !== null && /^-?\d{1,4}$/.test(bpBruto) ? Number.parseInt(bpBruto, 10) : NaN;
  const tipos = listaDaUrl(p, 'tipos', (x) => TIPOS_PARCEIRO_CONHECIDOS.includes(x));
  const servicos = listaDaUrl(p, 'servicos', (x) => SERVICOS_CONHECIDOS.includes(x));
  const ufs = listaDaUrl(p, 'ufs', (x) => UF.test(x));
  const regioes = listaDaUrl(p, 'regioes', (x) => CODIGO.test(x));
  const componentesUrl = listaDaUrl(p, 'componentes', (x) =>
    (COMPONENTES_TAXA as readonly string[]).includes(x),
  ) as ComponenteTaxa[] | undefined;
  const incluiPontosBase = booleanoDaUrl(p, 'pb', false);
  const componentes = ordenarComponentes(componentesUrl ?? COMPONENTES_PADRAO).filter(
    (c) => c !== COMISSAO || incluiPontosBase,
  );
  return {
    percentual: Number.isNaN(bp) ? '' : percentualParaTexto(bp),
    tipos:
      tipos === undefined ? { todos: true, escolhidos: [] } : { todos: false, escolhidos: tipos },
    servicos:
      servicos === undefined
        ? { todos: true, escolhidos: [] }
        : { todos: false, escolhidos: servicos },
    incluiNacional: booleanoDaUrl(p, 'nacional', true),
    todasUfs: ufs === undefined && regioes === undefined,
    ufs: ufs ?? [],
    regioes: regioes ?? [],
    componentes: componentes.length > 0 ? componentes : [...COMPONENTES_PADRAO],
    incluiPontosBase,
  };
}

// ---------------------------------------------------------------------------------------------
// Pedido (etapa 9-3b): a URL espelhada (D10), o destino do redirect e o escopo como o banco grava.
// ---------------------------------------------------------------------------------------------

const QUERY_INICIAL = formularioParaUrl(FORMULARIO_INICIAL);

/**
 * A query que a página espelha (D10): vazia enquanto o formulário for igual ao inicial (URL
 * limpa); senão, a de formularioParaUrl. Nunca motivo, índice ou outro texto livre.
 */
export const urlDoFormulario = (f: FormularioReajuste): string => {
  const query = formularioParaUrl(f);
  return query === QUERY_INICIAL ? '' : query;
};

/**
 * Destino do "Continuar nesta janela": a própria página com o percentual e o escopo e
 * ?retomar=pedir_reajuste (sem valor). O motivo, a exceção e o índice se perdem (a tela avisa).
 */
export function destinoDoPedido(caminho: string, f: FormularioReajuste): string {
  const p = new URLSearchParams(formularioParaUrl(f));
  p.set('retomar', 'pedir_reajuste');
  return `${caminho}?${p.toString()}`;
}

/**
 * O escopo de um corpo como o banco o GRAVA (para a revisão mostrar o mesmo que o detalhe do lote
 * vai mostrar): as regiões viram UFs somadas às escolhidas, sem repetir e em ordem
 * (reajuste_ufs_escopo, 0019:71-80; gravado em 0019:225), e continuam informadas em `regioes`.
 * Sem regiões, as UFs como vieram (ausentes = todas as UFs com regra própria). Região fora da
 * lista carregada: undefined (a tela não descreve o que não conhece).
 */
export function escopoDoCorpo(
  corpo: CorpoSimulacaoReajuste,
  regioes: readonly Regiao[],
): EscopoReajuste | undefined {
  let ufs = corpo.ufs ?? null;
  if (corpo.regioes !== undefined) {
    const daRegiao: string[] = [];
    for (const codigo of corpo.regioes) {
      const regiao = regioes.find((r) => r.codigo === codigo);
      if (regiao === undefined) return undefined;
      daRegiao.push(...regiao.ufs);
    }
    ufs = unicaOrdenada([...(corpo.ufs ?? []), ...daRegiao]);
  }
  return {
    tiposParceiro: corpo.tiposParceiro ?? null,
    servicos: corpo.servicos ?? null,
    ufs,
    regioes: corpo.regioes ?? null,
    incluiNacional: corpo.incluiNacional,
    componentes: ordenarComponentes(corpo.componentes),
    incluiPontosBase: corpo.incluiPontosBase,
  };
}
