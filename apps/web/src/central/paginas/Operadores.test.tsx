import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { axe } from 'vitest-axe';
import {
  CATALOGO_COMPLETO_FICTICIO,
  euCom,
  OPERADOR_COM_HISTORICO_FICTICIO,
  operadorFicticio,
  paginaOperadoresFicticia,
  type PerfilPermissao,
  uuidFicticio,
} from '../../testes/central.ts';
import {
  clienteCentralFalso,
  liberado,
  renderizarCentral,
  sessaoCentralFalsa,
} from '../../testes/sessaoCentral.tsx';
import type { ClienteCentral, Resultado } from '../api/cliente.ts';
import type { ErroCentral } from '../api/erros.ts';
import type { OperadorDetalhe as Detalhe, Pagina, OperadorResumo } from '../api/tipos.ts';
import { itemMenu } from '../menu.ts';
import { ExigePermissao } from './ExigePermissao.tsx';
import { OperadorDetalhe } from './OperadorDetalhe.tsx';
import { Operadores } from './Operadores.tsx';

const OPERADORES = itemMenu('operadores');

function Local() {
  const local = useLocation();
  return <p data-testid="local">{`${local.pathname}${local.search}`}</p>;
}
const local = () => screen.getByTestId('local').textContent;

function abrir(caminho: string, cliente: ClienteCentral, perfil: PerfilPermissao = 'conceder') {
  const sessao = sessaoCentralFalsa({ acesso: liberado(euCom(perfil)), cliente });
  return renderizarCentral(
    <>
      <Routes>
        <Route path="central">
          <Route
            path="operadores"
            element={
              <ExigePermissao item={OPERADORES}>
                <Operadores />
              </ExigePermissao>
            }
          />
          <Route
            path="operadores/:id"
            element={
              <ExigePermissao item={OPERADORES}>
                <OperadorDetalhe />
              </ExigePermissao>
            }
          />
        </Route>
      </Routes>
      <Local />
      <Link to="/central/operadores?pagina=2">ir para a página 2 (teste)</Link>
    </>,
    { sessao, caminho },
  );
}

const ok = <T,>(valor: T): Resultado<T> => ({ ok: true, valor });
const falha = (erro: ErroCentral): Resultado<never> => ({ ok: false, erro });

function clienteLista(total = 45) {
  const operadores = vi.fn<ClienteCentral['operadores']>((paginacao) =>
    Promise.resolve(ok(paginaOperadoresFicticia(paginacao.pagina, total))),
  );
  return { cliente: clienteCentralFalso({ operadores }), operadores };
}

function clienteDetalhe(
  operador: ClienteCentral['operador'] = (id) =>
    Promise.resolve(
      ok<Detalhe>(
        id === OPERADOR_COM_HISTORICO_FICTICIO.id
          ? OPERADOR_COM_HISTORICO_FICTICIO
          : { ...operadorFicticio(2), id, permissoes: [] },
      ),
    ),
  catalogo: ClienteCentral['catalogo'] = () => Promise.resolve(ok(CATALOGO_COMPLETO_FICTICIO)),
) {
  const fOperador = vi.fn(operador);
  const fCatalogo = vi.fn(catalogo);
  return {
    cliente: clienteCentralFalso({ operador: fOperador, catalogo: fCatalogo }),
    operador: fOperador,
    catalogo: fCatalogo,
  };
}

// Dado de pessoa: nada vai para o storage do navegador.
let gravacoes: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  gravacoes = vi.spyOn(Storage.prototype, 'setItem');
});
afterEach(() => {
  expect(gravacoes).not.toHaveBeenCalled();
  expect(window.localStorage.length).toBe(0);
  expect(window.sessionStorage.length).toBe(0);
});

const statusDaLista = () => screen.getByRole('status');

/** Primeiro elemento, que precisa existir. */
function primeiro<T>(lista: T[]): T {
  const item = lista[0];
  if (item === undefined) throw new Error('lista vazia');
  return item;
}

describe('Operadores: lista', () => {
  test('primeira página: 20 linhas, e-mail mascarado, link com o UUID só no href', async () => {
    const { cliente, operadores } = clienteLista(45);
    abrir('/central/operadores?pagina=1', cliente);
    expect(await screen.findByText('Página 1 de 3. 45 operadores.')).toBeInTheDocument();
    expect(operadores).toHaveBeenCalledOnce();
    expect(operadores.mock.calls[0]?.[0]).toEqual({ pagina: 1, limite: 20 });

    const tabela = screen.getByRole('table', { name: 'Operadores da Central, página 1 de 3' });
    const linhas = within(tabela).getAllByRole('row');
    expect(linhas).toHaveLength(21);
    expect(
      within(tabela)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['E-mail', 'Usuário', 'Operador', 'Cadastrado em', 'Último acesso']);
    const primeiro = within(tabela).getAllByRole('link')[0];
    expect(primeiro).toHaveTextContent('op•••@exemplo.invalid');
    expect(primeiro).toHaveAttribute(
      'href',
      `/central/operadores/${operadorFicticio(1).id}?pagina=1`,
    );
    // Selos escritos e "nunca" para quem não acessou.
    expect(within(tabela).getAllByText('Inativo').length).toBeGreaterThan(0);
    expect(within(tabela).getAllByText('Suspenso').length).toBeGreaterThan(0);
    expect(within(tabela).getAllByText('Nunca').length).toBeGreaterThan(0);
  });

  test('o e-mail completo não aparece na lista, no título da aba nem no storage; nem o UUID', async () => {
    const { cliente } = clienteLista(45);
    abrir('/central/operadores?pagina=1', cliente);
    await screen.findByText('Página 1 de 3. 45 operadores.');
    const texto = document.body.textContent;
    for (let n = 1; n <= 20; n += 1) {
      expect(texto).not.toContain(operadorFicticio(n).email);
    }
    expect(texto).not.toMatch(/operador-\d\d@/);
    expect(texto).not.toMatch(/00000000-/);
    await waitFor(() => {
      expect(document.title).toBe('Operadores · Safety Car');
    });
    expect(document.title).not.toContain('@');
  });

  test('paginação: "Anterior" na primeira não é link; "Próxima" leva à 2, foco no título', async () => {
    const { cliente, operadores } = clienteLista(45);
    abrir('/central/operadores?pagina=1', cliente);
    await screen.findByText('Página 1 de 3. 45 operadores.');
    const nav = screen.getByRole('navigation', { name: 'Paginação de operadores' });
    const anterior = within(nav).getByText('Anterior');
    expect(anterior.tagName).toBe('SPAN');
    expect(anterior).toHaveAttribute('aria-disabled', 'true');
    expect(anterior).not.toHaveAttribute('tabindex');
    expect(within(nav).queryByRole('link', { name: 'Anterior' })).not.toBeInTheDocument();

    await userEvent.click(within(nav).getByRole('link', { name: 'Próxima' }));
    expect(await screen.findByText('Página 2 de 3. 45 operadores.')).toBeInTheDocument();
    expect(local()).toBe('/central/operadores?pagina=2');
    expect(operadores.mock.calls.at(-1)?.[0]).toEqual({ pagina: 2, limite: 20 });
    expect(screen.getByRole('heading', { level: 2, name: 'Lista de operadores' })).toHaveFocus();
    const nav2 = screen.getByRole('navigation', { name: 'Paginação de operadores' });
    expect(within(nav2).getByRole('link', { name: 'Anterior' })).toHaveAttribute(
      'href',
      '/central/operadores?pagina=1',
    );
  });

  test('última página: "Próxima" não é link', async () => {
    const { cliente } = clienteLista(45);
    abrir('/central/operadores?pagina=3', cliente);
    expect(await screen.findByText('Página 3 de 3. 45 operadores.')).toBeInTheDocument();
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(6);
    const nav = screen.getByRole('navigation', { name: 'Paginação de operadores' });
    const proxima = within(nav).getByText('Próxima');
    expect(proxima.tagName).toBe('SPAN');
    expect(proxima).toHaveAttribute('aria-disabled', 'true');
    expect(within(nav).queryByRole('link', { name: 'Próxima' })).not.toBeInTheDocument();
  });

  test.each([
    '/central/operadores',
    '/central/operadores?pagina=0',
    '/central/operadores?pagina=abc',
    '/central/operadores?pagina=1.5',
    '/central/operadores?pagina=-1',
    '/central/operadores?pagina=10001',
    '/central/operadores?pagina=',
    '/central/operadores?pagina=1&pagina=2',
    '/central/operadores?pagina=2&limite=100',
    '/central/operadores?x=1',
  ])('%s: normaliza para ?pagina=1, sem chamar com valor inválido', async (caminho) => {
    const { cliente, operadores } = clienteLista(45);
    abrir(caminho, cliente);
    expect(await screen.findByText('Página 1 de 3. 45 operadores.')).toBeInTheDocument();
    expect(local()).toBe('/central/operadores?pagina=1');
    for (const [paginacao] of operadores.mock.calls) {
      expect(paginacao).toEqual({ pagina: 1, limite: 20 });
    }
  });

  test('além do fim: aviso e link para a última página', async () => {
    const { cliente } = clienteLista(45);
    abrir('/central/operadores?pagina=9', cliente);
    expect(await screen.findByText(/Esta página não existe/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ir para a última página' })).toHaveAttribute(
      'href',
      '/central/operadores?pagina=3',
    );
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  test('vazia: "Nenhum operador cadastrado.", sem tabela nem paginação', async () => {
    const { cliente } = clienteLista(0);
    abrir('/central/operadores?pagina=1', cliente);
    expect(await screen.findByText('Nenhum operador cadastrado.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  test('carregando: aviso de status', () => {
    const operadores = vi.fn<ClienteCentral['operadores']>(() => new Promise(() => undefined));
    abrir('/central/operadores?pagina=1', clienteCentralFalso({ operadores }));
    expect(statusDaLista()).toHaveTextContent('Carregando operadores…');
  });

  test.each([
    [{ status: 403, codigo: 'acesso_negado' }, 'Você não tem acesso a isto.'],
    [{ status: 401, codigo: 'token_invalido' }, 'Sua sessão terminou. Entre de novo.'],
    [
      { status: 429, codigo: 'limite_excedido', esperaSegundos: 15 },
      'Muitas tentativas. Tente de novo em 15 s.',
    ],
    [
      { status: 503, codigo: 'servico_indisponivel' },
      'A Central está indisponível no momento. Tente de novo.',
    ],
    [{ status: null, codigo: 'rede' }, 'A Central está indisponível no momento. Tente de novo.'],
  ] as [ErroCentral, string][])(
    'erro %j: texto do catálogo e "Tentar de novo"',
    async (erro, texto) => {
      const operadores = vi
        .fn<ClienteCentral['operadores']>()
        .mockResolvedValueOnce(falha(erro))
        .mockImplementation((p) => Promise.resolve(ok(paginaOperadoresFicticia(p.pagina, 3))));
      abrir('/central/operadores?pagina=1', clienteCentralFalso({ operadores }));
      expect(await screen.findByRole('alert')).toHaveTextContent(texto);
      await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
      expect(await screen.findByText('Página 1 de 1. 3 operadores.')).toBeInTheDocument();
      expect(operadores).toHaveBeenCalledTimes(2);
    },
  );

  test('trocar de página cancela a carga anterior (a resposta atrasada não aparece)', async () => {
    let resolverPrimeira: ((r: Resultado<Pagina<OperadorResumo>>) => void) | undefined;
    const operadores = vi.fn<ClienteCentral['operadores']>((p) =>
      p.pagina === 1
        ? new Promise((resolver) => {
            resolverPrimeira = resolver;
          })
        : Promise.resolve(ok(paginaOperadoresFicticia(p.pagina, 45))),
    );
    abrir('/central/operadores?pagina=1', clienteCentralFalso({ operadores }));
    await userEvent.click(screen.getByRole('link', { name: 'ir para a página 2 (teste)' }));
    expect(await screen.findByText('Página 2 de 3. 45 operadores.')).toBeInTheDocument();
    const sinal = operadores.mock.calls[0]?.[1];
    expect(sinal?.aborted).toBe(true);
    resolverPrimeira?.(ok(paginaOperadoresFicticia(1, 45)));
    await new Promise((resolver) => setTimeout(resolver, 20));
    expect(screen.getByText('Página 2 de 3. 45 operadores.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test.each([
    ['com dados', 45],
    ['vazia', 0],
  ])('sem falhas de acessibilidade (%s)', async (_nome, total) => {
    const { cliente } = clienteLista(total);
    const { container } = abrir('/central/operadores?pagina=1', cliente);
    await screen.findByText(
      total === 0 ? 'Nenhum operador cadastrado.' : 'Página 1 de 3. 45 operadores.',
    );
    expect(await axe(container)).toHaveNoViolations();
  });

  test('sem falhas de acessibilidade (erro)', async () => {
    const operadores = vi.fn<ClienteCentral['operadores']>(() =>
      Promise.resolve(falha({ status: 503, codigo: 'servico_indisponivel' })),
    );
    const { container } = abrir(
      '/central/operadores?pagina=1',
      clienteCentralFalso({ operadores }),
    );
    await screen.findByRole('alert');
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('Operadores: detalhe', () => {
  const ID = OPERADOR_COM_HISTORICO_FICTICIO.id;

  test.each([
    'abc',
    'sem-operador',
    `${uuidFicticio(1).slice(0, -1)}z`,
    'operador-01@exemplo.invalid',
  ])('id %j que não é UUID: "Não encontrado.", sem nenhuma chamada', (id) => {
    const { cliente, operador, catalogo } = clienteDetalhe();
    abrir(`/central/operadores/${id}`, cliente);
    expect(screen.getByText('Não encontrado.')).toBeInTheDocument();
    expect(operador).not.toHaveBeenCalled();
    expect(catalogo).not.toHaveBeenCalled();
  });

  test('404 da API: o mesmo "Não encontrado.", sem "Tentar de novo"', async () => {
    const { cliente } = clienteDetalhe(() =>
      Promise.resolve(falha({ status: 404, codigo: 'nao_encontrado' })),
    );
    abrir(`/central/operadores/${uuidFicticio(0xfff)}`, cliente);
    expect(await screen.findByText('Não encontrado.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  test('dados com o e-mail completo (só aqui), nunca no título da aba', async () => {
    const { cliente, operador, catalogo } = clienteDetalhe();
    abrir(`/central/operadores/${ID}?pagina=2`, cliente);
    expect(await screen.findByText('operador-01@exemplo.invalid')).toBeInTheDocument();
    expect(operador).toHaveBeenCalledWith(ID, expect.any(AbortSignal));
    expect(catalogo).toHaveBeenCalledOnce();
    expect(screen.getByRole('heading', { level: 1, name: 'Operador' })).toBeInTheDocument();
    await waitFor(() => {
      expect(document.title).toBe('Operador · Safety Car');
    });
    expect(document.title).not.toContain('@');
    // UUID só nos href, nunca no texto (o <Local> do teste mostra a URL e fica de fora).
    const texto = document.body.textContent.replace(local(), '');
    expect(texto).not.toMatch(/00000000-/);
  });

  test('permissões: nomes do catálogo, sensível, não efetiva, inicial, manual e código fora do catálogo', async () => {
    const { cliente } = clienteDetalhe();
    abrir(`/central/operadores/${ID}`, cliente);
    const vigentes = await screen.findByRole('list', { name: 'Permissões vigentes' });
    const revogadas = screen.getByRole('list', { name: 'Permissões revogadas' });

    const itensVigentes = within(vigentes).getAllByRole('listitem');
    expect(itensVigentes).toHaveLength(3);
    expect(itensVigentes[0]).toHaveTextContent('Administrar permissões');
    expect(itensVigentes[0]).toHaveTextContent('Sensível');
    expect(itensVigentes[0]).toHaveTextContent('Concessão inicial.');
    expect(itensVigentes[1]).toHaveTextContent('Solicitar reajuste de taxas');
    expect(itensVigentes[1]).toHaveTextContent('Não efetiva');
    expect(itensVigentes[1]).toHaveTextContent(
      'o operador está inativo ou o usuário não está ativo',
    );
    expect(itensVigentes[2]).toHaveTextContent('permissao_fora_do_catalogo');

    const itensRevogados = within(revogadas).getAllByRole('listitem');
    expect(itensRevogados).toHaveLength(2);
    expect(itensRevogados[0]).toHaveTextContent('Aprovar reajuste de taxas');
    expect(itensRevogados[0]).toHaveTextContent('Revogada em');
    expect(itensRevogados[1]).toHaveTextContent('Revogação manual.');
  });

  test('"Ver quem concedeu/revogou": nome acessível único (com a permissão), sem UUID nem e-mail', async () => {
    const { cliente } = clienteDetalhe();
    abrir(`/central/operadores/${ID}?pagina=2`, cliente);
    await screen.findByRole('list', { name: 'Permissões vigentes' });
    const links = screen.getAllByRole('link', { name: /^Ver quem (concedeu|revogou)/ });
    expect(links).toHaveLength(5);
    const nomes = links.map((l) => l.textContent);
    expect(new Set(nomes).size).toBe(nomes.length);
    for (const link of links) {
      const nome = link.textContent;
      expect(nome).toMatch(
        /\((Solicitar reajuste de taxas|Aprovar reajuste de taxas|permissao_fora_do_catalogo), (concedida|revogada) em /,
      );
      expect(nome).not.toMatch(/00000000-|@/);
      expect(link.getAttribute('href')).toMatch(
        /^\/central\/operadores\/00000000-[0-9a-f-]+\?pagina=2$/,
      );
    }
    expect(links[0]).toHaveAttribute(
      'href',
      `/central/operadores/${uuidFicticio(0xb002)}?pagina=2`,
    );
  });

  test('seguir "Ver quem concedeu" abre o detalhe dessa pessoa', async () => {
    const { cliente, operador } = clienteDetalhe();
    abrir(`/central/operadores/${ID}?pagina=2`, cliente);
    await screen.findByRole('list', { name: 'Permissões vigentes' });
    await userEvent.click(primeiro(screen.getAllByRole('link', { name: /^Ver quem concedeu/ })));
    expect(await screen.findByText('operador-02@exemplo.invalid')).toBeInTheDocument();
    expect(operador).toHaveBeenLastCalledWith(uuidFicticio(0xb002), expect.any(AbortSignal));
    expect(local()).toBe(`/central/operadores/${uuidFicticio(0xb002)}?pagina=2`);
  });

  test.each([
    ['?pagina=2', '/central/operadores?pagina=2'],
    ['', '/central/operadores?pagina=1'],
    ['?pagina=abc', '/central/operadores?pagina=1'],
    ['?pagina=0', '/central/operadores?pagina=1'],
    ['?pagina=10001', '/central/operadores?pagina=1'],
  ])('"Voltar para operadores" (%j) → %s', async (consulta, destino) => {
    const { cliente } = clienteDetalhe();
    abrir(`/central/operadores/${ID}${consulta}`, cliente);
    expect(screen.getByRole('link', { name: 'Voltar para operadores' })).toHaveAttribute(
      'href',
      destino,
    );
    await screen.findByText('operador-01@exemplo.invalid');
  });

  test('escritas no detalhe: "Revogar", "Desativar operador" e "Alterar status da conta"; sem o cartão "Próximas entregas"', async () => {
    const { cliente } = clienteDetalhe();
    abrir(`/central/operadores/${ID}`, cliente);
    await screen.findByText('operador-01@exemplo.invalid');
    expect(screen.queryByText('Próximas entregas')).not.toBeInTheDocument();
    expect(screen.queryByText(/próxima entrega/)).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Revogar Administrar permissões' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Desativar operador' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Alterar status da conta' })).toBeInTheDocument();
    // Suspender e bloquear ficam DENTRO do painel de status; cadastrar, na tela própria.
    const botoes = screen.queryAllByRole('button').map((b) => b.textContent);
    for (const proibido of ['Cadastrar', 'Suspender', 'Bloquear']) {
      expect(botoes.some((b) => b.includes(proibido))).toBe(false);
    }
  });

  test('catálogo falhou: as permissões aparecem pelo código, com o aviso e "Tentar de novo"', async () => {
    const catalogo = vi
      .fn<ClienteCentral['catalogo']>()
      .mockResolvedValueOnce(falha({ status: 503, codigo: 'servico_indisponivel' }))
      .mockResolvedValue(ok(CATALOGO_COMPLETO_FICTICIO));
    const { cliente } = clienteDetalhe(undefined, catalogo);
    abrir(`/central/operadores/${ID}`, cliente);
    expect(await screen.findByRole('alert')).toHaveTextContent('indisponível');
    expect(screen.getAllByText('conceder_permissao').length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('Administrar permissões')).toBeInTheDocument();
  });

  test('operador falhou (503): texto do catálogo e "Tentar de novo"', async () => {
    const operador = vi
      .fn<ClienteCentral['operador']>()
      .mockResolvedValueOnce(falha({ status: 503, codigo: 'servico_indisponivel' }))
      .mockResolvedValue(ok(OPERADOR_COM_HISTORICO_FICTICIO));
    const { cliente } = clienteDetalhe(operador);
    abrir(`/central/operadores/${ID}`, cliente);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A Central está indisponível no momento. Tente de novo.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('operador-01@exemplo.invalid')).toBeInTheDocument();
  });

  test('sem falhas de acessibilidade', async () => {
    const { cliente } = clienteDetalhe();
    const { container } = abrir(`/central/operadores/${ID}`, cliente);
    await screen.findByRole('list', { name: 'Permissões vigentes' });
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('Operadores: guarda (conceder_permissao)', () => {
  test.each([
    ['nenhuma'],
    ['solicitarReajuste'],
    ['aprovarReajuste'],
    ['administrarParametros'],
    ['aprovarParametro'],
    ['analisarCadastros'],
  ] as [PerfilPermissao][])(
    'perfil %s: "Acesso restrito" na lista e no detalhe, sem chamar a API',
    (perfil) => {
      const operadores = vi.fn<ClienteCentral['operadores']>();
      const operador = vi.fn<ClienteCentral['operador']>();
      const catalogo = vi.fn<ClienteCentral['catalogo']>();
      const cliente = clienteCentralFalso({ operadores, operador, catalogo });
      for (const caminho of [
        '/central/operadores?pagina=1',
        `/central/operadores/${uuidFicticio(0xb001)}`,
      ]) {
        const { unmount } = abrir(caminho, cliente, perfil);
        expect(
          screen.getByRole('heading', { level: 1, name: 'Acesso restrito' }),
        ).toBeInTheDocument();
        expect(screen.getByText('Você não tem acesso a isto.')).toBeInTheDocument();
        unmount();
      }
      expect(operadores).not.toHaveBeenCalled();
      expect(operador).not.toHaveBeenCalled();
      expect(catalogo).not.toHaveBeenCalled();
    },
  );
});

describe('selo "Você" (operadorId do /eu, etapa 7-0)', () => {
  test('na lista, só na linha do operador logado', async () => {
    const { cliente } = clienteLista(5);
    const voce = operadorFicticio(3).id;
    // O /eu traz o id em minúsculas (guarda); a comparação é exata.
    const sessao = sessaoCentralFalsa({
      acesso: liberado({ ...euCom('conceder'), operadorId: voce }),
      cliente,
    });
    renderizarCentral(
      <Routes>
        <Route path="central/operadores" element={<Operadores />} />
      </Routes>,
      { sessao, caminho: '/central/operadores?pagina=1' },
    );
    const linhas = (await screen.findAllByRole('row')).slice(1);
    const comSelo = linhas.filter((l) => within(l).queryByText('Você') !== null);
    expect(comSelo).toHaveLength(1);
    const linha = comSelo.at(0);
    if (linha === undefined) throw new Error('sem a linha do operador logado');
    expect(within(linha).getByRole('link')).toHaveAttribute(
      'href',
      `/central/operadores/${voce}?pagina=1`,
    );
  });

  test('no detalhe de outro operador, sem selo', async () => {
    const { cliente } = clienteDetalhe();
    abrir(`/central/operadores/${operadorFicticio(2).id}`, cliente);
    await screen.findByText('operador-02@exemplo.invalid');
    expect(screen.queryByText('Você')).not.toBeInTheDocument();
  });
});
