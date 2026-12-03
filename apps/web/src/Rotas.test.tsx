import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { axe } from 'vitest-axe';
import type { Acesso } from './autenticacao/tipos.ts';
import type { ServicoAutenticacaoCentral } from './central/autenticacao/oidc.ts';
import { Rotas } from './Rotas.tsx';
import {
  CATALOGO_COMPLETO_FICTICIO,
  EU_FICTICIO,
  OPERADOR_COM_HISTORICO_FICTICIO,
  paginaOperadoresFicticia,
  TOKEN_FICTICIO,
} from './testes/central.ts';
import { servicoCentralFalso } from './testes/sessaoCentral.tsx';
import { renderizar, sessaoFalsa } from './testes/sessao.tsx';

// /componentes consulta GET /saude; aqui a consulta fica pendente.
beforeEach(() => {
  vi.stubGlobal('fetch', () => new Promise(() => undefined));
});

// /componentes e /central são carregadas sob demanda: com a suíte inteira em paralelo, a
// primeira carga pode passar do 1 s padrão do findBy.
const ESPERA_CARGA = { timeout: 10_000 };
const LIMITE_TESTE_MS = 15_000;

const TOMADOR: Acesso = { tipo: 'liberado', perfil: 'tomador' };

function abrir(
  caminho: string,
  acesso: Acesso = TOMADOR,
  servicoCentral: ServicoAutenticacaoCentral = servicoCentralFalso(),
) {
  return renderizar(<Rotas servicoCentral={servicoCentral} />, {
    caminho,
    sessao: sessaoFalsa({ acesso }),
  });
}

/**
 * Central com sessão restaurada (F5) e o GET /central/eu respondendo o /eu fictício. A sessão
 * do APP fica anônima de propósito: a Central não depende dela.
 */
/** Respostas fictícias da API da Central por URL; o resto fica pendente. */
const RESPOSTAS_CENTRAL: Record<string, unknown> = {
  '/api/central/eu': EU_FICTICIO,
  '/api/central/usuarios?pagina=1&limite=20': paginaOperadoresFicticia(1, 3),
  [`/api/central/usuarios/${OPERADOR_COM_HISTORICO_FICTICIO.id}`]: OPERADOR_COM_HISTORICO_FICTICIO,
  '/api/central/permissoes/catalogo': { itens: CATALOGO_COMPLETO_FICTICIO },
};

function abrirCentralComSessao(caminho = '/central') {
  vi.stubGlobal('fetch', (url: string) => {
    const corpo = RESPOSTAS_CENTRAL[url];
    return corpo === undefined
      ? new Promise(() => undefined)
      : Promise.resolve(
          new Response(JSON.stringify(corpo), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
        );
  });
  return abrir(
    caminho,
    { tipo: 'anonimo' },
    servicoCentralFalso({ restaurar: vi.fn(() => Promise.resolve(TOKEN_FICTICIO)) }),
  );
}

const painel = () =>
  screen.findByRole('heading', { level: 1, name: 'Painel da Central' }, ESPERA_CARGA);

/** Primeiro elemento, que precisa existir. */
function primeiro<T>(lista: T[]): T {
  const item = lista[0];
  if (item === undefined) throw new Error('lista vazia');
  return item;
}

describe('rotas', () => {
  test('/ sem sessão é a tela de entrada', () => {
    abrir('/', { tipo: 'anonimo' });
    expect(screen.getByRole('heading', { level: 1, name: 'Safety Car' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeInTheDocument();
  });

  test('/entrar (antigo) leva à tela de entrada', () => {
    abrir('/entrar', { tipo: 'anonimo' });
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeInTheDocument();
  });

  test.each([
    ['/tomador', 'tomador', 'Início do tomador'],
    ['/parceiro', 'parceiro', 'Início do parceiro'],
  ] as const)('%s abre para o perfil %s', (caminho, perfil, titulo) => {
    abrir(caminho, { tipo: 'liberado', perfil });
    expect(screen.getByRole('heading', { level: 1, name: titulo })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sair' })).toBeInTheDocument();
  });

  test.each(['/tomador', '/parceiro'])('%s sem sessão volta à entrada', (caminho) => {
    abrir(caminho, { tipo: 'anonimo' });
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeInTheDocument();
  });

  test.each([
    ['sem sessão no app', { tipo: 'anonimo' }],
    ['tomador logado no app', TOMADOR],
    ['central logado no app', { tipo: 'liberado', perfil: 'central' }],
  ] as [string, Acesso][])(
    '/central sem sessão da Central (%s): entrada da Central, não a do app',
    async (_nome, acesso) => {
      abrir('/central', acesso);
      expect(
        await screen.findByRole('heading', { level: 1, name: 'Entrar na Central' }, ESPERA_CARGA),
      ).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Entrar' })).not.toBeInTheDocument();
    },
    LIMITE_TESTE_MS,
  );

  test(
    '/central com sessão da Central abre o painel, mesmo sem sessão no app',
    async () => {
      abrirCentralComSessao();
      expect(await painel()).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Sair' })).toBeInTheDocument();
      await waitFor(() => {
        expect(document.title).toBe('Painel da Central · Safety Car');
      });
    },
    LIMITE_TESTE_MS,
  );

  test(
    'caminho desconhecido dentro da Central volta ao painel',
    async () => {
      abrirCentralComSessao('/central/nao-existe');
      expect(await painel()).toBeInTheDocument();
    },
    LIMITE_TESTE_MS,
  );

  test.each([
    ['/cadastro', 'Cadastro'],
    ['/verificacao', 'Verificação'],
    ['/nao-existe', 'Página não encontrada'],
  ])('%s mostra o <h1> "%s" e o título da aba', async (caminho, titulo) => {
    abrir(caminho);
    expect(screen.getByRole('heading', { level: 1, name: titulo })).toBeInTheDocument();
    await waitFor(() => {
      expect(document.title).toBe(`${titulo} · Safety Car`);
    });
  });

  test(
    '/componentes existe em desenvolvimento (carregada sob demanda), com o estado da API',
    async () => {
      abrir('/componentes');
      expect(
        await screen.findByRole('heading', { level: 1, name: 'Componentes' }, ESPERA_CARGA),
      ).toBeInTheDocument();
      expect(screen.getByText('Verificando a conexão com o servidor…')).toBeInTheDocument();
    },
    LIMITE_TESTE_MS,
  );

  test.each(['/', '/central'])(
    '%s tem "Pular para o conteúdo" como primeiro foco',
    async (c) => {
      if (c === '/') abrir(c, { tipo: 'anonimo' });
      else {
        abrirCentralComSessao(c);
        await painel();
      }
      await userEvent.tab();
      const link = screen.getByRole('link', { name: 'Pular para o conteúdo' });
      expect(link).toHaveFocus();
      expect(link).toHaveAttribute('href', '#conteudo');
      expect(screen.getByRole('main')).toHaveAttribute('id', 'conteudo');
    },
    LIMITE_TESTE_MS,
  );

  test.each(['/', '/central', '/componentes'])(
    '%s sem falhas de acessibilidade',
    async (c) => {
      // Em "/", sem sessão (com sessão a entrada redireciona para o início do perfil).
      const { container } =
        c === '/central' ? abrirCentralComSessao(c) : abrir(c, { tipo: 'anonimo' });
      await screen.findByRole('heading', { level: 1 }, ESPERA_CARGA);
      if (c === '/central') await painel();
      expect(await axe(container)).toHaveNoViolations();
    },
    LIMITE_TESTE_MS,
  );
});

describe('rotas da Central por permissão (o /eu fictício tem conceder_permissao e solicitar)', () => {
  test.each([
    ['/central/minhas-permissoes', 'Minhas permissões'],
    ['/central/operadores', 'Operadores'],
    ['/central/reajustes', 'Reajustes'],
    ['/central/definicoes', 'Primeira tarifa'],
    ['/central/parametros', 'Acesso restrito'],
  ])(
    '%s → <h1> "%s"',
    async (caminho, titulo) => {
      abrirCentralComSessao(caminho);
      expect(
        await screen.findByRole('heading', { level: 1, name: titulo }, ESPERA_CARGA),
      ).toBeInTheDocument();
      expect(screen.getByRole('navigation', { name: 'Menu da Central' })).toBeInTheDocument();
    },
    LIMITE_TESTE_MS,
  );
});

describe('Operadores (etapa 4) de ponta a ponta, com a API simulada', () => {
  test(
    'lista mascarada e detalhe com o e-mail completo; "Voltar" leva à página de origem',
    async () => {
      // Sem ?pagina: a tela normaliza para ?pagina=1 (o renderizar do app não aceita consulta).
      abrirCentralComSessao('/central/operadores');
      expect(
        await screen.findByText('Página 1 de 1. 3 operadores.', {}, ESPERA_CARGA),
      ).toBeInTheDocument();
      expect(document.body.textContent).not.toContain('operador-01@exemplo.invalid');
      await userEvent.click(
        primeiro(screen.getAllByRole('link', { name: 'op•••@exemplo.invalid' })),
      );
      expect(
        await screen.findByText('operador-01@exemplo.invalid', {}, ESPERA_CARGA),
      ).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Voltar para operadores' })).toHaveAttribute(
        'href',
        '/central/operadores?pagina=1',
      );
    },
    LIMITE_TESTE_MS,
  );
});

describe('LayoutMovel', () => {
  test('cabeçalho com o logotipo leva ao início', () => {
    abrir('/cadastro');
    expect(screen.getByRole('link', { name: 'Safety Car' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('main')).toHaveClass('max-w-[390px]');
  });
});

describe('LayoutCentral (Central)', () => {
  test(
    'menu lateral com o item "Painel" marcado como página atual',
    async () => {
      abrirCentralComSessao();
      await painel();
      const menu = screen.getByRole('navigation', { name: 'Menu da Central' });
      expect(menu).toContainElement(screen.getByRole('link', { name: 'Painel' }));
      expect(screen.getByRole('link', { name: 'Painel' })).toHaveAttribute('aria-current', 'page');
    },
    LIMITE_TESTE_MS,
  );

  test(
    'o botão abre e fecha a gaveta; Esc também fecha',
    async () => {
      abrirCentralComSessao();
      await painel();
      const botao = screen.getByRole('button', { name: 'Abrir menu' });
      expect(botao).toHaveAttribute('aria-expanded', 'false');
      expect(botao).toHaveAttribute('aria-controls', 'menu-central');

      await userEvent.click(botao);
      expect(screen.getByRole('button', { name: 'Fechar menu' })).toHaveAttribute(
        'aria-expanded',
        'true',
      );

      await userEvent.keyboard('{Escape}');
      expect(screen.getByRole('button', { name: 'Abrir menu' })).toHaveAttribute(
        'aria-expanded',
        'false',
      );
    },
    LIMITE_TESTE_MS,
  );

  test(
    'clicar num item do menu fecha a gaveta',
    async () => {
      abrirCentralComSessao();
      await painel();
      await userEvent.click(screen.getByRole('button', { name: 'Abrir menu' }));
      await userEvent.click(screen.getByRole('link', { name: 'Painel' }));
      expect(screen.getByRole('button', { name: 'Abrir menu' })).toHaveAttribute(
        'aria-expanded',
        'false',
      );
    },
    LIMITE_TESTE_MS,
  );
});
