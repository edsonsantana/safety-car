/**
 * Erro de uma chamada à API da Central, como as telas o recebem.
 * - status: o HTTP da API; null quando a resposta nem chegou (rede, tempo, sem sessão).
 * - codigo: o código estável do corpo { erro: { codigo } } ou um dos locais abaixo.
 * O `mensagem` do corpo da API é IGNORADO de propósito: a tela só mostra os textos deste
 * catálogo, escolhidos pelo código (nada que venha do servidor vai para a tela).
 */
export interface ErroCentral {
  status: number | null;
  codigo: string;
  /** Segundos do retry-after, só no 429. */
  esperaSegundos?: number;
}

/** Códigos gerados no navegador (sem resposta utilizável da API). */
export const CODIGOS_LOCAIS = {
  rede: 'rede',
  tempoEsgotado: 'tempo_esgotado',
  respostaInvalida: 'resposta_invalida',
  semSessao: 'sem_sessao',
  // Confirmação do código do autenticador (step-up, etapa 6).
  codigoBloqueado: 'codigo_bloqueado',
  codigoCancelado: 'codigo_cancelado',
  codigoFalhou: 'codigo_falhou',
  sessaoTrocada: 'sessao_trocada',
} as const;

/** Texto único para todo 403 de acesso: não revela se falta permissão, operador ou registro. */
export const MENSAGEM_ACESSO_NEGADO = 'Você não tem acesso a isto.';
const MENSAGEM_INDISPONIVEL = 'A Central está indisponível no momento. Tente de novo.';
const MENSAGEM_GENERICA = 'Não foi possível concluir. Tente de novo.';

/** Textos por código estável (os códigos vêm de apps/api/src/erros.ts e central/erros.ts). */
const MENSAGENS: Readonly<Record<string, string>> = {
  // 401
  nao_autenticado: 'Sua sessão terminou. Entre de novo.',
  token_invalido: 'Sua sessão terminou. Entre de novo.',
  segundo_fator_exigido: 'Entre com o código do aplicativo autenticador.',
  otp_recente_exigido: 'Confirme o código do aplicativo autenticador para continuar.',
  // 403
  acesso_negado: MENSAGEM_ACESSO_NEGADO,
  acao_sobre_si_mesmo:
    'Esta ação não pode ser feita sobre você mesmo nem sobre o seu próprio pedido.',
  // 400, 404, 413, 415
  requisicao_invalida: 'Dados inválidos. Confira e tente de novo.',
  nao_encontrado: 'Não encontrado.',
  tipo_nao_suportado: 'Dados inválidos. Confira e tente de novo.',
  // 409
  tente_novamente: 'Outra operação estava em andamento. Tente de novo.',
  valor_a_definir: 'Há valores ainda a definir no escopo.',
  permissao_em_conflito: 'A permissão já está nessa situação.',
  ja_decidido: 'O pedido já foi decidido.',
  regra_futura: 'Há regra futura agendada no escopo.',
  ultimo_titular: 'Não é possível: é o último titular de "Administrar permissões".',
  pedido_em_aberto: 'Já existe um pedido em aberto para o mesmo escopo.',
  caminho_incorreto: 'Este parâmetro não muda por este caminho.',
  regra_ja_definida: 'A regra já está definida. Use o reajuste.',
  operador_inativo: 'O operador está inativo.',
  situacao_ja_aplicada: 'Já está nessa situação.',
  ja_e_operador: 'Esta pessoa já é operador.',
  ja_existe: 'Já existe um registro com estes dados.',
  // 422
  dados_invalidos: 'Dados inválidos. Confira e tente de novo.',
  vigencia_invalida: 'Vigência inválida.',
  escopo_vazio: 'Nenhuma regra no escopo escolhido.',
  nada_a_alterar: 'Não há nada a alterar.',
  motivo_excecao_exigido: 'Acima do limite de variação: informe o motivo da exceção.',
  valor_fora_da_faixa: 'Valor fora da faixa permitida.',
  // 5xx
  servico_indisponivel: MENSAGEM_INDISPONIVEL,
  autenticacao_indisponivel: MENSAGEM_INDISPONIVEL,
  erro_interno: MENSAGEM_GENERICA,
  // locais
  [CODIGOS_LOCAIS.rede]: MENSAGEM_INDISPONIVEL,
  [CODIGOS_LOCAIS.tempoEsgotado]: MENSAGEM_INDISPONIVEL,
  [CODIGOS_LOCAIS.respostaInvalida]: MENSAGEM_INDISPONIVEL,
  [CODIGOS_LOCAIS.semSessao]: 'Sua sessão terminou. Entre de novo.',
  [CODIGOS_LOCAIS.codigoBloqueado]:
    'O navegador bloqueou a janela de confirmação do código. Tente de novo ou continue nesta janela.',
  [CODIGOS_LOCAIS.codigoCancelado]: 'A confirmação do código foi cancelada. Nada foi enviado.',
  [CODIGOS_LOCAIS.codigoFalhou]:
    'Não foi possível confirmar o código. Tente de novo ou continue nesta janela.',
  [CODIGOS_LOCAIS.sessaoTrocada]:
    'O código foi confirmado com outra conta. Por segurança, a sessão foi encerrada e nada foi enviado. Saia e entre de novo com a sua conta.',
};

/**
 * Escritas da Central com textos próprios para alguns códigos: operadores (etapas 7a e 7b) e
 * parâmetros (etapa 8). O nome do tipo ficou da 7a.
 */
export type AcaoOperador =
  | 'conceder'
  | 'revogar'
  | 'desativar'
  | 'ativar'
  | 'status'
  | 'cadastrar'
  | 'alterar_parametro'
  | 'pedir_parametro'
  | 'aprovar_parametro'
  | 'rejeitar_parametro'
  | 'cancelar_parametro'
  | 'pedir_reajuste'
  | 'aprovar_reajuste'
  | 'rejeitar_reajuste'
  | 'cancelar_reajuste';

const ULTIMO_TITULAR_ANTES = 'Conceda "Administrar permissões" a outro operador antes.';
const VALOR_IGUAL = 'O valor informado é igual ao vigente: não há nada a alterar.';
const FORA_DA_FAIXA = 'Valor fora da faixa ou do tipo do parâmetro. Confira o mínimo e o máximo.';
const PEDIDO_DECIDIDO = 'Este pedido já foi decidido ou cancelado.';
const PEDIDO_NAO_ENCONTRADO = 'Pedido não encontrado.';
const DECIDIR_PROPRIO = 'Você não pode decidir o próprio pedido: outra pessoa precisa decidir.';
/** Resultado ambíguo do pedido (rede, tempo esgotado, 2xx fora do formato): pode ter sido gravado. */
const PEDIDO_TALVEZ_GRAVADO =
  'Não foi possível confirmar se o pedido foi gravado. Confira a lista de reajustes antes de tentar de novo: um pedido igual em aberto seria recusado.';
const REAJUSTE_DECIDIDO = 'Este reajuste já foi decidido ou cancelado.';
const REAJUSTE_NAO_ENCONTRADO = 'Reajuste não encontrado.';
/** Volta à simulação do painel: as regras de agora não permitem a aprovação. */
const SIMULE_A_APROVACAO = 'Veja a simulação com as regras de agora.';
/**
 * Decisão com resultado ambíguo (D15): pode ter sido gravada. A tela recarrega o lote e avisa;
 * nunca reenvia sozinha.
 */
const decisaoTalvezGravada = (decisaoGravada: string) =>
  `Não foi possível confirmar se ${decisaoGravada}. A tela foi recarregada: confira a situação do reajuste antes de tentar de novo.`;
const talvezGravada = (texto: string) => ({
  [CODIGOS_LOCAIS.rede]: texto,
  [CODIGOS_LOCAIS.tempoEsgotado]: texto,
  [CODIGOS_LOCAIS.respostaInvalida]: texto,
});

/**
 * Textos por ação, só para os códigos em que a ação muda o sentido (os demais, inclusive o 403
 * uniforme e o 429, vêm do catálogo geral). Nenhum repete o motivo nem dado do operador.
 */
const MENSAGENS_DA_ACAO: Readonly<Record<AcaoOperador, Readonly<Record<string, string>>>> = {
  conceder: {},
  revogar: {
    ultimo_titular: `Não é possível revogar: este operador é o único com "Administrar permissões". ${ULTIMO_TITULAR_ANTES}`,
    permissao_em_conflito: 'Esta permissão já não estava vigente.',
    nao_encontrado: 'Operador ou permissão não encontrado.',
  },
  desativar: {
    ultimo_titular: `Não é possível desativar: este operador é o único com "Administrar permissões" valendo. ${ULTIMO_TITULAR_ANTES}`,
    situacao_ja_aplicada: 'O operador já estava inativo.',
    acao_sobre_si_mesmo: 'Você não pode desativar o próprio cadastro de operador.',
  },
  ativar: {
    situacao_ja_aplicada: 'O operador já estava ativo.',
    acao_sobre_si_mesmo: 'Você não pode ativar o próprio cadastro de operador.',
  },
  status: {
    ultimo_titular: `Não é possível suspender nem bloquear esta conta: ela é a única com "Administrar permissões" valendo. ${ULTIMO_TITULAR_ANTES}`,
    situacao_ja_aplicada:
      'A conta já estava nesse status, ou o status atual dela não muda por aqui.',
    acao_sobre_si_mesmo: 'Você não pode alterar o status da própria conta.',
    nao_encontrado: 'Operador não encontrado.',
  },
  cadastrar: {
    ja_e_operador: 'Esta pessoa já é operador: outra pessoa a cadastrou antes.',
    nao_encontrado: 'Usuário não encontrado ou fora da Central.',
    acao_sobre_si_mesmo: 'Você não pode cadastrar a si mesmo como operador.',
  },
  alterar_parametro: {
    nada_a_alterar: VALOR_IGUAL,
    valor_fora_da_faixa: FORA_DA_FAIXA,
    caminho_incorreto:
      'Este parâmetro é sensível: a mudança é por pedido e aprovação de outra pessoa.',
    nao_encontrado: 'Parâmetro não encontrado.',
  },
  pedir_parametro: {
    nada_a_alterar: VALOR_IGUAL,
    valor_fora_da_faixa: FORA_DA_FAIXA,
    caminho_incorreto: 'Este parâmetro é comum: a mudança é direta, sem pedido.',
    pedido_em_aberto: 'Já existe um pedido em aberto para este parâmetro.',
    nao_encontrado: 'Parâmetro não encontrado.',
  },
  aprovar_parametro: {
    ja_decidido: PEDIDO_DECIDIDO,
    acao_sobre_si_mesmo: DECIDIR_PROPRIO,
    nada_a_alterar: 'O valor pedido já é o vigente: rejeite o pedido.',
    valor_fora_da_faixa: FORA_DA_FAIXA,
    nao_encontrado: PEDIDO_NAO_ENCONTRADO,
  },
  rejeitar_parametro: {
    ja_decidido: PEDIDO_DECIDIDO,
    acao_sobre_si_mesmo: DECIDIR_PROPRIO,
    nao_encontrado: PEDIDO_NAO_ENCONTRADO,
  },
  cancelar_parametro: {
    ja_decidido: PEDIDO_DECIDIDO,
    nao_encontrado: PEDIDO_NAO_ENCONTRADO,
  },
  // Pedido de reajuste (9-3b). O 401 de OTP vira o passo do código; 403 e 429 não trocam.
  pedir_reajuste: {
    pedido_em_aberto:
      'Já existe um pedido de reajuste em aberto com regra em comum com este escopo. Ele precisa ser decidido ou cancelado antes; ou mude o escopo.',
    valor_a_definir:
      'Há valores ainda a definir no escopo, ou o limite de variação está sem valor. Volte ao escopo e simule de novo.',
    escopo_vazio: 'Nenhuma regra vigente está mais no escopo. Volte ao escopo e simule de novo.',
    regra_futura: 'Há regra com vigência futura no escopo. Volte ao escopo e simule de novo.',
    nada_a_alterar:
      'Com as regras de agora, alguma regra ficaria inválida ou nenhuma mudaria de valor. Volte ao escopo e simule de novo.',
    motivo_excecao_exigido:
      'O limite de variação mudou desde a simulação e o percentual passa dele agora. Volte, informe o motivo da exceção e confirme de novo.',
    dados_invalidos:
      'A Central não aceitou os dados do pedido. Volte ao escopo, simule de novo e confira os textos.',
    ...talvezGravada(PEDIDO_TALVEZ_GRAVADO),
  },
  // Decisão do lote (9-4a). O 401 de OTP vira o passo do código; 403 e 429 não trocam.
  aprovar_reajuste: {
    ja_decidido: REAJUSTE_DECIDIDO,
    acao_sobre_si_mesmo:
      'Você não pode aprovar o próprio pedido de reajuste: outra pessoa precisa decidir. Para desistir, cancele.',
    nao_encontrado: REAJUSTE_NAO_ENCONTRADO,
    valor_a_definir: `Há regra ainda a definir no escopo agora: o reajuste não pode ser aprovado. ${SIMULE_A_APROVACAO}`,
    escopo_vazio: `Nenhuma regra vigente está mais no escopo: o reajuste não pode ser aprovado. ${SIMULE_A_APROVACAO}`,
    regra_futura: `Há regra com vigência futura no escopo: o reajuste não pode ser aprovado agora. ${SIMULE_A_APROVACAO}`,
    nada_a_alterar: `Com as regras de agora, alguma regra ficaria inválida ou nenhuma mudaria de valor: o reajuste não pode ser aprovado. ${SIMULE_A_APROVACAO}`,
    // Depois das pré-checagens da API, o 22023 da aprovação é o lote anterior à 0019 (0019:264).
    dados_invalidos:
      'A Central não aceitou a aprovação deste lote. Um lote pedido antes das regras atuais não pode ser aprovado: rejeite ou cancele.',
    ...talvezGravada(decisaoTalvezGravada('a aprovação foi gravada')),
  },
  rejeitar_reajuste: {
    ja_decidido: REAJUSTE_DECIDIDO,
    acao_sobre_si_mesmo:
      'Você não pode rejeitar o próprio pedido de reajuste: outra pessoa precisa decidir. Para desistir, cancele.',
    nao_encontrado: REAJUSTE_NAO_ENCONTRADO,
    ...talvezGravada(decisaoTalvezGravada('a rejeição foi gravada')),
  },
  cancelar_reajuste: {
    ja_decidido: REAJUSTE_DECIDIDO,
    nao_encontrado: REAJUSTE_NAO_ENCONTRADO,
    ...talvezGravada(decisaoTalvezGravada('o cancelamento foi gravado')),
  },
};

/**
 * Códigos que indicam tela desatualizada (outra aba ou outro operador mudou o estado): a tela
 * mostra o texto e recarrega o detalhe.
 */
export const CODIGOS_DESATUALIZADO: readonly string[] = [
  'permissao_em_conflito',
  'situacao_ja_aplicada',
  'operador_inativo',
  'ja_e_operador',
  // Parâmetros (8a): outra pessoa decidiu o pedido, ou abriu um para o mesmo parâmetro.
  'ja_decidido',
  'pedido_em_aberto',
];

/** Texto de um erro numa escrita de operador: o da ação, se houver, senão o do catálogo. */
export function mensagemDaAcao(acao: AcaoOperador, erro: ErroCentral): string {
  const propria = MENSAGENS_DA_ACAO[acao];
  // 429 e 403 que não é "sobre si mesmo" nunca mudam por ação.
  const podeTrocar =
    erro.status !== 429 && (erro.status !== 403 || erro.codigo === 'acao_sobre_si_mesmo');
  if (podeTrocar && Object.hasOwn(propria, erro.codigo)) {
    return propria[erro.codigo] ?? mensagemDoErro(erro);
  }
  return mensagemDoErro(erro);
}

/**
 * Texto para a tela. Regras:
 * - 403 é sempre o texto uniforme, salvo acao_sobre_si_mesmo (não revela nada de terceiros);
 * - 429 diz quanto esperar, quando o retry-after veio;
 * - código desconhecido: texto pela família do status, nunca o código nem a mensagem da API.
 */
export function mensagemDoErro(erro: ErroCentral): string {
  if (erro.status === 429) {
    const espera = erro.esperaSegundos;
    return espera === undefined
      ? 'Muitas tentativas. Aguarde um pouco e tente de novo.'
      : `Muitas tentativas. Tente de novo em ${String(espera)} s.`;
  }
  if (erro.status === 403 && erro.codigo !== 'acao_sobre_si_mesmo') return MENSAGEM_ACESSO_NEGADO;
  if (Object.hasOwn(MENSAGENS, erro.codigo)) return MENSAGENS[erro.codigo] ?? MENSAGEM_GENERICA;
  if (erro.status === 401) return 'Sua sessão terminou. Entre de novo.';
  if (erro.status === 404) return 'Não encontrado.';
  if (erro.status === 409) return 'Conflito com o estado atual. Atualize e tente de novo.';
  if (erro.status === 400 || erro.status === 422)
    return 'Dados inválidos. Confira e tente de novo.';
  if (erro.status === null || erro.status >= 500) return MENSAGEM_INDISPONIVEL;
  return MENSAGEM_GENERICA;
}
