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
import {
  avisosDinamicos,
  conferirQueOMotivoNaoVazou,
  local,
} from '../../testes/detalheOperador.tsx';
import { Local } from '../../testes/RotasDetalhe.tsx';
import { clienteCentralFalso, liberado, sessaoCentralFalsa } from '../../testes/sessaoCentral.tsx';
import type { ClienteCentral, Resultado } from '../api/cliente.ts';
import type { ErroCentral } from '../api/erros.ts';
import type {
  AlteracaoParametroResumo,
  Eu,
  Pagina,
  ParametroVigente,
  PedidoParametroCriado,
  TrocaDeValorParametro,
  VersaoParametro,
} from '../api/tipos.ts';
import { ContextoSessaoCentral } from '../autenticacao/contexto.ts';
import type { ResultadoConfirmacao, SessaoCentral } from '../autenticacao/tipos.ts';
import { itemMenu } from '../menu.ts';
import { ExigePermissao } from './ExigePermissao.tsx';
import { ParametroDetalhe } from './ParametroDetalhe.tsx';

// Detalhe do parâmetro, histórico, alteração direta (etapa 8b) e pedido (8c). Tudo fictício.
const ok = <T,>(valor: T): Resultado<T> => ({ ok: true, valor });
const falha = (erro: ErroCentral): Resultado<never> => ({ ok: false, erro });
const MOTIVO = 'Motivo fictício de teste da alteração do parâmetro';
const CHAVE = 'alerta_documento_dias';
const CAMINHO = `/central/parametros/${CHAVE}?pagina=1`;
const EU_ID = uuidFicticio(0xe0);
const OUTRO_ID = uuidFicticio(0xb012);
const APROVADOR_ID = uuidFicticio(0xb013);

function item(i: number): ParametroVigente {
  const p = (PARAMETROS_FICTICIOS.itens as unknown as ParametroVigente[])[i];
  if (p === undefined) throw new Error('fixture incompleta');
  return p;
}
const COMUM = item(0);
const SENSIVEL = item(1);
/** O sensível da fixture tem pedido em aberto; aqui, sem pedido, para oferecer o painel. */
const SENSIVEL_LIVRE: ParametroVigente = { ...SENSIVEL, pedidoEmAberto: false };
const CHAVE_SENSIVEL = 'limite_variacao_reajuste';
const CAMINHO_SENSIVEL = `/central/parametros/${CHAVE_SENSIVEL}?pagina=1`;

const VERSOES: VersaoParametro[] = [
  {
    id: uuidFicticio(0x9a03),
    valor: '30',
    origem: 'central_direta',
    referenciaAlinhamento: null,
    motivo: '<b>Motivo</b> fictício\ncom duas linhas',
    alteradoPor: OUTRO_ID,
    aprovadoPor: null,
    alteracaoId: null,
    inicioVigencia: '2026-12-01T12:00:00.000Z',
    fimVigencia: null,
  },
  {
    id: uuidFicticio(0x9a02),
    valor: '25',
    origem: 'central_aprovada',
    referenciaAlinhamento: 'Referência fictícia da aprovação',
    motivo: 'Motivo fictício da versão aprovada',
    alteradoPor: EU_ID,
    aprovadoPor: APROVADOR_ID,
    alteracaoId: uuidFicticio(0x9b01),
    inicioVigencia: '2026-11-25T12:00:00.000Z',
    fimVigencia: '2026-12-01T12:00:00.000Z',
  },
  {
    id: uuidFicticio(0x9a01),
    valor: '20',
    origem: 'migracao',
    referenciaAlinhamento: 'Referência fictícia da carga',
    motivo: 'Carga inicial fictícia',
    alteradoPor: null,
    aprovadoPor: null,
    alteracaoId: null,
    inicioVigencia: '2026-11-23T12:00:00.000Z',
    fimVigencia: '2026-11-25T12:00:00.000Z',
  },
];
const paginaHistorico = (pagina: number, total = VERSOES.length): Pagina<VersaoParametro> => ({
  pagina,
  limite: 20,
  total,
  itens: VERSOES,
});
const PEDIDO: PedidoParametroCriado = {
  id: uuidFicticio(0x9b02),
  chave: CHAVE_SENSIVEL,
  valorNovo: '25',
  valorNaCriacao: '20.50',
  situacao: 'solicitado',
};
const TROCA: TrocaDeValorParametro = {
  chave: CHAVE,
  valor: '45',
  valorAnterior: '30',
  inicioVigencia: '2026-12-07T12:00:00.000Z',
  valorId: uuidFicticio(0x9a04),
};

function eu(perfil: PerfilPermissao, otpRecente: boolean): Eu {
  return {
    ...euCom(perfil),
    operadorId: EU_ID,
    otp: otpRecente
      ? { recente: true, validoAte: new Date(Date.now() + 5 * 60_000).toISOString() }
      : { recente: false, validoAte: null },
  };
}

function abrir({
  perfil = 'administrarParametros',
  caminho = CAMINHO,
  otpRecente = true,
  lista = [COMUM, SENSIVEL],
  historico,
  alteracoes,
  alterar,
  solicitar,
  sessao: parcial,
}: {
  perfil?: PerfilPermissao;
  caminho?: string;
  otpRecente?: boolean;
  lista?: ParametroVigente[];
  historico?: ClienteCentral['historicoParametro'];
  /** A consulta do pedido em aberto (8d-2); sem ela, a do cliente falso nunca resolve. */
  alteracoes?: ClienteCentral['alteracoesParametro'];
  alterar?: ClienteCentral['alterarParametro'];
  solicitar?: ClienteCentral['solicitarAlteracaoParametro'];
  sessao?: Partial<SessaoCentral>;
} = {}) {
  const parametros = vi.fn<ClienteCentral['parametros']>(() => Promise.resolve(ok(lista)));
  const historicoParametro = vi.fn<ClienteCentral['historicoParametro']>(
    historico ?? ((_chave, { pagina }) => Promise.resolve(ok(paginaHistorico(pagina)))),
  );
  const alterarParametro = vi.fn<ClienteCentral['alterarParametro']>(
    alterar ?? (() => Promise.resolve(ok(TROCA))),
  );
  const solicitarAlteracaoParametro = vi.fn<ClienteCentral['solicitarAlteracaoParametro']>(
    solicitar ?? (() => Promise.resolve(ok(PEDIDO))),
  );
  const alteracoesParametro = vi.fn<ClienteCentral['alteracoesParametro']>(
    alteracoes ?? (() => new Promise(() => undefined)),
  );
  const cliente = clienteCentralFalso({
    parametros,
    historicoParametro,
    alteracoesParametro,
    alterarParametro,
    solicitarAlteracaoParametro,
  });
  const sessao = sessaoCentralFalsa({
    acesso: liberado(eu(perfil, otpRecente)),
    cliente,
    ...parcial,
  });
  const resultado = render(
    <ContextoSessaoCentral value={sessao}>
      <MemoryRouter initialEntries={[caminho]}>
        <Routes>
          <Route
            path="central/parametros/:chave"
            element={
              <ExigePermissao item={itemMenu('parametros')}>
                <ParametroDetalhe />
              </ExigePermissao>
            }
          />
        </Routes>
        <Local />
      </MemoryRouter>
    </ContextoSessaoCentral>,
  );
  return {
    ...resultado,
    sessao,
    parametros,
    historicoParametro,
    alteracoesParametro,
    alterarParametro,
    solicitarAlteracaoParametro,
  };
}

const historicoPronto = () => screen.findByRole('list', { name: 'Versões do valor' });
const versao = (valor: string) => {
  const lista = screen.getByRole('list', { name: 'Versões do valor' });
  const alvo = within(lista)
    .getAllByRole('listitem')
    .find((li) => li.firstElementChild?.textContent.startsWith(valor));
  if (alvo === undefined) throw new Error(`sem a versão ${valor}`);
  return alvo;
};
const termo = (dentro: HTMLElement, rotulo: string) =>
  within(dentro).getByText(rotulo, { selector: 'dt' }).nextElementSibling;

async function revisar(valor: string, motivo = MOTIVO) {
  await userEvent.click(await screen.findByRole('button', { name: 'Alterar valor' }));
  await userEvent.type(screen.getByLabelText('Novo valor'), valor);
  await userEvent.type(screen.getByLabelText('Motivo'), motivo);
  await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
}

let gravacoes: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  gravacoes = vi.spyOn(Storage.prototype, 'setItem');
});
afterEach(() => {
  conferirQueOMotivoNaoVazou(MOTIVO, gravacoes);
});

describe('detalhe e não encontrado', () => {
  test('dados do parâmetro pela lista; histórico da página da URL, 20 por página', async () => {
    const { parametros, historicoParametro } = abrir({
      caminho: `/central/parametros/${CHAVE}?pagina=2`,
    });
    expect(screen.getByRole('heading', { level: 1, name: 'Parâmetro' })).toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Alerta de vencimento de documento' }),
    ).toBeInTheDocument();
    const dados = screen.getByRole('region', { name: 'Alerta de vencimento de documento' });
    expect(termo(dados, 'Valor vigente')).toHaveTextContent('30 dias');
    expect(termo(dados, 'Faixa permitida')).toHaveTextContent('de 1 dia a 180 dias');
    await historicoPronto();
    expect(parametros).toHaveBeenCalledOnce();
    expect(historicoParametro).toHaveBeenCalledWith(
      CHAVE,
      { pagina: 2, limite: 20 },
      expect.any(AbortSignal),
    );
    expect(screen.getByRole('link', { name: 'Voltar para parâmetros' })).toHaveAttribute(
      'href',
      '/central/parametros',
    );
    await waitFor(() => {
      expect(document.title).toBe('Parâmetro · Safety Car');
    });
  });

  test.each([
    ['fora do formato', '/central/parametros/Chave%20Ruim'],
    ['com ponto', '/central/parametros/a.b'],
  ])('chave %s: "Não encontrado." sem nenhuma chamada', (_nome, caminho) => {
    const { parametros, historicoParametro } = abrir({ caminho });
    expect(screen.getByText('Não encontrado.')).toBeInTheDocument();
    expect(parametros).not.toHaveBeenCalled();
    expect(historicoParametro).not.toHaveBeenCalled();
  });

  test('chave que não está na lista: o mesmo "Não encontrado.", sem pedir o histórico', async () => {
    const { historicoParametro } = abrir({ caminho: '/central/parametros/parametro_inexistente' });
    expect(await screen.findByText('Não encontrado.')).toBeInTheDocument();
    expect(historicoParametro).not.toHaveBeenCalled();
  });

  test('erro na lista: texto do catálogo e "Tentar de novo"', async () => {
    const parametros = vi
      .fn<ClienteCentral['parametros']>()
      .mockResolvedValueOnce(falha({ status: 503, codigo: 'servico_indisponivel' }));
    const cliente = clienteCentralFalso({ parametros });
    render(
      <ContextoSessaoCentral
        value={sessaoCentralFalsa({ acesso: liberado(eu('todas', true)), cliente })}
      >
        <MemoryRouter initialEntries={[CAMINHO]}>
          <Routes>
            <Route path="central/parametros/:chave" element={<ParametroDetalhe />} />
          </Routes>
        </MemoryRouter>
      </ContextoSessaoCentral>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A Central está indisponível no momento. Tente de novo.',
    );
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  });

  test.each([['nenhuma'], ['conceder'], ['solicitarReajuste'], ['aprovarReajuste']] as [
    PerfilPermissao,
  ][])('perfil %s: "Acesso restrito", sem chamar a API', (perfil) => {
    const { parametros, historicoParametro } = abrir({ perfil });
    expect(screen.getByRole('heading', { level: 1, name: 'Acesso restrito' })).toBeInTheDocument();
    expect(parametros).not.toHaveBeenCalled();
    expect(historicoParametro).not.toHaveBeenCalled();
  });
});

describe('histórico', () => {
  test('origem, vigência, motivo e referência como TEXTO (nunca HTML)', async () => {
    const { container } = abrir();
    await historicoPronto();
    const atual = versao('30 dias');
    expect(within(atual).getByText('Alteração direta')).toBeInTheDocument();
    expect(within(atual).getByText('Vigente')).toBeInTheDocument();
    expect(termo(atual, 'Vigência')).toHaveTextContent(/^Desde /);
    // O motivo com marcação aparece literal: nenhum <b> foi criado.
    expect(termo(atual, 'Motivo')?.textContent).toBe('<b>Motivo</b> fictício\ncom duas linhas');
    expect(container.querySelector('li b')).toBeNull();
    expect(termo(atual, 'Referência')).toHaveTextContent('—');

    const aprovada = versao('25 dias');
    expect(within(aprovada).getByText('Aprovada por pedido')).toBeInTheDocument();
    expect(termo(aprovada, 'Vigência')).toHaveTextContent(/^De .+ até .+/);
    expect(termo(aprovada, 'Referência')).toHaveTextContent('Referência fictícia da aprovação');

    const carga = versao('20 dias');
    expect(within(carga).getAllByText('Carga inicial')).toHaveLength(2);
    expect(termo(carga, 'Alterado por')).toHaveTextContent('Carga inicial');
  });

  test('sem conceder_permissao: "Outra pessoa"; o próprio operador: "Você"; nenhum UUID', async () => {
    abrir({ perfil: 'administrarParametros' });
    await historicoPronto();
    expect(termo(versao('30 dias'), 'Alterado por')).toHaveTextContent('Outra pessoa');
    expect(termo(versao('25 dias'), 'Pedido por')).toHaveTextContent('Você');
    expect(termo(versao('25 dias'), 'Aprovado por')).toHaveTextContent('Outra pessoa');
    expect(screen.queryByRole('link', { name: /Ver operador/ })).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/00000000-|@/);
  });

  test('aprovada pelo próprio operador: o selo não contradiz "Aprovado por: Você"', async () => {
    // Histórico próprio do teste (a fixture comum não muda): só uma versão aprovada, por mim.
    const aprovadaPorMim: VersaoParametro = {
      id: uuidFicticio(0x9a05),
      valor: '35',
      origem: 'central_aprovada',
      referenciaAlinhamento: null,
      motivo: 'Motivo fictício da versão aprovada por mim',
      alteradoPor: OUTRO_ID,
      aprovadoPor: EU_ID,
      alteracaoId: uuidFicticio(0x9b03),
      inicioVigencia: '2026-12-05T12:00:00.000Z',
      fimVigencia: null,
    };
    abrir({
      perfil: 'administrarParametros',
      historico: (_chave, { pagina }) =>
        Promise.resolve(ok({ pagina, limite: 20, total: 1, itens: [aprovadaPorMim] })),
    });
    await historicoPronto();
    const aprovada = versao('35 dias');
    expect(within(aprovada).getByText('Aprovada por pedido')).toBeInTheDocument();
    expect(termo(aprovada, 'Pedido por')).toHaveTextContent('Outra pessoa');
    expect(termo(aprovada, 'Aprovado por')).toHaveTextContent('Você');
    expect(screen.queryByText('Aprovada por outra pessoa')).not.toBeInTheDocument();
  });

  test('com conceder_permissao: link para o operador, com nome acessível único', async () => {
    abrir({ perfil: 'todas' });
    await historicoPronto();
    const links = screen.getAllByRole('link', { name: /^Ver operador que / });
    expect(links).toHaveLength(2);
    expect(new Set(links.map((l) => l.getAttribute('aria-label'))).size).toBe(2);
    expect(within(versao('30 dias')).getByRole('link')).toHaveAttribute(
      'href',
      `/central/operadores/${OUTRO_ID}`,
    );
    // A versão aprovada tem também "Ver pedido" (8d-2).
    expect(within(versao('25 dias')).getByRole('link', { name: /^Ver operador / })).toHaveAttribute(
      'href',
      `/central/operadores/${APROVADOR_ID}`,
    );
    expect(termo(versao('25 dias'), 'Pedido por')).toHaveTextContent('Você');
  });

  test('paginação: "Página 2 de 3" e os links pela URL do detalhe', async () => {
    abrir({
      caminho: `/central/parametros/${CHAVE}?pagina=2`,
      historico: (_c, { pagina }) => Promise.resolve(ok(paginaHistorico(pagina, 45))),
    });
    await historicoPronto();
    expect(screen.getByText('Página 2 de 3.')).toHaveAttribute('role', 'status');
    const nav = screen.getByRole('navigation', { name: 'Paginação do histórico' });
    expect(within(nav).getByRole('link', { name: 'Anterior' })).toHaveAttribute(
      'href',
      `/central/parametros/${CHAVE}?pagina=1`,
    );
    expect(within(nav).getByRole('link', { name: 'Próxima' })).toHaveAttribute(
      'href',
      `/central/parametros/${CHAVE}?pagina=3`,
    );
  });

  test('?pagina inválida vale como 1', async () => {
    const { historicoParametro } = abrir({ caminho: `/central/parametros/${CHAVE}?pagina=abc` });
    await historicoPronto();
    expect(historicoParametro).toHaveBeenCalledWith(
      CHAVE,
      { pagina: 1, limite: 20 },
      expect.any(AbortSignal),
    );
  });

  test('erro no histórico: texto do catálogo e "Tentar de novo"', async () => {
    abrir({
      historico: () => Promise.resolve(falha({ status: 503, codigo: 'servico_indisponivel' })),
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A Central está indisponível no momento. Tente de novo.',
    );
  });
});

describe('quem vê a alteração direta', () => {
  test('sensível: "Pedir alteração", nunca "Alterar valor"', async () => {
    const { alterarParametro } = abrir({
      perfil: 'todas',
      caminho: CAMINHO_SENSIVEL,
      lista: [COMUM, SENSIVEL_LIVRE],
    });
    expect(await screen.findByRole('button', { name: 'Pedir alteração' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Alterar valor' })).not.toBeInTheDocument();
    expect(alterarParametro).not.toHaveBeenCalled();
  });

  test('"Ver pedidos deste parâmetro": só no sensível, com ?chave=', async () => {
    abrir({ caminho: CAMINHO_SENSIVEL });
    expect(
      await screen.findByRole('link', { name: 'Ver pedidos deste parâmetro' }),
    ).toHaveAttribute('href', `/central/pedidos-parametro?pagina=1&chave=${CHAVE_SENSIVEL}`);
  });

  test('comum: sem "Ver pedidos deste parâmetro" (só o sensível tem pedidos)', async () => {
    abrir();
    await historicoPronto();
    expect(
      screen.queryByRole('link', { name: 'Ver pedidos deste parâmetro' }),
    ).not.toBeInTheDocument();
  });

  test('só aprovar_alteracao_parametro: histórico sem o painel', async () => {
    abrir({ perfil: 'aprovarParametro' });
    await historicoPronto();
    expect(screen.queryByRole('button', { name: 'Alterar valor' })).not.toBeInTheDocument();
    expect(
      screen.getByText(/A alteração direta é feita por quem tem "Administrar parâmetros"/),
    ).toBeInTheDocument();
  });
});

const ID_EM_ABERTO = uuidFicticio(0x9b09);
const RESUMO_EM_ABERTO: AlteracaoParametroResumo = {
  id: ID_EM_ABERTO,
  chave: CHAVE_SENSIVEL,
  valorNovo: '25',
  valorNaCriacao: '20.50',
  situacao: 'solicitado',
  solicitadoPor: OUTRO_ID,
  solicitadoEm: '2026-12-08T12:00:00.000Z',
  decididoPor: null,
  decididoEm: null,
  inicioEfetivo: null,
};
const umaPagina = (itens: AlteracaoParametroResumo[]) =>
  Promise.resolve(
    ok<Pagina<AlteracaoParametroResumo>>({ pagina: 1, limite: 1, total: itens.length, itens }),
  );
const LISTA_EM_ABERTO = `/central/pedidos-parametro?pagina=1&situacao=solicitado&chave=${CHAVE_SENSIVEL}`;

describe('links para os pedidos (8d-2)', () => {
  // Todo aviso do React vai ao console.error: aqui, falha o teste.
  let erroNoConsole: MockInstance<typeof console.error>;
  beforeEach(() => {
    erroNoConsole = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    const chamadas = erroNoConsole.mock.calls.map((a) => a.map(String).join(' '));
    erroNoConsole.mockRestore();
    expect(chamadas, 'console.error durante o teste').toEqual([]);
  });

  test('pedido em aberto: UMA consulta (limite 1) e "Ver o pedido em aberto" leva ao detalhe', async () => {
    const { alteracoesParametro } = abrir({
      perfil: 'aprovarParametro',
      caminho: CAMINHO_SENSIVEL,
      alteracoes: () => umaPagina([RESUMO_EM_ABERTO]),
    });
    expect(await screen.findByRole('link', { name: 'Ver o pedido em aberto' })).toHaveAttribute(
      'href',
      `/central/pedidos-parametro/${ID_EM_ABERTO}`,
    );
    expect(alteracoesParametro).toHaveBeenCalledOnce();
    expect(alteracoesParametro).toHaveBeenCalledWith(
      { pagina: 1, limite: 1, chave: CHAVE_SENSIVEL, situacao: 'solicitado' },
      expect.any(AbortSignal),
    );
    await historicoPronto();
  });

  test.each([
    [
      'a consulta falha',
      () => Promise.resolve(falha({ status: 503, codigo: 'servico_indisponivel' })),
    ],
    ['a consulta vem vazia (decidido nesse meio-tempo)', () => umaPagina([])],
  ] as [string, ClienteCentral['alteracoesParametro']][])(
    '%s: o link cai para a lista filtrada, sem quebrar a tela',
    async (_nome, alteracoes) => {
      abrir({ caminho: CAMINHO_SENSIVEL, alteracoes });
      expect(await screen.findByRole('link', { name: 'Ver o pedido em aberto' })).toHaveAttribute(
        'href',
        LISTA_EM_ABERTO,
      );
      await historicoPronto();
      // Nenhum aviso de erro por causa da consulta extra.
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    },
  );

  test('sem pedido em aberto, ou parâmetro comum: sem o link e sem a consulta', async () => {
    const sensivel = abrir({
      caminho: CAMINHO_SENSIVEL,
      lista: [COMUM, SENSIVEL_LIVRE],
      alteracoes: () => umaPagina([]),
    });
    await historicoPronto();
    expect(screen.queryByRole('link', { name: 'Ver o pedido em aberto' })).not.toBeInTheDocument();
    expect(sensivel.alteracoesParametro).not.toHaveBeenCalled();
    sensivel.unmount();

    const comum = abrir({ lista: [{ ...COMUM, pedidoEmAberto: true }] });
    await historicoPronto();
    expect(screen.queryByRole('link', { name: 'Ver o pedido em aberto' })).not.toBeInTheDocument();
    expect(comum.alteracoesParametro).not.toHaveBeenCalled();
  });

  test('histórico: só a versão que veio de um pedido tem "Ver pedido", com nome acessível único', async () => {
    abrir();
    await historicoPronto();
    const links = screen.getAllByRole('link', { name: /^Ver pedido / });
    expect(links).toHaveLength(1);
    expect(within(versao('25 dias')).getByRole('link', { name: /^Ver pedido / })).toHaveAttribute(
      'href',
      `/central/pedidos-parametro/${uuidFicticio(0x9b01)}`,
    );
    expect(links[0]).toHaveAccessibleName(
      expect.stringMatching(
        /^Ver pedido da versão 25 dias de \d{2}\/11\/2026 \d{2}:\d{2}$/,
      ) as string,
    );
    expect(within(versao('30 dias')).queryByRole('link', { name: /^Ver pedido/ })).toBeNull();
    expect(within(versao('20 dias')).queryByRole('link', { name: /^Ver pedido/ })).toBeNull();
  });

  test('sem falhas de acessibilidade: sensível com o link do pedido em aberto', async () => {
    const { container } = abrir({
      perfil: 'todas',
      caminho: CAMINHO_SENSIVEL,
      alteracoes: () => umaPagina([RESUMO_EM_ABERTO]),
    });
    await screen.findByRole('link', { name: 'Ver o pedido em aberto' });
    await historicoPronto();
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('alteração direta (parâmetro comum)', () => {
  test('o campo: foco no título, valor atual, faixa e unidade', async () => {
    abrir();
    await userEvent.click(await screen.findByRole('button', { name: 'Alterar valor' }));
    expect(screen.getByRole('heading', { name: 'Alterar valor' })).toHaveFocus();
    expect(screen.getByLabelText('Novo valor')).toHaveAccessibleDescription(
      'Valor atual: 30 dias. Em dias, entre 1 e 180, sem casas decimais.',
    );
  });

  test.each([
    ['', 'Informe o novo valor.'],
    ['abc', /Use só números/],
    ['1e2', /Use só números/],
    ['4,5', 'Este parâmetro é em dias inteiros: não use casas decimais.'],
    ['181', 'O valor está fora da faixa permitida.'],
    ['0', 'O valor está fora da faixa permitida.'],
    ['30', 'O novo valor é igual ao vigente: não há nada a alterar.'],
    ['030,000', 'O novo valor é igual ao vigente: não há nada a alterar.'],
  ])('valor %j recusado na tela, sem chamar a API', async (valor, texto) => {
    const { alterarParametro } = abrir();
    await userEvent.click(await screen.findByRole('button', { name: 'Alterar valor' }));
    if (valor !== '') await userEvent.type(screen.getByLabelText('Novo valor'), valor);
    await userEvent.type(screen.getByLabelText('Motivo'), MOTIVO);
    await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(screen.getByText(texto)).toBeInTheDocument();
    expect(screen.getByLabelText('Novo valor')).toHaveAttribute('aria-invalid', 'true');
    expect(alterarParametro).not.toHaveBeenCalled();
  });

  test('revisão: "atual → novo", aviso reforçado e SEM caixa "Entendo"', async () => {
    abrir();
    await revisar('45');
    expect(
      await screen.findByRole('heading', { name: 'Revisar a alteração do valor' }),
    ).toHaveFocus();
    expect(screen.getByText('30 dias → 45 dias')).toBeInTheDocument();
    expect(
      screen.getByText(
        /Nada é apagado: o valor atual fica no histórico\. Um valor errado só se corrige com uma nova alteração\./,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmar e alterar o valor' })).toBeEnabled();
  });

  test('sucesso: PUT com o valor em TEXTO, aviso e recarga silenciosa da lista e do histórico', async () => {
    const { alterarParametro, parametros, historicoParametro } = abrir();
    await revisar(' 045 ');
    let resolverLista: (() => void) | undefined;
    parametros.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolverLista = () => {
            r(ok([{ ...COMUM, valor: '45' }, SENSIVEL]));
          };
        }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e alterar o valor' }));
    expect(await screen.findByText('Valor alterado de 30 dias para 45 dias.')).toHaveAttribute(
      'role',
      'status',
    );
    expect(alterarParametro).toHaveBeenCalledOnce();
    // O JSON leva o valor como texto canônico (" 045 " → "45"), nunca number.
    expect(alterarParametro).toHaveBeenCalledWith(CHAVE, { valor: '45', motivo: MOTIVO });
    // Recarga em silêncio: os dados anteriores seguem na tela, sem "Carregando parâmetro…".
    expect(screen.queryByText('Carregando parâmetro…')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Histórico do valor' })).toBeVisible();
    resolverLista?.();
    await waitFor(() => {
      expect(parametros).toHaveBeenCalledTimes(2);
    });
    await waitFor(() => {
      expect(historicoParametro).toHaveBeenCalledTimes(2);
    });
    const dados = screen.getByRole('region', { name: 'Alerta de vencimento de documento' });
    await waitFor(() => {
      expect(termo(dados, 'Valor vigente')).toHaveTextContent('45 dias');
    });
    expect(screen.getByRole('button', { name: 'Alterar valor' })).toBeVisible();
    expect(avisosDinamicos()).not.toContain('Motivo fictício');
  });

  test('valor "A definir": o aviso diz de onde saiu', async () => {
    abrir({
      lista: [{ ...COMUM, valor: null, vigenteDesde: null }],
      alterar: () => Promise.resolve(ok({ ...TROCA, valorAnterior: null })),
    });
    await revisar('45');
    expect(screen.getByText('A definir → 45 dias')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e alterar o valor' }));
    expect(
      await screen.findByText('Valor alterado de A definir para 45 dias.'),
    ).toBeInTheDocument();
  });

  test.each([
    [422, 'valor_fora_da_faixa', /fora da faixa ou do tipo do parâmetro/],
    [422, 'nada_a_alterar', 'O valor informado é igual ao vigente: não há nada a alterar.'],
    [409, 'caminho_incorreto', /Este parâmetro é sensível/],
    [403, 'acesso_negado', 'Você não tem acesso a isto.'],
  ] as const)('%i %s: texto do catálogo, nunca o da API', async (status, codigo, texto) => {
    abrir({ alterar: () => Promise.resolve(falha({ status, codigo })) });
    await revisar('45');
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e alterar o valor' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(texto);
  });

  test('tela desatualizada (CODIGOS_DESATUALIZADO): texto da ação, painel fechado e recarga', async () => {
    const { parametros, historicoParametro } = abrir({
      alterar: () => Promise.resolve(falha({ status: 409, codigo: 'pedido_em_aberto' })),
    });
    await revisar('45');
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e alterar o valor' }));
    expect(await screen.findByText('Os dados foram atualizados.')).toBeInTheDocument();
    await waitFor(() => {
      expect(parametros).toHaveBeenCalledTimes(2);
    });
    expect(historicoParametro).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'Alterar valor' })).toBeVisible();
  });

  test('"Fechar" volta ao botão', async () => {
    abrir();
    await userEvent.click(await screen.findByRole('button', { name: 'Alterar valor' }));
    await userEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(screen.getByRole('button', { name: 'Alterar valor' })).toBeVisible();
  });
});

describe('step-up e volta do redirect', () => {
  test('preventivo: o PRÓPRIO clique abre o popup e, confirmado, envia', async () => {
    const { sessao, alterarParametro } = abrir({ otpRecente: false });
    await revisar('45');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar e alterar o valor' }));
    expect(sessao.confirmarCodigo).toHaveBeenCalledOnce();
    expect(alterarParametro).not.toHaveBeenCalled();
    expect(await screen.findByText('Valor alterado de 30 dias para 45 dias.')).toBeInTheDocument();
    expect(alterarParametro).toHaveBeenCalledOnce();
  });

  test('reativo: 401 otp_recente_exigido → "Confirmar código" → repete UMA vez', async () => {
    const alterar = vi
      .fn<ClienteCentral['alterarParametro']>()
      .mockResolvedValueOnce(falha({ status: 401, codigo: 'otp_recente_exigido' }))
      .mockResolvedValue(ok(TROCA));
    const { alterarParametro } = abrir({ alterar });
    await revisar('45');
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e alterar o valor' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Confirmar código' }));
    expect(await screen.findByText('Valor alterado de 30 dias para 45 dias.')).toBeInTheDocument();
    expect(alterarParametro).toHaveBeenCalledTimes(2);
  });

  test('outra conta no popup: nada é enviado', async () => {
    const confirmarCodigo = vi.fn(() => Promise.resolve<ResultadoConfirmacao>('outra_conta'));
    const { alterarParametro } = abrir({ otpRecente: false, sessao: { confirmarCodigo } });
    await revisar('45');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar e alterar o valor' }));
    await waitFor(() => {
      expect(confirmarCodigo).toHaveBeenCalledOnce();
    });
    await new Promise((r) => setTimeout(r, 30));
    expect(alterarParametro).not.toHaveBeenCalled();
  });

  test('popup bloqueado → "Continuar nesta janela": ?retomar com o valor, sem o motivo', async () => {
    const confirmarCodigo = vi.fn(() => Promise.resolve<ResultadoConfirmacao>('bloqueado'));
    const confirmarCodigoNestaJanela = vi.fn<SessaoCentral['confirmarCodigoNestaJanela']>(() =>
      Promise.resolve(),
    );
    abrir({
      otpRecente: false,
      caminho: `/central/parametros/${CHAVE}?pagina=2`,
      sessao: { confirmarCodigo, confirmarCodigoNestaJanela },
    });
    await revisar('45');
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e alterar o valor' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('o novo valor é mantido');
    await userEvent.click(screen.getByRole('button', { name: 'Continuar nesta janela' }));
    expect(confirmarCodigoNestaJanela).toHaveBeenCalledWith(
      `/central/parametros/${CHAVE}?pagina=2&retomar=alterar_parametro:45`,
    );
  });

  test('?retomar=alterar_parametro:45: painel aberto com o valor; o parâmetro sai da URL', async () => {
    abrir({ caminho: `/central/parametros/${CHAVE}?pagina=1&retomar=alterar_parametro:45` });
    expect(await screen.findByText('Código confirmado')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Alterar valor' })).toHaveFocus();
    });
    expect(screen.getByLabelText('Novo valor')).toHaveValue('45');
    expect(screen.getByLabelText('Motivo')).toHaveValue('');
    expect(local()).toBe(`/central/parametros/${CHAVE}?pagina=1`);
  });

  test('valor decimal retomado aparece com vírgula', async () => {
    abrir({
      caminho:
        '/central/parametros/limite_variacao_reajuste?pagina=1&retomar=alterar_parametro:2.5',
      lista: [{ ...SENSIVEL, sensivel: false, caminho: 'direto' }],
    });
    expect(await screen.findByLabelText('Novo valor')).toHaveValue('2,5');
  });

  test.each([
    ['valor igual ao vigente', 'alterar_parametro:30', 'administrarParametros', CHAVE],
    ['fora da faixa', 'alterar_parametro:500', 'administrarParametros', CHAVE],
    ['sem administrar_parametros', 'alterar_parametro:45', 'aprovarParametro', CHAVE],
    ['parâmetro sensível', 'alterar_parametro:25', 'todas', 'limite_variacao_reajuste'],
    ['formato com vírgula', 'alterar_parametro:4,5', 'administrarParametros', CHAVE],
    ['outra ação', 'status:ativo', 'administrarParametros', CHAVE],
  ] as [string, string, PerfilPermissao, string][])(
    '%s: ignorado, mas sai da URL',
    async (_nome, retomar, perfil, chave) => {
      abrir({
        perfil,
        caminho: `/central/parametros/${chave}?pagina=1&retomar=${encodeURIComponent(retomar)}`,
      });
      await historicoPronto();
      expect(screen.queryByText('Código confirmado')).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Novo valor')).not.toBeInTheDocument();
      expect(local()).toBe(`/central/parametros/${chave}?pagina=1`);
    },
  );
});

async function revisarPedido(valor: string, motivo = MOTIVO) {
  await userEvent.click(await screen.findByRole('button', { name: 'Pedir alteração' }));
  await userEvent.type(screen.getByLabelText('Valor pedido'), valor);
  await userEvent.type(screen.getByLabelText('Motivo'), motivo);
  await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
}
const abrirSensivel = (opcoes: Parameters<typeof abrir>[0] = {}) =>
  abrir({ caminho: CAMINHO_SENSIVEL, lista: [COMUM, SENSIVEL_LIVRE], ...opcoes });
const CONFIRMAR_PEDIDO = 'Confirmar e pedir a alteração';
const SUCESSO_PEDIDO = 'Pedido registrado. O valor só muda quando outra pessoa aprovar.';
const JA_HA_PEDIDO =
  'Já existe um pedido em aberto para este parâmetro; ele precisa ser decidido antes de um novo.';

describe('pedido de alteração (parâmetro sensível, 8c)', () => {
  test('o campo: foco no título, valor atual, faixa e unidade', async () => {
    abrirSensivel();
    await userEvent.click(await screen.findByRole('button', { name: 'Pedir alteração' }));
    expect(screen.getByRole('heading', { name: 'Pedir alteração' })).toHaveFocus();
    expect(screen.getByLabelText('Valor pedido')).toHaveAccessibleDescription(
      'Valor atual: 20,5%. Em %, entre 1% e 50%, com até 2 casas decimais (vírgula ou ponto).',
    );
  });

  test.each([
    ['', 'Informe o novo valor.'],
    ['abc', /Use só números/],
    ['2,555', 'Use no máximo 2 casas decimais.'],
    ['50,01', 'O valor está fora da faixa permitida.'],
    ['20,5', 'O novo valor é igual ao vigente: não há nada a alterar.'],
  ])('valor %j recusado na tela, sem chamar a API', async (valor, texto) => {
    const { solicitarAlteracaoParametro } = abrirSensivel();
    await userEvent.click(await screen.findByRole('button', { name: 'Pedir alteração' }));
    if (valor !== '') await userEvent.type(screen.getByLabelText('Valor pedido'), valor);
    await userEvent.type(screen.getByLabelText('Motivo'), MOTIVO);
    await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(screen.getByText(texto)).toBeInTheDocument();
    expect(screen.getByLabelText('Valor pedido')).toHaveAttribute('aria-invalid', 'true');
    expect(solicitarAlteracaoParametro).not.toHaveBeenCalled();
  });

  test('revisão: "atual → pedido", aviso forte de que NÃO muda agora, sem caixa "Entendo"', async () => {
    abrirSensivel();
    await revisarPedido('25');
    expect(
      await screen.findByRole('heading', { name: 'Revisar o pedido de alteração' }),
    ).toHaveFocus();
    expect(screen.getByText('20,5% → 25%')).toBeInTheDocument();
    expect(screen.getByText('Só depois que outra pessoa aprovar o pedido.')).toBeInTheDocument();
    expect(screen.getByText('Atenção: o valor NÃO muda agora')).toBeInTheDocument();
    expect(
      screen.getByText(
        /só vale depois que OUTRA pessoa, com "Aprovar alteração de parâmetro", aprovar o pedido/,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/Quem pede nunca decide o próprio pedido/)).toBeInTheDocument();
    expect(screen.getByText('O pedido fica registrado com o motivo.')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: CONFIRMAR_PEDIDO })).toBeEnabled();
  });

  test('sucesso: POST com o valor em TEXTO, aviso, recarga silenciosa e "Pedido em aberto"', async () => {
    const { solicitarAlteracaoParametro, alterarParametro, parametros, historicoParametro } =
      abrirSensivel();
    await revisarPedido(' 25,75 ');
    parametros.mockResolvedValueOnce(ok([COMUM, { ...SENSIVEL_LIVRE, pedidoEmAberto: true }]));
    await userEvent.click(screen.getByRole('button', { name: CONFIRMAR_PEDIDO }));
    expect(await screen.findByText(SUCESSO_PEDIDO)).toHaveAttribute('role', 'status');
    expect(solicitarAlteracaoParametro).toHaveBeenCalledOnce();
    expect(solicitarAlteracaoParametro).toHaveBeenCalledWith(CHAVE_SENSIVEL, {
      valor: '25.75',
      motivo: MOTIVO,
    });
    expect(alterarParametro).not.toHaveBeenCalled();
    expect(screen.queryByText('Carregando parâmetro…')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(parametros).toHaveBeenCalledTimes(2);
    });
    await waitFor(() => {
      expect(historicoParametro).toHaveBeenCalledTimes(2);
    });
    // O valor vigente não muda; o parâmetro passa a mostrar o pedido em aberto, sem o painel.
    const dados = screen.getByRole('region', { name: 'Limite de variação do reajuste' });
    expect(termo(dados, 'Valor vigente')).toHaveTextContent('20,5%');
    expect(await within(dados).findByText('Pedido em aberto')).toBeInTheDocument();
    expect(screen.getByText(JA_HA_PEDIDO)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pedir alteração' })).not.toBeInTheDocument();
    expect(avisosDinamicos()).not.toContain('Motivo fictício');
  });

  test('pedido em aberto: sem o painel, com a frase de espera e sem link', async () => {
    const { solicitarAlteracaoParametro } = abrir({ perfil: 'todas', caminho: CAMINHO_SENSIVEL });
    await historicoPronto();
    const secao = screen.getByRole('region', { name: 'Alteração' });
    expect(within(secao).getByText(JA_HA_PEDIDO)).toBeInTheDocument();
    expect(within(secao).queryByRole('button')).not.toBeInTheDocument();
    expect(within(secao).queryByRole('link')).not.toBeInTheDocument();
    expect(solicitarAlteracaoParametro).not.toHaveBeenCalled();
  });

  test('só aprovar_alteracao_parametro: histórico e a nota de quem pede, sem painel', async () => {
    abrirSensivel({ perfil: 'aprovarParametro' });
    await historicoPronto();
    expect(
      screen.getByText('O pedido de alteração é feito por quem tem "Administrar parâmetros".'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pedir alteração' })).not.toBeInTheDocument();
  });

  test.each([
    [422, 'valor_fora_da_faixa', /fora da faixa ou do tipo do parâmetro/],
    [422, 'nada_a_alterar', 'O valor informado é igual ao vigente: não há nada a alterar.'],
    [409, 'caminho_incorreto', 'Este parâmetro é comum: a mudança é direta, sem pedido.'],
    [403, 'acesso_negado', 'Você não tem acesso a isto.'],
  ] as const)('%i %s: texto do catálogo, nunca o da API', async (status, codigo, texto) => {
    abrirSensivel({ solicitar: () => Promise.resolve(falha({ status, codigo })) });
    await revisarPedido('25');
    await userEvent.click(screen.getByRole('button', { name: CONFIRMAR_PEDIDO }));
    expect(await screen.findByRole('alert')).toHaveTextContent(texto);
  });

  test('409 pedido_em_aberto (outra pessoa pediu antes): tela desatualizada e recarga', async () => {
    const { parametros, historicoParametro } = abrirSensivel({
      solicitar: () => Promise.resolve(falha({ status: 409, codigo: 'pedido_em_aberto' })),
    });
    await revisarPedido('25');
    parametros.mockResolvedValueOnce(ok([COMUM, SENSIVEL]));
    await userEvent.click(screen.getByRole('button', { name: CONFIRMAR_PEDIDO }));
    expect(
      await screen.findByText('Já existe um pedido em aberto para este parâmetro.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Os dados foram atualizados.')).toBeInTheDocument();
    await waitFor(() => {
      expect(parametros).toHaveBeenCalledTimes(2);
    });
    expect(historicoParametro).toHaveBeenCalledTimes(2);
    expect(await screen.findByText(JA_HA_PEDIDO)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pedir alteração' })).not.toBeInTheDocument();
  });

  test('step-up preventivo: o PRÓPRIO clique abre o popup e, confirmado, envia', async () => {
    const { sessao, solicitarAlteracaoParametro } = abrirSensivel({ otpRecente: false });
    await revisarPedido('25');
    fireEvent.click(screen.getByRole('button', { name: CONFIRMAR_PEDIDO }));
    expect(sessao.confirmarCodigo).toHaveBeenCalledOnce();
    expect(solicitarAlteracaoParametro).not.toHaveBeenCalled();
    expect(await screen.findByText(SUCESSO_PEDIDO)).toBeInTheDocument();
    expect(solicitarAlteracaoParametro).toHaveBeenCalledOnce();
  });

  test('step-up reativo: 401 otp_recente_exigido → "Confirmar código" → repete UMA vez', async () => {
    const solicitar = vi
      .fn<ClienteCentral['solicitarAlteracaoParametro']>()
      .mockResolvedValueOnce(falha({ status: 401, codigo: 'otp_recente_exigido' }))
      .mockResolvedValue(ok(PEDIDO));
    const { solicitarAlteracaoParametro } = abrirSensivel({ solicitar });
    await revisarPedido('25');
    await userEvent.click(screen.getByRole('button', { name: CONFIRMAR_PEDIDO }));
    await userEvent.click(await screen.findByRole('button', { name: 'Confirmar código' }));
    expect(await screen.findByText(SUCESSO_PEDIDO)).toBeInTheDocument();
    expect(solicitarAlteracaoParametro).toHaveBeenCalledTimes(2);
  });

  test('popup bloqueado → "Continuar nesta janela": ?retomar=pedir_parametro, sem o motivo', async () => {
    const confirmarCodigo = vi.fn(() => Promise.resolve<ResultadoConfirmacao>('bloqueado'));
    const confirmarCodigoNestaJanela = vi.fn<SessaoCentral['confirmarCodigoNestaJanela']>(() =>
      Promise.resolve(),
    );
    abrirSensivel({
      otpRecente: false,
      caminho: `/central/parametros/${CHAVE_SENSIVEL}?pagina=2`,
      sessao: { confirmarCodigo, confirmarCodigoNestaJanela },
    });
    await revisarPedido('25,5');
    await userEvent.click(screen.getByRole('button', { name: CONFIRMAR_PEDIDO }));
    expect(await screen.findByRole('alert')).toHaveTextContent('o valor pedido é mantido');
    await userEvent.click(screen.getByRole('button', { name: 'Continuar nesta janela' }));
    expect(confirmarCodigoNestaJanela).toHaveBeenCalledWith(
      `/central/parametros/${CHAVE_SENSIVEL}?pagina=2&retomar=pedir_parametro:25.5`,
    );
  });

  test('?retomar=pedir_parametro:25.5: painel aberto com o valor com vírgula; sai da URL', async () => {
    abrirSensivel({ caminho: `${CAMINHO_SENSIVEL}&retomar=pedir_parametro:25.5` });
    expect(await screen.findByText('Código confirmado')).toBeInTheDocument();
    expect(
      screen.getByText('Digite o motivo de novo para concluir o pedido de alteração.'),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Pedir alteração' })).toHaveFocus();
    });
    expect(screen.getByLabelText('Valor pedido')).toHaveValue('25,5');
    expect(screen.getByLabelText('Motivo')).toHaveValue('');
    expect(local()).toBe(CAMINHO_SENSIVEL);
  });

  test.each([
    ['parâmetro comum', 'pedir_parametro:45', 'administrarParametros', CHAVE, [COMUM]],
    [
      'sem administrar_parametros',
      'pedir_parametro:25',
      'aprovarParametro',
      CHAVE_SENSIVEL,
      [SENSIVEL_LIVRE],
    ],
    [
      'pedido já em aberto',
      'pedir_parametro:25',
      'administrarParametros',
      CHAVE_SENSIVEL,
      [SENSIVEL],
    ],
    [
      'valor igual ao vigente',
      'pedir_parametro:20.5',
      'administrarParametros',
      CHAVE_SENSIVEL,
      [SENSIVEL_LIVRE],
    ],
    [
      'fora da faixa',
      'pedir_parametro:51',
      'administrarParametros',
      CHAVE_SENSIVEL,
      [SENSIVEL_LIVRE],
    ],
    [
      'casas demais',
      'pedir_parametro:25.555',
      'administrarParametros',
      CHAVE_SENSIVEL,
      [SENSIVEL_LIVRE],
    ],
    [
      'formato com vírgula',
      'pedir_parametro:25,5',
      'administrarParametros',
      CHAVE_SENSIVEL,
      [SENSIVEL_LIVRE],
    ],
    [
      'ação da alteração direta',
      'alterar_parametro:25',
      'administrarParametros',
      CHAVE_SENSIVEL,
      [SENSIVEL_LIVRE],
    ],
  ] as [string, string, PerfilPermissao, string, ParametroVigente[]][])(
    '%s: ignorado, mas sai da URL',
    async (_nome, retomar, perfil, chave, lista) => {
      abrir({
        perfil,
        lista,
        caminho: `/central/parametros/${chave}?pagina=1&retomar=${encodeURIComponent(retomar)}`,
      });
      await historicoPronto();
      expect(screen.queryByText('Código confirmado')).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Valor pedido')).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Novo valor')).not.toBeInTheDocument();
      expect(local()).toBe(`/central/parametros/${chave}?pagina=1`);
    },
  );
});

describe('acessibilidade', () => {
  test('sem falhas: pedido com erro no campo, revisão e erro do envio', async () => {
    const { container } = abrirSensivel({
      perfil: 'todas',
      solicitar: () => Promise.resolve(falha({ status: 422, codigo: 'valor_fora_da_faixa' })),
    });
    await historicoPronto();
    await userEvent.click(screen.getByRole('button', { name: 'Pedir alteração' }));
    await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.type(screen.getByLabelText('Valor pedido'), '25');
    await userEvent.type(screen.getByLabelText('Motivo'), MOTIVO);
    await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.click(screen.getByRole('button', { name: CONFIRMAR_PEDIDO }));
    await screen.findByRole('alert');
    expect(await axe(container)).toHaveNoViolations();
  });

  test('sem falhas: detalhe com histórico, campo com erro, revisão e erro do envio', async () => {
    const { container } = abrir({
      perfil: 'todas',
      alterar: () => Promise.resolve(falha({ status: 422, codigo: 'valor_fora_da_faixa' })),
    });
    await historicoPronto();
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.click(screen.getByRole('button', { name: 'Alterar valor' }));
    await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.type(screen.getByLabelText('Novo valor'), '45');
    await userEvent.type(screen.getByLabelText('Motivo'), MOTIVO);
    await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e alterar o valor' }));
    await screen.findByRole('alert');
    expect(await axe(container)).toHaveNoViolations();
  });

  test('sem falhas: não encontrado e sensível', async () => {
    const { container, unmount } = abrir({ caminho: '/central/parametros/parametro_inexistente' });
    await screen.findByText('Não encontrado.');
    expect(await axe(container)).toHaveNoViolations();
    unmount();
    const sensivel = abrir({ caminho: '/central/parametros/limite_variacao_reajuste' });
    await historicoPronto();
    expect(await axe(sensivel.container)).toHaveNoViolations();
  });
});
