import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, test, vi } from 'vitest';
import { axe } from 'vitest-axe';
import {
  CATALOGO_COMPLETO_FICTICIO,
  euCom,
  type PerfilPermissao,
  TOKEN_FICTICIO,
} from '../../testes/central.ts';
import {
  clienteCentralFalso,
  liberado,
  renderizarCentral,
  servicoCentralFalso,
  sessaoCentralFalsa,
} from '../../testes/sessaoCentral.tsx';
import type { Resultado } from '../api/cliente.ts';
import type { Eu, PermissaoCatalogo } from '../api/tipos.ts';
import { ContextoSessaoCentral } from '../autenticacao/contexto.ts';
import { ProvedorSessaoCentral } from '../autenticacao/ProvedorSessaoCentral.tsx';
import { LayoutCentral } from '../layout/LayoutCentral.tsx';
import { MinhasPermissoes } from './MinhasPermissoes.tsx';
import { RotaCentralProtegida } from './RotaCentralProtegida.tsx';

const catalogoOk = (itens: PermissaoCatalogo[] = CATALOGO_COMPLETO_FICTICIO) =>
  vi.fn(() => Promise.resolve<Resultado<PermissaoCatalogo[]>>({ ok: true, valor: itens }));

function abrir(perfil: PerfilPermissao, catalogo = catalogoOk()) {
  const sessao = sessaoCentralFalsa({
    acesso: liberado(euCom(perfil)),
    cliente: clienteCentralFalso({ catalogo }),
  });
  const resultado = renderizarCentral(<MinhasPermissoes />, {
    sessao,
    caminho: '/central/minhas-permissoes',
  });
  return { sessao, catalogo, ...resultado };
}

describe('Minhas permissões', () => {
  test('lista as permissões efetivas com nome e descrição do catálogo; marca as sensíveis', async () => {
    abrir('todas');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Minhas permissões' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('Administrar parâmetros')).toBeInTheDocument();
    const itens = screen.getAllByRole('listitem');
    expect(itens).toHaveLength(6);
    const conceder = itens.find((li) => li.textContent.includes('Administrar permissões'));
    expect(conceder).toHaveTextContent('Sensível');
    expect(conceder).toHaveTextContent('Descrição fictícia de Administrar permissões.');
    expect(conceder).toHaveTextContent('pedem o código do autenticador');
    const solicitar = itens.find((li) => li.textContent.includes('Solicitar reajuste de taxas'));
    expect(solicitar).not.toHaveTextContent('Sensível');
    await waitFor(() => {
      expect(document.title).toBe('Minhas permissões · Safety Car');
    });
  });

  test('mostra só as permissões do operador, não o catálogo inteiro', async () => {
    abrir('aprovarParametro');
    expect(await screen.findByText('Aprovar alteração de parâmetro')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.queryByText('Administrar permissões')).not.toBeInTheDocument();
  });

  test('avisos fixos: dois portadores, quem pede não decide, nada é concedido aqui', async () => {
    abrir('nenhuma');
    expect(
      await screen.findByText('Você ainda não tem permissões na Central.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Parâmetro sensível: duas pessoas')).toBeInTheDocument();
    expect(
      screen.getByText(/dois portadores: um com “Administrar parâmetros”/),
    ).toBeInTheDocument();
    expect(screen.getByText(/“Aprovar alteração de parâmetro”, que decide/)).toBeInTheDocument();
    expect(screen.getByText('Quem pede não decide')).toBeInTheDocument();
    expect(screen.getByText('Nenhuma permissão é concedida aqui')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /conceder|revogar/i })).not.toBeInTheDocument();
  });

  test('código fora do catálogo: mostra o código, sem descrição', async () => {
    abrir('conceder', catalogoOk([]));
    expect(await screen.findByText('conceder_permissao')).toBeInTheDocument();
    expect(screen.getByText('Sem descrição no catálogo.')).toBeInTheDocument();
  });

  test('nome e descrição do catálogo só como texto (marcação não vira HTML)', async () => {
    const malicioso: PermissaoCatalogo = {
      codigo: 'conceder_permissao',
      nome: '<img src=x onerror=alert(1)>Nome',
      descricao: '<b>negrito</b>',
      sensivel: true,
      ativo: true,
    };
    const { container } = abrir('conceder', catalogoOk([malicioso]));
    expect(await screen.findByText('<img src=x onerror=alert(1)>Nome')).toBeInTheDocument();
    expect(screen.getByText('<b>negrito</b>')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('b')).toBeNull();
  });

  test.each([
    [403, 'acesso_negado', 'Você não tem acesso a isto.'],
    [503, 'servico_indisponivel', 'A Central está indisponível no momento. Tente de novo.'],
    [null, 'rede', 'A Central está indisponível no momento. Tente de novo.'],
  ])('erro do catálogo %s %s: texto do catálogo de mensagens', async (status, codigo, texto) => {
    const catalogo = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, erro: { status, codigo } })
      .mockResolvedValueOnce({ ok: true, valor: CATALOGO_COMPLETO_FICTICIO });
    abrir('conceder', catalogo);
    expect(await screen.findByRole('alert')).toHaveTextContent(texto);
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('Administrar permissões')).toBeInTheDocument();
    expect(catalogo).toHaveBeenCalledTimes(2);
  });

  test('ao abrir: uma consulta do catálogo e um recarregar, também no StrictMode', async () => {
    const catalogo = catalogoOk();
    const sessao = sessaoCentralFalsa({
      acesso: liberado(euCom('todas')),
      cliente: clienteCentralFalso({ catalogo }),
    });
    render(
      <StrictMode>
        <ContextoSessaoCentral value={sessao}>
          <MemoryRouter>
            <MinhasPermissoes />
          </MemoryRouter>
        </ContextoSessaoCentral>
      </StrictMode>,
    );
    await screen.findByText('Administrar permissões');
    expect(catalogo).toHaveBeenCalledOnce();
    expect(sessao.recarregar).toHaveBeenCalledOnce();
  });

  test('sem falhas de acessibilidade; sem e-mail nem id na tela', async () => {
    const { container } = abrir('todas');
    await screen.findByText('Administrar permissões');
    expect(await axe(container)).toHaveNoViolations();
    expect(document.body.textContent).not.toMatch(/@|00000000-/);
  });
});

describe('Minhas permissões com a sessão real (provedor)', () => {
  test('o recarregar ao abrir não passa por "verificando": a tela continua montada', async () => {
    const eu = vi.fn(() => Promise.resolve<Resultado<Eu>>({ ok: true, valor: euCom('todas') }));
    const catalogo = catalogoOk();
    const cliente = clienteCentralFalso({ eu, catalogo });
    render(
      <MemoryRouter initialEntries={['/central/minhas-permissoes']}>
        <ProvedorSessaoCentral
          servico={servicoCentralFalso({ restaurar: vi.fn(() => Promise.resolve(TOKEN_FICTICIO)) })}
          caminhoInicial="/central/minhas-permissoes"
          criarCliente={() => cliente}
        >
          <Routes>
            <Route path="central" element={<RotaCentralProtegida />}>
              <Route element={<LayoutCentral />}>
                <Route path="minhas-permissoes" element={<MinhasPermissoes />} />
              </Route>
            </Route>
          </Routes>
        </ProvedorSessaoCentral>
      </MemoryRouter>,
    );

    const titulo = await screen.findByRole('heading', { level: 1, name: 'Minhas permissões' });
    await screen.findByText('Administrar permissões');
    // Abertura da sessão (1) + o recarregar da tela (1); o catálogo, uma vez.
    await waitFor(() => {
      expect(eu).toHaveBeenCalledTimes(2);
    });
    expect(catalogo).toHaveBeenCalledOnce();
    // O mesmo <h1>: a tela não desmontou (nem passou pela tela "Entrando…").
    expect(screen.getByRole('heading', { level: 1, name: 'Minhas permissões' })).toBe(titulo);
    expect(screen.queryByText('Entrando…')).not.toBeInTheDocument();
    // Sem laço: depois de assentar, nenhuma chamada a mais.
    await new Promise((resolver) => setTimeout(resolver, 50));
    expect(eu).toHaveBeenCalledTimes(2);
    expect(catalogo).toHaveBeenCalledOnce();
  });
});
