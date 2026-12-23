import {
  type AlteracaoParametroDetalhe,
  type AlteracaoParametroResumo,
  type AprovacaoParametro,
  type AprovacaoReajuste,
  type ConcessaoCriada,
  COMPONENTES_TAXA,
  type ConcessaoOperador,
  type EscopoReajuste,
  type Eu,
  type ItemSimulacao,
  type OperadorCadastrado,
  type OperadorDetalhe,
  type OperadorResumo,
  ORIGENS_VALOR,
  type Pagina,
  type ParametroVigente,
  type PedidoParametroCriado,
  type PermissaoCatalogo,
  type PermissaoVigente,
  PROBLEMAS_SIMULACAO,
  type ReajusteCriado,
  type ReajusteDetalhe,
  type Regiao,
  type ReajusteResumo,
  type RegraReajustada,
  type RevogacaoCriada,
  type SimulacaoReajuste,
  SITUACOES_PEDIDO,
  SITUACOES_REAJUSTE,
  SITUACOES_REGRA,
  STATUS_USUARIO,
  type StatusUsuario,
  TIPOS_PARAMETRO,
  UNIDADES_TAXA,
  type TrocaDeValorParametro,
  type UsuarioSemOperador,
  type VersaoParametro,
} from './tipos.ts';

/**
 * Guardas das respostas da Central: conferem o formato antes de a tela usar o dado. Cada uma
 * devolve um objeto NOVO, só com os campos conhecidos (campo extra da API não chega à tela), ou
 * undefined se algo estiver fora do formato. Uma lista com um item inválido é inválida inteira.
 * Sem Zod: ele entra com o primeiro formulário real (decisão do plano do frontend).
 */

type Objeto = Record<string, unknown>;

const ehObjeto = (valor: unknown): valor is Objeto =>
  typeof valor === 'object' && valor !== null && !Array.isArray(valor);
const ehTexto = (valor: unknown): valor is string => typeof valor === 'string';
const ehBooleano = (valor: unknown): valor is boolean => typeof valor === 'boolean';
const ehTextoOuNulo = (valor: unknown): valor is string | null => valor === null || ehTexto(valor);
const ehInteiro = (valor: unknown, minimo: number): valor is number =>
  typeof valor === 'number' && Number.isSafeInteger(valor) && valor >= minimo;

/** Instante ISO 8601 com fuso (como a API devolve: toISOString). */
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
export const ehInstante = (valor: unknown): valor is string =>
  ehTexto(valor) && ISO.test(valor) && !Number.isNaN(Date.parse(valor));
const ehInstanteOuNulo = (valor: unknown): valor is string | null =>
  valor === null || ehInstante(valor);

/** UUID (a API devolve em minúsculas; aceita maiúsculas, como a validação dela). */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const ehUuid = (valor: unknown): valor is string => ehTexto(valor) && UUID.test(valor);
const ehUuidOuNulo = (valor: unknown): valor is string | null => valor === null || ehUuid(valor);

/** Código de permissão como no catálogo (^[a-z][a-z0-9_]*$). */
const CODIGO = /^[a-z][a-z0-9_]*$/;
const ehCodigo = (valor: unknown): valor is string => ehTexto(valor) && CODIGO.test(valor);
/** Código de permissão aceito pela API nas escritas (^[a-z][a-z0-9_]{0,62}$). */
const CODIGO_ESCRITA = /^[a-z][a-z0-9_]{0,62}$/;
export const ehCodigoPermissao = (valor: unknown): valor is string =>
  ehTexto(valor) && CODIGO_ESCRITA.test(valor);

const ehStatus = (valor: unknown): valor is StatusUsuario =>
  ehTexto(valor) && (STATUS_USUARIO as readonly string[]).includes(valor);

/** Aplica a guarda a cada item; um inválido invalida a lista. */
function lista<T>(valor: unknown, guarda: (item: unknown) => T | undefined): T[] | undefined {
  if (!Array.isArray(valor)) return undefined;
  const itens: T[] = [];
  for (const item of valor) {
    const conferido = guarda(item);
    if (conferido === undefined) return undefined;
    itens.push(conferido);
  }
  return itens;
}

/** { "itens": [...] } (as listas sem paginação). */
function envelope<T>(valor: unknown, guarda: (item: unknown) => T | undefined): T[] | undefined {
  return ehObjeto(valor) ? lista(valor.itens, guarda) : undefined;
}

export function permissaoVigente(valor: unknown): PermissaoVigente | undefined {
  if (!ehObjeto(valor) || !ehCodigo(valor.codigo) || !ehBooleano(valor.sensivel)) return undefined;
  return { codigo: valor.codigo, sensivel: valor.sensivel };
}

export function eu(valor: unknown): Eu | undefined {
  if (!ehObjeto(valor) || !ehObjeto(valor.otp) || !ehUuid(valor.operadorId)) return undefined;
  const permissoes = lista(valor.permissoes, permissaoVigente);
  const { recente, validoAte } = valor.otp;
  if (permissoes === undefined || !ehBooleano(recente) || !ehInstanteOuNulo(validoAte)) {
    return undefined;
  }
  // Coerência: OTP recente tem prazo; vencido não tem.
  if (recente !== (validoAte !== null)) return undefined;
  // Minúsculas: a comparação com os ids das outras respostas (e da URL) é exata.
  return { operadorId: valor.operadorId.toLowerCase(), permissoes, otp: { recente, validoAte } };
}

export function permissoes(valor: unknown): PermissaoVigente[] | undefined {
  return envelope(valor, permissaoVigente);
}

export function permissaoCatalogo(valor: unknown): PermissaoCatalogo | undefined {
  if (
    !ehObjeto(valor) ||
    !ehCodigo(valor.codigo) ||
    !ehTexto(valor.nome) ||
    !ehTextoOuNulo(valor.descricao) ||
    !ehBooleano(valor.sensivel) ||
    !ehBooleano(valor.ativo)
  ) {
    return undefined;
  }
  return {
    codigo: valor.codigo,
    nome: valor.nome,
    descricao: valor.descricao,
    sensivel: valor.sensivel,
    ativo: valor.ativo,
  };
}

export function catalogo(valor: unknown): PermissaoCatalogo[] | undefined {
  return envelope(valor, permissaoCatalogo);
}

export function operadorResumo(valor: unknown): OperadorResumo | undefined {
  if (
    !ehObjeto(valor) ||
    !ehUuid(valor.id) ||
    !ehBooleano(valor.ativo) ||
    !ehInstante(valor.criadoEm) ||
    !ehInstanteOuNulo(valor.ultimoAcessoEm) ||
    !ehTexto(valor.email) ||
    !ehStatus(valor.status)
  ) {
    return undefined;
  }
  return {
    id: valor.id,
    ativo: valor.ativo,
    criadoEm: valor.criadoEm,
    ultimoAcessoEm: valor.ultimoAcessoEm,
    email: valor.email,
    status: valor.status,
  };
}

export function concessao(valor: unknown): ConcessaoOperador | undefined {
  if (
    !ehObjeto(valor) ||
    !ehCodigo(valor.codigo) ||
    !ehBooleano(valor.sensivel) ||
    !ehBooleano(valor.vigente) ||
    !ehBooleano(valor.efetiva) ||
    !ehInstante(valor.concedidaEm) ||
    !ehUuidOuNulo(valor.concedidaPor) ||
    !ehInstanteOuNulo(valor.revogadaEm) ||
    !ehUuidOuNulo(valor.revogadaPor)
  ) {
    return undefined;
  }
  // Efetiva só se vigente; vigente se e só se não há revogação.
  if (valor.efetiva && !valor.vigente) return undefined;
  if (valor.vigente !== (valor.revogadaEm === null)) return undefined;
  return {
    codigo: valor.codigo,
    sensivel: valor.sensivel,
    vigente: valor.vigente,
    efetiva: valor.efetiva,
    concedidaEm: valor.concedidaEm,
    concedidaPor: valor.concedidaPor,
    revogadaEm: valor.revogadaEm,
    revogadaPor: valor.revogadaPor,
  };
}

export function operadorDetalhe(valor: unknown): OperadorDetalhe | undefined {
  const resumo = operadorResumo(valor);
  if (resumo === undefined || !ehObjeto(valor)) return undefined;
  const concessoes = lista(valor.permissoes, concessao);
  if (concessoes === undefined) return undefined;
  return { ...resumo, permissoes: concessoes };
}

/** Página { pagina, limite, total, itens }, conferida contra a paginação pedida. */
export function pagina<T>(
  valor: unknown,
  guarda: (item: unknown) => T | undefined,
): Pagina<T> | undefined {
  if (
    !ehObjeto(valor) ||
    !ehInteiro(valor.pagina, 1) ||
    !ehInteiro(valor.limite, 1) ||
    !ehInteiro(valor.total, 0)
  ) {
    return undefined;
  }
  const itens = lista(valor.itens, guarda);
  if (itens === undefined || itens.length > valor.limite) return undefined;
  return { pagina: valor.pagina, limite: valor.limite, total: valor.total, itens };
}

/**
 * 201 da concessão: concessaoId é UUID e o código é EXATAMENTE o enviado (uma resposta de outra
 * permissão é tratada como resposta inválida).
 */
export function concessaoCriada(
  valor: unknown,
  codigoEnviado: string,
): ConcessaoCriada | undefined {
  if (!ehObjeto(valor) || !ehUuid(valor.concessaoId) || valor.codigo !== codigoEnviado) {
    return undefined;
  }
  return { concessaoId: valor.concessaoId, codigo: codigoEnviado };
}

export function usuarioSemOperador(valor: unknown): UsuarioSemOperador | undefined {
  if (
    !ehObjeto(valor) ||
    !ehUuid(valor.id) ||
    !ehTexto(valor.email) ||
    !ehStatus(valor.status) ||
    !ehInstante(valor.criadoEm)
  ) {
    return undefined;
  }
  return { id: valor.id, email: valor.email, status: valor.status, criadoEm: valor.criadoEm };
}

/** 201 do cadastro de operador: o id é EXATAMENTE o enviado (sem diferença de caixa). */
export function operadorCadastrado(
  valor: unknown,
  idEnviado: string,
): OperadorCadastrado | undefined {
  if (!ehObjeto(valor) || !ehUuid(valor.id)) return undefined;
  const id = valor.id.toLowerCase();
  return id === idEnviado.toLowerCase() ? { id } : undefined;
}

/** 201 da revogação: revogacaoId é UUID e o código é EXATAMENTE o enviado. */
export function revogacaoCriada(
  valor: unknown,
  codigoEnviado: string,
): RevogacaoCriada | undefined {
  if (!ehObjeto(valor) || !ehUuid(valor.revogacaoId) || valor.codigo !== codigoEnviado) {
    return undefined;
  }
  return { revogacaoId: valor.revogacaoId, codigo: codigoEnviado };
}

// ---------------------------------------------------------------------------------------------
// Parâmetros (etapa 8a). O valor é TEXTO decimal: um number no lugar (mesmo inteiro) invalida a
// resposta, para que nada na tela passe por float.
// ---------------------------------------------------------------------------------------------

/** Texto decimal como o banco devolve (valor::text): sinal opcional, sem expoente. */
const DECIMAL = /^-?\d{1,15}(\.\d{1,15})?$/;
export const ehDecimal = (valor: unknown): valor is string => ehTexto(valor) && DECIMAL.test(valor);
const ehDecimalOuNulo = (valor: unknown): valor is string | null =>
  valor === null || ehDecimal(valor);

/** Chave de parâmetro (o mesmo formato do CHECK da 0018). */
const CHAVE = /^[a-z][a-z0-9_]{0,62}$/;
export const ehChaveParametro = (valor: unknown): valor is string =>
  ehTexto(valor) && CHAVE.test(valor);

const umDe =
  <T extends string>(lista: readonly T[]) =>
  (valor: unknown): valor is T =>
    ehTexto(valor) && (lista as readonly string[]).includes(valor);
const ehTipoParametro = umDe(TIPOS_PARAMETRO);
const ehOrigemValor = umDe(ORIGENS_VALOR);
export const ehSituacaoPedido = umDe(SITUACOES_PEDIDO);

export function parametroVigente(valor: unknown): ParametroVigente | undefined {
  if (
    !ehObjeto(valor) ||
    !ehChaveParametro(valor.chave) ||
    !ehTexto(valor.descricao) ||
    !ehTipoParametro(valor.tipo) ||
    !ehDecimal(valor.minimo) ||
    !ehDecimal(valor.maximo) ||
    !ehBooleano(valor.sensivel) ||
    (valor.caminho !== 'direto' && valor.caminho !== 'pedido') ||
    !ehDecimalOuNulo(valor.valor) ||
    !ehInstanteOuNulo(valor.vigenteDesde) ||
    !ehBooleano(valor.pedidoEmAberto)
  ) {
    return undefined;
  }
  // Coerência: o caminho vem do catálogo (sensível = pedido); valor e "desde" andam juntos.
  if ((valor.caminho === 'pedido') !== valor.sensivel) return undefined;
  if ((valor.valor === null) !== (valor.vigenteDesde === null)) return undefined;
  return {
    chave: valor.chave,
    descricao: valor.descricao,
    tipo: valor.tipo,
    minimo: valor.minimo,
    maximo: valor.maximo,
    sensivel: valor.sensivel,
    caminho: valor.caminho,
    valor: valor.valor,
    vigenteDesde: valor.vigenteDesde,
    pedidoEmAberto: valor.pedidoEmAberto,
  };
}

/** { itens } de GET /central/parametros; chaves repetidas invalidam a lista. */
export function parametros(valor: unknown): ParametroVigente[] | undefined {
  const itens = envelope(valor, parametroVigente);
  if (itens === undefined) return undefined;
  return new Set(itens.map((p) => p.chave)).size === itens.length ? itens : undefined;
}

export function versaoParametro(valor: unknown): VersaoParametro | undefined {
  if (
    !ehObjeto(valor) ||
    !ehUuid(valor.id) ||
    !ehDecimal(valor.valor) ||
    !ehOrigemValor(valor.origem) ||
    !ehTextoOuNulo(valor.referenciaAlinhamento) ||
    !ehTexto(valor.motivo) ||
    !ehUuidOuNulo(valor.alteradoPor) ||
    !ehUuidOuNulo(valor.aprovadoPor) ||
    !ehUuidOuNulo(valor.alteracaoId) ||
    !ehInstante(valor.inicioVigencia) ||
    !ehInstanteOuNulo(valor.fimVigencia)
  ) {
    return undefined;
  }
  return {
    id: valor.id,
    valor: valor.valor,
    origem: valor.origem,
    referenciaAlinhamento: valor.referenciaAlinhamento,
    motivo: valor.motivo,
    alteradoPor: valor.alteradoPor,
    aprovadoPor: valor.aprovadoPor,
    alteracaoId: valor.alteracaoId,
    inicioVigencia: valor.inicioVigencia,
    fimVigencia: valor.fimVigencia,
  };
}

export function alteracaoParametroResumo(valor: unknown): AlteracaoParametroResumo | undefined {
  if (
    !ehObjeto(valor) ||
    !ehUuid(valor.id) ||
    !ehChaveParametro(valor.chave) ||
    !ehDecimal(valor.valorNovo) ||
    !ehDecimalOuNulo(valor.valorNaCriacao) ||
    !ehSituacaoPedido(valor.situacao) ||
    !ehUuid(valor.solicitadoPor) ||
    !ehInstante(valor.solicitadoEm) ||
    !ehUuidOuNulo(valor.decididoPor) ||
    !ehInstanteOuNulo(valor.decididoEm) ||
    !ehInstanteOuNulo(valor.inicioEfetivo)
  ) {
    return undefined;
  }
  // Coerência: só o pedido em aberto não tem decisão; só o aprovado tem início efetivo.
  if ((valor.situacao === 'solicitado') !== (valor.decididoEm === null)) return undefined;
  if (valor.situacao !== 'aprovado' && valor.inicioEfetivo !== null) return undefined;
  return {
    id: valor.id,
    chave: valor.chave,
    valorNovo: valor.valorNovo,
    valorNaCriacao: valor.valorNaCriacao,
    situacao: valor.situacao,
    solicitadoPor: valor.solicitadoPor,
    solicitadoEm: valor.solicitadoEm,
    decididoPor: valor.decididoPor,
    decididoEm: valor.decididoEm,
    inicioEfetivo: valor.inicioEfetivo,
  };
}

export function alteracaoParametroDetalhe(valor: unknown): AlteracaoParametroDetalhe | undefined {
  const resumo = alteracaoParametroResumo(valor);
  if (
    resumo === undefined ||
    !ehObjeto(valor) ||
    !ehTexto(valor.motivo) ||
    !ehTextoOuNulo(valor.referenciaAlinhamento) ||
    !ehTextoOuNulo(valor.motivoDecisao)
  ) {
    return undefined;
  }
  return {
    ...resumo,
    motivo: valor.motivo,
    referenciaAlinhamento: valor.referenciaAlinhamento,
    motivoDecisao: valor.motivoDecisao,
  };
}

/** 200 da alteração direta: a chave é EXATAMENTE a enviada. */
export function trocaDeValorParametro(
  valor: unknown,
  chaveEnviada: string,
): TrocaDeValorParametro | undefined {
  if (
    !ehObjeto(valor) ||
    valor.chave !== chaveEnviada ||
    !ehDecimal(valor.valor) ||
    !ehDecimalOuNulo(valor.valorAnterior) ||
    !ehInstante(valor.inicioVigencia) ||
    !ehUuid(valor.valorId)
  ) {
    return undefined;
  }
  return {
    chave: chaveEnviada,
    valor: valor.valor,
    valorAnterior: valor.valorAnterior,
    inicioVigencia: valor.inicioVigencia,
    valorId: valor.valorId,
  };
}

/** 201 do pedido: a chave é a enviada e a situação é "solicitado". */
export function pedidoParametroCriado(
  valor: unknown,
  chaveEnviada: string,
): PedidoParametroCriado | undefined {
  if (
    !ehObjeto(valor) ||
    !ehUuid(valor.id) ||
    valor.chave !== chaveEnviada ||
    !ehDecimal(valor.valorNovo) ||
    !ehDecimalOuNulo(valor.valorNaCriacao) ||
    valor.situacao !== 'solicitado'
  ) {
    return undefined;
  }
  return {
    id: valor.id,
    chave: chaveEnviada,
    valorNovo: valor.valorNovo,
    valorNaCriacao: valor.valorNaCriacao,
    situacao: 'solicitado',
  };
}

/** 200 da aprovação: o id é o do pedido enviado (sem diferença de caixa) e há o valor gravado. */
export function aprovacaoParametro(
  valor: unknown,
  idEnviado: string,
): AprovacaoParametro | undefined {
  if (!ehObjeto(valor) || !ehUuid(valor.id) || !ehChaveParametro(valor.chave)) return undefined;
  if (valor.id.toLowerCase() !== idEnviado.toLowerCase()) return undefined;
  const troca = trocaDeValorParametro(valor, valor.chave);
  return troca === undefined ? undefined : { ...troca, id: idEnviado.toLowerCase() };
}

// ---------------------------------------------------------------------------------------------
// Reajustes de taxa (etapa 9-1: a lista). Todo número é inteiro seguro (pontos-base ou
// contagem): um número com fração invalida a resposta, para que nada passe por float.
// ---------------------------------------------------------------------------------------------

export const ehSituacaoReajuste = umDe(SITUACOES_REAJUSTE);
const ehComponenteTaxa = umDe(COMPONENTES_TAXA);

/** UF como a API devolve (duas maiúsculas). */
const UF = /^[A-Z]{2}$/;
const ehUf = (valor: unknown): valor is string => ehTexto(valor) && UF.test(valor);

/** Percentual do reajuste: pontos-base inteiros de -5000 a 5000, diferente de 0 (0019). */
export const ehPercentualBp = (valor: unknown): valor is number =>
  typeof valor === 'number' &&
  Number.isSafeInteger(valor) &&
  valor !== 0 &&
  valor >= -5000 &&
  valor <= 5000;

/** Lista nula (= todos) ou lista em que cada item passa na guarda. */
function listaOuNula(
  valor: unknown,
  guarda: (item: unknown) => item is string,
): string[] | null | undefined {
  if (valor === null) return null;
  return lista(valor, (item) => (guarda(item) ? item : undefined));
}

export function escopoReajuste(valor: unknown): EscopoReajuste | undefined {
  if (
    !ehObjeto(valor) ||
    !ehBooleano(valor.incluiNacional) ||
    !ehBooleano(valor.incluiPontosBase)
  ) {
    return undefined;
  }
  const tiposParceiro = listaOuNula(valor.tiposParceiro, ehCodigo);
  const servicos = listaOuNula(valor.servicos, ehCodigo);
  const ufs = listaOuNula(valor.ufs, ehUf);
  const regioes = listaOuNula(valor.regioes, ehCodigo);
  const componentes = lista(valor.componentes, (item) =>
    ehComponenteTaxa(item) ? item : undefined,
  );
  if (
    tiposParceiro === undefined ||
    servicos === undefined ||
    ufs === undefined ||
    regioes === undefined ||
    componentes === undefined ||
    componentes.length === 0
  ) {
    return undefined;
  }
  return {
    tiposParceiro,
    servicos,
    ufs,
    regioes,
    incluiNacional: valor.incluiNacional,
    componentes,
    incluiPontosBase: valor.incluiPontosBase,
  };
}

export function reajusteResumo(valor: unknown): ReajusteResumo | undefined {
  if (
    !ehObjeto(valor) ||
    !ehUuid(valor.id) ||
    !ehSituacaoReajuste(valor.situacao) ||
    !(valor.percentualBp === null || ehPercentualBp(valor.percentualBp)) ||
    !ehUuid(valor.solicitadoPor) ||
    !ehInstante(valor.solicitadoEm) ||
    !ehUuidOuNulo(valor.decididoPor) ||
    !ehInstanteOuNulo(valor.decididoEm) ||
    !ehInstanteOuNulo(valor.inicioEfetivo) ||
    !(valor.regrasAfetadas === null || ehInteiro(valor.regrasAfetadas, 0))
  ) {
    return undefined;
  }
  const escopo = escopoReajuste(valor.escopo);
  if (escopo === undefined) return undefined;
  // Coerência: só o lote em aberto não tem decisão; só o aprovado tem início e regras afetadas.
  const emAberto = valor.situacao === 'solicitado';
  if (emAberto !== (valor.decididoEm === null) || emAberto !== (valor.decididoPor === null)) {
    return undefined;
  }
  const aprovado = valor.situacao === 'aprovado';
  if (aprovado !== (valor.inicioEfetivo !== null) || aprovado !== (valor.regrasAfetadas !== null)) {
    return undefined;
  }
  return {
    id: valor.id,
    situacao: valor.situacao,
    percentualBp: valor.percentualBp,
    escopo,
    solicitadoPor: valor.solicitadoPor,
    solicitadoEm: valor.solicitadoEm,
    decididoPor: valor.decididoPor,
    decididoEm: valor.decididoEm,
    inicioEfetivo: valor.inicioEfetivo,
    regrasAfetadas: valor.regrasAfetadas,
  };
}

// ---------------------------------------------------------------------------------------------
// Detalhe do reajuste (etapa 9-2a).
// ---------------------------------------------------------------------------------------------

const ehUnidadeTaxa = umDe(UNIDADES_TAXA);

/**
 * Regra gravada pela aprovação. Os valores são inteiros >= 0 (CHECK da 0010); em pontos-base, o
 * novo vai até 10000 (100%). Um valor negativo ou acima disso só existe na SIMULAÇÃO, nunca aqui.
 */
export function regraReajustada(valor: unknown): RegraReajustada | undefined {
  if (
    !ehObjeto(valor) ||
    !ehUuid(valor.regraId) ||
    !ehUuid(valor.regraOrigemId) ||
    !ehCodigo(valor.tipoParceiro) ||
    !ehCodigo(valor.servico) ||
    !(valor.uf === null || ehUf(valor.uf)) ||
    !ehComponenteTaxa(valor.componente) ||
    !ehUnidadeTaxa(valor.unidade) ||
    !ehInteiro(valor.valorBase, 0) ||
    !ehInteiro(valor.valorNovo, 0) ||
    !ehInstante(valor.inicioVigencia)
  ) {
    return undefined;
  }
  if (valor.unidade === 'pontos_base' && valor.valorNovo > 10000) return undefined;
  return {
    regraId: valor.regraId,
    regraOrigemId: valor.regraOrigemId,
    tipoParceiro: valor.tipoParceiro,
    servico: valor.servico,
    uf: valor.uf,
    componente: valor.componente,
    unidade: valor.unidade,
    valorBase: valor.valorBase,
    valorNovo: valor.valorNovo,
    inicioVigencia: valor.inicioVigencia,
  };
}

/** Limite copiado no pedido: inteiro de 100 a 5000 pontos-base (CHECK da 0019) ou nulo. */
const ehLimiteNaCriacao = (valor: unknown): valor is number | null =>
  valor === null || (ehInteiro(valor, 100) && valor <= 5000);

export function reajusteDetalhe(valor: unknown): ReajusteDetalhe | undefined {
  const resumo = reajusteResumo(valor);
  if (
    resumo === undefined ||
    !ehObjeto(valor) ||
    !ehTexto(valor.motivo) ||
    !ehTextoOuNulo(valor.motivoExcecao) ||
    !ehTextoOuNulo(valor.indiceReferencia) ||
    !ehLimiteNaCriacao(valor.limiteBpNaCriacao) ||
    !ehTextoOuNulo(valor.motivoDecisao)
  ) {
    return undefined;
  }
  const regras = lista(valor.regras, regraReajustada);
  if (regras === undefined) return undefined;
  // Coerência: só a aprovação cria regras (vw_reajuste_taxa_regra). Não se exige
  // regras.length === regrasAfetadas nem a mesma data de início: não conferido com dado real.
  if (resumo.situacao !== 'aprovado' && regras.length > 0) return undefined;
  return {
    ...resumo,
    motivo: valor.motivo,
    motivoExcecao: valor.motivoExcecao,
    indiceReferencia: valor.indiceReferencia,
    limiteBpNaCriacao: valor.limiteBpNaCriacao,
    motivoDecisao: valor.motivoDecisao,
    regras,
  };
}

// ---------------------------------------------------------------------------------------------
// Simulação do reajuste (etapa 9-2b; a 9-3a reaproveita).
// ---------------------------------------------------------------------------------------------

export const ehProblemaSimulacao = umDe(PROBLEMAS_SIMULACAO);
const ehSituacaoRegra = umDe(SITUACOES_REGRA);

/**
 * Uma regra simulada. Não é mais estrita que o banco: na regra "a definir" os valores vêm 0
 * (regra_taxa.valor NOT NULL com CHECK situacao = 'definido' OR valor = 0, 0010:80 e 0010:100),
 * e o valor novo pode ser negativo ou passar de 10000 pb (é a simulação que aponta o problema).
 * Coerências conferidas, todas do próprio SQL (reajuste_calculo, 0015:270-278):
 * - problema a_definir se e só se a situação é a_definir (1º ramo do CASE: situacao <> 'definido');
 * - acima_10000_pb só em pontos-base (ramo `a.unidade = 'pontos_base' AND a.novo > 10000`);
 * - sem_alteracao só com o valor novo igual ao atual (ramo `a.novo = a.valor`, 0015:277).
 */
export function itemSimulacao(valor: unknown): ItemSimulacao | undefined {
  if (
    !ehObjeto(valor) ||
    !ehUuid(valor.regraId) ||
    !ehCodigo(valor.tipoParceiro) ||
    !ehCodigo(valor.servico) ||
    !(valor.uf === null || ehUf(valor.uf)) ||
    !ehComponenteTaxa(valor.componente) ||
    !ehUnidadeTaxa(valor.unidade) ||
    !ehSituacaoRegra(valor.situacao) ||
    !ehInstante(valor.inicioVigencia) ||
    !ehInstanteOuNulo(valor.fimVigencia) ||
    !ehInteiro(valor.valorAtual, 0) ||
    !ehInteiro(valor.valorNovo, Number.MIN_SAFE_INTEGER) ||
    !(valor.problema === null || ehProblemaSimulacao(valor.problema))
  ) {
    return undefined;
  }
  if ((valor.situacao === 'a_definir') !== (valor.problema === 'a_definir')) return undefined;
  if (valor.problema === 'acima_10000_pb' && valor.unidade !== 'pontos_base') return undefined;
  if (valor.problema === 'sem_alteracao' && valor.valorNovo !== valor.valorAtual) return undefined;
  return {
    regraId: valor.regraId,
    tipoParceiro: valor.tipoParceiro,
    servico: valor.servico,
    uf: valor.uf,
    componente: valor.componente,
    unidade: valor.unidade,
    situacao: valor.situacao,
    inicioVigencia: valor.inicioVigencia,
    fimVigencia: valor.fimVigencia,
    valorAtual: valor.valorAtual,
    valorNovo: valor.valorNovo,
    problema: valor.problema,
  };
}

/** Região (ler_regioes, 0024): código, nome e ao menos uma UF, sem repetir. */
export function regiao(valor: unknown): Regiao | undefined {
  if (!ehObjeto(valor) || !ehCodigo(valor.codigo) || !ehTexto(valor.nome) || valor.nome === '') {
    return undefined;
  }
  const ufs = lista(valor.ufs, (item) => (ehUf(item) ? item : undefined));
  if (ufs === undefined || ufs.length === 0 || new Set(ufs).size !== ufs.length) return undefined;
  return { codigo: valor.codigo, nome: valor.nome, ufs };
}

/** { "itens": [...] }: uma região inválida invalida a lista. */
export function regioes(valor: unknown): Regiao[] | undefined {
  return envelope(valor, regiao);
}

/**
 * 201 do pedido de reajuste (9-3b): id UUID (em minúsculas), o MESMO percentual enviado, o limite
 * copiado no pedido entre 100 e 5000 pb (CHECK da 0019:43) e acimaDoLimite coerente com eles.
 */
export function reajusteCriado(valor: unknown, percentualBp: number): ReajusteCriado | undefined {
  if (!ehObjeto(valor) || !ehUuid(valor.id)) return undefined;
  const { limiteBpNaCriacao, acimaDoLimite } = valor;
  if (valor.percentualBp !== percentualBp || !ehPercentualBp(percentualBp)) return undefined;
  if (!ehInteiro(limiteBpNaCriacao, 100) || limiteBpNaCriacao > 5000) return undefined;
  if (!ehBooleano(acimaDoLimite)) return undefined;
  if (acimaDoLimite !== Math.abs(percentualBp) > limiteBpNaCriacao) return undefined;
  return { id: valor.id.toLowerCase(), percentualBp, limiteBpNaCriacao, acimaDoLimite };
}

/**
 * 200 da aprovação do lote (9-4a): o id é o do lote enviado (sem diferença de caixa), ao menos uma
 * regra afetada (o banco recusa o escopo vazio, SC019), o instante e as regras gravadas, cada uma
 * pela guarda do detalhe. Como no detalhe (D18), NÃO se exige regras.length === regrasAfetadas nem
 * a mesma data de início em todas: não conferido com dado real.
 */
export function aprovacaoReajuste(
  valor: unknown,
  idEnviado: string,
): AprovacaoReajuste | undefined {
  if (
    !ehObjeto(valor) ||
    !ehUuid(valor.id) ||
    valor.id.toLowerCase() !== idEnviado.toLowerCase() ||
    !ehInteiro(valor.regrasAfetadas, 1) ||
    !ehInstante(valor.inicioEfetivo)
  ) {
    return undefined;
  }
  const regras = lista(valor.regras, regraReajustada);
  if (regras === undefined) return undefined;
  return {
    id: idEnviado.toLowerCase(),
    regrasAfetadas: valor.regrasAfetadas,
    inicioEfetivo: valor.inicioEfetivo,
    regras,
  };
}

/** Limite vigente: nulo (parâmetro sem valor) ou inteiro >= 1 pontos-base. */
export function simulacaoReajuste(valor: unknown): SimulacaoReajuste | undefined {
  if (!ehObjeto(valor)) return undefined;
  const { limiteVariacaoBp } = valor;
  if (!(limiteVariacaoBp === null || ehInteiro(limiteVariacaoBp, 1))) return undefined;
  const itens = lista(valor.itens, itemSimulacao);
  if (itens === undefined) return undefined;
  return { limiteVariacaoBp, itens };
}
