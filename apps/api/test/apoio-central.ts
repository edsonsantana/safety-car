// Apoio aos testes da Central: chaves RSA locais, tokens no formato do Keycloak e banco falso.
// Valores fictícios: subs e ids 00000000-…, nenhum e-mail real.
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  type JWTPayload,
  type JWTVerifyGetKey,
  SignJWT,
} from 'jose';

import { construirApp } from '../src/app.ts';
import { criarVerificadorKeycloak, type VerificadorToken } from '../src/autenticacao.ts';
import type { BancoCentral, PermissaoVigente } from '../src/central/banco.ts';
import type {
  AlteracaoDetalhe,
  EntradaValor,
  FiltroAlteracoes,
  ParametroVigente,
  VersaoParametro,
} from '../src/central/parametros.ts';
import type {
  DefinicaoDetalhe,
  FiltroDefinicoes,
  ItemDefinicao,
  PedidoDefinicao,
  Regiao,
  SimulacaoDefinicao,
} from '../src/central/definicao.ts';
import type {
  FiltroReajustes,
  OperadorDetalhe,
  Pagina,
  Paginacao,
  PermissaoCatalogo,
  ReajusteDetalhe,
  UsuarioSemOperador,
} from '../src/central/leituras.ts';
import type { EntradaPermissao, Recusa, Resultado } from '../src/central/escritas.ts';
import type { Limites } from '../src/central/limite.ts';
import type {
  DecisaoEntrada,
  PedidoCriado,
  PedidoReajuste,
  Simulacao,
  SimulacaoEntrada,
} from '../src/central/reajuste.ts';
import { bancoOk, LogCapturado, verificadorRecusaTudo } from './apoio.ts';

export const ISSUER = 'http://localhost:8180/realms/safetycar-dev';
export const AUDIENCE = 'safetycar-api';
export const CLIENT_WEB = 'safetycar-web';
export const CLIENT_CENTRAL = 'safetycar-central';
/** acr do nível 2 (senha + OTP), como vem no token real do client da Central. */
export const ACR_NIVEL_2 = 'otp';
export const OTP_RECENTE_S = 600;

export const uuidTeste = (n: number) =>
  `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

type ChavePrivada = Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];

export interface Chaves {
  privada: ChavePrivada;
  publicas: JWTVerifyGetKey;
}

export async function gerarChaves(): Promise<Chaves> {
  const par = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(par.publicKey)), kid: 'chave-teste', alg: 'RS256' };
  return { privada: par.privateKey, publicas: createLocalJWKSet({ keys: [jwk] }) };
}

/**
 * Token de acesso da Central (typ Bearer, azp da Central, acr de nível 2, auth_time de agora).
 * As claims passadas sobrescrevem as padrão; valor undefined remove a claim.
 */
export async function tokenCentral(
  chaves: Chaves,
  sub: string,
  claims: JWTPayload = {},
  agoraMs: number = Date.now(),
): Promise<string> {
  const agora = Math.floor(agoraMs / 1000);
  const payload: JWTPayload = {
    typ: 'Bearer',
    azp: CLIENT_CENTRAL,
    iss: ISSUER,
    aud: [AUDIENCE],
    sub,
    iat: agora,
    exp: agora + 300,
    acr: ACR_NIVEL_2,
    amr: ['pwd', 'otp'],
    auth_time: agora,
    ...claims,
  };
  for (const [chave, valor] of Object.entries(payload)) {
    if (valor === undefined) Reflect.deleteProperty(payload, chave);
  }
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'RS256', kid: 'chave-teste', typ: 'JWT' })
    .sign(chaves.privada);
}

/** Verificador da Central com as chaves locais. */
export function verificadorCentral(chaves: Chaves): VerificadorToken {
  return criarVerificadorKeycloak({
    issuer: ISSUER,
    audience: AUDIENCE,
    azp: CLIENT_CENTRAL,
    chaves: chaves.publicas,
  });
}

export interface OpcoesMontagem {
  chaves: Chaves;
  banco: BancoCentral;
  agora?: () => number;
  limites?: Limites;
}

/** App com o módulo da Central, log capturado em nível trace (para conferir o que vaza). */
export function montarAppCentral(opcoes: OpcoesMontagem) {
  const log = new LogCapturado();
  const app = construirApp({
    banco: bancoOk(),
    verificadorToken: verificadorRecusaTudo,
    nivelLog: 'trace',
    destinoLog: log,
    central: {
      banco: opcoes.banco,
      verificador: verificadorCentral(opcoes.chaves),
      acr: ACR_NIVEL_2,
      otpRecenteSegundos: OTP_RECENTE_S,
      ...(opcoes.agora === undefined ? {} : { agora: opcoes.agora }),
      ...(opcoes.limites === undefined ? {} : { limites: opcoes.limites }),
    },
  });
  return { app, log };
}

/** Ids que o banco falso devolve nas escritas. */
export const ID_CONCESSAO_FALSA = uuidTeste(0xc0c);
export const ID_REVOGACAO_FALSA = uuidTeste(0xc0d);
export const ID_REAJUSTE_FALSO = uuidTeste(0xc0e);
export const ID_DEFINICAO_FALSA = uuidTeste(0xc0f);
export const ID_ALTERACAO_FALSA = uuidTeste(0xc10);
export const ID_VALOR_FALSO = uuidTeste(0xc11);

export const corpoErro = (resposta: { body: string }) =>
  (JSON.parse(resposta.body) as { erro: { codigo: string; mensagem: string } }).erro;

export interface Operador {
  ator: string;
  permissoes: PermissaoVigente[];
}

/** Catálogo fictício no formato de permissao_central. */
export const CATALOGO_FALSO: PermissaoCatalogo[] = [
  {
    codigo: 'aprovar_reajuste_taxa',
    nome: 'Aprovar tarifa',
    descricao: null,
    sensivel: true,
    ativo: true,
  },
  {
    codigo: 'conceder_permissao',
    nome: 'Administrar permissões',
    descricao: null,
    sensivel: true,
    ativo: true,
  },
  {
    codigo: 'solicitar_reajuste_taxa',
    nome: 'Solicitar reajuste',
    descricao: null,
    sensivel: false,
    ativo: true,
  },
];

function paginar<T>(todos: T[], { pagina, limite }: Paginacao): Pagina<T> {
  const inicio = (pagina - 1) * limite;
  return { pagina, limite, total: todos.length, itens: todos.slice(inicio, inicio + limite) };
}

const resumo = <T extends object, K extends keyof T>(item: T, fora: K[]): Omit<T, K> =>
  Object.fromEntries(Object.entries(item).filter(([k]) => !fora.includes(k as K))) as Omit<T, K>;

/**
 * Banco da Central falso: sub → operador; conta as chamadas de registrarAcesso. As leituras vêm
 * de listas em memória (operadoresCadastrados, reajustesCadastrados), com a mesma ordem e a
 * mesma paginação do banco real; `leituras` registra cada leitura feita (para provar que um
 * 403 não chega a consultar nada).
 */
export class BancoCentralFalso implements BancoCentral {
  readonly operadores: Map<string, Operador>;
  readonly acessos: string[] = [];
  readonly leituras: string[] = [];
  catalogo: PermissaoCatalogo[] = CATALOGO_FALSO;
  operadoresCadastrados: OperadorDetalhe[] = [];
  reajustesCadastrados: ReajusteDetalhe[] = [];
  /** Se definido, registrarAcesso falha com este erro. */
  falhaRegistro: Error | undefined;
  /** Se definido, toda leitura falha com este erro. */
  falhaLeitura: Error | undefined;

  constructor(operadores = new Map<string, Operador>()) {
    this.operadores = operadores;
  }

  #porAtor(ator: string): Operador | undefined {
    return [...this.operadores.values()].find((o) => o.ator === ator);
  }

  atorPorSub(sub: string) {
    return Promise.resolve(this.operadores.get(sub)?.ator);
  }

  temPermissao(ator: string, permissao: string) {
    return Promise.resolve(
      this.#porAtor(ator)?.permissoes.some((p) => p.codigo === permissao) ?? false,
    );
  }

  permissoesVigentes(ator: string) {
    return Promise.resolve(this.#porAtor(ator)?.permissoes ?? []);
  }

  registrarAcesso(ator: string) {
    if (this.falhaRegistro !== undefined) return Promise.reject(this.falhaRegistro);
    this.acessos.push(ator);
    return Promise.resolve();
  }

  /** Ator de cada leitura, na ordem (as funções ler_* da 0022 recebem o ator). */
  readonly atoresLeitura: string[] = [];

  #ler<T>(nome: string, ator: string, valor: () => T): Promise<T> {
    this.leituras.push(nome);
    this.atoresLeitura.push(ator);
    if (this.falhaLeitura !== undefined) return Promise.reject(this.falhaLeitura);
    return Promise.resolve(valor());
  }

  catalogoPermissoes(ator: string) {
    return this.#ler('catalogoPermissoes', ator, () => this.catalogo);
  }

  listarOperadores(ator: string, paginacao: Paginacao) {
    return this.#ler('listarOperadores', ator, () => {
      const ordenados = [...this.operadoresCadastrados].sort(
        (a, b) => a.criadoEm.localeCompare(b.criadoEm) || a.id.localeCompare(b.id),
      );
      return paginar(
        ordenados.map((o) => resumo(o, ['permissoes'])),
        paginacao,
      );
    });
  }

  operador(ator: string, id: string) {
    return this.#ler('operador', ator, () => this.operadoresCadastrados.find((o) => o.id === id));
  }

  listarReajustes(ator: string, filtro: FiltroReajustes) {
    return this.#ler('listarReajustes', ator, () => {
      const filtrados = this.reajustesCadastrados
        .filter((r) => filtro.situacao === undefined || r.situacao === filtro.situacao)
        .filter(
          (r) => filtro.de === undefined || Date.parse(r.solicitadoEm) >= Date.parse(filtro.de),
        )
        .filter(
          (r) => filtro.ate === undefined || Date.parse(r.solicitadoEm) < Date.parse(filtro.ate),
        )
        .sort((a, b) => b.solicitadoEm.localeCompare(a.solicitadoEm) || b.id.localeCompare(a.id));
      return paginar(
        filtrados.map((r) =>
          resumo(r, [
            'motivo',
            'motivoExcecao',
            'indiceReferencia',
            'limiteBpNaCriacao',
            'motivoDecisao',
            'regras',
          ]),
        ),
        filtro,
      );
    });
  }

  /** Usuários da Central que ainda não são operadores (GET /central/usuarios/sem-operador). */
  usuariosSemOperador: UsuarioSemOperador[] = [];

  listarUsuariosSemOperador(ator: string, paginacao: Paginacao) {
    return this.#ler('listarUsuariosSemOperador', ator, () =>
      paginar(this.usuariosSemOperador, paginacao),
    );
  }

  reajuste(ator: string, id: string) {
    return this.#ler('reajuste', ator, () => this.reajustesCadastrados.find((r) => r.id === id));
  }

  /** Escritas pedidas, com os argumentos (para conferir ator, motivo já aparado etc.). */
  readonly escritas: { nome: string; entrada: Record<string, unknown> }[] = [];
  /** Se definido para uma escrita, ela devolve esta recusa ou falha com este erro. */
  readonly respostasEscrita = new Map<string, Recusa | Error>();

  #escrever<T>(nome: string, entrada: object, valor: T): Promise<Resultado<T>> {
    this.escritas.push({ nome, entrada: { ...entrada } });
    const resposta = this.respostasEscrita.get(nome);
    if (resposta instanceof Error) return Promise.reject(resposta);
    if (resposta !== undefined) return Promise.resolve({ ok: false, recusa: resposta });
    return Promise.resolve({ ok: true, valor });
  }

  concederPermissao(entrada: EntradaPermissao) {
    return this.#escrever('concederPermissao', entrada, { concessaoId: ID_CONCESSAO_FALSA });
  }

  revogarPermissao(entrada: EntradaPermissao) {
    return this.#escrever('revogarPermissao', entrada, { revogacaoId: ID_REVOGACAO_FALSA });
  }

  definirOperadorAtivo(entrada: {
    ator: string;
    operador: string;
    ativo: boolean;
    motivo: string;
  }) {
    return this.#escrever('definirOperadorAtivo', entrada, undefined);
  }

  definirStatusUsuario(entrada: { ator: string; usuario: string; status: string; motivo: string }) {
    return this.#escrever('definirStatusUsuario', entrada, undefined);
  }

  cadastrarOperador(entrada: { ator: string; usuario: string; motivo: string }) {
    return this.#escrever('cadastrarOperador', entrada, undefined);
  }

  /** Se definido, solicitarReajuste e as simulações falham com este erro. */
  falhaReajuste: Error | undefined;

  solicitarReajuste(pedido: PedidoReajuste): Promise<PedidoCriado> {
    this.escritas.push({ nome: 'solicitarReajuste', entrada: { ...pedido } });
    if (this.falhaReajuste !== undefined) return Promise.reject(this.falhaReajuste);
    return Promise.resolve({
      id: ID_REAJUSTE_FALSO,
      percentualBp: pedido.percentualBp,
      limiteBpNaCriacao: 2000,
      acimaDoLimite: Math.abs(pedido.percentualBp) > 2000,
    });
  }

  aprovarReajuste(entrada: DecisaoEntrada) {
    return this.#escrever('aprovarReajuste', entrada, {
      id: entrada.id,
      regrasAfetadas: 1,
      inicioEfetivo: '2026-11-30T12:00:00.000Z',
      regras: [],
    });
  }

  rejeitarReajuste(entrada: DecisaoEntrada) {
    return this.#escrever('rejeitarReajuste', entrada, undefined);
  }

  cancelarReajuste(entrada: DecisaoEntrada) {
    return this.#escrever('cancelarReajuste', entrada, undefined);
  }

  simularReajuste(entrada: SimulacaoEntrada): Promise<Simulacao> {
    this.leituras.push('simularReajuste');
    this.simulacoes.push({ ...entrada });
    if (this.falhaReajuste !== undefined) return Promise.reject(this.falhaReajuste);
    return Promise.resolve({ limiteVariacaoBp: 2000, itens: [] });
  }

  simularLote(ator: string, id: string): Promise<Simulacao> {
    this.leituras.push('simularLote');
    this.simulacoes.push({ ator, id });
    if (this.falhaReajuste !== undefined) return Promise.reject(this.falhaReajuste);
    return Promise.resolve({ limiteVariacaoBp: 2000, itens: [] });
  }

  // --- Definição da primeira tarifa (etapa 6b) ---

  /** Lotes de definição para as leituras (lista e detalhe). */
  definicoesCadastradas: DefinicaoDetalhe[] = [];
  /** Se definido, solicitarDefinicao e as simulações de definição falham com este erro. */
  falhaDefinicao: Error | undefined;

  solicitarDefinicao(pedido: PedidoDefinicao) {
    this.escritas.push({ nome: 'solicitarDefinicao', entrada: { ...pedido } });
    if (this.falhaDefinicao !== undefined) return Promise.reject(this.falhaDefinicao);
    return Promise.resolve({
      id: ID_DEFINICAO_FALSA,
      situacao: 'solicitado' as const,
      itens: pedido.itens.length,
    });
  }

  aprovarDefinicao(entrada: DecisaoEntrada) {
    return this.#escrever('aprovarDefinicao', entrada, {
      id: entrada.id,
      regrasAfetadas: 1,
      inicioEfetivo: '2026-12-01T12:00:00.000Z',
      regras: [],
    });
  }

  rejeitarDefinicao(entrada: DecisaoEntrada) {
    return this.#escrever('rejeitarDefinicao', entrada, undefined);
  }

  cancelarDefinicao(entrada: DecisaoEntrada) {
    return this.#escrever('cancelarDefinicao', entrada, undefined);
  }

  simularDefinicao(entrada: { ator: string; itens: ItemDefinicao[] }): Promise<SimulacaoDefinicao> {
    this.leituras.push('simularDefinicao');
    this.simulacoes.push({ ...entrada });
    if (this.falhaDefinicao !== undefined) return Promise.reject(this.falhaDefinicao);
    return Promise.resolve({ itens: [] });
  }

  simularLoteDefinicao(ator: string, id: string): Promise<SimulacaoDefinicao> {
    this.leituras.push('simularLoteDefinicao');
    this.simulacoes.push({ ator, id });
    if (this.falhaDefinicao !== undefined) return Promise.reject(this.falhaDefinicao);
    return Promise.resolve({ itens: [] });
  }

  listarDefinicoes(ator: string, filtro: FiltroDefinicoes) {
    return this.#ler('listarDefinicoes', ator, () => {
      const filtrados = this.definicoesCadastradas
        .filter((d) => filtro.situacao === undefined || d.situacao === filtro.situacao)
        .sort((a, b) => b.solicitadoEm.localeCompare(a.solicitadoEm) || b.id.localeCompare(a.id));
      return paginar(
        filtrados.map((d) => resumo(d, ['motivo', 'motivoDecisao', 'itensGravados', 'regras'])),
        filtro,
      );
    });
  }

  definicao(ator: string, id: string) {
    return this.#ler('definicao', ator, () => this.definicoesCadastradas.find((d) => d.id === id));
  }

  /** Regiões para GET /central/regioes (0024). */
  regioes: Regiao[] = [];

  listarRegioes(ator: string) {
    return this.#ler('listarRegioes', ator, () => this.regioes);
  }

  // --- Parâmetros (etapa 6c) ---

  /** Parâmetros para a lista (GET /central/parametros). */
  parametros: ParametroVigente[] = [];
  /** Histórico por chave; chave ausente = parâmetro desconhecido (404). */
  historicos = new Map<string, VersaoParametro[]>();
  /** Pedidos de alteração para as leituras. */
  alteracoesCadastradas: AlteracaoDetalhe[] = [];

  listarParametros(ator: string) {
    return this.#ler('listarParametros', ator, () => this.parametros);
  }

  historicoParametro(ator: string, chave: string, paginacao: Paginacao) {
    return this.#ler('historicoParametro', ator, () => {
      const versoes = this.historicos.get(chave);
      return versoes === undefined ? undefined : paginar(versoes, paginacao);
    });
  }

  listarAlteracoes(ator: string, filtro: FiltroAlteracoes) {
    return this.#ler('listarAlteracoes', ator, () =>
      paginar(
        this.alteracoesCadastradas
          .filter((a) => filtro.situacao === undefined || a.situacao === filtro.situacao)
          .filter((a) => filtro.chave === undefined || a.chave === filtro.chave)
          .map((a) => resumo(a, ['motivo', 'referenciaAlinhamento', 'motivoDecisao'])),
        filtro,
      ),
    );
  }

  alteracao(ator: string, id: string) {
    return this.#ler('alteracao', ator, () => this.alteracoesCadastradas.find((a) => a.id === id));
  }

  alterarParametro(entrada: EntradaValor) {
    return this.#escrever('alterarParametro', entrada, {
      chave: entrada.chave,
      valor: entrada.valor,
      valorAnterior: '30',
      inicioVigencia: '2026-12-01T12:00:00.000Z',
      valorId: ID_VALOR_FALSO,
    });
  }

  solicitarAlteracao(entrada: EntradaValor) {
    return this.#escrever('solicitarAlteracao', entrada, {
      id: ID_ALTERACAO_FALSA,
      chave: entrada.chave,
      valorNovo: entrada.valor,
      valorNaCriacao: '20',
      situacao: 'solicitado' as const,
    });
  }

  aprovarAlteracao(entrada: DecisaoEntrada) {
    return this.#escrever('aprovarAlteracao', entrada, {
      id: entrada.id,
      chave: 'limite_variacao_reajuste',
      valor: '25',
      valorAnterior: '20',
      inicioVigencia: '2026-12-01T12:00:00.000Z',
      valorId: ID_VALOR_FALSO,
    });
  }

  rejeitarAlteracao(entrada: DecisaoEntrada) {
    return this.#escrever('rejeitarAlteracao', entrada, undefined);
  }

  cancelarAlteracao(entrada: DecisaoEntrada) {
    return this.#escrever('cancelarAlteracao', entrada, undefined);
  }

  /** Entradas das simulações (não são escritas). */
  readonly simulacoes: Record<string, unknown>[] = [];

  encerrar() {
    return Promise.resolve();
  }
}
