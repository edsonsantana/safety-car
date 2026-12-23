import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, type MockInstance, test, vi } from 'vitest';
import { axe } from 'vitest-axe';
import {
  euCom,
  type PerfilPermissao,
  REAJUSTE_APROVADO_FICTICIO,
  REAJUSTE_FICTICIO,
  uuidFicticio,
} from '../../testes/central.ts';
import { local } from '../../testes/detalheOperador.tsx';
import { Local } from '../../testes/RotasDetalhe.tsx';
import { clienteCentralFalso, liberado, sessaoCentralFalsa } from '../../testes/sessaoCentral.tsx';
import type { ClienteCentral, Resultado } from '../api/cliente.ts';
import type { ErroCentral } from '../api/erros.ts';
import type { Pagina, ReajusteResumo } from '../api/tipos.ts';
import { ContextoSessaoCentral } from '../autenticacao/contexto.ts';
import { itemMenu } from '../menu.ts';
import { ExigePermissao } from './ExigePermissao.tsx';
import { Reajustes } from './Reajustes.tsx';

// Lista de lotes de reajuste (etapa 9-1, só leitura). Tudo fictício.
const ok = <T,>(valor: T): Resultado<T> => ({ ok: true, valor });
const falha = (erro: ErroCentral): Resultado<never> => ({ ok: false, erro });
const CAMINHO = '/central/reajustes';
const EU_ID = uuidFicticio(0xe0);
const OUTRO_ID = uuidFicticio(0xb012);

const LOTES: ReajusteResumo[] = [
  // +30% em aberto, do outro operador.
  REAJUSTE_FICTICIO,
  {
    ...REAJUSTE_FICTICIO,
    id: uuidFicticio(0x9c04),
    situacao: 'cancelado',
    percentualBp: -300,
    escopo: {
      tiposParceiro: ['guincho'],
      servicos: ['guincho_leve'],
      ufs: ['MG'],
      regioes: null,
      incluiNacional: false,
      componentes: ['por_km'],
      incluiPontosBase: false,
    },
    solicitadoPor: EU_ID,
    solicitadoEm: '2026-11-30T12:00:00.000Z',
    decididoPor: EU_ID,
    decididoEm: '2026-11-30T13:00:00.000Z',
  },
  {
    ...REAJUSTE_FICTICIO,
    id: uuidFicticio(0x9c03),
    situacao: 'rejeitado',
    percentualBp: 525,
    escopo: {
      tiposParceiro: null,
      servicos: null,
      ufs: ['ES', 'MG', 'RJ', 'SP'],
      regioes: ['sudeste'],
      incluiNacional: false,
      componentes: ['base', 'comissao_plataforma'],
      incluiPontosBase: true,
    },
    solicitadoEm: '2026-11-29T12:00:00.000Z',
    decididoPor: uuidFicticio(0xb013),
    decididoEm: '2026-11-29T13:00:00.000Z',
  },
  REAJUSTE_APROVADO_FICTICIO,
  // Lote antigo "por valor" (anterior à 0019): sem percentual.
  {
    ...REAJUSTE_FICTICIO,
    id: uuidFicticio(0x9c00),
    percentualBp: null,
    situacao: 'cancelado',
    solicitadoEm: '2026-11-01T12:00:00.000Z',
    decididoPor: uuidFicticio(0xb013),
    decididoEm: '2026-11-01T13:00:00.000Z',
  },
];

const pagina = (n: number, total = LOTES.length, itens = LOTES) =>
  ok<Pagina<ReajusteResumo>>({ pagina: n, limite: 20, total, itens });

function abrir({
  perfil = 'solicitarReajuste',
  caminho = `${CAMINHO}?pagina=1`,
  reajustes,
}: {
  perfil?: PerfilPermissao;
  caminho?: string;
  reajustes?: ClienteCentral['reajustes'];
} = {}) {
  const fReajustes = vi.fn<ClienteCentral['reajustes']>(
    reajustes ?? (({ pagina: n }) => Promise.resolve(pagina(n))),
  );
  const cliente = clienteCentralFalso({ reajustes: fReajustes });
  const sessao = sessaoCentralFalsa({
    acesso: liberado({ ...euCom(perfil), operadorId: EU_ID }),
    cliente,
  });
  const resultado = render(
    <ContextoSessaoCentral value={sessao}>
      <MemoryRouter initialEntries={[caminho]}>
        <Routes>
          <Route
            path="central/reajustes"
            element={
              <ExigePermissao item={itemMenu('reajustes')}>
                <Reajustes />
              </ExigePermissao>
            }
          />
        </Routes>
        <Local />
      </MemoryRouter>
    </ContextoSessaoCentral>,
  );
  return { ...resultado, reajustes: fReajustes };
}

const tabela = () => screen.findByRole('table');
const linha = (percentual: string) => {
  const alvo = screen
    .getAllByRole('row')
    .find((tr) => tr.querySelector('th[scope="row"]')?.textContent === percentual);
  if (alvo === undefined) throw new Error(`sem a linha ${percentual}`);
  return alvo;
};
const celulas = (tr: HTMLElement) => [...tr.querySelectorAll(':scope > th, :scope > td')];
const textoDe = (tr: HTMLElement) => celulas(tr).map((c) => c.textContent);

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
  test('título, 20 por página, sem filtro, e as linhas com percentual, escopo, situação, datas e pessoa', async () => {
    const { reajustes } = abrir();
    expect(screen.getByRole('heading', { level: 1, name: 'Reajustes' })).toBeVisible();
    await tabela();
    expect(reajustes).toHaveBeenCalledWith({ pagina: 1, limite: 20 }, expect.any(AbortSignal));
    expect(screen.getByText('Página 1 de 1. 5 reajustes.')).toHaveAttribute('role', 'status');
    // Em aberto, do outro operador: pontos-base 3000 → "+30%"; nacional com todas as UFs.
    const aberto = textoDe(linha('+30%'));
    expect(aberto).toEqual([
      '+30%',
      'Tipos de parceiro: MecânicaServiços: Carga e troca de bateriaAbrangência: Regra nacional + todas as UFs com regra própriaComponentes: Base, Por km, Mínimo, Cancelamento',
      'Em aberto',
      expect.stringMatching(/^\d{2}\/12\/2026 \d{2}:\d{2}$/),
      'Outra pessoa',
      'Aguardando decisão',
      'Ver reajuste',
    ]);
    // Negativo, do próprio operador: "Você"; uma UF.
    const cancelado = textoDe(linha('-3%'));
    expect(cancelado[1]).toContain('Abrangência: UFs: MG');
    expect(cancelado.slice(2, 3)).toEqual(['Cancelado']);
    expect(cancelado[4]).toBe('Você');
    expect(cancelado[5]).toMatch(/^\d{2}\/11\/2026 \d{2}:\d{2}$/);
    // Fração de ponto percentual sem float; região e pontos-base em palavras.
    const rejeitado = textoDe(linha('+5,25%'));
    expect(rejeitado[1]).toContain('Tipos de parceiro: Todos');
    expect(rejeitado[1]).toContain('Abrangência: UFs: ES, MG, RJ, SP (regiões: Sudeste)');
    expect(rejeitado[1]).toContain(
      'Componentes: Base, Comissão da plataforma; inclui valores em pontos-base',
    );
    expect(rejeitado[2]).toBe('Rejeitado');
    // Aprovado: a decisão e as regras reajustadas.
    const aprovado = textoDe(linha('+10%'));
    expect(aprovado[2]).toBe('Aprovado');
    expect(aprovado[5]).toMatch(/^\d{2}\/12\/2026 \d{2}:\d{2}12 regras reajustadas$/);
    // Lote antigo: sem percentual.
    expect(textoDe(linha('Lote antigo, sem percentual'))[2]).toBe('Cancelado');
    // Sem conceder_permissao, os únicos links da tabela são os "Ver reajuste" (9-2a); nenhum
    // dado de pessoa, nenhum UUID, nenhum código cru de componente.
    expect(
      within(screen.getByRole('table'))
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(Array.from({ length: 5 }, () => 'Ver reajuste'));
    expect(document.body.textContent).not.toMatch(/00000000-|@|por_km|comissao_plataforma/);
    await waitFor(() => {
      expect(document.title).toBe('Reajustes · Safety Car');
    });
  });

  test('com conceder_permissao: "Ver operador" com nome acessível único; "Você" sem link', async () => {
    abrir({ perfil: 'todas' });
    await tabela();
    const links = screen.getAllByRole('link', { name: /^Ver operador que pediu / });
    expect(links).toHaveLength(4);
    expect(new Set(links.map((l) => l.getAttribute('aria-label'))).size).toBe(4);
    expect(
      within(linha('+30%')).getByRole('link', {
        name: /^Ver operador que pediu o reajuste de \+30% em /,
      }),
    ).toHaveAttribute('href', `/central/operadores/${OUTRO_ID}`);
    // O próprio operador: "Você", sem link de operador (só o "Ver reajuste").
    expect(
      within(linha('-3%'))
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['Ver reajuste']);
  });

  test('lote antigo: "Ver operador" com uma frase que se lê ("o lote antigo, sem percentual,")', async () => {
    abrir({ perfil: 'todas' });
    await tabela();
    const link = within(linha('Lote antigo, sem percentual')).getByRole('link', {
      name: /^Ver operador /,
    });
    expect(link.getAttribute('aria-label')).toMatch(
      /^Ver operador que pediu o lote antigo, sem percentual, em \d{2}\/11\/2026 \d{2}:\d{2}$/,
    );
  });

  test('"Ver reajuste" por linha: nome acessível único e o caminho do detalhe em minúsculas', async () => {
    abrir();
    await tabela();
    const links = screen.getAllByRole('link', { name: /^Ver reajuste / });
    expect(links).toHaveLength(LOTES.length);
    expect(new Set(links.map((l) => l.getAttribute('aria-label'))).size).toBe(LOTES.length);
    const doAberto = within(linha('+30%')).getByRole('link', { name: /^Ver reajuste / });
    expect(doAberto.getAttribute('aria-label')).toMatch(
      /^Ver reajuste \+30% de \d{2}\/12\/2026 \d{2}:\d{2} \(Em aberto\)$/,
    );
    expect(doAberto).toHaveAttribute('href', `/central/reajustes/${REAJUSTE_FICTICIO.id}`);
    expect(
      within(linha('Lote antigo, sem percentual'))
        .getByRole('link', { name: /^Ver reajuste / })
        .getAttribute('aria-label'),
    ).toMatch(/^Ver reajuste do lote antigo, sem percentual, de .+ \(Cancelado\)$/);
  });

  test('vazio: "Nenhum reajuste encontrado."', async () => {
    abrir({ reajustes: () => Promise.resolve(pagina(1, 0, [])) });
    expect(await screen.findByText('Nenhum reajuste encontrado.')).toBeVisible();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  test('carregando: o aviso no status, sem tabela', async () => {
    let responder: (r: Resultado<Pagina<ReajusteResumo>>) => void = () => undefined;
    abrir({
      reajustes: () =>
        new Promise((resolver) => {
          responder = resolver;
        }),
    });
    expect(screen.getByRole('status')).toHaveTextContent('Carregando reajustes…');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    responder(pagina(1));
    await tabela();
  });

  test('erro: texto do catálogo (nunca o da API) e "Tentar de novo"', async () => {
    const reajustes = vi
      .fn<ClienteCentral['reajustes']>()
      .mockResolvedValueOnce(falha({ status: 503, codigo: 'servico_indisponivel' }))
      .mockResolvedValue(pagina(1));
    abrir({ reajustes });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A Central está indisponível no momento. Tente de novo.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await tabela();
    expect(reajustes).toHaveBeenCalledTimes(2);
  });

  test.each([
    [{ status: 403, codigo: 'acesso_negado' }, 'Você não tem acesso a isto.'],
    [{ status: 401, codigo: 'nao_autenticado' }, 'Sua sessão terminou. Entre de novo.'],
    [{ status: 200, codigo: 'resposta_invalida' }, 'Tente de novo'],
  ])('falha %j: o texto do catálogo', async (erro, texto) => {
    abrir({ reajustes: () => Promise.resolve(falha(erro)) });
    expect(await screen.findByRole('alert')).toHaveTextContent(texto);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  test.each([['nenhuma'], ['conceder'], ['administrarParametros'], ['aprovarParametro']] as [
    PerfilPermissao,
  ][])('perfil %s: "Acesso restrito", sem chamar a API', (perfil) => {
    const { reajustes } = abrir({ perfil });
    expect(screen.getByRole('heading', { level: 1, name: 'Acesso restrito' })).toBeVisible();
    expect(reajustes).not.toHaveBeenCalled();
  });

  test.each([['solicitarReajuste'], ['aprovarReajuste']] as [PerfilPermissao][])(
    'perfil %s vê a lista (sem OTP: só leitura)',
    async (perfil) => {
      abrir({ perfil });
      await tabela();
    },
  );
});

describe('paginação', () => {
  test('"Página 2 de 3", links que preservam os filtros, e o foco no título ao trocar', async () => {
    const { reajustes } = abrir({
      caminho: `${CAMINHO}?pagina=2&situacao=rejeitado`,
      reajustes: ({ pagina: n }) => Promise.resolve(pagina(n, 45)),
    });
    await tabela();
    expect(reajustes).toHaveBeenLastCalledWith(
      { pagina: 2, limite: 20, situacao: 'rejeitado' },
      expect.any(AbortSignal),
    );
    expect(screen.getByText('Página 2 de 3. 45 reajustes.')).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Paginação dos reajustes' });
    const proxima = within(nav).getByRole('link', { name: 'Próxima' });
    expect(proxima).toHaveAttribute('href', `${CAMINHO}?pagina=3&situacao=rejeitado`);
    await userEvent.click(proxima);
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: 'Reajustes encontrados' }),
      ).toHaveFocus();
    });
    expect(local()).toBe(`${CAMINHO}?pagina=3&situacao=rejeitado`);
  });

  test('página além do fim: aviso com link para a última', async () => {
    abrir({ caminho: `${CAMINHO}?pagina=9`, reajustes: () => Promise.resolve(pagina(9, 45, [])) });
    expect(await screen.findByRole('link', { name: 'Ir para a última página' })).toHaveAttribute(
      'href',
      `${CAMINHO}?pagina=3`,
    );
  });
});

describe('filtros na URL', () => {
  test('todos válidos: vão à API, com as datas no início do dia local e "ate" exclusivo', async () => {
    const { reajustes } = abrir({
      caminho: `${CAMINHO}?pagina=1&situacao=solicitado&de=2026-12-01&ate=2026-12-09`,
    });
    await tabela();
    expect(reajustes).toHaveBeenCalledWith(
      {
        pagina: 1,
        limite: 20,
        situacao: 'solicitado',
        de: new Date(2026, 11, 1).toISOString(),
        ate: new Date(2026, 11, 10).toISOString(),
      },
      expect.any(AbortSignal),
    );
    expect(screen.getByLabelText('Situação')).toHaveValue('solicitado');
    expect(screen.getByLabelText('Pedidos a partir de')).toHaveValue('2026-12-01');
    expect(screen.getByLabelText('Até (o dia entra no filtro)')).toHaveValue('2026-12-09');
    expect(local()).toBe(`${CAMINHO}?pagina=1&situacao=solicitado&de=2026-12-01&ate=2026-12-09`);
  });

  test.each([
    ['situação desconhecida', 'situacao=aguardando', ''],
    ['limite (página fixa)', 'limite=100&situacao=aprovado', '&situacao=aprovado'],
    ['data inválida', 'de=2026-02-30&situacao=aprovado', '&situacao=aprovado'],
    ['período invertido', 'de=2026-12-09&ate=2026-12-01', ''],
    ['parâmetro desconhecido (nunca dado de pessoa)', 'email=x%40exemplo.invalid', ''],
    ['sem ?pagina', 'situacao=cancelado', '&situacao=cancelado'],
  ])('%s: ignorado e removido da URL (replace)', async (_nome, consulta, restante) => {
    const { reajustes } = abrir({ caminho: `${CAMINHO}?${consulta}` });
    await tabela();
    await waitFor(() => {
      expect(local()).toBe(`${CAMINHO}?pagina=1${restante}`);
    });
    // Nada inválido chegou à API, e a troca da URL não pediu a lista de novo.
    for (const [filtro] of reajustes.mock.calls) {
      expect(filtro).not.toHaveProperty('de');
      expect(filtro).not.toHaveProperty('ate');
      expect(filtro.limite).toBe(20);
      expect(filtro.situacao ?? 'aprovado').toMatch(/^(aprovado|cancelado)$/);
    }
    expect(reajustes).toHaveBeenCalledOnce();
  });
});

describe('formulário de filtros', () => {
  test('situações por extenso', async () => {
    abrir();
    await tabela();
    expect(
      within(screen.getByLabelText('Situação'))
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Todas', 'Em aberto', 'Aprovado', 'Rejeitado', 'Cancelado']);
  });

  test('"Filtrar" leva os filtros à URL, na página 1', async () => {
    const { reajustes } = abrir({ caminho: `${CAMINHO}?pagina=2` });
    await tabela();
    await userEvent.selectOptions(screen.getByLabelText('Situação'), 'aprovado');
    fireEvent.change(screen.getByLabelText('Pedidos a partir de'), {
      target: { value: '2026-12-01' },
    });
    fireEvent.change(screen.getByLabelText('Até (o dia entra no filtro)'), {
      target: { value: '2026-12-01' },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Filtrar' }));
    expect(local()).toBe(`${CAMINHO}?pagina=1&situacao=aprovado&de=2026-12-01&ate=2026-12-01`);
    await waitFor(() => {
      expect(reajustes).toHaveBeenLastCalledWith(
        expect.objectContaining({ pagina: 1, situacao: 'aprovado' }),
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

  test('"Limpar" volta a "Todas", sem filtro, também na mesma URL', async () => {
    abrir({ caminho: `${CAMINHO}?pagina=3&situacao=aprovado` });
    await tabela();
    await userEvent.click(screen.getByRole('button', { name: 'Limpar' }));
    expect(local()).toBe(`${CAMINHO}?pagina=1`);
    await waitFor(() => {
      expect(screen.getByLabelText('Situação')).toHaveValue('');
    });
    await userEvent.selectOptions(screen.getByLabelText('Situação'), 'rejeitado');
    fireEvent.change(screen.getByLabelText('Pedidos a partir de'), {
      target: { value: '2026-12-01' },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Limpar' }));
    expect(screen.getByLabelText('Situação')).toHaveValue('');
    expect(screen.getByLabelText('Pedidos a partir de')).toHaveValue('');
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

    const vazio = abrir({ reajustes: () => Promise.resolve(pagina(1, 0, [])) });
    await screen.findByText('Nenhum reajuste encontrado.');
    expect(await axe(vazio.container)).toHaveNoViolations();
    vazio.unmount();

    const erro = abrir({
      reajustes: () => Promise.resolve(falha({ status: 503, codigo: 'servico_indisponivel' })),
    });
    await screen.findByRole('alert');
    expect(await axe(erro.container)).toHaveNoViolations();
  });
});

describe('novo pedido de reajuste (etapa 9-3a)', () => {
  test('com solicitar_reajuste_taxa: o link "Novo pedido de reajuste" leva a /novo', async () => {
    abrir({ perfil: 'solicitarReajuste' });
    const link = await screen.findByRole('link', { name: 'Novo pedido de reajuste' });
    await userEvent.click(link);
    expect(local()).toBe(`${CAMINHO}/novo`);
  });

  test.each(['aprovarReajuste'] as const)('%s (sem solicitar): sem o link', async (perfil) => {
    abrir({ perfil });
    await screen.findByRole('heading', { level: 1, name: 'Reajustes' });
    expect(screen.queryByRole('link', { name: 'Novo pedido de reajuste' })).not.toBeInTheDocument();
  });

  test('todas as permissões: com o link', async () => {
    abrir({ perfil: 'todas' });
    expect(await screen.findByRole('link', { name: 'Novo pedido de reajuste' })).toBeVisible();
  });
});
