// Respostas fictícias da API da Central, no formato das rotas (apps/api/src/central/rotas).
// Só dados inventados: e-mails @exemplo.invalid e UUIDs 00000000-…; nenhum token real.
import type {
  ItemSimulacao,
  OperadorDetalhe,
  OperadorResumo,
  ReajusteDetalhe,
  ReajusteResumo,
  RegraReajustada,
  Regiao,
  SimulacaoReajuste,
  UsuarioSemOperador,
} from '../central/api/tipos.ts';

export const uuidFicticio = (n: number) =>
  `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

export const TOKEN_FICTICIO = 'token-ficticio-da-central';

export const EU_FICTICIO = {
  // Diferente do OPERADOR_FICTICIO: nos testes, o operador aberto não é "você".
  operadorId: uuidFicticio(0xe0),
  permissoes: [
    { codigo: 'conceder_permissao', sensivel: true },
    { codigo: 'solicitar_reajuste_taxa', sensivel: false },
  ],
  otp: { recente: true, validoAte: '2026-12-02T12:10:00.000Z' },
};

export const CATALOGO_FICTICIO = {
  itens: [
    {
      codigo: 'conceder_permissao',
      nome: 'Administrar permissões',
      descricao: null,
      sensivel: true,
      ativo: true,
    },
    {
      codigo: 'analisar_cadastros',
      nome: 'Analisar cadastros',
      descricao: 'Descrição fictícia.',
      sensivel: false,
      ativo: true,
    },
  ],
};

export const OPERADOR_RESUMO_FICTICIO: OperadorResumo = {
  id: uuidFicticio(0xa1),
  ativo: true,
  criadoEm: '2026-11-20T10:00:00.000Z',
  ultimoAcessoEm: '2026-12-01T09:30:00.000Z',
  email: 'operador-a@exemplo.invalid',
  status: 'ativo',
};

export const OPERADOR_FICTICIO: OperadorDetalhe = {
  ...OPERADOR_RESUMO_FICTICIO,
  permissoes: [
    {
      codigo: 'conceder_permissao',
      sensivel: true,
      vigente: true,
      efetiva: true,
      concedidaEm: '2026-11-20T10:00:00.000Z',
      concedidaPor: null,
      revogadaEm: null,
      revogadaPor: null,
    },
    {
      codigo: 'solicitar_reajuste_taxa',
      sensivel: false,
      vigente: false,
      efetiva: false,
      concedidaEm: '2026-11-21T10:00:00.000Z',
      concedidaPor: uuidFicticio(0xa2),
      revogadaEm: '2026-11-22T10:00:00.000Z',
      revogadaPor: uuidFicticio(0xa2),
    },
  ],
};

export const PAGINA_OPERADORES_FICTICIA = {
  pagina: 1,
  limite: 20,
  total: 2,
  itens: [
    OPERADOR_RESUMO_FICTICIO,
    {
      id: uuidFicticio(0xa2),
      ativo: false,
      criadoEm: '2026-11-21T10:00:00.000Z',
      ultimoAcessoEm: null,
      email: 'operador-b@exemplo.invalid',
      status: 'suspenso',
    },
  ],
};

/** Corpo de erro da API ({ erro: { codigo, mensagem } }). */
export const corpoErroFicticio = (codigo: string, mensagem = 'Mensagem da API.') => ({
  erro: { codigo, mensagem },
});

const permissao = (codigo: string, sensivel: boolean) => ({ codigo, sensivel });

/** Perfis de permissão para os testes do menu e das guardas (como o /eu devolve). */
export const PERFIS_PERMISSAO = {
  nenhuma: [],
  conceder: [permissao('conceder_permissao', true)],
  solicitarReajuste: [permissao('solicitar_reajuste_taxa', false)],
  aprovarReajuste: [permissao('aprovar_reajuste_taxa', true)],
  administrarParametros: [permissao('administrar_parametros', true)],
  aprovarParametro: [permissao('aprovar_alteracao_parametro', true)],
  analisarCadastros: [permissao('analisar_cadastros', false)],
  todas: [
    permissao('administrar_parametros', true),
    permissao('analisar_cadastros', false),
    permissao('aprovar_alteracao_parametro', true),
    permissao('aprovar_reajuste_taxa', true),
    permissao('conceder_permissao', true),
    permissao('solicitar_reajuste_taxa', false),
  ],
} as const;

export type PerfilPermissao = keyof typeof PERFIS_PERMISSAO;

/** /eu fictício com as permissões do perfil. */
export const euCom = (perfil: PerfilPermissao) => ({
  ...EU_FICTICIO,
  permissoes: [...PERFIS_PERMISSAO[perfil]],
});

/** Catálogo fictício com as 6 permissões (nomes como os do banco; descrições inventadas). */
export const CATALOGO_COMPLETO_FICTICIO = [
  ['administrar_parametros', 'Administrar parâmetros', true],
  ['analisar_cadastros', 'Analisar cadastros', false],
  ['aprovar_alteracao_parametro', 'Aprovar alteração de parâmetro', true],
  ['aprovar_reajuste_taxa', 'Aprovar reajuste de taxas', true],
  ['conceder_permissao', 'Administrar permissões', true],
  ['solicitar_reajuste_taxa', 'Solicitar reajuste de taxas', false],
].map(([codigo, nome, sensivel]) => ({
  codigo: codigo as string,
  nome: nome as string,
  descricao: `Descrição fictícia de ${nome as string}.`,
  sensivel: sensivel as boolean,
  ativo: true,
}));

/** Operador fictício n (1, 2, …): e-mail operador-NN@exemplo.invalid, UUID 00000000-…b0NN. */
export function operadorFicticio(n: number): OperadorResumo {
  return {
    id: uuidFicticio(0xb000 + n),
    ativo: n % 5 !== 0,
    criadoEm: new Date(Date.UTC(2026, 10, 1, 10, n)).toISOString(),
    ultimoAcessoEm: n % 3 === 0 ? null : new Date(Date.UTC(2026, 11, 1, 9, n)).toISOString(),
    email: `operador-${String(n).padStart(2, '0')}@exemplo.invalid`,
    status: n % 7 === 0 ? 'suspenso' : 'ativo',
  };
}

/** Página fictícia de GET /central/usuarios, como a API devolve (além do fim, itens vazios). */
export function paginaOperadoresFicticia(pagina: number, total: number, limite = 20) {
  const inicio = (pagina - 1) * limite;
  const itens = Array.from({ length: Math.max(0, Math.min(limite, total - inicio)) }, (_, i) =>
    operadorFicticio(inicio + i + 1),
  );
  return { pagina, limite, total, itens };
}

/**
 * Detalhe fictício com todo tipo de concessão: inicial e efetiva; vigente e NÃO efetiva,
 * concedida por outro operador; revogada por outro operador; revogada manualmente; e uma
 * permissão fora do catálogo.
 */
export const OPERADOR_COM_HISTORICO_FICTICIO = {
  ...operadorFicticio(1),
  permissoes: [
    {
      codigo: 'conceder_permissao',
      sensivel: true,
      vigente: true,
      efetiva: true,
      concedidaEm: '2026-11-01T10:00:00.000Z',
      concedidaPor: null,
      revogadaEm: null,
      revogadaPor: null,
    },
    {
      codigo: 'solicitar_reajuste_taxa',
      sensivel: false,
      vigente: true,
      efetiva: false,
      concedidaEm: '2026-11-02T10:00:00.000Z',
      concedidaPor: uuidFicticio(0xb002),
      revogadaEm: null,
      revogadaPor: null,
    },
    {
      codigo: 'aprovar_reajuste_taxa',
      sensivel: true,
      vigente: false,
      efetiva: false,
      concedidaEm: '2026-11-03T10:00:00.000Z',
      concedidaPor: uuidFicticio(0xb002),
      revogadaEm: '2026-11-04T10:00:00.000Z',
      revogadaPor: uuidFicticio(0xb003),
    },
    {
      codigo: 'aprovar_reajuste_taxa',
      sensivel: true,
      vigente: false,
      efetiva: false,
      concedidaEm: '2026-11-05T10:00:00.000Z',
      concedidaPor: uuidFicticio(0xb002),
      revogadaEm: '2026-11-06T10:00:00.000Z',
      revogadaPor: null,
    },
    {
      codigo: 'permissao_fora_do_catalogo',
      sensivel: false,
      vigente: true,
      efetiva: true,
      concedidaEm: '2026-11-07T10:00:00.000Z',
      concedidaPor: uuidFicticio(0xb002),
      revogadaEm: null,
      revogadaPor: null,
    },
  ],
} satisfies OperadorDetalhe;

/**
 * Usuário da Central sem operador, fictício (n = 1, 2, …): e-mail sem-operador-NN@exemplo.invalid,
 * UUID 00000000-…e2NN (etapa 7b). O 3 é pendente; o 4 está suspenso.
 */
export function usuarioSemOperadorFicticio(n: number): UsuarioSemOperador {
  return {
    id: uuidFicticio(0xe200 + n),
    email: `sem-operador-${String(n).padStart(2, '0')}@exemplo.invalid`,
    status: n === 3 ? 'pendente' : n === 4 ? 'suspenso' : 'ativo',
    criadoEm: new Date(Date.UTC(2026, 10, 20, 10, n)).toISOString(),
  };
}

/** Página fictícia de GET /central/usuarios/sem-operador. */
export function paginaSemOperadorFicticia(pagina: number, total: number, limite = 20) {
  const inicio = (pagina - 1) * limite;
  const itens = Array.from({ length: Math.max(0, Math.min(limite, total - inicio)) }, (_, i) =>
    usuarioSemOperadorFicticio(inicio + i + 1),
  );
  return { pagina, limite, total, itens };
}

// Parâmetros (etapa 8a). Os valores são TEXTO decimal, como a API devolve.

/** Lista fictícia de GET /central/parametros: um sensível (com pedido aberto) e um comum. */
export const PARAMETROS_FICTICIOS = {
  itens: [
    {
      chave: 'alerta_documento_dias',
      descricao: 'Descrição fictícia do alerta de documento.',
      tipo: 'dias',
      minimo: '1',
      maximo: '180',
      sensivel: false,
      caminho: 'direto',
      valor: '30',
      vigenteDesde: '2026-11-23T12:00:00.000Z',
      pedidoEmAberto: false,
    },
    {
      chave: 'limite_variacao_reajuste',
      descricao: 'Descrição fictícia do limite de variação.',
      tipo: 'percentual',
      minimo: '1.00',
      maximo: '50.00',
      sensivel: true,
      caminho: 'pedido',
      valor: '20.50',
      vigenteDesde: '2026-11-23T12:00:00.000Z',
      pedidoEmAberto: true,
    },
  ],
} as const;

/** Versão fictícia do valor (histórico). */
export const VERSAO_PARAMETRO_FICTICIA = {
  id: uuidFicticio(0x9a01),
  valor: '30',
  origem: 'migracao',
  referenciaAlinhamento: 'Referência fictícia',
  motivo: 'Motivo fictício da carga inicial',
  alteradoPor: null,
  aprovadoPor: null,
  alteracaoId: null,
  inicioVigencia: '2026-11-23T12:00:00.000Z',
  fimVigencia: null,
} as const;

/** Pedido fictício de alteração, em aberto. */
export const PEDIDO_PARAMETRO_FICTICIO = {
  id: uuidFicticio(0x9b01),
  chave: 'limite_variacao_reajuste',
  valorNovo: '25',
  valorNaCriacao: '20.50',
  situacao: 'solicitado',
  solicitadoPor: uuidFicticio(0xb012),
  solicitadoEm: '2026-12-01T10:00:00.000Z',
  decididoPor: null,
  decididoEm: null,
  inicioEfetivo: null,
} as const;

/** Lote de reajuste EM ABERTO (GET /central/reajustes), como a API devolve: +30% em bateria. */
export const REAJUSTE_FICTICIO: ReajusteResumo = {
  id: uuidFicticio(0x9c01),
  situacao: 'solicitado',
  percentualBp: 3000,
  escopo: {
    tiposParceiro: ['mecanica'],
    servicos: ['bateria'],
    ufs: null,
    regioes: null,
    incluiNacional: true,
    componentes: ['base', 'por_km', 'minimo', 'cancelamento'],
    incluiPontosBase: false,
  },
  solicitadoPor: uuidFicticio(0xb012),
  solicitadoEm: '2026-12-01T10:00:00.000Z',
  decididoPor: null,
  decididoEm: null,
  inicioEfetivo: null,
  regrasAfetadas: null,
};

/** Lote APROVADO: +10% em guincho leve, nacional, SP e MG; 12 regras. */
export const REAJUSTE_APROVADO_FICTICIO: ReajusteResumo = {
  ...REAJUSTE_FICTICIO,
  id: uuidFicticio(0x9c02),
  situacao: 'aprovado',
  percentualBp: 1000,
  escopo: {
    tiposParceiro: ['guincho'],
    servicos: ['guincho_leve'],
    ufs: null,
    regioes: null,
    incluiNacional: true,
    componentes: ['base', 'por_km', 'minimo', 'cancelamento'],
    incluiPontosBase: false,
  },
  decididoPor: uuidFicticio(0xe0),
  decididoEm: '2026-12-01T11:00:00.000Z',
  inicioEfetivo: '2026-12-01T11:00:00.000Z',
  regrasAfetadas: 12,
};

/**
 * `n` regras gravadas fictícias, na ordem da API (tipo, serviço, UF nula primeiro, componente):
 * a 1ª é nacional; as outras vão a UFs fictícias em sequência. Valores inteiros em centavos.
 */
export function regrasReajustadasFicticias(n: number): RegraReajustada[] {
  const ufs = ['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA'];
  return Array.from({ length: n }, (_, i) => ({
    regraId: uuidFicticio(0x9e000 + i),
    regraOrigemId: uuidFicticio(0x9f000 + i),
    tipoParceiro: 'guincho',
    servico: 'guincho_leve',
    uf: i === 0 ? null : (ufs[i % ufs.length] ?? null),
    componente: 'base',
    unidade: 'centavos',
    valorBase: 15000 + i,
    valorNovo: 16500 + i,
    inicioVigencia: '2026-12-01T11:00:00.000Z',
  }));
}

/** Detalhe do lote APROVADO: as 12 regras, com uma comissão em pontos-base e uma por km. */
export const REAJUSTE_APROVADO_DETALHE_FICTICIO: ReajusteDetalhe = {
  ...REAJUSTE_APROVADO_FICTICIO,
  motivo: 'Motivo fictício do pedido',
  motivoExcecao: null,
  indiceReferencia: 'Índice fictício',
  limiteBpNaCriacao: 2000,
  motivoDecisao: 'Motivo fictício da decisão',
  regras: [
    {
      regraId: uuidFicticio(0x9d01),
      regraOrigemId: uuidFicticio(0x9d00),
      tipoParceiro: 'guincho',
      servico: 'guincho_leve',
      uf: null,
      componente: 'base',
      unidade: 'centavos',
      valorBase: 15000,
      valorNovo: 16500,
      inicioVigencia: '2026-12-01T11:00:00.000Z',
    },
    {
      regraId: uuidFicticio(0x9d03),
      regraOrigemId: uuidFicticio(0x9d02),
      tipoParceiro: 'guincho',
      servico: 'guincho_leve',
      uf: 'SP',
      componente: 'por_km',
      unidade: 'centavos_por_km',
      valorBase: 500,
      valorNovo: 550,
      inicioVigencia: '2026-12-01T11:00:00.000Z',
    },
  ],
};

/**
 * Uma regra simulada fictícia, sem problema: mecânica × bateria, nacional, base, +30%
 * (80,00 → 104,00). `parcial` troca campos.
 */
export function itemSimulacaoFicticio(
  n: number,
  parcial: Partial<ItemSimulacao> = {},
): ItemSimulacao {
  return {
    regraId: uuidFicticio(0x9a000 + n),
    tipoParceiro: 'mecanica',
    servico: 'bateria',
    uf: null,
    componente: 'base',
    unidade: 'centavos',
    situacao: 'definido',
    inicioVigencia: '2026-12-01T09:00:00.000Z',
    fimVigencia: null,
    valorAtual: 8000,
    valorNovo: 10400,
    problema: null,
    ...parcial,
  };
}

/** Simulação do lote em aberto da semente 9-0: 4 regras de bateria, nenhuma com problema. */
export const SIMULACAO_FICTICIA: SimulacaoReajuste = {
  limiteVariacaoBp: 2000,
  itens: [
    itemSimulacaoFicticio(1),
    itemSimulacaoFicticio(2, {
      componente: 'por_km',
      unidade: 'centavos_por_km',
      valorAtual: 300,
      valorNovo: 390,
    }),
    itemSimulacaoFicticio(3, { componente: 'minimo', valorAtual: 10000, valorNovo: 13000 }),
    itemSimulacaoFicticio(4, { componente: 'cancelamento', valorAtual: 3000, valorNovo: 3900 }),
  ],
};

/** GET /central/regioes como a 0017/0024 devolve: as 5 regiões e as 27 UFs, em ordem de código. */
export const REGIOES_FICTICIAS: Regiao[] = [
  { codigo: 'centro_oeste', nome: 'Centro-Oeste', ufs: ['DF', 'GO', 'MS', 'MT'] },
  {
    codigo: 'nordeste',
    nome: 'Nordeste',
    ufs: ['AL', 'BA', 'CE', 'MA', 'PB', 'PE', 'PI', 'RN', 'SE'],
  },
  { codigo: 'norte', nome: 'Norte', ufs: ['AC', 'AM', 'AP', 'PA', 'RO', 'RR', 'TO'] },
  { codigo: 'sudeste', nome: 'Sudeste', ufs: ['ES', 'MG', 'RJ', 'SP'] },
  { codigo: 'sul', nome: 'Sul', ufs: ['PR', 'RS', 'SC'] },
];

/** Detalhe do lote EM ABERTO (+30%, acima do limite de 20%, com exceção). */
export const REAJUSTE_ABERTO_DETALHE_FICTICIO: ReajusteDetalhe = {
  ...REAJUSTE_FICTICIO,
  motivo: 'Motivo fictício do pedido',
  motivoExcecao: 'Exceção fictícia acima do limite',
  indiceReferencia: null,
  limiteBpNaCriacao: 2000,
  motivoDecisao: null,
  regras: [],
};
