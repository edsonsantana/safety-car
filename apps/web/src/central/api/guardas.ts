import {
  type ConcessaoCriada,
  type ConcessaoOperador,
  type Eu,
  type OperadorCadastrado,
  type OperadorDetalhe,
  type OperadorResumo,
  type Pagina,
  type PermissaoCatalogo,
  type PermissaoVigente,
  type RevogacaoCriada,
  STATUS_USUARIO,
  type StatusUsuario,
  type UsuarioSemOperador,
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
const ehInstante = (valor: unknown): valor is string =>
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
