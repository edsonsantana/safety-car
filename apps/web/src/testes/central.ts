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
