import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, type MockInstance, test, vi } from 'vitest';
import { axe } from 'vitest-axe';
import {
  euCom,
  PARAMETROS_FICTICIOS,
  type PerfilPermissao,
  uuidFicticio,
} from '../../testes/central.ts';
import { local } from '../../testes/detalheOperador.tsx';
import { Local } from '../../testes/RotasDetalhe.tsx';
import { clienteCentralFalso, liberado, sessaoCentralFalsa } from '../../testes/sessaoCentral.tsx';
import type { ClienteCentral, Resultado } from '../api/cliente.ts';
import type { ErroCentral } from '../api/erros.ts';
import type { AlteracaoParametroResumo, Pagina, ParametroVigente } from '../api/tipos.ts';
import { ContextoSessaoCentral } from '../autenticacao/contexto.ts';
import { itemMenu } from '../menu.ts';
import { ExigePermissao } from './ExigePermissao.tsx';
import { PedidosParametro } from './PedidosParametro.tsx';

// Lista de pedidos de alteração de parâmetro (etapa 8d-1, só leitura). Tudo fictício.
const ok = <T,>(valor: T): Resultado<T> => ({ ok: true, valor });
const falha = (erro: ErroCentral): Resultado<never> => ({ ok: false, erro });
const CAMINHO = '/central/pedidos-parametro';
const CHAVE = 'limite_variacao_reajuste';
const EU_ID = uuidFicticio(0xe0);
const OUTRO_ID = uuidFicticio(0xb012);

const CATALOGO = PARAMETROS_FICTICIOS.itens as unknown as ParametroVigente[];

const PEDIDOS: AlteracaoParametroResumo[] = [
  {
    id: uuidFicticio(0x9b03),
    chave: CHAVE,
    valorNovo: '25',
    valorNaCriacao: '20.50',
    situacao: 'solicitado',
    solicitadoPor: OUTRO_ID,
    solicitadoEm: '2026-12-08T12:00:00.000Z',
    decididoPor: null,
    decididoEm: null,
    inicioEfetivo: null,
  },
  {
    id: uuidFicticio(0x9b02),
    chave: CHAVE,
    valorNovo: '30.00',
    valorNaCriacao: null,
    situacao: 'cancelado',
    solicitadoPor: EU_ID,
    solicitadoEm: '2026-12-07T12:00:00.000Z',
    decididoPor: EU_ID,
    decididoEm: '2026-12-07T13:00:00.000Z',
    inicioEfetivo: null,
  },
  {
    id: uuidFicticio(0x9b01),
    chave: CHAVE,
    valorNovo: '22',
    valorNaCriacao: '20',
    situacao: 'aprovado',
    solicitadoPor: OUTRO_ID,
    solicitadoEm: '2026-12-06T12:00:00.000Z',
    decididoPor: uuidFicticio(0xb013),
    decididoEm: '2026-12-06T13:00:00.000Z',
    inicioEfetivo: '2026-12-06T13:00:00.000Z',
  },
  {
    id: uuidFicticio(0x9b00),
    chave: CHAVE,
    valorNovo: '21',
    valorNaCriacao: '20',
    situacao: 'rejeitado',
    solicitadoPor: OUTRO_ID,
    solicitadoEm: '2026-12-05T12:00:00.000Z',
    decididoPor: uuidFicticio(0xb013),
    decididoEm: '2026-12-05T13:00:00.000Z',
    inicioEfetivo: null,
  },
];

const pagina = (n: number, total = PEDIDOS.length, itens = PEDIDOS) =>
  ok<Pagina<AlteracaoParametroResumo>>({ pagina: n, limite: 20, total, itens });

function abrir({
  perfil = 'administrarParametros',
  caminho = `${CAMINHO}?pagina=1`,
  alteracoes,
  parametros,
}: {
  perfil?: PerfilPermissao;
  caminho?: string;
  alteracoes?: ClienteCentral['alteracoesParametro'];
  parametros?: ClienteCentral['parametros'];
} = {}) {
  const alteracoesParametro = vi.fn<ClienteCentral['alteracoesParametro']>(
    alteracoes ?? (({ pagina: n }) => Promise.resolve(pagina(n))),
  );
  const fParametros = vi.fn<ClienteCentral['parametros']>(
    parametros ?? (() => Promise.resolve(ok(CATALOGO))),
  );
  const cliente = clienteCentralFalso({ alteracoesParametro, parametros: fParametros });
  const sessao = sessaoCentralFalsa({
    acesso: liberado({ ...euCom(perfil), operadorId: EU_ID }),
    cliente,
  });
  const resultado = render(
    <ContextoSessaoCentral value={sessao}>
      <MemoryRouter initialEntries={[caminho]}>
        <Routes>
          <Route
            path="central/pedidos-parametro"
            element={
              <ExigePermissao item={itemMenu('pedidos-parametro')}>
                <PedidosParametro />
              </ExigePermissao>
            }
          />
        </Routes>
        <Local />
      </MemoryRouter>
    </ContextoSessaoCentral>,
  );
  return { ...resultado, alteracoesParametro, parametros: fParametros };
}

const tabela = () => screen.findByRole('table');
const linha = (valor: string) => {
  const alvo = screen
    .getAllByRole('row')
    .find((tr) => within(tr).queryByText(valor, { exact: false }) !== null);
  if (alvo === undefined) throw new Error(`sem a linha ${valor}`);
  return alvo;
};
const celulas = (tr: HTMLElement) => [...tr.querySelectorAll('th, td')].map((c) => c.textContent);

// Todo aviso do React (chave repetida, act, prop inválida) vai ao console.error: aqui, falha o teste.
let erroNoConsole: MockInstance<typeof console.error>;
beforeEach(() => {
  erroNoConsole = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  const chamadas = erroNoConsole.mock.calls.map((argumentos) => argumentos.map(String).join(' '));
  erroNoConsole.mockRestore();
  expect(chamadas, 'console.error durante o teste').toEqual([]);
});

describe('lista', () => {
  test('título, 20 por página, sem filtro, e as linhas com nome, valores, situação, data e pessoa', async () => {
    const { alteracoesParametro } = abrir();
    expect(screen.getByRole('heading', { level: 1, name: 'Pedidos de parâmetro' })).toBeVisible();
    await tabela();
    expect(alteracoesParametro).toHaveBeenCalledWith(
      { pagina: 1, limite: 20 },
      expect.any(AbortSignal),
    );
    expect(screen.getByText('Página 1 de 1. 4 pedidos.')).toHaveAttribute('role', 'status');
    expect(celulas(linha('20,5% → 25%'))).toEqual([
      'Limite de variação do reajuste',
      '20,5% → 25%',
      'Em aberto',
      expect.stringMatching(/^\d{2}\/12\/2026 \d{2}:\d{2}$/),
      'Outra pessoa',
      'Ver pedido',
    ]);
    // Valor na criação nulo: "—"; zeros à direita saem; o próprio operador é "Você".
    expect(celulas(linha('— → 30%'))).toEqual([
      'Limite de variação do reajuste',
      '— → 30%',
      'Cancelado',
      expect.any(String),
      'Você',
      'Ver pedido',
    ]);
    expect(within(linha('20% → 22%')).getByText('Aprovado')).toBeVisible();
    expect(within(linha('20% → 21%')).getByText('Rejeitado')).toBeVisible();
    // Sem conceder_permissao, o único link de cada linha é o do detalhe; nenhum dado de pessoa.
    const links = within(screen.getByRole('table')).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual(Array(4).fill('Ver pedido'));
    expect(document.body.textContent).not.toMatch(/00000000-|@/);
    await waitFor(() => {
      expect(document.title).toBe('Pedidos de parâmetro · Safety Car');
    });
  });

  test('com conceder_permissao: "Ver operador" com nome acessível único', async () => {
    abrir({ perfil: 'todas' });
    await tabela();
    const links = screen.getAllByRole('link', { name: /^Ver operador que pediu / });
    expect(links).toHaveLength(3);
    expect(new Set(links.map((l) => l.getAttribute('aria-label'))).size).toBe(3);
    expect(
      within(linha('20,5% → 25%')).getByRole('link', { name: /^Ver operador / }),
    ).toHaveAttribute('href', `/central/operadores/${OUTRO_ID}`);
    expect(
      within(linha('— → 30%')).queryByRole('link', { name: /^Ver operador / }),
    ).not.toBeInTheDocument();
  });

  test('"Ver pedido": um por linha, nome acessível único, leva ao detalhe', async () => {
    abrir({ perfil: 'todas' });
    await tabela();
    const links = screen.getAllByRole('link', { name: /^Ver pedido / });
    expect(links).toHaveLength(4);
    expect(new Set(links.map((l) => l.getAttribute('aria-label'))).size).toBe(4);
    const aberto = within(linha('20,5% → 25%')).getByRole('link', { name: /^Ver pedido / });
    expect(aberto).toHaveAccessibleName(
      expect.stringMatching(
        /^Ver pedido 20,5% → 25% de \d{2}\/12\/2026 \d{2}:\d{2} \(Limite de variação do reajuste\)$/,
      ) as string,
    );
    expect(aberto).toHaveAttribute('href', `${CAMINHO}/${uuidFicticio(0x9b03)}`);
    expect(
      within(linha('— → 30%')).getByRole('link', { name: /^Ver pedido — → 30% de / }),
    ).toHaveAttribute('href', `${CAMINHO}/${uuidFicticio(0x9b02)}`);
  });

  test('catálogo indisponível: a lista segue, sem a unidade', async () => {
    abrir({
      parametros: () => Promise.resolve(falha({ status: 503, codigo: 'servico_indisponivel' })),
    });
    await tabela();
    expect(linha('20,5 → 25')).toBeInTheDocument();
  });

  test('vazio: "Nenhum pedido encontrado."', async () => {
    abrir({ alteracoes: () => Promise.resolve(pagina(1, 0, [])) });
    expect(await screen.findByText('Nenhum pedido encontrado.')).toBeVisible();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  test('erro: texto do catálogo (nunca o da API) e "Tentar de novo"', async () => {
    const alteracoes = vi
      .fn<ClienteCentral['alteracoesParametro']>()
      .mockResolvedValueOnce(falha({ status: 503, codigo: 'servico_indisponivel' }))
      .mockResolvedValue(pagina(1));
    abrir({ alteracoes });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A Central está indisponível no momento. Tente de novo.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await tabela();
    expect(alteracoes).toHaveBeenCalledTimes(2);
  });

  test('403: o texto uniforme', async () => {
    abrir({ alteracoes: () => Promise.resolve(falha({ status: 403, codigo: 'acesso_negado' })) });
    expect(await screen.findByRole('alert')).toHaveTextContent('Você não tem acesso a isto.');
  });

  test.each([['nenhuma'], ['conceder'], ['solicitarReajuste'], ['aprovarReajuste']] as [
    PerfilPermissao,
  ][])('perfil %s: "Acesso restrito", sem chamar a API', (perfil) => {
    const { alteracoesParametro, parametros } = abrir({ perfil });
    expect(screen.getByRole('heading', { level: 1, name: 'Acesso restrito' })).toBeVisible();
    expect(alteracoesParametro).not.toHaveBeenCalled();
    expect(parametros).not.toHaveBeenCalled();
  });

  test.each([['administrarParametros'], ['aprovarParametro']] as [PerfilPermissao][])(
    'perfil %s vê a lista',
    async (perfil) => {
      abrir({ perfil });
      await tabela();
    },
  );
});

describe('paginação', () => {
  test('"Página 2 de 3", links que preservam os filtros, e o foco no título ao trocar', async () => {
    const { alteracoesParametro } = abrir({
      caminho: `${CAMINHO}?pagina=2&situacao=rejeitado&chave=${CHAVE}`,
      alteracoes: ({ pagina: n }) => Promise.resolve(pagina(n, 45)),
    });
    await tabela();
    expect(alteracoesParametro).toHaveBeenLastCalledWith(
      { pagina: 2, limite: 20, situacao: 'rejeitado', chave: CHAVE },
      expect.any(AbortSignal),
    );
    expect(screen.getByText('Página 2 de 3. 45 pedidos.')).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Paginação dos pedidos' });
    const proxima = within(nav).getByRole('link', { name: 'Próxima' });
    expect(proxima).toHaveAttribute(
      'href',
      `${CAMINHO}?pagina=3&situacao=rejeitado&chave=${CHAVE}`,
    );
    await userEvent.click(proxima);
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 2, name: 'Pedidos encontrados' })).toHaveFocus();
    });
    expect(local()).toBe(`${CAMINHO}?pagina=3&situacao=rejeitado&chave=${CHAVE}`);
  });

  test('página além do fim: aviso com link para a última', async () => {
    abrir({
      caminho: `${CAMINHO}?pagina=9`,
      alteracoes: () => Promise.resolve(pagina(9, 45, [])),
    });
    expect(await screen.findByRole('link', { name: 'Ir para a última página' })).toHaveAttribute(
      'href',
      `${CAMINHO}?pagina=3`,
    );
  });
});

describe('filtros na URL', () => {
  test('todos válidos: vão à API, com as datas no início do dia local e "ate" exclusivo', async () => {
    const { alteracoesParametro } = abrir({
      caminho: `${CAMINHO}?pagina=1&situacao=solicitado&chave=${CHAVE}&de=2026-12-01&ate=2026-12-09`,
    });
    await tabela();
    expect(alteracoesParametro).toHaveBeenCalledWith(
      {
        pagina: 1,
        limite: 20,
        situacao: 'solicitado',
        chave: CHAVE,
        de: new Date(2026, 11, 1).toISOString(),
        ate: new Date(2026, 11, 10).toISOString(),
      },
      expect.any(AbortSignal),
    );
    // O formulário mostra o filtro da URL.
    expect(screen.getByLabelText('Situação')).toHaveValue('solicitado');
    expect(screen.getByLabelText('Parâmetro')).toHaveValue(CHAVE);
    expect(screen.getByLabelText('Pedidos a partir de')).toHaveValue('2026-12-01');
    expect(screen.getByLabelText('Até (o dia entra no filtro)')).toHaveValue('2026-12-09');
    expect(local()).toBe(
      `${CAMINHO}?pagina=1&situacao=solicitado&chave=${CHAVE}&de=2026-12-01&ate=2026-12-09`,
    );
  });

  test.each([
    ['situação desconhecida', 'situacao=pendente', ''],
    ['chave fora do formato', 'chave=Chave%20Ruim', ''],
    ['data inválida', 'de=2026-02-30&situacao=aprovado', '&situacao=aprovado'],
    ['período invertido', 'de=2026-12-09&ate=2026-12-01', ''],
    ['parâmetro desconhecido (nunca dado de pessoa)', 'email=x%40exemplo.invalid', ''],
    ['sem ?pagina', 'situacao=cancelado', '&situacao=cancelado'],
  ])('%s: ignorado e removido da URL (replace)', async (_nome, consulta, restante) => {
    const { alteracoesParametro } = abrir({ caminho: `${CAMINHO}?${consulta}` });
    await tabela();
    await waitFor(() => {
      expect(local()).toBe(`${CAMINHO}?pagina=1${restante}`);
    });
    // Nada inválido chegou à API, e a troca da URL não pediu a lista de novo.
    for (const [filtro] of alteracoesParametro.mock.calls) {
      expect(filtro).not.toHaveProperty('de');
      expect(filtro).not.toHaveProperty('ate');
      expect(filtro.situacao ?? 'aprovado').toMatch(/^(aprovado|cancelado)$/);
      expect(filtro).not.toHaveProperty('chave');
    }
    expect(alteracoesParametro).toHaveBeenCalledOnce();
  });

  test('chave válida fora do catálogo aparece como opção, pela própria chave', async () => {
    abrir({ caminho: `${CAMINHO}?pagina=1&chave=parametro_futuro` });
    await tabela();
    expect(screen.getByLabelText('Parâmetro')).toHaveValue('parametro_futuro');
    expect(screen.getByRole('option', { name: 'parametro_futuro' })).toBeInTheDocument();
  });
});

describe('formulário de filtros', () => {
  test('o select de parâmetros mostra os nomes do catálogo; situações por extenso', async () => {
    abrir();
    await tabela();
    expect(
      within(screen.getByLabelText('Parâmetro'))
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Todos', 'Alerta de vencimento de documento', 'Limite de variação do reajuste']);
    expect(
      within(screen.getByLabelText('Situação'))
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Todas', 'Em aberto', 'Aprovado', 'Rejeitado', 'Cancelado']);
  });

  test('"Filtrar" leva os filtros à URL, na página 1', async () => {
    const { alteracoesParametro } = abrir({ caminho: `${CAMINHO}?pagina=2` });
    await tabela();
    await userEvent.selectOptions(screen.getByLabelText('Situação'), 'rejeitado');
    await userEvent.selectOptions(screen.getByLabelText('Parâmetro'), CHAVE);
    fireEvent.change(screen.getByLabelText('Pedidos a partir de'), {
      target: { value: '2026-12-01' },
    });
    fireEvent.change(screen.getByLabelText('Até (o dia entra no filtro)'), {
      target: { value: '2026-12-01' },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Filtrar' }));
    expect(local()).toBe(
      `${CAMINHO}?pagina=1&situacao=rejeitado&chave=${CHAVE}&de=2026-12-01&ate=2026-12-01`,
    );
    await waitFor(() => {
      expect(alteracoesParametro).toHaveBeenLastCalledWith(
        expect.objectContaining({ pagina: 1, situacao: 'rejeitado', chave: CHAVE }),
        expect.any(AbortSignal),
      );
    });
  });

  test('período invertido no formulário: erro no campo, sem navegar', async () => {
    abrir();
    await tabela();
    fireEvent.change(screen.getByLabelText('Pedidos a partir de'), {
      target: { value: '2026-12-09' },
    });
    fireEvent.change(screen.getByLabelText('Até (o dia entra no filtro)'), {
      target: { value: '2026-12-01' },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Filtrar' }));
    expect(screen.getByText('A data final não pode ser anterior à inicial.')).toBeVisible();
    expect(screen.getByLabelText('Até (o dia entra no filtro)')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    expect(local()).toBe(`${CAMINHO}?pagina=1`);
  });

  test('"Limpar" volta a "Todas", sem filtro', async () => {
    abrir({ caminho: `${CAMINHO}?pagina=3&situacao=aprovado&chave=${CHAVE}` });
    await tabela();
    await userEvent.click(screen.getByRole('button', { name: 'Limpar' }));
    expect(local()).toBe(`${CAMINHO}?pagina=1`);
    await waitFor(() => {
      expect(screen.getByLabelText('Situação')).toHaveValue('');
    });
    expect(screen.getByLabelText('Parâmetro')).toHaveValue('');
  });

  test('"Limpar" na mesma URL depois de período invertido: erro some e campos vazios', async () => {
    abrir({ caminho: `${CAMINHO}?pagina=1` });
    await tabela();
    fireEvent.change(screen.getByLabelText('Pedidos a partir de'), {
      target: { value: '2026-12-17' },
    });
    fireEvent.change(screen.getByLabelText('Até (o dia entra no filtro)'), {
      target: { value: '2026-12-01' },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Filtrar' }));
    expect(screen.getByText('A data final não pode ser anterior à inicial.')).toBeVisible();
    expect(local()).toBe(`${CAMINHO}?pagina=1`);

    await userEvent.click(screen.getByRole('button', { name: 'Limpar' }));
    expect(
      screen.queryByText('A data final não pode ser anterior à inicial.'),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText('Pedidos a partir de')).toHaveValue('');
    expect(screen.getByLabelText('Até (o dia entra no filtro)')).toHaveValue('');
    expect(screen.getByLabelText('Até (o dia entra no filtro)')).toHaveAttribute(
      'aria-invalid',
      'false',
    );
    expect(screen.getByLabelText('Situação')).toHaveValue('');
    expect(screen.getByLabelText('Parâmetro')).toHaveValue('');
    expect(local()).toBe(`${CAMINHO}?pagina=1`);
  });

  test('"Limpar" na mesma URL descarta o que foi digitado sem filtrar', async () => {
    abrir({ caminho: `${CAMINHO}?pagina=1` });
    await tabela();
    await userEvent.selectOptions(screen.getByLabelText('Situação'), 'rejeitado');
    await userEvent.selectOptions(screen.getByLabelText('Parâmetro'), CHAVE);
    fireEvent.change(screen.getByLabelText('Pedidos a partir de'), {
      target: { value: '2026-12-01' },
    });
    fireEvent.change(screen.getByLabelText('Até (o dia entra no filtro)'), {
      target: { value: '2026-12-17' },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Limpar' }));
    expect(screen.getByLabelText('Situação')).toHaveValue('');
    expect(screen.getByLabelText('Parâmetro')).toHaveValue('');
    expect(screen.getByLabelText('Pedidos a partir de')).toHaveValue('');
    expect(screen.getByLabelText('Até (o dia entra no filtro)')).toHaveValue('');
    expect(local()).toBe(`${CAMINHO}?pagina=1`);
  });
});

describe('acessibilidade', () => {
  test('sem falhas: lista com links, vazio, erro e período inválido', async () => {
    const { container, unmount } = abrir({ perfil: 'todas' });
    await tabela();
    expect(await axe(container)).toHaveNoViolations();
    fireEvent.change(screen.getByLabelText('Pedidos a partir de'), {
      target: { value: '2026-12-09' },
    });
    fireEvent.change(screen.getByLabelText('Até (o dia entra no filtro)'), {
      target: { value: '2026-12-01' },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Filtrar' }));
    expect(await axe(container)).toHaveNoViolations();
    unmount();

    const vazio = abrir({ alteracoes: () => Promise.resolve(pagina(1, 0, [])) });
    await screen.findByText('Nenhum pedido encontrado.');
    expect(await axe(vazio.container)).toHaveNoViolations();
    vazio.unmount();

    const erro = abrir({
      alteracoes: () => Promise.resolve(falha({ status: 503, codigo: 'servico_indisponivel' })),
    });
    await screen.findByRole('alert');
    expect(await axe(erro.container)).toHaveNoViolations();
  });
});
