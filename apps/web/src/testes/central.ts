// Respostas fictícias da API da Central, no formato das rotas (apps/api/src/central/rotas).
// Só dados inventados: e-mails @exemplo.invalid e UUIDs 00000000-…; nenhum token real.
import type { OperadorDetalhe, OperadorResumo } from '../central/api/tipos.ts';

export const uuidFicticio = (n: number) =>
  `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

export const TOKEN_FICTICIO = 'token-ficticio-da-central';

export const EU_FICTICIO = {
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
