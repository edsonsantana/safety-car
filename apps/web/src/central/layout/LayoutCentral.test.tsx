import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { describe, expect, test } from 'vitest';
import { axe } from 'vitest-axe';
import { euCom, type PerfilPermissao } from '../../testes/central.ts';
import { liberado, renderizarCentral, sessaoCentralFalsa } from '../../testes/sessaoCentral.tsx';
import { LayoutCentral } from './LayoutCentral.tsx';

function abrir(perfil: PerfilPermissao = 'todas') {
  const sessao = sessaoCentralFalsa({ acesso: liberado(euCom(perfil)) });
  const resultado = renderizarCentral(
    <Routes>
      <Route path="central" element={<LayoutCentral />}>
        <Route index element={<h1>Conteúdo</h1>} />
        <Route path="minhas-permissoes" element={<h1>Outra tela</h1>} />
      </Route>
    </Routes>,
    { sessao },
  );
  return { sessao, ...resultado };
}

const menu = () => screen.getByRole('navigation', { name: 'Menu da Central' });

describe('LayoutCentral', () => {
  test('landmarks: cabeçalho, menu e conteúdo; "Pular para o conteúdo" é o primeiro foco', async () => {
    abrir();
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(menu()).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveAttribute('id', 'conteudo');
    await userEvent.tab();
    expect(screen.getByRole('link', { name: 'Pular para o conteúdo' })).toHaveFocus();
  });

  test('itens prontos são links (o atual com aria-current); "em breve" não é link nem focável', () => {
    abrir('todas');
    const nav = menu();
    expect(within(nav).getByRole('link', { name: 'Painel' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(nav).getByRole('link', { name: 'Minhas permissões' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Operadores' })).toHaveAttribute(
      'href',
      '/central/operadores',
    );
    // Parâmetros ganhou tela na etapa 8a.
    expect(within(nav).getByRole('link', { name: 'Parâmetros' })).toHaveAttribute(
      'href',
      '/central/parametros',
    );
    // Pedidos de parâmetro ganhou tela na etapa 8d-1.
    expect(within(nav).getByRole('link', { name: 'Pedidos de parâmetro' })).toHaveAttribute(
      'href',
      '/central/pedidos-parametro',
    );
    // Reajustes ganhou tela na etapa 9-1; só "Primeira tarifa" continua "em breve".
    expect(within(nav).getByRole('link', { name: 'Reajustes' })).toHaveAttribute(
      'href',
      '/central/reajustes',
    );
    expect(within(nav).queryByRole('link', { name: /Primeira tarifa/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId('menu-em-breve-reajustes')).not.toBeInTheDocument();
    const emBreve = screen.getByTestId('menu-em-breve-definicoes');
    expect(emBreve).toHaveTextContent('Primeira tarifaem breve');
    expect(emBreve).toHaveAttribute('aria-disabled', 'true');
    expect(emBreve).not.toHaveAttribute('tabindex');
  });

  test.each([
    ['nenhuma', ['Painel', 'Minhas permissões']],
    ['conceder', ['Painel', 'Minhas permissões', 'Operadores']],
    ['aprovarParametro', ['Painel', 'Minhas permissões', 'Parâmetros', 'Pedidos de parâmetro']],
    ['analisarCadastros', ['Painel', 'Minhas permissões']],
  ] as [PerfilPermissao, string[]][])('perfil %s: itens %j', (perfil, esperados) => {
    abrir(perfil);
    const itens = within(menu())
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(itens).toEqual(esperados);
  });

  test('Sair no cabeçalho encerra a sessão', async () => {
    const { sessao } = abrir();
    await userEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Sair' }));
    expect(sessao.sair).toHaveBeenCalledOnce();
  });

  describe('gaveta (tela estreita)', () => {
    test('abrir leva o foco ao primeiro item; Esc fecha e devolve o foco ao botão', async () => {
      abrir();
      const botao = screen.getByRole('button', { name: 'Abrir menu' });
      expect(botao).toHaveAttribute('aria-expanded', 'false');
      expect(botao).toHaveAttribute('aria-controls', 'menu-central');
      await userEvent.click(botao);
      expect(screen.getByRole('button', { name: 'Fechar menu' })).toHaveAttribute(
        'aria-expanded',
        'true',
      );
      expect(within(menu()).getByRole('link', { name: 'Painel' })).toHaveFocus();
      await userEvent.keyboard('{Escape}');
      const fechado = screen.getByRole('button', { name: 'Abrir menu' });
      expect(fechado).toHaveAttribute('aria-expanded', 'false');
      expect(fechado).toHaveFocus();
    });

    test('clique fora fecha; clique dentro do menu não fecha', async () => {
      abrir();
      await userEvent.click(screen.getByRole('button', { name: 'Abrir menu' }));
      fireEvent.pointerDown(menu());
      expect(screen.getByRole('button', { name: 'Fechar menu' })).toBeInTheDocument();
      fireEvent.pointerDown(screen.getByRole('main'));
      expect(screen.getByRole('button', { name: 'Abrir menu' })).toHaveFocus();
    });

    test('escolher um item fecha a gaveta', async () => {
      abrir();
      await userEvent.click(screen.getByRole('button', { name: 'Abrir menu' }));
      await userEvent.click(within(menu()).getByRole('link', { name: 'Minhas permissões' }));
      expect(screen.getByRole('button', { name: 'Abrir menu' })).toHaveAttribute(
        'aria-expanded',
        'false',
      );
    });
  });

  test('sem falhas de acessibilidade (menu fechado e aberto)', async () => {
    const { container } = abrir();
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.click(screen.getByRole('button', { name: 'Abrir menu' }));
    expect(await axe(container)).toHaveNoViolations();
  });

  test('sem e-mail nem id na tela', () => {
    abrir();
    expect(document.body.textContent).not.toMatch(/@|00000000-/);
  });
});
