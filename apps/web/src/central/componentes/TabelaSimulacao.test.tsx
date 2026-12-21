import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test } from 'vitest';
import { axe } from 'vitest-axe';
import { itemSimulacaoFicticio, SIMULACAO_FICTICIA } from '../../testes/central.ts';
import type { ItemSimulacao } from '../api/tipos.ts';
import { TabelaSimulacao } from './TabelaSimulacao.tsx';

// Tabela da simulação (etapa 9-2b). Tudo fictício.
const LEGENDA = 'Simulação: valor atual e simulado';
const linhas = () => within(screen.getByRole('table')).getAllByRole('row').slice(1);
const celulas = () => linhas().map((tr) => [...tr.children].map((c) => c.textContent));

/** `n` regras fictícias sem problema, com regraId distinto. */
const semProblema = (n: number, inicio = 0) =>
  Array.from({ length: n }, (_, i) =>
    itemSimulacaoFicticio(inicio + i, { valorAtual: 8000 + i, valorNovo: 10400 + i }),
  );
const aDefinir = (n: number, inicio = 0) =>
  Array.from({ length: n }, (_, i) =>
    itemSimulacaoFicticio(inicio + i, {
      situacao: 'a_definir',
      valorAtual: 0,
      valorNovo: 0,
      problema: 'a_definir',
    }),
  );

const abrir = (itens: ItemSimulacao[]) =>
  render(<TabelaSimulacao itens={itens} legenda={LEGENDA} />);

describe('TabelaSimulacao', () => {
  test('colunas, legenda e valores na unidade de cada regra; sem problema: todas (até 50)', () => {
    abrir(SIMULACAO_FICTICIA.itens);
    expect(screen.getByRole('table', { name: LEGENDA })).toBeVisible();
    expect(
      within(screen.getByRole('table'))
        .getAllByRole('columnheader')
        .map((c) => c.textContent),
    ).toEqual([
      'Tipo de parceiro',
      'Serviço',
      'Abrangência',
      'Componente',
      'Atual',
      'Simulado',
      'Problema',
    ]);
    expect(celulas()).toEqual([
      ['Mecânica', 'Carga e troca de bateria', 'Nacional', 'Base', 'R$ 80,00', 'R$ 104,00', '—'],
      [
        'Mecânica',
        'Carga e troca de bateria',
        'Nacional',
        'Por km',
        'R$ 3,00/km',
        'R$ 3,90/km',
        '—',
      ],
      ['Mecânica', 'Carga e troca de bateria', 'Nacional', 'Mínimo', 'R$ 100,00', 'R$ 130,00', '—'],
      [
        'Mecânica',
        'Carga e troca de bateria',
        'Nacional',
        'Cancelamento',
        'R$ 30,00',
        'R$ 39,00',
        '—',
      ],
    ]);
    expect(screen.getByText('4 regras.')).toBeVisible();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  test('cada problema por extenso; "a definir" nunca aparece como R$ 0,00', () => {
    const pb = { unidade: 'pontos_base', componente: 'comissao_plataforma' } as const;
    abrir([
      itemSimulacaoFicticio(1, {
        situacao: 'a_definir',
        valorAtual: 0,
        valorNovo: 0,
        problema: 'a_definir',
        uf: 'SP',
      }),
      itemSimulacaoFicticio(2, { problema: 'regra_futura' }),
      itemSimulacaoFicticio(3, { problema: 'termina_antes_do_inicio' }),
      itemSimulacaoFicticio(4, { valorNovo: -100, problema: 'negativo' }),
      itemSimulacaoFicticio(5, { valorNovo: 0, problema: 'zeraria' }),
      itemSimulacaoFicticio(6, {
        ...pb,
        valorAtual: 8000,
        valorNovo: 10400,
        problema: 'acima_10000_pb',
      }),
      itemSimulacaoFicticio(7, { valorAtual: 1, valorNovo: 1, problema: 'sem_alteracao' }),
    ]);
    expect(celulas().map((c) => c.slice(2))).toEqual([
      ['SP', 'Base', 'A definir', '—', 'Valor ainda a definir'],
      ['Nacional', 'Base', 'R$ 80,00', 'R$ 104,00', 'Há uma versão futura agendada'],
      [
        'Nacional',
        'Base',
        'R$ 80,00',
        'R$ 104,00',
        'A regra deixa de valer antes de o reajuste começar',
      ],
      ['Nacional', 'Base', 'R$ 80,00', '-R$ 1,00', 'O valor ficaria negativo'],
      ['Nacional', 'Base', 'R$ 80,00', 'R$ 0,00', 'O valor ficaria zero'],
      ['Nacional', 'Comissão da plataforma', '80%', '104%', 'O valor passaria de 100%'],
      ['Nacional', 'Base', 'R$ 0,01', 'R$ 0,01', 'O valor não muda (arredondamento)'],
    ]);
    // Nenhum código cru nem UUID na tela.
    expect(document.body.textContent).not.toMatch(/00000000-|_|SC0|centavos/);
  });

  test('recolhida: só as com problema, na ordem da API; o botão alterna e mantém o foco', async () => {
    const itens = [
      ...semProblema(3),
      itemSimulacaoFicticio(10, { valorAtual: 1, valorNovo: 1, problema: 'sem_alteracao' }),
      ...semProblema(2, 20),
      ...aDefinir(1, 30),
    ];
    abrir(itens);
    expect(linhas()).toHaveLength(2);
    expect(celulas().map((c) => c[6])).toEqual([
      'O valor não muda (arredondamento)',
      'Valor ainda a definir',
    ]);
    expect(screen.getByText('Mostrando 2 de 7 regras: só as com problema.')).toBeVisible();
    const botao = screen.getByRole('button', { name: 'Mostrar todas as 7 regras' });
    expect(botao).toHaveAttribute('aria-expanded', 'false');
    expect(botao).toHaveAttribute('aria-controls', screen.getByRole('table').id);

    await userEvent.click(botao);
    expect(linhas()).toHaveLength(7);
    expect(screen.getByText('7 regras.')).toBeVisible();
    const deVolta = screen.getByRole('button', { name: 'Mostrar só as regras com problema' });
    expect(deVolta).toHaveFocus();
    expect(deVolta).toHaveAttribute('aria-expanded', 'true');

    await userEvent.click(deVolta);
    expect(linhas()).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Mostrar todas as 7 regras' })).toHaveFocus();
  });

  test('sem problema e mais de 50: as primeiras 50 e "Mostrar só as primeiras 50" na volta', async () => {
    abrir(semProblema(60));
    expect(linhas()).toHaveLength(50);
    expect(screen.getByText('Mostrando 50 de 60 regras.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Mostrar todas as 60 regras' }));
    expect(linhas()).toHaveLength(60);
    expect(screen.getByRole('button', { name: 'Mostrar só as primeiras 50' })).toHaveFocus();
  });

  test('exatamente 50 sem problema: todas, sem botão; todas com problema (até 50): sem botão', () => {
    const { unmount } = abrir(semProblema(50));
    expect(linhas()).toHaveLength(50);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    unmount();
    abrir(aDefinir(3));
    expect(linhas()).toHaveLength(3);
    expect(screen.getByText('Mostrando 3 de 3 regras: só as com problema.')).toBeVisible();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  test('banco real (1.180 a definir): 50 recolhidas; todas ao abrir', async () => {
    abrir(aDefinir(1180));
    expect(linhas()).toHaveLength(50);
    expect(screen.getByText('Mostrando 50 de 1180 regras: só as com problema.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Mostrar todas as 1180 regras' }));
    await waitFor(() => {
      expect(linhas()).toHaveLength(1180);
    });
  });

  test('uma regra: singular', () => {
    abrir(semProblema(1));
    expect(screen.getByText('1 regra.')).toBeVisible();
  });

  test('sem violações do axe (recolhida, com o botão)', async () => {
    const { container } = abrir([...semProblema(3), ...aDefinir(2, 10)]);
    expect(await axe(container)).toHaveNoViolations();
  });
});
