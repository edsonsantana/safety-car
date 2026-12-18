import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { axe } from 'vitest-axe';
import {
  CATALOGO_COMPLETO_FICTICIO,
  euCom,
  operadorFicticio,
  paginaOperadoresFicticia,
  paginaSemOperadorFicticia,
  type PerfilPermissao,
  usuarioSemOperadorFicticio,
  uuidFicticio,
} from '../../testes/central.ts';
import { avisosDinamicos, falha, ok } from '../../testes/detalheOperador.tsx';
import {
  clienteCentralFalso,
  liberado,
  renderizarCentral,
  sessaoCentralFalsa,
} from '../../testes/sessaoCentral.tsx';
import type { ClienteCentral } from '../api/cliente.ts';
import type { ErroCentral } from '../api/erros.ts';
import type { OperadorCadastrado } from '../api/tipos.ts';
import type { ResultadoConfirmacao, SessaoCentral } from '../autenticacao/tipos.ts';
import { itemMenu } from '../menu.ts';
import { CadastrarOperador, CIENCIA_CADASTRO } from './CadastrarOperador.tsx';
import { ExigePermissao } from './ExigePermissao.tsx';
import { OperadorDetalhe } from './OperadorDetalhe.tsx';
import { Operadores } from './Operadores.tsx';

// Cadastrar operador a partir dos usuários sem operador (etapa 7b). Tudo fictício.
const MOTIVO = 'Motivo fictício de teste do cadastro';
const OPERADORES = itemMenu('operadores');
const U1 = usuarioSemOperadorFicticio(1);
const U2 = usuarioSemOperadorFicticio(2);
const SUSPENSO = usuarioSemOperadorFicticio(4);
const CAMINHO = '/central/operadores/sem-operador';

function Local() {
  const local = useLocation();
  return (
    <>
      <p data-testid="local">{`${local.pathname}${local.search}`}</p>
      <p data-testid="estado">{JSON.stringify(local.state ?? null)}</p>
    </>
  );
}
const local = () => screen.getByTestId('local').textContent;
const estadoNavegacao = () => screen.getByTestId('estado').textContent;

interface Opcoes {
  caminho?: string;
  perfil?: PerfilPermissao;
  otpRecente?: boolean;
  total?: number;
  cadastrar?: ClienteCentral['cadastrarOperador'];
  listar?: ClienteCentral['usuariosSemOperador'];
  sessao?: Partial<SessaoCentral>;
}

function abrir({
  caminho = `${CAMINHO}?pagina=1`,
  perfil = 'conceder',
  otpRecente = true,
  total = 4,
  cadastrar = (id) => Promise.resolve(ok<OperadorCadastrado>({ id })),
  listar = (paginacao) => Promise.resolve(ok(paginaSemOperadorFicticia(paginacao.pagina, total))),
  sessao: parcial = {},
}: Opcoes = {}) {
  const usuariosSemOperador = vi.fn(listar);
  const cadastrarOperador = vi.fn(cadastrar);
  const operador = vi.fn<ClienteCentral['operador']>((id) =>
    Promise.resolve(ok({ ...operadorFicticio(9), id, email: U1.email, permissoes: [] })),
  );
  const catalogo = vi.fn<ClienteCentral['catalogo']>(() =>
    Promise.resolve(ok(CATALOGO_COMPLETO_FICTICIO)),
  );
  const operadores = vi.fn<ClienteCentral['operadores']>((p) =>
    Promise.resolve(ok(paginaOperadoresFicticia(p.pagina, 3))),
  );
  const cliente = clienteCentralFalso({
    usuariosSemOperador,
    cadastrarOperador,
    operador,
    catalogo,
    operadores,
  });
  const eu = {
    ...euCom(perfil),
    otp: otpRecente
      ? { recente: true, validoAte: new Date(Date.now() + 5 * 60_000).toISOString() }
      : { recente: false, validoAte: null },
  };
  const sessao = sessaoCentralFalsa({ acesso: liberado(eu), cliente, ...parcial });
  const resultado = renderizarCentral(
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
            path="operadores/sem-operador"
            element={
              <ExigePermissao item={OPERADORES}>
                <CadastrarOperador />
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
    </>,
    { sessao, caminho },
  );
  return { ...resultado, sessao, usuariosSemOperador, cadastrarOperador, operador };
}

const tabela = () => screen.getByRole('table', { name: /^Usuários da Central sem operador/ });
const botaoDaLinha = (linha: number) =>
  screen.getByRole('button', {
    name: new RegExp(`^Cadastrar .* como operador \\(linha ${String(linha)}\\)$`),
  });

async function abrirPainel(linha = 1) {
  await screen.findByRole('table', { name: /^Usuários da Central sem operador/ });
  await userEvent.click(botaoDaLinha(linha));
  await screen.findByRole('heading', { name: 'Cadastrar como operador' });
}

async function revisar(linha = 1, motivo = MOTIVO) {
  await abrirPainel(linha);
  await userEvent.type(screen.getByLabelText('Motivo'), motivo);
  await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
  await screen.findByRole('heading', { name: 'Revisar o cadastro' });
}

async function confirmar() {
  await userEvent.click(screen.getByRole('checkbox', { name: CIENCIA_CADASTRO }));
  await userEvent.click(screen.getByRole('button', { name: 'Confirmar e cadastrar' }));
}

let gravacoes: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  gravacoes = vi.spyOn(Storage.prototype, 'setItem');
});
afterEach(() => {
  expect(gravacoes).not.toHaveBeenCalled();
  expect(window.localStorage.length).toBe(0);
  expect(window.sessionStorage.length).toBe(0);
  expect(document.title).not.toContain(MOTIVO);
  expect(document.title).not.toContain('@');
  expect(screen.queryByTestId('local')?.textContent ?? '').not.toMatch(/Motivo|@/);
});

describe('lista de usuários sem operador', () => {
  test('e-mail ABREVIADO, status da conta, um botão por linha com nome único; nenhum e-mail completo', async () => {
    const { usuariosSemOperador } = abrir();
    expect(await screen.findByText('Página 1 de 1. 4 usuários.')).toBeInTheDocument();
    expect(usuariosSemOperador).toHaveBeenCalledOnce();
    expect(usuariosSemOperador.mock.calls[0]?.[0]).toEqual({ pagina: 1, limite: 20 });
    expect(
      within(tabela())
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['E-mail', 'Conta', 'Criado em', 'Ação']);
    expect(within(tabela()).getAllByText('se•••@exemplo.invalid')).toHaveLength(4);
    expect(within(tabela()).getByText('Pendente')).toBeInTheDocument();
    expect(within(tabela()).getByText('Suspenso')).toBeInTheDocument();
    const botoes = within(tabela()).getAllByRole('button');
    expect(botoes).toHaveLength(4);
    const nomes = botoes.map((b) => b.getAttribute('aria-label'));
    expect(new Set(nomes).size).toBe(4);
    expect(document.body.textContent).not.toContain('sem-operador-0');
    expect(document.body.textContent).not.toContain('00000000-');
    expect(screen.getByRole('link', { name: 'Voltar para operadores' })).toHaveAttribute(
      'href',
      '/central/operadores?pagina=1',
    );
  });

  test('nenhum usuário sem operador', async () => {
    abrir({ total: 0 });
    expect(await screen.findByText('Nenhum usuário da Central sem operador.')).toBeInTheDocument();
  });

  test('paginação: 2 páginas, "Próxima" com a página na URL', async () => {
    abrir({ total: 25 });
    expect(await screen.findByText('Página 1 de 2. 25 usuários.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Próxima' })).toHaveAttribute(
      'href',
      `${CAMINHO}?pagina=2`,
    );
    expect(botaoDaLinha(20)).toBeInTheDocument();
  });

  test.each([[''], ['?pagina=abc'], ['?pagina=0'], ['?pagina=1&x=1']])(
    'consulta inválida (%j): vai para ?pagina=1 sem chamar a API com ela',
    async (consulta) => {
      const { usuariosSemOperador } = abrir({ caminho: `${CAMINHO}${consulta}` });
      await screen.findByText('Página 1 de 1. 4 usuários.');
      expect(local()).toBe(`${CAMINHO}?pagina=1`);
      for (const chamada of usuariosSemOperador.mock.calls) {
        expect(chamada[0]).toEqual({ pagina: 1, limite: 20 });
      }
    },
  );

  test('erro na lista: texto do catálogo e "Tentar de novo"', async () => {
    const listar = vi
      .fn<ClienteCentral['usuariosSemOperador']>()
      .mockResolvedValueOnce(falha({ status: 503, codigo: 'servico_indisponivel' }))
      .mockResolvedValue(ok(paginaSemOperadorFicticia(1, 4)));
    abrir({ listar });
    expect(await screen.findByRole('alert')).toHaveTextContent('indisponível');
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('Página 1 de 1. 4 usuários.')).toBeInTheDocument();
  });

  test('a lista de operadores leva até aqui por "Cadastrar operador"', async () => {
    abrir({ caminho: '/central/operadores?pagina=1' });
    await screen.findByText('Página 1 de 1. 3 operadores.');
    await userEvent.click(screen.getByRole('link', { name: 'Cadastrar operador' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Cadastrar operador' }),
    ).toBeVisible();
    expect(local()).toBe(`${CAMINHO}?pagina=1`);
  });
});

describe('cadastro', () => {
  test('painel: foco no título, e-mail abreviado; o completo SÓ na revisão', async () => {
    abrir();
    await abrirPainel(1);
    expect(screen.getByRole('heading', { name: 'Cadastrar como operador' })).toHaveFocus();
    expect(document.body.textContent).not.toContain(U1.email);
    await userEvent.type(screen.getByLabelText('Motivo'), MOTIVO);
    await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(screen.getByRole('heading', { name: 'Revisar o cadastro' })).toHaveFocus();
    expect(screen.getByText(U1.email)).toBeInTheDocument();
    expect(screen.getByText('Começa').nextElementSibling).toHaveTextContent(
      'Operador ativo, sem permissões',
    );
    expect(screen.getByText('Atenção: o cadastro é irreversível')).toBeInTheDocument();
    expect(avisosDinamicos()).not.toContain(U1.email);
    // "Voltar" esconde o e-mail completo de novo e mantém o motivo.
    await userEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(document.body.textContent).not.toContain(U1.email);
    expect(screen.getByLabelText('Motivo')).toHaveValue(MOTIVO);
  });

  test('IRREVERSÍVEL: "Confirmar e cadastrar" só depois da caixa "Entendo"', async () => {
    const { cadastrarOperador } = abrir();
    await revisar();
    const botao = screen.getByRole('button', { name: 'Confirmar e cadastrar' });
    expect(botao).toBeDisabled();
    fireEvent.click(botao);
    expect(cadastrarOperador).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('checkbox', { name: CIENCIA_CADASTRO }));
    expect(botao).toBeEnabled();
  });

  test('conta não ativa: a revisão avisa', async () => {
    abrir();
    await revisar(4);
    expect(screen.getByText(SUSPENSO.email)).toBeInTheDocument();
    expect(screen.getByText(/A conta deste usuário não está ativa/)).toBeInTheDocument();
  });

  test('sucesso: um envio com o motivo aparado e o detalhe do novo operador, com aviso uma vez', async () => {
    const { cadastrarOperador, operador } = abrir();
    await revisar(1, `  ${MOTIVO}  `);
    await confirmar();
    expect(await screen.findByText(/^Operador cadastrado\./)).toBeInTheDocument();
    expect(cadastrarOperador).toHaveBeenCalledOnce();
    expect(cadastrarOperador).toHaveBeenCalledWith(U1.id, { motivo: MOTIVO });
    expect(local()).toBe(`/central/operadores/${U1.id}?pagina=1`);
    // A carga do detalhe sai de um efeito, depois do render do aviso: espera.
    await waitFor(() => {
      expect(operador).toHaveBeenCalledWith(U1.id, expect.any(AbortSignal));
    });
    const aviso = screen.getByText(/^Operador cadastrado\./);
    expect(aviso).toHaveAttribute('role', 'status');
    expect(aviso).toHaveTextContent('começa ativo e sem permissões');
    // O estado da navegação é limpo (F5 não repete o aviso), sem dado de pessoa.
    await waitFor(() => {
      expect(estadoNavegacao()).toBe('null');
    });
    expect(document.body.textContent).not.toContain(MOTIVO);
  });

  test('409 ja_e_operador: texto da ação, lista recarregada e painel fechado', async () => {
    const { usuariosSemOperador } = abrir({
      cadastrar: () => Promise.resolve(falha({ status: 409, codigo: 'ja_e_operador' })),
    });
    await revisar();
    await confirmar();
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('Esta pessoa já é operador: outra pessoa a cadastrou antes.');
    expect(alerta).toHaveTextContent('A lista foi atualizada.');
    expect(alerta).not.toHaveTextContent(MOTIVO);
    await waitFor(() => {
      expect(usuariosSemOperador).toHaveBeenCalledTimes(2);
    });
    expect(
      screen.queryByRole('heading', { name: 'Cadastrar como operador' }),
    ).not.toBeInTheDocument();
  });

  test.each([
    [{ status: 404, codigo: 'nao_encontrado' }, 'Usuário não encontrado ou fora da Central.'],
    [{ status: 403, codigo: 'acesso_negado' }, 'Você não tem acesso a isto.'],
    [
      { status: 429, codigo: 'limite_excedido', esperaSegundos: 9 },
      'Muitas tentativas. Tente de novo em 9 s.',
    ],
  ] as [ErroCentral, string][])('erro %j: texto da ação, no painel', async (erro, texto) => {
    abrir({ cadastrar: () => Promise.resolve(falha(erro)) });
    await revisar();
    await confirmar();
    expect(await screen.findByRole('alert')).toHaveTextContent(texto);
    expect(local()).toBe(`${CAMINHO}?pagina=1`);
    expect(avisosDinamicos()).not.toContain(MOTIVO);
  });

  test('cliques rápidos: um envio só', async () => {
    let resolver:
      ((r: Awaited<ReturnType<ClienteCentral['cadastrarOperador']>>) => void) | undefined;
    const { cadastrarOperador } = abrir({
      cadastrar: () =>
        new Promise((r) => {
          resolver = r;
        }),
    });
    await revisar();
    await userEvent.click(screen.getByRole('checkbox', { name: CIENCIA_CADASTRO }));
    const botao = screen.getByRole('button', { name: 'Confirmar e cadastrar' });
    fireEvent.click(botao);
    fireEvent.click(botao);
    expect(cadastrarOperador).toHaveBeenCalledOnce();
    expect(botao).toBeDisabled();
    // Durante o envio, nenhuma linha abre outro painel.
    expect(botaoDaLinha(2)).toBeDisabled();
    resolver?.(ok({ id: U1.id }));
    expect(await screen.findByText(/^Operador cadastrado\./)).toBeInTheDocument();
  });

  test('outro usuário com motivo digitado: pede confirmação antes de descartar', async () => {
    abrir();
    await abrirPainel(1);
    await userEvent.type(screen.getByLabelText('Motivo'), MOTIVO);
    await userEvent.click(botaoDaLinha(2));
    expect(
      screen.getByText(
        'Abrir "Cadastrar se•••@exemplo.invalid" descarta o motivo digitado em "Cadastrar se•••@exemplo.invalid".',
      ),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Continuar editando' }));
    expect(screen.getByLabelText('Motivo')).toHaveValue(MOTIVO);
    await userEvent.click(botaoDaLinha(2));
    await userEvent.click(screen.getByRole('button', { name: 'Descartar e abrir' }));
    expect(screen.getByLabelText('Motivo')).toHaveValue('');
    await userEvent.type(screen.getByLabelText('Motivo'), MOTIVO);
    await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(screen.getByText(U2.email)).toBeInTheDocument();
  });

  test('"Fechar" fecha o painel', async () => {
    abrir();
    await abrirPainel(1);
    await userEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(
      screen.queryByRole('heading', { name: 'Cadastrar como operador' }),
    ).not.toBeInTheDocument();
  });
});

describe('step-up e volta do redirect', () => {
  test('preventivo: o PRÓPRIO clique abre o popup e, confirmado, cadastra', async () => {
    const { sessao, cadastrarOperador } = abrir({ otpRecente: false });
    await revisar();
    await userEvent.click(screen.getByRole('checkbox', { name: CIENCIA_CADASTRO }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar e cadastrar' }));
    expect(sessao.confirmarCodigo).toHaveBeenCalledOnce();
    expect(cadastrarOperador).not.toHaveBeenCalled();
    expect(await screen.findByText(/^Operador cadastrado\./)).toBeInTheDocument();
  });

  test('reativo: 401 otp_recente_exigido → "Confirmar código" → repete UMA vez', async () => {
    const cadastrar = vi
      .fn<ClienteCentral['cadastrarOperador']>()
      .mockResolvedValueOnce(falha({ status: 401, codigo: 'otp_recente_exigido' }))
      .mockResolvedValue(ok({ id: U1.id }));
    const { cadastrarOperador } = abrir({ cadastrar });
    await revisar();
    await confirmar();
    await userEvent.click(await screen.findByRole('button', { name: 'Confirmar código' }));
    expect(await screen.findByText(/^Operador cadastrado\./)).toBeInTheDocument();
    expect(cadastrarOperador).toHaveBeenCalledTimes(2);
  });

  test('popup bloqueado → "Continuar nesta janela": ?retomar=cadastrar:<id>, sem o motivo nem o e-mail', async () => {
    const confirmarCodigo = vi.fn(() => Promise.resolve<ResultadoConfirmacao>('bloqueado'));
    const confirmarCodigoNestaJanela = vi.fn<SessaoCentral['confirmarCodigoNestaJanela']>(() =>
      Promise.resolve(),
    );
    abrir({
      otpRecente: false,
      total: 25,
      caminho: `${CAMINHO}?pagina=2`,
      sessao: { confirmarCodigo, confirmarCodigoNestaJanela },
    });
    await revisar(21);
    await confirmar();
    expect(await screen.findByRole('alert')).toHaveTextContent('o usuário escolhido é mantido');
    await userEvent.click(screen.getByRole('button', { name: 'Continuar nesta janela' }));
    expect(confirmarCodigoNestaJanela).toHaveBeenCalledWith(
      `${CAMINHO}?pagina=2&retomar=cadastrar:${usuarioSemOperadorFicticio(21).id}`,
    );
  });

  test('?retomar=cadastrar:<id da página>: painel aberto e aviso; o parâmetro sai da URL', async () => {
    abrir({ caminho: `${CAMINHO}?pagina=1&retomar=cadastrar:${U2.id}` });
    expect(await screen.findByText('Código confirmado')).toBeInTheDocument();
    // O foco vem de um efeito, depois do render: espera, como no detalhe do pedido (8d-2).
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Cadastrar como operador' })).toHaveFocus();
    });
    expect(screen.getByLabelText('Motivo')).toHaveValue('');
    expect(local()).toBe(`${CAMINHO}?pagina=1`);
    await userEvent.type(screen.getByLabelText('Motivo'), MOTIVO);
    await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(screen.getByText(U2.email)).toBeInTheDocument();
  });

  test.each([
    ['id fora da página', `cadastrar:${uuidFicticio(0xe299)}`],
    ['sem valor', 'cadastrar'],
    ['valor que não é UUID', 'cadastrar:analisar_cadastros'],
    ['outra ação', 'desativar'],
  ])('%s: ignorado, mas sai da URL', async (_nome, retomar) => {
    abrir({ caminho: `${CAMINHO}?pagina=1&retomar=${encodeURIComponent(retomar)}` });
    await screen.findByText('Página 1 de 1. 4 usuários.');
    await waitFor(() => {
      expect(local()).toBe(`${CAMINHO}?pagina=1`);
    });
    expect(screen.queryByText('Código confirmado')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Cadastrar como operador' }),
    ).not.toBeInTheDocument();
  });
});

describe('guarda (conceder_permissao)', () => {
  test.each([['nenhuma'], ['solicitarReajuste'], ['aprovarParametro'], ['analisarCadastros']] as [
    PerfilPermissao,
  ][])('perfil %s: "Acesso restrito", sem chamar a API', (perfil) => {
    const { usuariosSemOperador, cadastrarOperador } = abrir({ perfil });
    expect(screen.getByRole('heading', { level: 1, name: 'Acesso restrito' })).toBeInTheDocument();
    expect(usuariosSemOperador).not.toHaveBeenCalled();
    expect(cadastrarOperador).not.toHaveBeenCalled();
  });
});

describe('acessibilidade', () => {
  test('sem falhas: lista, painel, erro de validação, revisão e erro do envio', async () => {
    const { container } = abrir({
      cadastrar: () => Promise.resolve(falha({ status: 404, codigo: 'nao_encontrado' })),
    });
    await screen.findByRole('table', { name: /^Usuários da Central sem operador/ });
    expect(await axe(container)).toHaveNoViolations();
    await abrirPainel(1);
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.type(screen.getByLabelText('Motivo'), MOTIVO);
    await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(await axe(container)).toHaveNoViolations();
    await confirmar();
    await screen.findByRole('alert');
    expect(await axe(container)).toHaveNoViolations();
    expect(avisosDinamicos()).not.toContain(MOTIVO);
  });

  test('sem falhas: confirmação de troca, aviso de lista atualizada e detalhe com o aviso do cadastro', async () => {
    const cadastrar = vi
      .fn<ClienteCentral['cadastrarOperador']>()
      .mockResolvedValueOnce(falha({ status: 409, codigo: 'ja_e_operador' }))
      .mockResolvedValue(ok({ id: U1.id }));
    const { container } = abrir({ cadastrar });
    await abrirPainel(1);
    await userEvent.type(screen.getByLabelText('Motivo'), MOTIVO);
    await userEvent.click(botaoDaLinha(2));
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.click(screen.getByRole('button', { name: 'Continuar editando' }));
    await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    await confirmar();
    await screen.findByRole('alert');
    expect(await axe(container)).toHaveNoViolations();
    await revisar(1);
    await confirmar();
    await screen.findByText(/^Operador cadastrado\./);
    expect(await axe(container)).toHaveNoViolations();
  });
});
