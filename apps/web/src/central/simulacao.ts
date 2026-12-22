import { type ItemSimulacao, PROBLEMAS_SIMULACAO, type ProblemaSimulacao } from './api/tipos.ts';

/**
 * Leitura da simulação de reajuste (etapa 9-2b; a 9-3a reaproveita), sem React: contagens, a
 * recusa que a aprovação encontraria agora e as linhas visíveis da tabela.
 */

/** Linhas visíveis antes de "Mostrar todas" (o mesmo número das regras reajustadas da 9-2a). */
export const LINHAS_VISIVEIS_SIMULACAO = 50;

/** "1 regra", "4 regras". */
export const pluralRegras = (n: number) => `${String(n)} ${n === 1 ? 'regra' : 'regras'}`;

/** Quantas regras de cada problema, só os presentes, na ordem do CASE do banco. */
export function contarProblemas(
  itens: readonly ItemSimulacao[],
): { problema: ProblemaSimulacao; quantidade: number }[] {
  const contagem = new Map<ProblemaSimulacao, number>();
  for (const { problema } of itens) {
    if (problema !== null) contagem.set(problema, (contagem.get(problema) ?? 0) + 1);
  }
  return PROBLEMAS_SIMULACAO.flatMap((problema) => {
    const quantidade = contagem.get(problema);
    return quantidade === undefined ? [] : [{ problema, quantidade }];
  });
}

/** Regras sem problema: as que mudariam de valor (v_mudam da 0015). */
export const quantasMudam = (itens: readonly ItemSimulacao[]): number =>
  itens.filter((i) => i.problema === null).length;

/**
 * Recusa que a aprovação encontraria se fosse feita agora, a PRIMEIRA na ordem de
 * reajuste_exigir_aplicavel (0015:301-317):
 * - escopo_vazio      → SC019 (nenhuma regra);
 * - valor_a_definir   → SC013 (alguma a_definir);
 * - regra_futura      → SC021 (alguma regra_futura ou termina_antes_do_inicio);
 * - resultado_invalido → SC022 (alguma negativo, zeraria ou acima_10000_pb);
 * - nada_muda         → SC022 (nenhuma sem problema: todas em sem_alteracao).
 * O SQLSTATE fica só aqui e nos testes; a tela mostra o texto de TEXTO_RECUSA_PREVISTA.
 */
export type RecusaPrevista =
  'escopo_vazio' | 'valor_a_definir' | 'regra_futura' | 'resultado_invalido' | 'nada_muda';

export function recusaPrevista(itens: readonly ItemSimulacao[]): RecusaPrevista | undefined {
  if (itens.length === 0) return 'escopo_vazio';
  const tem = (...problemas: ProblemaSimulacao[]) =>
    itens.some((i) => i.problema !== null && problemas.includes(i.problema));
  if (tem('a_definir')) return 'valor_a_definir';
  if (tem('regra_futura', 'termina_antes_do_inicio')) return 'regra_futura';
  if (tem('negativo', 'zeraria', 'acima_10000_pb')) return 'resultado_invalido';
  if (quantasMudam(itens) === 0) return 'nada_muda';
  return undefined;
}

/** O motivo da recusa prevista, para completar "o pedido seria recusado: …". */
export const TEXTO_RECUSA_PREVISTA: Readonly<Record<RecusaPrevista, string>> = {
  escopo_vazio: 'nenhuma regra vigente está no escopo',
  valor_a_definir: 'há valores ainda a definir',
  regra_futura: 'há regra com vigência futura ou que termina antes de o reajuste valer',
  resultado_invalido: 'alguma regra ficaria negativa, zerada ou acima de 100%',
  nada_muda: 'nenhuma regra mudaria de valor',
};

/**
 * Linhas da tabela. Recolhida: só as com problema, até 50; se nenhuma tem problema, as primeiras
 * 50. Aberta (`todas`): todas, na ordem da API.
 */
export function linhasVisiveis(
  itens: readonly ItemSimulacao[],
  todas: boolean,
): { linhas: readonly ItemSimulacao[]; filtro: 'todas' | 'com_problema' | 'primeiras' } {
  if (todas) return { linhas: itens, filtro: 'todas' };
  const comProblema = itens.filter((i) => i.problema !== null);
  return comProblema.length > 0
    ? { linhas: comProblema.slice(0, LINHAS_VISIVEIS_SIMULACAO), filtro: 'com_problema' }
    : { linhas: itens.slice(0, LINHAS_VISIVEIS_SIMULACAO), filtro: 'primeiras' };
}

/**
 * O que impede de seguir para o pedido (etapa 9-3b, D11), na ordem da tela:
 * - recusa: a simulação já prevê a recusa do pedido (o mesmo reajuste_exigir_aplicavel, 0019:218);
 * - limite_indisponivel: limite de variação sem valor (o trigger recusaria com SC013, 0019:126).
 * undefined = pode seguir. O banco decide por último.
 */
export type BloqueioDoPedido = 'recusa' | 'limite_indisponivel';

export function bloqueioDoPedido(simulacao: {
  itens: readonly ItemSimulacao[];
  limiteVariacaoBp: number | null;
}): BloqueioDoPedido | undefined {
  if (recusaPrevista(simulacao.itens) !== undefined) return 'recusa';
  if (simulacao.limiteVariacaoBp === null) return 'limite_indisponivel';
  return undefined;
}

/**
 * O pedido exige o motivo da exceção? Só ACIMA do limite (igual não exige), em inteiros, com o
 * percentual do corpo simulado (0019:130). Limite nulo: o pedido nem segue (bloqueioDoPedido).
 */
export const exigeExcecao = (percentualBp: number, limiteBp: number | null): boolean =>
  limiteBp !== null && Math.abs(percentualBp) > limiteBp;
