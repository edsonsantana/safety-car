import type {
  ComponenteTaxa,
  EscopoReajuste,
  OrigemValor,
  ProblemaSimulacao,
  SituacaoPedido,
  SituacaoReajuste,
  StatusUsuario,
  UnidadeTaxa,
} from './api/tipos.ts';

/** Status do USUÁRIO (usuario.status), escrito por extenso. */
export const ROTULO_STATUS_USUARIO: Readonly<Record<StatusUsuario, string>> = {
  pendente: 'Pendente',
  ativo: 'Ativo',
  suspenso: 'Suspenso',
  bloqueado: 'Bloqueado',
  excluido: 'Excluído',
};

/** Situação do OPERADOR (operador_central.ativo). */
export const rotuloOperador = (ativo: boolean) => (ativo ? 'Ativo' : 'Inativo');

const dataHora = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

/** Instante ISO 8601 → "dd/mm/aaaa hh:mm" (fuso do navegador). Nulo → o texto dado. */
export function formatarDataHora(iso: string | null, seNulo = '—'): string {
  if (iso === null) return seNulo;
  const data = new Date(iso);
  return Number.isNaN(data.getTime()) ? seNulo : dataHora.format(data).replace(',', '');
}

/** Os mesmos limites da API (?pagina de 1 a 10000). */
export const PAGINA_MAXIMA = 10_000;

/**
 * Página vinda da URL: só dígitos, de 1 a 10000. Qualquer outra coisa (vazio, "0", "abc", "1.5",
 * "-1", "10001", espaços) é inválida (undefined).
 */
export function paginaDaUrl(valor: string | null): number | undefined {
  if (valor === null || !/^\d{1,5}$/.test(valor)) return undefined;
  const numero = Number(valor);
  return numero >= 1 && numero <= PAGINA_MAXIMA ? numero : undefined;
}

/**
 * Valor de parâmetro (TEXTO decimal, como a API devolve) para a tela, sem passar por number:
 * zeros à direita das casas saem ("20.50" → "20,5"; "20.00" → "20"), a vírgula é a decimal e a
 * unidade vem do tipo ("20,5%", "30 dias", "1 dia"). Texto fora do formato fica como veio.
 */
export function formatarValorParametro(
  valor: string,
  /** Sem o tipo (ex.: catálogo indisponível), o número vai sem a unidade. */
  tipo: 'percentual' | 'dias' | undefined,
): string {
  const partes = /^(-?)(\d+)(?:\.(\d+))?$/.exec(valor);
  if (partes === null) return valor;
  const [, sinal = '', inteiro = '', casas = ''] = partes;
  const decimais = casas.replace(/0+$/, '');
  const numero = `${sinal}${inteiro}${decimais === '' ? '' : `,${decimais}`}`;
  if (tipo === undefined) return numero;
  if (tipo === 'percentual') return `${numero}%`;
  return `${numero} ${numero === '1' || numero === '-1' ? 'dia' : 'dias'}`;
}

/**
 * Nome curto dos parâmetros conhecidos (o catálogo do banco só tem chave e descrição longa).
 * Chave nova, ainda sem nome aqui, aparece pela própria chave.
 */
const NOMES_PARAMETRO: Readonly<Record<string, string>> = {
  limite_variacao_reajuste: 'Limite de variação do reajuste',
  alerta_documento_dias: 'Alerta de vencimento de documento',
};

export const nomeDoParametro = (chave: string): string =>
  Object.hasOwn(NOMES_PARAMETRO, chave) ? (NOMES_PARAMETRO[chave] ?? chave) : chave;

/** Origem de cada versão do valor de um parâmetro (CHECK da 0018). */
export const ROTULO_ORIGEM_VALOR: Readonly<Record<OrigemValor, string>> = {
  migracao: 'Carga inicial',
  central_direta: 'Alteração direta',
  central_aprovada: 'Aprovada por pedido',
};

/** Situação de um pedido de alteração de parâmetro (vw_parametro_alteracao, 0018). */
export const ROTULO_SITUACAO_PEDIDO: Readonly<Record<SituacaoPedido, string>> = {
  solicitado: 'Em aberto',
  aprovado: 'Aprovado',
  rejeitado: 'Rejeitado',
  cancelado: 'Cancelado',
};

/** O valor de um parâmetro para a tela: "A definir" quando não há (nunca zero). */
export const valorParaTela = (valor: string | null, tipo: 'percentual' | 'dias'): string =>
  valor === null ? 'A definir' : formatarValorParametro(valor, tipo);

// ---------------------------------------------------------------------------------------------
// Reajustes de taxa (etapa 9-1). Tudo INTEIRO até virar texto: os números são separados em
// dígitos na string, sem divisão nem float; o "%" e o "R$" só aparecem aqui.
// ---------------------------------------------------------------------------------------------

/** Situação de um lote de reajuste (vw_reajuste_taxa, 0019): os mesmos textos dos pedidos. */
export const ROTULO_SITUACAO_REAJUSTE: Readonly<Record<SituacaoReajuste, string>> = {
  solicitado: 'Em aberto',
  aprovado: 'Aprovado',
  rejeitado: 'Rejeitado',
  cancelado: 'Cancelado',
};

/** Nome de cada componente de regra_taxa (o banco não tem nome para eles; decidido na 9-1). */
export const NOMES_COMPONENTE: Readonly<Record<ComponenteTaxa, string>> = {
  base: 'Base',
  por_km: 'Por km',
  minimo: 'Mínimo',
  cancelamento: 'Cancelamento',
  nao_comparecimento: 'Não comparecimento',
  comissao_plataforma: 'Comissão da plataforma',
};

/** Nomes do catálogo tipo_parceiro (0004). Código novo aparece pelo próprio código. */
const NOMES_TIPO_PARCEIRO: Readonly<Record<string, string>> = {
  guincho: 'Guincho',
  mecanica: 'Mecânica',
  chaveiro: 'Chaveiro',
  seguros: 'Seguros',
};

/** Nomes do catálogo servico_catalogo (0004). */
const NOMES_SERVICO: Readonly<Record<string, string>> = {
  guincho_leve: 'Guincho leve',
  guincho_pesado: 'Guincho pesado',
  mecanica_movel: 'Mecânica móvel',
  chaveiro: 'Chaveiro automotivo',
  bateria: 'Carga e troca de bateria',
  pneu: 'Troca de pneu',
  combustivel: 'Pane seca / combustível',
};

/** Nomes das regiões do IBGE (0017). */
const NOMES_REGIAO: Readonly<Record<string, string>> = {
  norte: 'Norte',
  nordeste: 'Nordeste',
  centro_oeste: 'Centro-Oeste',
  sudeste: 'Sudeste',
  sul: 'Sul',
};

/** Códigos que a tela oferece para escolher (os do catálogo da 0004, na ordem dos nomes). */
export const TIPOS_PARCEIRO_CONHECIDOS: readonly string[] = Object.keys(NOMES_TIPO_PARCEIRO);
export const SERVICOS_CONHECIDOS: readonly string[] = Object.keys(NOMES_SERVICO);

const nomeOuCodigo = (nomes: Readonly<Record<string, string>>, codigo: string): string =>
  Object.hasOwn(nomes, codigo) ? (nomes[codigo] ?? codigo) : codigo;

export const nomeDoTipoParceiro = (codigo: string) => nomeOuCodigo(NOMES_TIPO_PARCEIRO, codigo);
export const nomeDoServico = (codigo: string) => nomeOuCodigo(NOMES_SERVICO, codigo);
export const nomeDaRegiao = (codigo: string) => nomeOuCodigo(NOMES_REGIAO, codigo);
export const nomeDoComponente = (codigo: string) => nomeOuCodigo(NOMES_COMPONENTE, codigo);

/**
 * Inteiro com duas casas implícitas (centavos ou centésimos de ponto percentual), em texto:
 * separa os dois últimos dígitos na string. Devolve o sinal à parte; undefined se não for
 * inteiro seguro (a guarda já recusa; aqui é defesa).
 */
function duasCasas(n: number): { negativo: boolean; inteiro: string; casas: string } | undefined {
  if (!Number.isSafeInteger(n)) return undefined;
  const digitos = String(Math.abs(n)).padStart(3, '0');
  return { negativo: n < 0, inteiro: digitos.slice(0, -2), casas: digitos.slice(-2) };
}

/**
 * Pontos-base para percentual: 1000 → "10%", 1050 → "10,5%", 1025 → "10,25%", 25 → "0,25%",
 * -300 → "-3%". Com `comSinal`, o positivo leva "+" ("+10%"). Fora de inteiro seguro: "—".
 */
export function formatarPontosBase(bp: number, comSinal = false): string {
  const partes = duasCasas(bp);
  if (partes === undefined) return '—';
  const casas = partes.casas.replace(/0+$/, '');
  const sinal = partes.negativo ? '-' : comSinal && bp > 0 ? '+' : '';
  return `${sinal}${partes.inteiro}${casas === '' ? '' : `,${casas}`}%`;
}

/** Centavos para reais: 150000 → "R$ 1.500,00", 5 → "R$ 0,05", -100 → "-R$ 1,00". */
export function formatarCentavos(centavos: number): string {
  const partes = duasCasas(centavos);
  if (partes === undefined) return '—';
  const milhares = partes.inteiro.replace(/\B(?=(\d{3})+$)/g, '.');
  return `${partes.negativo ? '-' : ''}R$ ${milhares},${partes.casas}`;
}

/** Valor de uma regra na unidade dela: "R$ 150,00", "R$ 4,50/km" ou "15%". */
export function formatarValorRegra(valor: number, unidade: UnidadeTaxa): string {
  if (unidade === 'pontos_base') return formatarPontosBase(valor);
  const reais = formatarCentavos(valor);
  return unidade === 'centavos_por_km' && reais !== '—' ? `${reais}/km` : reais;
}

const listaOuTodos = (lista: string[] | null, nome: (codigo: string) => string, todos: string) =>
  lista === null ? todos : lista.length === 0 ? 'Nenhum' : lista.map(nome).join(', ');

/** Abrangência: regra nacional, UFs (todas com regra própria ou as escolhidas) e regiões. */
function abrangencia({ ufs, regioes, incluiNacional }: EscopoReajuste): string {
  const partes: string[] = [];
  if (incluiNacional) partes.push('Regra nacional');
  if (ufs === null) {
    partes.push(
      incluiNacional ? 'todas as UFs com regra própria' : 'Todas as UFs com regra própria',
    );
  } else if (ufs.length > 0) {
    partes.push(`UFs: ${ufs.join(', ')}`);
  }
  if (partes.length === 0) return 'Nenhuma';
  const texto = partes.join(' + ');
  return regioes === null || regioes.length === 0
    ? texto
    : `${texto} (regiões: ${regioes.map(nomeDaRegiao).join(', ')})`;
}

/**
 * Escopo de um lote em palavras, uma linha por aspecto (rótulo e texto), na ordem da tela.
 * Nunca mostra código onde há nome conhecido; código novo aparece como veio.
 */
export function descreverEscopo(escopo: EscopoReajuste): { rotulo: string; texto: string }[] {
  const componentes = escopo.componentes.map(nomeDoComponente).join(', ');
  return [
    {
      rotulo: 'Tipos de parceiro',
      texto: listaOuTodos(escopo.tiposParceiro, nomeDoTipoParceiro, 'Todos'),
    },
    { rotulo: 'Serviços', texto: listaOuTodos(escopo.servicos, nomeDoServico, 'Todos') },
    { rotulo: 'Abrangência', texto: abrangencia(escopo) },
    {
      rotulo: 'Componentes',
      texto: escopo.incluiPontosBase
        ? `${componentes}; inclui valores em pontos-base`
        : componentes,
    },
  ];
}

/** Abrangência de UMA regra: a UF, ou "Nacional" (vale para as UFs sem regra própria). */
export const abrangenciaDaRegra = (uf: string | null): string => uf ?? 'Nacional';

/**
 * Problema de uma regra na simulação, por extenso (etapa 9-2b). O código nunca vai à tela.
 * acima_10000_pb vale para qualquer regra em pontos-base (comissão ou cancelamento, 0010:93).
 */
export const ROTULO_PROBLEMA_SIMULACAO: Readonly<Record<ProblemaSimulacao, string>> = {
  a_definir: 'Valor ainda a definir',
  regra_futura: 'Há uma versão futura agendada',
  termina_antes_do_inicio: 'A regra deixa de valer antes de o reajuste começar',
  negativo: 'O valor ficaria negativo',
  zeraria: 'O valor ficaria zero',
  acima_10000_pb: 'O valor passaria de 100%',
  sem_alteracao: 'O valor não muda (arredondamento)',
};

/** O percentual de um lote, sempre com sinal; o lote antigo "por valor" (anterior à 0019) não tem. */
export const percentualDoLote = (percentualBp: number | null): string =>
  percentualBp === null ? 'Lote antigo, sem percentual' : formatarPontosBase(percentualBp, true);

/**
 * O lote numa frase, para completar nomes acessíveis ("Ver operador que pediu {isto} em …"):
 * "o reajuste de +10%" ou "o lote antigo, sem percentual,".
 */
export const loteNaFrase = (percentualBp: number | null): string =>
  percentualBp === null
    ? 'o lote antigo, sem percentual,'
    : `o reajuste de ${formatarPontosBase(percentualBp, true)}`;
