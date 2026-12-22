import { render, screen, within } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import { axe } from 'vitest-axe';
import { itemSimulacaoFicticio, SIMULACAO_FICTICIA } from '../../testes/central.ts';
import type { ItemSimulacao, ProblemaSimulacao } from '../api/tipos.ts';
import { ResumoSimulacao } from './ResumoSimulacao.tsx';

// Resumo da simulação (etapa 9-2b). Tudo fictício.
const itens = (...problemas: (ProblemaSimulacao | null)[]): ItemSimulacao[] =>
  problemas.map((problema, i) => itemSimulacaoFicticio(i, { problema }));

const aviso = () => screen.queryByText('A aprovação seria recusada agora');
/** O corpo do aviso (o título fica num <p> à parte, no CartaoAviso). */
const textoDoAviso = () => aviso()?.nextElementSibling?.textContent ?? '';

describe('ResumoSimulacao', () => {
  test('sem problema (semente 9-0): contagens, sem lista nem aviso, limite e nota do pedido', () => {
    render(
      <ResumoSimulacao
        itens={SIMULACAO_FICTICIA.itens}
        limiteVariacaoBp={2000}
        limiteDoPedidoBp={2000}
      />,
    );
    expect(screen.getByText('4 regras no escopo; 4 mudariam de valor.')).toBeVisible();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(aviso()).not.toBeInTheDocument();
    expect(screen.getByText('Limite vigente: 20%')).toBeVisible();
    expect(
      screen.getByText('Só para informação: a aprovação usa o limite registrado no pedido (20%).'),
    ).toBeVisible();
    expect(
      screen.getByText(
        'A aprovação calcula de novo, com as regras do momento: o resultado pode mudar.',
      ),
    ).toBeVisible();
  });

  test('uma linha por problema presente, na ordem do banco, com a contagem', () => {
    render(
      <ResumoSimulacao
        itens={itens('sem_alteracao', null, 'a_definir', 'a_definir', 'sem_alteracao', null)}
        limiteVariacaoBp={2000}
      />,
    );
    expect(screen.getByText('6 regras no escopo; 2 mudariam de valor.')).toBeVisible();
    expect(
      within(screen.getByRole('list', { name: 'Regras com problema' }))
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Valor ainda a definir: 2 regras', 'O valor não muda (arredondamento): 2 regras']);
  });

  test.each([
    ['SC019: escopo vazio', [], 'nenhuma regra vigente está no escopo'],
    ['SC013: a definir', ['a_definir', 'acima_10000_pb'], 'há valores ainda a definir'],
    [
      'SC021: regra futura',
      ['regra_futura', null],
      'há regra com vigência futura ou que termina antes de o reajuste valer',
    ],
    [
      'SC021: termina antes do início',
      ['termina_antes_do_inicio'],
      'há regra com vigência futura ou que termina antes de o reajuste valer',
    ],
    [
      'SC022: negativo',
      ['negativo', null],
      'alguma regra ficaria negativa, zerada ou acima de 100%',
    ],
    ['SC022: zeraria', ['zeraria'], 'alguma regra ficaria negativa, zerada ou acima de 100%'],
    [
      'SC022: acima de 10000 pb',
      ['acima_10000_pb', null],
      'alguma regra ficaria negativa, zerada ou acima de 100%',
    ],
    [
      'SC022: todas sem alteração',
      ['sem_alteracao', 'sem_alteracao'],
      'nenhuma regra mudaria de valor',
    ],
  ] as const)('aviso %s: o motivo por extenso, sem o código', (_nome, problemas, motivo) => {
    render(<ResumoSimulacao itens={itens(...problemas)} limiteVariacaoBp={2000} />);
    expect(aviso()).toBeVisible();
    expect(textoDoAviso()).toBe(`Se fosse aprovado agora, o pedido seria recusado: ${motivo}.`);
    expect(document.body.textContent).not.toMatch(/SC0|_|valor_a_definir|escopo_vazio/);
  });

  test('escopo vazio: "0 regras no escopo"', () => {
    render(<ResumoSimulacao itens={[]} limiteVariacaoBp={2000} />);
    expect(screen.getByText('0 regras no escopo; 0 mudariam de valor.')).toBeVisible();
  });

  test('sem_alteracao com outras que mudam: sem aviso; singular', () => {
    render(<ResumoSimulacao itens={itens('sem_alteracao', null)} limiteVariacaoBp={2000} />);
    expect(screen.getByText('2 regras no escopo; 1 mudaria de valor.')).toBeVisible();
    expect(screen.getByText('O valor não muda (arredondamento): 1 regra')).toBeVisible();
    expect(aviso()).not.toBeInTheDocument();
  });

  test('limite vigente nulo: "indisponível"; sem limite do pedido (9-3a): sem a nota', () => {
    render(<ResumoSimulacao itens={itens(null)} limiteVariacaoBp={null} />);
    expect(screen.getByText('Limite vigente: indisponível')).toBeVisible();
    expect(screen.queryByText(/limite registrado no pedido/)).not.toBeInTheDocument();
  });

  test('limite com fração de ponto (1025 pb) e lote sem limite registrado', () => {
    render(<ResumoSimulacao itens={itens(null)} limiteVariacaoBp={1025} limiteDoPedidoBp={null} />);
    expect(screen.getByText('Limite vigente: 10,25%')).toBeVisible();
    expect(
      screen.getByText('Só para informação: a aprovação usa o limite registrado no pedido.'),
    ).toBeVisible();
  });

  test('sem violações do axe (com aviso e lista)', async () => {
    const { container } = render(
      <ResumoSimulacao
        itens={itens('a_definir', null)}
        limiteVariacaoBp={2000}
        limiteDoPedidoBp={2000}
      />,
    );
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('ResumoSimulacao: momento (D6, 9-3a)', () => {
  const COM_RECUSA = itens('a_definir', null);

  test('padrão = "aprovacao": a mesma árvore da 9-2b, com e sem aviso', () => {
    for (const lista of [COM_RECUSA, SIMULACAO_FICTICIA.itens]) {
      const padrao = render(
        <ResumoSimulacao itens={lista} limiteVariacaoBp={2000} limiteDoPedidoBp={2000} />,
      );
      const antes = padrao.container.cloneNode(true);
      padrao.unmount();
      const explicito = render(
        <ResumoSimulacao
          itens={lista}
          limiteVariacaoBp={2000}
          limiteDoPedidoBp={2000}
          momento="aprovacao"
        />,
      );
      expect(explicito.container.isEqualNode(antes)).toBe(true);
      explicito.unmount();
    }
  });

  test('"pedido": título e frase do pedido; nada da aprovação no aviso', () => {
    render(<ResumoSimulacao itens={COM_RECUSA} limiteVariacaoBp={2000} momento="pedido" />);
    const titulo = screen.getByText('O pedido seria recusado agora');
    expect(titulo).toBeVisible();
    expect(titulo.nextElementSibling?.textContent).toBe(
      'Se fosse pedido agora, seria recusado: há valores ainda a definir.',
    );
    expect(aviso()).not.toBeInTheDocument();
  });

  test('"pedido" sem recusa: sem aviso', () => {
    render(
      <ResumoSimulacao itens={SIMULACAO_FICTICIA.itens} limiteVariacaoBp={2000} momento="pedido" />,
    );
    expect(screen.queryByText('O pedido seria recusado agora')).not.toBeInTheDocument();
  });
});
