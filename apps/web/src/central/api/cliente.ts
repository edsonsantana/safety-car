import { API_BASE } from '../../api/config.ts';
import { validarIndice } from '../formularios/indiceReferencia.ts';
import { validarMotivo } from '../formularios/motivo.ts';
import { CODIGOS_LOCAIS, type ErroCentral } from './erros.ts';
import * as guardas from './guardas.ts';
import { STATUS_ALTERAVEIS } from './tipos.ts';
import type {
  AlteracaoParametroDetalhe,
  AlteracaoParametroResumo,
  AprovacaoParametro,
  AprovacaoReajuste,
  ConcessaoCriada,
  EncerramentoPedido,
  EncerramentoReajuste,
  Eu,
  OperadorCadastrado,
  OperadorDetalhe,
  OperadorResumo,
  Pagina,
  Paginacao,
  ParametroVigente,
  PedidoParametroCriado,
  PermissaoCatalogo,
  PermissaoVigente,
  ReajusteDetalhe,
  ReajusteResumo,
  RevogacaoCriada,
  CorpoPedidoReajuste,
  CorpoSimulacaoReajuste,
  ReajusteCriado,
  Regiao,
  SimulacaoReajuste,
  FiltroAlteracoesParametro,
  FiltroReajustes,
  NovoValorParametro,
  StatusAlteravel,
  TrocaDeValorParametro,
  UsuarioSemOperador,
  VersaoParametro,
} from './tipos.ts';

export type Resultado<T> = { ok: true; valor: T } | { ok: false; erro: ErroCentral };

export interface OpcoesClienteCentral {
  /** Token de acesso atual do client safetycar-central, só em memória. */
  obterToken: () => string | undefined;
  /**
   * Renovação silenciosa (refresh token ou iframe). Chamada no máximo UMA vez por requisição,
   * só num 401 de token (nao_autenticado, token_invalido). Devolve o token novo ou undefined.
   */
  renovarToken?: () => Promise<string | undefined>;
  /** Base da API (padrão: VITE_API_BASE ou "/api", pelo proxy do Vite). */
  base?: string;
  tempoLimiteMs?: number;
  /** Para os testes; padrão: o fetch global. */
  fetch?: typeof fetch;
}

/** Chamadas da primeira entrega. `sinal` cancela (o cancelamento é relançado, não vira erro). */
export interface ClienteCentral {
  eu: (sinal?: AbortSignal) => Promise<Resultado<Eu>>;
  /**
   * POST /central/sessao (204): grava o último acesso, uma vez por login. Não é ★ e não tem
   * corpo; a API ignora a repetição do mesmo login.
   */
  registrarSessao: (sinal?: AbortSignal) => Promise<Resultado<undefined>>;
  permissoes: (sinal?: AbortSignal) => Promise<Resultado<PermissaoVigente[]>>;
  catalogo: (sinal?: AbortSignal) => Promise<Resultado<PermissaoCatalogo[]>>;
  /** Exige conceder_permissao na API; a tela só chama se o menu mostrou. */
  operadores: (
    paginacao: Paginacao,
    sinal?: AbortSignal,
  ) => Promise<Resultado<Pagina<OperadorResumo>>>;
  operador: (id: string, sinal?: AbortSignal) => Promise<Resultado<OperadorDetalhe>>;
  /**
   * ★ POST /central/usuarios/:id/permissoes {codigo, motivo} → 201 {concessaoId, codigo}.
   * Exige conceder_permissao e OTP recente: sem ele, 401 otp_recente_exigido, que volta para a
   * tela (a renovação de token NÃO resolve). O motivo só vai no corpo (nunca na URL nem no log).
   */
  concederPermissao: (
    id: string,
    pedido: { codigo: string; motivo: string },
    sinal?: AbortSignal,
  ) => Promise<Resultado<ConcessaoCriada>>;
  /**
   * ★ POST /central/usuarios/:id/permissoes/:codigo/revogacao {motivo} → 201 {revogacaoId,
   * codigo}. Exige conceder_permissao e OTP recente. Revogar a própria permissão é permitido
   * pelo banco (só reduz poder); a tela avisa e pede ciência.
   */
  revogarPermissao: (
    id: string,
    codigo: string,
    pedido: { motivo: string },
    sinal?: AbortSignal,
  ) => Promise<Resultado<RevogacaoCriada>>;
  /**
   * ★ POST /central/usuarios/:id/desativacao ou /ativacao {motivo} → 204, sem corpo.
   * Sobre si mesmo, o banco recusa (SC017); a tela nem oferece.
   */
  definirOperadorAtivo: (
    id: string,
    ativo: boolean,
    pedido: { motivo: string },
    sinal?: AbortSignal,
  ) => Promise<Resultado<undefined>>;
  /**
   * ★ PUT /central/usuarios/:id/status {status, motivo} → 204, sem corpo. Só para operadores; a
   * própria conta o banco recusa (SC017) e a tela nem oferece.
   */
  definirStatusUsuario: (
    id: string,
    pedido: { status: StatusAlteravel; motivo: string },
    sinal?: AbortSignal,
  ) => Promise<Resultado<undefined>>;
  /** GET /central/usuarios/sem-operador: usuários da Central que ainda não são operadores. */
  usuariosSemOperador: (
    paginacao: Paginacao,
    sinal?: AbortSignal,
  ) => Promise<Resultado<Pagina<UsuarioSemOperador>>>;
  /**
   * ★ POST /central/usuarios/:id/operador {motivo} → 201 {id}. Irreversível (só se desfaz
   * desativando o operador).
   */
  cadastrarOperador: (
    id: string,
    pedido: { motivo: string },
    sinal?: AbortSignal,
  ) => Promise<Resultado<OperadorCadastrado>>;

  // Parâmetros (etapa 8a). O valor vai e volta como TEXTO decimal, nunca number.
  /**
   * GET /central/parametros: catálogo ativo com o valor de agora. A API aceita também quem pede
   * ou aprova reajuste, mas a tela "Parâmetros" só aparece para administrar_parametros ou
   * aprovar_alteracao_parametro (menu.ts).
   */
  parametros: (sinal?: AbortSignal) => Promise<Resultado<ParametroVigente[]>>;
  /** GET /central/parametros/:chave/historico (versões do valor, com o motivo). */
  historicoParametro: (
    chave: string,
    paginacao: Paginacao,
    sinal?: AbortSignal,
  ) => Promise<Resultado<Pagina<VersaoParametro>>>;
  /** GET /central/parametro-alteracoes (pedidos, do mais recente para o mais antigo). */
  alteracoesParametro: (
    filtro: FiltroAlteracoesParametro,
    sinal?: AbortSignal,
  ) => Promise<Resultado<Pagina<AlteracaoParametroResumo>>>;
  /** GET /central/parametro-alteracoes/:id (com os motivos). */
  alteracaoParametro: (
    id: string,
    sinal?: AbortSignal,
  ) => Promise<Resultado<AlteracaoParametroDetalhe>>;
  /** ★ PUT /central/parametros/:chave → 200 com o valor gravado (parâmetro COMUM). */
  alterarParametro: (
    chave: string,
    pedido: NovoValorParametro,
    sinal?: AbortSignal,
  ) => Promise<Resultado<TrocaDeValorParametro>>;
  /** ★ POST /central/parametro-alteracoes → 201 (parâmetro SENSÍVEL: pedido). */
  solicitarAlteracaoParametro: (
    chave: string,
    pedido: NovoValorParametro,
    sinal?: AbortSignal,
  ) => Promise<Resultado<PedidoParametroCriado>>;
  /**
   * ★ POST /central/parametro-alteracoes/:id/aprovacao {motivo} → 200 COM corpo (o valor
   * gravado). Exige aprovar_alteracao_parametro; quem pediu nunca aprova (SC017).
   */
  aprovarAlteracaoParametro: (
    id: string,
    pedido: { motivo: string },
    sinal?: AbortSignal,
  ) => Promise<Resultado<AprovacaoParametro>>;
  /**
   * ★ POST /central/parametro-alteracoes/:id/rejeicao (aprovar_alteracao_parametro) ou
   * /cancelamento (administrar_parametros) {motivo} → 204, sem corpo.
   */
  encerrarAlteracaoParametro: (
    id: string,
    como: EncerramentoPedido,
    pedido: { motivo: string },
    sinal?: AbortSignal,
  ) => Promise<Resultado<undefined>>;

  // Reajustes de taxa (etapa 9-1: só a lista; o detalhe, as simulações, as regiões e as
  // escritas entram nas subetapas que as usam).
  /**
   * GET /central/reajustes (lotes, do mais recente para o mais antigo). Exige
   * solicitar_reajuste_taxa ou aprovar_reajuste_taxa; o percentual vem em pontos-base inteiros.
   */
  reajustes: (
    filtro: FiltroReajustes,
    sinal?: AbortSignal,
  ) => Promise<Resultado<Pagina<ReajusteResumo>>>;
  /** GET /central/reajustes/:id (etapa 9-2a): com os motivos e, no aprovado, as regras gravadas. */
  reajuste: (id: string, sinal?: AbortSignal) => Promise<Resultado<ReajusteDetalhe>>;
  /**
   * GET /central/reajustes/:id/simulacao (etapa 9-2b): o lote com as regras DE AGORA. Só
   * leitura, sem OTP recente. A API aceita lote já decidido; a tela só oferece no em aberto.
   */
  simularLote: (id: string, sinal?: AbortSignal) => Promise<Resultado<SimulacaoReajuste>>;
  /**
   * POST /central/reajustes/simulacao (etapa 9-3a): o escopo de um NOVO reajuste com as regras
   * de agora. Só leitura: sem OTP recente, no limite de leitura da API. Chave ausente no corpo =
   * "todos"; nunca null nem lista vazia (a API recusa). Escopo vazio volta 200 com itens [].
   */
  simularReajuste: (
    corpo: CorpoSimulacaoReajuste,
    sinal?: AbortSignal,
  ) => Promise<Resultado<SimulacaoReajuste>>;
  /** GET /central/regioes (etapa 9-3a): as regiões do IBGE com as UFs, atalho do escopo. */
  regioes: (sinal?: AbortSignal) => Promise<Resultado<Regiao[]>>;
  /**
   * ★ POST /central/reajustes (etapa 9-3b): o pedido, com o escopo simulado e os textos livres
   * (aparados, conferidos antes da rede com as regras da API). Só o 201 com o lote vale.
   */
  pedirReajuste: (
    corpo: CorpoPedidoReajuste,
    sinal?: AbortSignal,
  ) => Promise<Resultado<ReajusteCriado>>;
  /**
   * ★ POST /central/reajustes/:id/aprovacao {motivo} → 200 COM corpo (etapa 9-4a): as regras
   * gravadas. Exige aprovar_reajuste_taxa; quem pediu nunca aprova (SC017). O valor novo é
   * calculado na hora, sobre as regras vigentes; o limite é o copiado no pedido (sem exceção aqui).
   */
  aprovarReajuste: (
    id: string,
    pedido: { motivo: string },
    sinal?: AbortSignal,
  ) => Promise<Resultado<AprovacaoReajuste>>;
  /**
   * ★ POST /central/reajustes/:id/rejeicao (aprovar_reajuste_taxa, nunca o próprio pedido) ou
   * /cancelamento (o solicitante com uma das duas permissões de tarifa, ou quem tem
   * aprovar_reajuste_taxa) {motivo} → 204, sem corpo (etapa 9-4a).
   */
  encerrarReajuste: (
    id: string,
    como: EncerramentoReajuste,
    pedido: { motivo: string },
    sinal?: AbortSignal,
  ) => Promise<Resultado<undefined>>;
}

/**
 * O escopo do reajuste como vai no corpo (simulação e pedido), ou undefined se a defesa recusar:
 * percentual inteiro na faixa, componentes, nenhuma lista vazia ou nula. Só as chaves conhecidas,
 * numa ordem fixa; as ausentes ficam ausentes ("todos").
 */
function envioDoEscopo(corpo: CorpoSimulacaoReajuste): Record<string, unknown> | undefined {
  const listas = [corpo.tiposParceiro, corpo.servicos, corpo.ufs, corpo.regioes];
  if (
    !guardas.ehPercentualBp(corpo.percentualBp) ||
    corpo.componentes.length === 0 ||
    listas.some((l) => l !== undefined && (!Array.isArray(l) || l.length === 0))
  ) {
    return undefined;
  }
  const envio: Record<string, unknown> = { percentualBp: corpo.percentualBp };
  if (corpo.tiposParceiro !== undefined) envio.tiposParceiro = corpo.tiposParceiro;
  if (corpo.servicos !== undefined) envio.servicos = corpo.servicos;
  if (corpo.ufs !== undefined) envio.ufs = corpo.ufs;
  if (corpo.regioes !== undefined) envio.regioes = corpo.regioes;
  envio.incluiNacional = corpo.incluiNacional;
  envio.componentes = corpo.componentes;
  envio.incluiPontosBase = corpo.incluiPontosBase;
  return envio;
}

const TEMPO_LIMITE_PADRAO_MS = 10_000;
/** 401 que uma renovação de token pode resolver (os de OTP exigem nova autenticação). */
const CODIGOS_RENOVAVEIS: readonly string[] = ['nao_autenticado', 'token_invalido'];
/** Código de erro da API: só minúsculas e _, para nunca carregar texto livre. */
const FORMATO_CODIGO = /^[a-z][a-z0-9_]{0,63}$/;
/** Teto do retry-after mostrado (a API manda no máximo 60 s). */
const ESPERA_MAXIMA_S = 3600;
/** Os mesmos limites da API (docs/DESENVOLVIMENTO.md, "Leituras"). */
const PAGINA_MAXIMA = 10_000;
const LIMITE_MAXIMO = 100;
/** Segmentos do encerramento de um pedido de parâmetro. */
const ENCERRAMENTOS: readonly EncerramentoPedido[] = ['rejeicao', 'cancelamento'];
/** Valor de parâmetro aceito pela API nas escritas (texto: até 9 dígitos e 6 casas). */
const VALOR_PARAMETRO = /^-?\d{1,9}(\.\d{1,6})?$/;

const falha = (erro: ErroCentral): { ok: false; erro: ErroCentral } => ({ ok: false, erro });
const local = (codigo: string, status: number | null = null) => falha({ status, codigo });

function codigoDoCorpo(corpo: unknown): string {
  if (typeof corpo !== 'object' || corpo === null || !('erro' in corpo)) return 'desconhecido';
  const { erro } = corpo;
  if (typeof erro !== 'object' || erro === null || !('codigo' in erro)) return 'desconhecido';
  const { codigo } = erro;
  return typeof codigo === 'string' && FORMATO_CODIGO.test(codigo) ? codigo : 'desconhecido';
}

function esperaDe(resposta: Response): number | undefined {
  const valor = resposta.headers.get('retry-after');
  if (valor === null || !/^\d{1,6}$/.test(valor.trim())) return undefined;
  return Math.min(Number(valor.trim()), ESPERA_MAXIMA_S);
}

const ehJson = (resposta: Response) =>
  (resposta.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json');

type Metodo = 'GET' | 'POST' | 'PUT';
type Json = { ok: true; corpo: unknown } | { ok: false };

async function lerJson(resposta: Response): Promise<Json> {
  if (!ehJson(resposta)) return { ok: false };
  try {
    return { ok: true, corpo: (await resposta.json()) as unknown };
  } catch {
    return { ok: false };
  }
}

/**
 * Cliente da Central (leituras, o registro de sessão e as escritas de operadores).
 * - Bearer, `cache: 'no-store'`, sem cookies (`credentials: 'omit'`) e sem seguir
 *   redirecionamento (`redirect: 'error'`): o token só vai para a própria API.
 * - Resposta 200 só vale com JSON no formato esperado (guardas.ts); fora dele,
 *   resposta_invalida (por exemplo, o index.html do Vite num caminho errado).
 * - Erro: { status, codigo } do corpo; a mensagem da API nunca é lida.
 * - 401 de token: uma renovação e uma nova tentativa; 401 de OTP vai para a tela decidir.
 * - Nada é registrado em log (o ESLint proíbe console).
 */
export function criarClienteCentral(opcoes: OpcoesClienteCentral): ClienteCentral {
  const base = (opcoes.base ?? API_BASE).replace(/\/+$/, '');
  const tempoLimiteMs = opcoes.tempoLimiteMs ?? TEMPO_LIMITE_PADRAO_MS;
  const buscar = opcoes.fetch ?? ((entrada, init) => fetch(entrada, init));

  async function tentar(
    metodo: Metodo,
    caminho: string,
    token: string,
    sinal: AbortSignal | undefined,
    corpo: string | undefined,
  ): Promise<{ ok: true; resposta: Response } | { ok: false; erro: ErroCentral }> {
    const tempo = AbortSignal.timeout(tempoLimiteMs);
    const signal = sinal ? AbortSignal.any([sinal, tempo]) : tempo;
    try {
      const resposta = await buscar(`${base}/central${caminho}`, {
        method: metodo,
        signal,
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        headers: {
          accept: 'application/json',
          authorization: `Bearer ${token}`,
          ...(corpo === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(corpo === undefined ? {} : { body: corpo }),
      });
      return { ok: true, resposta };
    } catch (erro) {
      if (sinal?.aborted) throw erro;
      return falha({
        status: null,
        codigo: tempo.aborted ? CODIGOS_LOCAIS.tempoEsgotado : CODIGOS_LOCAIS.rede,
      });
    }
  }

  async function requisitar<T>(
    metodo: Metodo,
    caminho: string,
    aceitar: (resposta: Response, json: Json) => { valor: T } | undefined,
    sinal: AbortSignal | undefined,
    corpo?: string,
  ): Promise<Resultado<T>> {
    let token = opcoes.obterToken();
    if (token === undefined) return local(CODIGOS_LOCAIS.semSessao);

    let renovado = false;
    for (;;) {
      const tentativa = await tentar(metodo, caminho, token, sinal, corpo);
      if (!tentativa.ok) return tentativa;
      const { resposta } = tentativa;
      const json = await lerJson(resposta);

      // 2xx: só vale a resposta esperada pela chamada; qualquer outra é resposta inválida.
      if (resposta.ok) {
        const aceita = aceitar(resposta, json);
        return aceita === undefined
          ? local(CODIGOS_LOCAIS.respostaInvalida, resposta.status)
          : { ok: true, valor: aceita.valor };
      }

      const codigo = json.ok ? codigoDoCorpo(json.corpo) : 'desconhecido';
      if (
        resposta.status === 401 &&
        CODIGOS_RENOVAVEIS.includes(codigo) &&
        !renovado &&
        opcoes.renovarToken !== undefined
      ) {
        renovado = true;
        const novo = await opcoes.renovarToken();
        if (sinal?.aborted) throw sinal.reason;
        if (novo !== undefined) {
          token = novo;
          continue;
        }
      }
      const espera = resposta.status === 429 ? esperaDe(resposta) : undefined;
      return falha({
        status: resposta.status,
        codigo,
        ...(espera === undefined ? {} : { esperaSegundos: espera }),
      });
    }
  }

  /** Leitura: só 200 com JSON no formato da guarda; outro 2xx (204, por exemplo) é inválido. */
  function ler<T>(
    caminho: string,
    guarda: (corpo: unknown) => T | undefined,
    sinal: AbortSignal | undefined,
  ): Promise<Resultado<T>> {
    return requisitar(
      'GET',
      caminho,
      (resposta, json) => {
        const valor = resposta.status === 200 && json.ok ? guarda(json.corpo) : undefined;
        return valor === undefined ? undefined : { valor };
      },
      sinal,
    );
  }

  /**
   * Escrita ★ com corpo JSON. Só UUID e código no formato do catálogo vão para o caminho (nada
   * de texto livre na URL); o motivo vai só no corpo. `aceitar` decide qual 2xx vale.
   */
  function escrever<T>(
    caminho: string,
    corpo: Record<string, unknown>,
    aceitar: (resposta: Response, json: Json) => { valor: T } | undefined,
    sinal: AbortSignal | undefined,
    metodo: 'POST' | 'PUT' = 'POST',
  ): Promise<Resultado<T>> {
    return requisitar(metodo, caminho, aceitar, sinal, JSON.stringify(corpo));
  }

  /** Página pedida dentro dos limites da API; senão, nada vai para a rede. */
  const paginacaoValida = ({ pagina, limite }: Paginacao) => {
    const valida = (n: number, maximo: number) => Number.isSafeInteger(n) && n >= 1 && n <= maximo;
    return valida(pagina, PAGINA_MAXIMA) && valida(limite, LIMITE_MAXIMO);
  };

  /** Leitura paginada: a página devolvida tem de ser a pedida. */
  function lerPagina<T>(
    caminho: string,
    { pagina, limite }: Paginacao,
    guarda: (item: unknown) => T | undefined,
    sinal: AbortSignal | undefined,
    filtros: Record<string, string> = {},
  ): Promise<Resultado<Pagina<T>>> {
    if (!paginacaoValida({ pagina, limite })) {
      return Promise.resolve(local('requisicao_invalida'));
    }
    const consulta = new URLSearchParams({
      pagina: String(pagina),
      limite: String(limite),
      ...filtros,
    });
    return ler(
      `${caminho}?${consulta.toString()}`,
      (corpo) => {
        const conferida = guardas.pagina(corpo, guarda);
        return conferida?.pagina === pagina && conferida.limite === limite ? conferida : undefined;
      },
      sinal,
    );
  }

  /** O 201 com o corpo conferido pela guarda. */
  const criado =
    <T>(guarda: (corpo: unknown) => T | undefined) =>
    (resposta: Response, json: Json): { valor: T } | undefined => {
      if (resposta.status !== 201 || !json.ok) return undefined;
      const valor = guarda(json.corpo);
      return valor === undefined ? undefined : { valor };
    };

  /** O 200 com o corpo conferido pela guarda (escritas que devolvem o que gravaram). */
  const comCorpo =
    <T>(guarda: (corpo: unknown) => T | undefined) =>
    (resposta: Response, json: Json): { valor: T } | undefined => {
      if (resposta.status !== 200 || !json.ok) return undefined;
      const valor = guarda(json.corpo);
      return valor === undefined ? undefined : { valor };
    };

  /** Corpo do novo valor: só texto decimal no formato da API; a referência só se veio. */
  function corpoDoValor({
    valor,
    motivo,
    referenciaAlinhamento,
  }: NovoValorParametro): Record<string, unknown> | undefined {
    if (typeof valor !== 'string' || !VALOR_PARAMETRO.test(valor)) return undefined;
    return {
      valor,
      motivo,
      ...(referenciaAlinhamento === undefined ? {} : { referenciaAlinhamento }),
    };
  }

  /** Só o 204 vale (sem corpo); 200 ou 201 é resposta inválida. */
  const semConteudo = (resposta: Response): { valor: undefined } | undefined =>
    resposta.status === 204 ? { valor: undefined } : undefined;

  return {
    eu: (sinal) => ler('/eu', guardas.eu, sinal),
    registrarSessao: (sinal) =>
      requisitar(
        'POST',
        '/sessao',
        (resposta) => (resposta.status === 204 ? { valor: undefined } : undefined),
        sinal,
      ),
    permissoes: (sinal) => ler('/permissoes', guardas.permissoes, sinal),
    catalogo: (sinal) => ler('/permissoes/catalogo', guardas.catalogo, sinal),

    operadores: (paginacao, sinal) =>
      lerPagina('/usuarios', paginacao, guardas.operadorResumo, sinal),
    usuariosSemOperador: (paginacao, sinal) =>
      lerPagina('/usuarios/sem-operador', paginacao, guardas.usuarioSemOperador, sinal),

    concederPermissao(id, { codigo, motivo }, sinal) {
      // Só UUID no caminho e só código no formato do catálogo; o resto o banco confere.
      if (!guardas.ehUuid(id)) return Promise.resolve(local('nao_encontrado'));
      if (!guardas.ehCodigoPermissao(codigo)) return Promise.resolve(local('requisicao_invalida'));
      return escrever(
        `/usuarios/${id.toLowerCase()}/permissoes`,
        { codigo, motivo },
        criado((corpo) => guardas.concessaoCriada(corpo, codigo)),
        sinal,
      );
    },

    revogarPermissao(id, codigo, { motivo }, sinal) {
      if (!guardas.ehUuid(id)) return Promise.resolve(local('nao_encontrado'));
      if (!guardas.ehCodigoPermissao(codigo)) return Promise.resolve(local('requisicao_invalida'));
      return escrever(
        `/usuarios/${id.toLowerCase()}/permissoes/${codigo}/revogacao`,
        { motivo },
        criado((corpo) => guardas.revogacaoCriada(corpo, codigo)),
        sinal,
      );
    },

    definirOperadorAtivo(id, ativo, { motivo }, sinal) {
      if (!guardas.ehUuid(id)) return Promise.resolve(local('nao_encontrado'));
      return escrever(
        `/usuarios/${id.toLowerCase()}/${ativo ? 'ativacao' : 'desativacao'}`,
        { motivo },
        semConteudo,
        sinal,
      );
    },

    definirStatusUsuario(id, { status, motivo }, sinal) {
      if (!guardas.ehUuid(id)) return Promise.resolve(local('nao_encontrado'));
      if (!(STATUS_ALTERAVEIS as readonly string[]).includes(status)) {
        return Promise.resolve(local('requisicao_invalida'));
      }
      return escrever(
        `/usuarios/${id.toLowerCase()}/status`,
        { status, motivo },
        semConteudo,
        sinal,
        'PUT',
      );
    },

    cadastrarOperador(id, { motivo }, sinal) {
      if (!guardas.ehUuid(id)) return Promise.resolve(local('nao_encontrado'));
      return escrever(
        `/usuarios/${id.toLowerCase()}/operador`,
        { motivo },
        criado((corpo) => guardas.operadorCadastrado(corpo, id)),
        sinal,
      );
    },

    parametros: (sinal) => ler('/parametros', guardas.parametros, sinal),

    historicoParametro(chave, paginacao, sinal) {
      // Só chave no formato do catálogo vai para o caminho.
      if (!guardas.ehChaveParametro(chave)) return Promise.resolve(local('nao_encontrado'));
      return lerPagina(`/parametros/${chave}/historico`, paginacao, guardas.versaoParametro, sinal);
    },

    alteracoesParametro({ pagina, limite, situacao, chave, de, ate }, sinal) {
      const filtros: Record<string, string> = {};
      if (situacao !== undefined) {
        if (!guardas.ehSituacaoPedido(situacao)) {
          return Promise.resolve(local('requisicao_invalida'));
        }
        filtros.situacao = situacao;
      }
      if (chave !== undefined) {
        if (!guardas.ehChaveParametro(chave)) return Promise.resolve(local('requisicao_invalida'));
        filtros.chave = chave;
      }
      for (const [nome, instante] of [
        ['de', de],
        ['ate', ate],
      ] as const) {
        if (instante === undefined) continue;
        if (!guardas.ehInstante(instante)) return Promise.resolve(local('requisicao_invalida'));
        filtros[nome] = instante;
      }
      if (de !== undefined && ate !== undefined && Date.parse(de) >= Date.parse(ate)) {
        return Promise.resolve(local('requisicao_invalida'));
      }
      return lerPagina(
        '/parametro-alteracoes',
        { pagina, limite },
        guardas.alteracaoParametroResumo,
        sinal,
        filtros,
      );
    },

    alteracaoParametro(id, sinal) {
      if (!guardas.ehUuid(id)) return Promise.resolve(local('nao_encontrado'));
      return ler(
        `/parametro-alteracoes/${id.toLowerCase()}`,
        guardas.alteracaoParametroDetalhe,
        sinal,
      );
    },

    alterarParametro(chave, pedido, sinal) {
      if (!guardas.ehChaveParametro(chave)) return Promise.resolve(local('nao_encontrado'));
      const corpo = corpoDoValor(pedido);
      if (corpo === undefined) return Promise.resolve(local('requisicao_invalida'));
      return escrever(
        `/parametros/${chave}`,
        corpo,
        comCorpo((json) => guardas.trocaDeValorParametro(json, chave)),
        sinal,
        'PUT',
      );
    },

    solicitarAlteracaoParametro(chave, pedido, sinal) {
      if (!guardas.ehChaveParametro(chave)) return Promise.resolve(local('requisicao_invalida'));
      const corpo = corpoDoValor(pedido);
      if (corpo === undefined) return Promise.resolve(local('requisicao_invalida'));
      return escrever(
        '/parametro-alteracoes',
        { chave, ...corpo },
        criado((json) => guardas.pedidoParametroCriado(json, chave)),
        sinal,
      );
    },

    aprovarAlteracaoParametro(id, { motivo }, sinal) {
      if (!guardas.ehUuid(id)) return Promise.resolve(local('nao_encontrado'));
      return escrever(
        `/parametro-alteracoes/${id.toLowerCase()}/aprovacao`,
        { motivo },
        comCorpo((json) => guardas.aprovacaoParametro(json, id)),
        sinal,
      );
    },

    encerrarAlteracaoParametro(id, como, { motivo }, sinal) {
      if (!guardas.ehUuid(id)) return Promise.resolve(local('nao_encontrado'));
      // Só os dois segmentos conhecidos vão para o caminho (defesa além do tipo).
      if (!(ENCERRAMENTOS as readonly string[]).includes(como)) {
        return Promise.resolve(local('requisicao_invalida'));
      }
      return escrever(
        `/parametro-alteracoes/${id.toLowerCase()}/${como}`,
        { motivo },
        semConteudo,
        sinal,
      );
    },

    reajustes({ pagina, limite, situacao, de, ate }, sinal) {
      const filtros: Record<string, string> = {};
      if (situacao !== undefined) {
        if (!guardas.ehSituacaoReajuste(situacao)) {
          return Promise.resolve(local('requisicao_invalida'));
        }
        filtros.situacao = situacao;
      }
      for (const [nome, instante] of [
        ['de', de],
        ['ate', ate],
      ] as const) {
        if (instante === undefined) continue;
        if (!guardas.ehInstante(instante)) return Promise.resolve(local('requisicao_invalida'));
        filtros[nome] = instante;
      }
      if (de !== undefined && ate !== undefined && Date.parse(de) >= Date.parse(ate)) {
        return Promise.resolve(local('requisicao_invalida'));
      }
      return lerPagina('/reajustes', { pagina, limite }, guardas.reajusteResumo, sinal, filtros);
    },

    reajuste(id, sinal) {
      // Só UUID vai para o caminho.
      if (!guardas.ehUuid(id)) return Promise.resolve(local('nao_encontrado'));
      return ler(`/reajustes/${id.toLowerCase()}`, guardas.reajusteDetalhe, sinal);
    },

    simularLote(id, sinal) {
      // Só UUID vai para o caminho.
      if (!guardas.ehUuid(id)) return Promise.resolve(local('nao_encontrado'));
      return ler(`/reajustes/${id.toLowerCase()}/simulacao`, guardas.simulacaoReajuste, sinal);
    },

    simularReajuste(corpo, sinal) {
      // Defesa além do tipo: o percentual inteiro na faixa e nenhuma lista vazia ou nula.
      const envio = envioDoEscopo(corpo);
      if (envio === undefined) return Promise.resolve(local('requisicao_invalida'));
      return escrever(
        '/reajustes/simulacao',
        envio,
        (resposta, json) => {
          const valor =
            resposta.status === 200 && json.ok ? guardas.simulacaoReajuste(json.corpo) : undefined;
          return valor === undefined ? undefined : { valor };
        },
        sinal,
      );
    },

    regioes(sinal) {
      return ler('/regioes', guardas.regioes, sinal);
    },

    pedirReajuste(corpo, sinal) {
      // As regras da API antes da rede (esquemas.ts:79-88 e 117-126); os textos vão aparados.
      const envio = envioDoEscopo(corpo);
      const motivo = validarMotivo(corpo.motivo);
      const excecao =
        corpo.motivoExcecao === undefined ? undefined : validarMotivo(corpo.motivoExcecao);
      const indice =
        corpo.indiceReferencia === undefined ? undefined : validarIndice(corpo.indiceReferencia);
      if (
        envio === undefined ||
        !motivo.ok ||
        (excecao !== undefined && !excecao.ok) ||
        (indice !== undefined && (!indice.ok || indice.indice === undefined))
      ) {
        return Promise.resolve(local('requisicao_invalida'));
      }
      envio.motivo = motivo.motivo;
      if (excecao?.ok) envio.motivoExcecao = excecao.motivo;
      if (indice?.ok && indice.indice !== undefined) envio.indiceReferencia = indice.indice;
      return escrever(
        '/reajustes',
        envio,
        criado((json) => guardas.reajusteCriado(json, corpo.percentualBp)),
        sinal,
      );
    },

    aprovarReajuste(id, { motivo }, sinal) {
      // Só UUID no caminho; o motivo, com as regras da API (esquemas.ts:79-94), vai aparado.
      if (!guardas.ehUuid(id)) return Promise.resolve(local('nao_encontrado'));
      const conferido = validarMotivo(motivo);
      if (!conferido.ok) return Promise.resolve(local('requisicao_invalida'));
      return escrever(
        `/reajustes/${id.toLowerCase()}/aprovacao`,
        { motivo: conferido.motivo },
        comCorpo((json) => guardas.aprovacaoReajuste(json, id)),
        sinal,
      );
    },

    encerrarReajuste(id, como, { motivo }, sinal) {
      if (!guardas.ehUuid(id)) return Promise.resolve(local('nao_encontrado'));
      // Só os dois segmentos conhecidos vão para o caminho (defesa além do tipo).
      if (!(ENCERRAMENTOS as readonly string[]).includes(como)) {
        return Promise.resolve(local('requisicao_invalida'));
      }
      const conferido = validarMotivo(motivo);
      if (!conferido.ok) return Promise.resolve(local('requisicao_invalida'));
      return escrever(
        `/reajustes/${id.toLowerCase()}/${como}`,
        { motivo: conferido.motivo },
        semConteudo,
        sinal,
      );
    },

    operador(id, sinal) {
      // Só UUID vai para o caminho: nada de texto livre na URL (nem e-mail, nem "../").
      if (!guardas.ehUuid(id)) return Promise.resolve(local('nao_encontrado'));
      return ler(`/usuarios/${id.toLowerCase()}`, guardas.operadorDetalhe, sinal);
    },
  };
}
