import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { axe } from 'vitest-axe';
import {
  abrirDetalhe,
  ALVO,
  avisosDinamicos,
  conferirQueOMotivoNaoVazou,
  falha,
  local,
  ok,
  vigente,
} from '../../testes/detalheOperador.tsx';
import type { ClienteCentral, Resultado } from '../api/cliente.ts';
import type { ErroCentral } from '../api/erros.ts';
import type { OperadorDetalhe, StatusUsuario } from '../api/tipos.ts';
import type { ResultadoConfirmacao, SessaoCentral } from '../autenticacao/tipos.ts';

// Status da conta (etapa 7b). Tudo fictício.
const MOTIVO = 'Motivo fictício de teste do status da conta';
const ID = ALVO.id;
const sucesso: ClienteCentral['definirStatusUsuario'] = () =>
  Promise.resolve<Resultado<undefined>>(ok(undefined));

/** Conta bloqueada: as vigentes não valem (uma sensível, uma comum). */
const BLOQUEADO: OperadorDetalhe = {
  ...ALVO,
  status: 'bloqueado',
  permissoes: [
    vigente('analisar_cadastros', false, false),
    vigente('aprovar_reajuste_taxa', true, false),
  ],
};
const comStatus = (status: StatusUsuario): OperadorDetalhe => ({ ...BLOQUEADO, status });

function abrir(
  opcoes: Parameters<typeof abrirDetalhe>[0] & {
    definir?: ClienteCentral['definirStatusUsuario'];
  } = {},
) {
  const definirStatusUsuario = vi.fn(opcoes.definir ?? sucesso);
  const aberto = abrirDetalhe({
    ...opcoes,
    cliente: { definirStatusUsuario, ...opcoes.cliente },
  });
  return { ...aberto, definirStatusUsuario };
}

const secao = () => screen.getByRole('region', { name: 'Status da conta' });

async function revisar(novo: string, motivo = MOTIVO) {
  await userEvent.click(await screen.findByRole('button', { name: 'Alterar status da conta' }));
  await userEvent.selectOptions(screen.getByLabelText('Novo status'), novo);
  await userEvent.type(screen.getByLabelText('Motivo'), motivo);
  await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
  await screen.findByRole('heading', { name: 'Revisar o status da conta' });
}

let gravacoes: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  gravacoes = vi.spyOn(Storage.prototype, 'setItem');
});
afterEach(() => {
  conferirQueOMotivoNaoVazou(MOTIVO, gravacoes);
});

describe('seção "Status da conta"', () => {
  test('conta ativa: status atual, mesmo efeito de suspenso e bloqueado, Keycloak não muda', async () => {
    abrir();
    expect(await screen.findByRole('heading', { name: 'Status da conta' })).toBeInTheDocument();
    expect(within(secao()).getByText('Ativo')).toBeInTheDocument();
    expect(
      within(secao()).getByText(/Suspenso e bloqueado têm o mesmo efeito de acesso/),
    ).toHaveTextContent('O Keycloak não muda.');
    expect(within(secao()).getByRole('button', { name: 'Alterar status da conta' })).toBeEnabled();
  });

  test('o próprio operador logado: a seção NÃO aparece (o banco recusaria, SC017)', async () => {
    const { definirStatusUsuario } = abrir({ ehVoce: true });
    expect(await screen.findByText('Você')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Status da conta' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Alterar status da conta' }),
    ).not.toBeInTheDocument();
    expect(definirStatusUsuario).not.toHaveBeenCalled();
  });

  test('sem conceder_permissao: a seção não aparece', async () => {
    abrir({ semPermissao: true });
    expect(await screen.findByRole('heading', { level: 1, name: 'Acesso restrito' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Status da conta' })).not.toBeInTheDocument();
  });

  test.each([['pendente'], ['excluido']] as [StatusUsuario][])(
    'conta %s: explica que não muda por aqui, sem botão',
    async (status) => {
      abrir({ detalhe: comStatus(status) });
      expect(
        await screen.findByText(/O status atual desta conta não muda por aqui/),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Alterar status da conta' }),
      ).not.toBeInTheDocument();
    },
  );

  test.each([
    ['ativo', ['Suspenso', 'Bloqueado']],
    ['suspenso', ['Ativo (reativar a conta)', 'Bloqueado']],
    ['bloqueado', ['Ativo (desbloquear a conta)', 'Suspenso']],
  ] as [StatusUsuario, string[]][])(
    'conta %s: oferece só os outros dois status',
    async (status, opcoes) => {
      abrir({ detalhe: comStatus(status) });
      await userEvent.click(await screen.findByRole('button', { name: 'Alterar status da conta' }));
      expect(screen.getByRole('heading', { name: 'Alterar status da conta' })).toHaveFocus();
      const escolhas = within(screen.getByLabelText('Novo status'))
        .getAllByRole('option')
        .map((o) => o.textContent);
      expect(escolhas).toEqual(['Escolha o novo status…', ...opcoes]);
    },
  );

  test('validação: sem novo status, o texto do front e nada enviado', async () => {
    const { definirStatusUsuario } = abrir();
    await userEvent.click(await screen.findByRole('button', { name: 'Alterar status da conta' }));
    await userEvent.type(screen.getByLabelText('Motivo'), MOTIVO);
    await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(screen.getByText('Escolha o novo status.')).toBeInTheDocument();
    expect(screen.getByLabelText('Novo status')).toHaveAttribute('aria-invalid', 'true');
    expect(definirStatusUsuario).not.toHaveBeenCalled();
  });

  test('"Fechar" volta ao botão', async () => {
    abrir();
    await userEvent.click(await screen.findByRole('button', { name: 'Alterar status da conta' }));
    await userEvent.click(within(secao()).getByRole('button', { name: 'Fechar' }));
    expect(within(secao()).getByRole('button', { name: 'Alterar status da conta' })).toBeVisible();
  });
});

describe('suspender e bloquear', () => {
  test('revisão: foco, de/para, as que deixam de valer e o aviso de "Administrar permissões"', async () => {
    abrir();
    await revisar('suspenso');
    expect(screen.getByRole('heading', { name: 'Revisar o status da conta' })).toHaveFocus();
    expect(screen.getByText('Status atual').nextElementSibling).toHaveTextContent('Ativo');
    expect(screen.getByText('Novo status').nextElementSibling).toHaveTextContent('Suspenso');
    expect(
      screen.getByText(
        'Analisar cadastros, Aprovar reajuste de taxas (sensível), Administrar permissões (sensível)',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/a Central recusa \(403, "Acesso restrito"\)/, { selector: 'p' }),
    ).toHaveTextContent('O Keycloak não muda');
    expect(screen.getByText('Atenção: administrar permissões')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  test('de suspenso para bloqueado: "já sem acesso", sem aviso de administrar permissões', async () => {
    abrir({
      detalhe: {
        ...comStatus('suspenso'),
        permissoes: [vigente('conceder_permissao', true, false)],
      },
    });
    await revisar('bloqueado');
    expect(screen.getByText('Nenhuma (já sem acesso).')).toBeInTheDocument();
    expect(screen.queryByText('Atenção: administrar permissões')).not.toBeInTheDocument();
  });

  test('sucesso: um PUT com o status e o motivo aparado, aviso, detalhe recarregado', async () => {
    const { definirStatusUsuario, operador, sessao } = abrir();
    await revisar('bloqueado', `  ${MOTIVO}  `);
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e alterar o status' }));
    expect(await screen.findByText('Status da conta alterado para Bloqueado.')).toBeInTheDocument();
    expect(definirStatusUsuario).toHaveBeenCalledOnce();
    expect(definirStatusUsuario).toHaveBeenCalledWith(ID, { status: 'bloqueado', motivo: MOTIVO });
    await waitFor(() => {
      expect(operador).toHaveBeenCalledTimes(2);
    });
    expect(sessao.recarregar).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain(MOTIVO);
  });

  test.each([
    [
      { status: 409, codigo: 'ultimo_titular' },
      'Não é possível suspender nem bloquear esta conta: ela é a única com "Administrar permissões" valendo.',
    ],
    [
      { status: 403, codigo: 'acao_sobre_si_mesmo' },
      'Você não pode alterar o status da própria conta.',
    ],
    [{ status: 403, codigo: 'acesso_negado' }, 'Você não tem acesso a isto.'],
    [
      { status: 429, codigo: 'limite_excedido', esperaSegundos: 7 },
      'Muitas tentativas. Tente de novo em 7 s.',
    ],
  ] as [ErroCentral, string][])('erro %j: texto da ação, no painel', async (erro, texto) => {
    const { operador } = abrir({ definir: () => Promise.resolve(falha(erro)) });
    await revisar('suspenso');
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e alterar o status' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(texto);
    expect(operador).toHaveBeenCalledOnce();
    expect(avisosDinamicos()).not.toContain(MOTIVO);
  });

  test('409 situacao_ja_aplicada: texto da ação no detalhe, que é recarregado', async () => {
    const { operador } = abrir({
      definir: () => Promise.resolve(falha({ status: 409, codigo: 'situacao_ja_aplicada' })),
    });
    await revisar('suspenso');
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e alterar o status' }));
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('A conta já estava nesse status');
    expect(alerta).toHaveTextContent('Os dados foram atualizados.');
    expect(alerta).not.toHaveTextContent(MOTIVO);
    await waitFor(() => {
      expect(operador).toHaveBeenCalledTimes(2);
    });
  });

  test('cliques rápidos: um envio só', async () => {
    let resolver: ((r: Resultado<undefined>) => void) | undefined;
    const { definirStatusUsuario } = abrir({
      definir: () =>
        new Promise((r) => {
          resolver = r;
        }),
    });
    await revisar('suspenso');
    const botao = screen.getByRole('button', { name: 'Confirmar e alterar o status' });
    fireEvent.click(botao);
    fireEvent.click(botao);
    expect(definirStatusUsuario).toHaveBeenCalledOnce();
    expect(botao).toBeDisabled();
    resolver?.(ok(undefined));
    expect(await screen.findByText('Status da conta alterado para Suspenso.')).toBeInTheDocument();
  });
});

describe('desbloquear e reativar (→ ativo)', () => {
  test('desbloquear: aviso forte com as permissões que VOLTAM a valer, inclusive a sensível', async () => {
    abrir({ detalhe: BLOQUEADO });
    await revisar('ativo');
    expect(screen.getByText('Atenção: desbloquear devolve o acesso')).toBeInTheDocument();
    expect(screen.getByText('Voltam a valer').nextElementSibling).toHaveTextContent(
      'Analisar cadastros, Aprovar reajuste de taxas (sensível)',
    );
    expect(screen.getByText(/inclusive as sensíveis/)).toBeInTheDocument();
  });

  test('reativar (de suspenso): título próprio', async () => {
    abrir({ detalhe: comStatus('suspenso') });
    await revisar('ativo');
    expect(screen.getByText('Atenção: reativar devolve o acesso')).toBeInTheDocument();
  });

  test('operador inativo: avisa que as permissões só valem quando ele for ativado', async () => {
    abrir({ detalhe: { ...BLOQUEADO, ativo: false } });
    await revisar('ativo');
    expect(screen.getByText(/O cadastro de operador está inativo/)).toBeInTheDocument();
  });

  test('sem vigentes: "Nenhuma." e o texto sem permissões', async () => {
    abrir({ detalhe: { ...BLOQUEADO, permissoes: [] } });
    await revisar('ativo');
    expect(screen.getByText('Nenhuma.')).toBeInTheDocument();
    expect(screen.getByText(/sem nenhuma permissão vigente/)).toBeInTheDocument();
  });

  test('sucesso: status ativo enviado', async () => {
    const { definirStatusUsuario } = abrir({ detalhe: BLOQUEADO });
    await revisar('ativo');
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e alterar o status' }));
    expect(await screen.findByText('Status da conta alterado para Ativo.')).toBeInTheDocument();
    expect(definirStatusUsuario).toHaveBeenCalledWith(ID, { status: 'ativo', motivo: MOTIVO });
  });
});

describe('um painel por vez', () => {
  test('motivo digitado no status e clique em "Desativar operador": pede confirmação', async () => {
    abrir();
    await userEvent.click(await screen.findByRole('button', { name: 'Alterar status da conta' }));
    await userEvent.type(screen.getByLabelText('Motivo'), MOTIVO);
    await userEvent.click(screen.getByRole('button', { name: 'Desativar operador' }));
    expect(
      screen.getByText(
        'Abrir "Desativar operador" descarta o motivo digitado em "Alterar status da conta".',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Descartar e abrir' })).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Descartar e abrir' }));
    expect(screen.getByRole('heading', { name: 'Desativar operador' })).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Alterar status da conta' }),
    ).not.toBeInTheDocument();
  });
});

describe('step-up e volta do redirect', () => {
  test('preventivo: o PRÓPRIO clique abre o popup e, confirmado, envia', async () => {
    const { sessao, definirStatusUsuario } = abrir({ otpRecente: false });
    await revisar('suspenso');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar e alterar o status' }));
    expect(sessao.confirmarCodigo).toHaveBeenCalledOnce();
    expect(definirStatusUsuario).not.toHaveBeenCalled();
    expect(await screen.findByText('Status da conta alterado para Suspenso.')).toBeInTheDocument();
  });

  test('reativo: 401 otp_recente_exigido → "Confirmar código" → repete UMA vez', async () => {
    const definir = vi
      .fn<ClienteCentral['definirStatusUsuario']>()
      .mockResolvedValueOnce(falha({ status: 401, codigo: 'otp_recente_exigido' }))
      .mockResolvedValue(ok(undefined));
    const { definirStatusUsuario } = abrir({ definir });
    await revisar('suspenso');
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e alterar o status' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Confirmar código' }));
    expect(await screen.findByText('Status da conta alterado para Suspenso.')).toBeInTheDocument();
    expect(definirStatusUsuario).toHaveBeenCalledTimes(2);
  });

  test('popup bloqueado → "Continuar nesta janela": ?retomar=status:<novo>, sem o motivo', async () => {
    const confirmarCodigo = vi.fn(() => Promise.resolve<ResultadoConfirmacao>('bloqueado'));
    const confirmarCodigoNestaJanela = vi.fn<SessaoCentral['confirmarCodigoNestaJanela']>(() =>
      Promise.resolve(),
    );
    abrir({ otpRecente: false, sessao: { confirmarCodigo, confirmarCodigoNestaJanela } });
    await revisar('bloqueado');
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e alterar o status' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('o status escolhido é mantido');
    await userEvent.click(screen.getByRole('button', { name: 'Continuar nesta janela' }));
    expect(confirmarCodigoNestaJanela).toHaveBeenCalledWith(
      `/central/operadores/${ID}?pagina=2&retomar=status:bloqueado`,
    );
  });

  test('?retomar=status:suspenso: painel aberto com o status escolhido; o parâmetro sai da URL', async () => {
    abrir({ caminho: `/central/operadores/${ID}?pagina=2&retomar=status:suspenso` });
    expect(await screen.findByText('Código confirmado')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Alterar status da conta' })).toHaveFocus();
    expect(screen.getByLabelText('Novo status')).toHaveValue('suspenso');
    expect(screen.getByLabelText('Motivo')).toHaveValue('');
    expect(local()).toBe(`/central/operadores/${ID}?pagina=2`);
  });

  test.each([
    ['o status atual', 'status:ativo', ALVO, false],
    ['status fora dos três', 'status:excluido', ALVO, false],
    ['sem valor', 'status', ALVO, false],
    ['sobre si mesmo', 'status:suspenso', ALVO, true],
    ['conta pendente', 'status:ativo', comStatus('pendente'), false],
    ['cadastrar (só na lista de usuários sem operador)', `cadastrar:${ALVO.id}`, ALVO, false],
  ])('%s: ignorado, mas sai da URL', async (_nome, retomar, detalhe, ehVoce) => {
    abrir({
      detalhe,
      ehVoce,
      caminho: `/central/operadores/${ID}?pagina=2&retomar=${encodeURIComponent(retomar)}`,
    });
    await screen.findByRole('list', { name: 'Permissões vigentes' });
    await waitFor(() => {
      expect(local()).toBe(`/central/operadores/${ID}?pagina=2`);
    });
    expect(screen.queryByText('Código confirmado')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Novo status')).not.toBeInTheDocument();
  });
});

describe('acessibilidade', () => {
  test('sem falhas: seção, painel, erro de validação, revisão de desbloquear e erro do envio', async () => {
    const { container } = abrir({
      detalhe: BLOQUEADO,
      definir: () => Promise.resolve(falha({ status: 409, codigo: 'ultimo_titular' })),
    });
    await screen.findByRole('button', { name: 'Alterar status da conta' });
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.click(screen.getByRole('button', { name: 'Alterar status da conta' }));
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.selectOptions(screen.getByLabelText('Novo status'), 'ativo');
    await userEvent.type(screen.getByLabelText('Motivo'), MOTIVO);
    await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e alterar o status' }));
    await screen.findByRole('alert');
    expect(await axe(container)).toHaveNoViolations();
    expect(avisosDinamicos()).not.toContain(MOTIVO);
  });

  test('sem falhas no aviso de tela desatualizada', async () => {
    const { container } = abrir({
      definir: () => Promise.resolve(falha({ status: 409, codigo: 'situacao_ja_aplicada' })),
    });
    await revisar('suspenso');
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e alterar o status' }));
    await screen.findByRole('alert');
    expect(await axe(container)).toHaveNoViolations();
  });
});
