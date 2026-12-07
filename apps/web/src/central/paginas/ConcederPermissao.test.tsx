import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { axe } from 'vitest-axe';
import {
  CATALOGO_COMPLETO_FICTICIO,
  euCom,
  OPERADOR_COM_HISTORICO_FICTICIO,
  operadorFicticio,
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
import type {
  ConcessaoCriada,
  OperadorDetalhe as Detalhe,
  PermissaoCatalogo,
} from '../api/tipos.ts';
import type { ResultadoConfirmacao, SessaoCentral } from '../autenticacao/tipos.ts';
import { OperadorDetalhe } from './OperadorDetalhe.tsx';

// Fluxo da primeira escrita (etapa 6): conceder permissão com o step-up. Tudo fictício: o motivo
// abaixo é inventado e serve para conferir que ele não vaza para URL, storage, título ou avisos.
const MOTIVO = 'Motivo fictício de teste da concessão';
const ALVO = operadorFicticio(2);
const ID = ALVO.id;

const CATALOGO: PermissaoCatalogo[] = [
  ...CATALOGO_COMPLETO_FICTICIO,
  {
    codigo: 'permissao_inativa',
    nome: 'Permissão inativa',
    descricao: null,
    sensivel: false,
    ativo: false,
  },
];

const ok = <T,>(valor: T): Resultado<T> => ({ ok: true, valor });
const falha = (erro: ErroCentral): Resultado<never> => ({ ok: false, erro });
const criada = (codigo: string) => ok<ConcessaoCriada>({ concessaoId: uuidFicticio(0xc1), codigo });

function Local() {
  const local = useLocation();
  return <p data-testid="local">{`${local.pathname}${local.search}`}</p>;
}
const local = () => screen.getByTestId('local').textContent;

interface Opcoes {
  caminho?: string;
  perfil?: PerfilPermissao;
  otpRecente?: boolean;
  detalhe?: Detalhe;
  conceder?: ClienteCentral['concederPermissao'];
  sessao?: Partial<SessaoCentral>;
  /** O operador aberto é o logado (operadorId do /eu). */
  ehVoce?: boolean;
}

function abrir({
  caminho = `/central/operadores/${ID}?pagina=2`,
  perfil = 'conceder',
  otpRecente = true,
  detalhe = { ...ALVO, permissoes: [] },
  conceder = (_id, pedido) => Promise.resolve(criada(pedido.codigo)),
  sessao: parcial = {},
  ehVoce = false,
}: Opcoes = {}) {
  const operador = vi.fn<ClienteCentral['operador']>(() => Promise.resolve(ok(detalhe)));
  const catalogo = vi.fn<ClienteCentral['catalogo']>(() => Promise.resolve(ok(CATALOGO)));
  const concederPermissao = vi.fn(conceder);
  const eu = {
    ...euCom(perfil),
    ...(ehVoce && { operadorId: detalhe.id }),
    otp: otpRecente
      ? { recente: true, validoAte: new Date(Date.now() + 5 * 60_000).toISOString() }
      : { recente: false, validoAte: null },
  };
  const sessao = sessaoCentralFalsa({
    acesso: liberado(eu),
    cliente: clienteCentralFalso({ operador, catalogo, concederPermissao }),
    ...parcial,
  });
  const resultado = renderizarCentral(
    <>
      <Routes>
        <Route path="central/operadores/:id" element={<OperadorDetalhe />} />
      </Routes>
      <Local />
    </>,
    { sessao, caminho },
  );
  return { ...resultado, sessao, operador, catalogo, concederPermissao };
}

/** Preenche e revisa (passo 1 → passo 2). */
async function preencherERevisar(codigo = 'analisar_cadastros', motivo = MOTIVO) {
  await userEvent.selectOptions(await screen.findByLabelText('Permissão'), codigo);
  await userEvent.type(screen.getByLabelText('Motivo'), motivo);
  await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
  await screen.findByRole('heading', { name: 'Revisar a concessão' });
}

/** Textos dos avisos dinâmicos (status, alerta): o motivo nunca vai neles. */
const avisosDinamicos = () =>
  [...document.querySelectorAll('[role="status"], [role="alert"], [aria-live]')]
    .map((e) => e.textContent)
    .join(' | ');

let gravacoes: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  gravacoes = vi.spyOn(Storage.prototype, 'setItem');
});
afterEach(() => {
  expect(gravacoes).not.toHaveBeenCalled();
  expect(window.localStorage.length).toBe(0);
  expect(window.sessionStorage.length).toBe(0);
  expect(document.title).not.toContain(MOTIVO);
  // A tela pode ter sido desmontada pelo próprio teste.
  expect(screen.queryByTestId('local')?.textContent ?? '').not.toContain('Motivo');
});

describe('formulário', () => {
  test('só aparece com conceder_permissao', async () => {
    abrir({ perfil: 'aprovarParametro' });
    await screen.findByText('operador-02@exemplo.invalid');
    expect(screen.queryByRole('heading', { name: 'Conceder permissão' })).not.toBeInTheDocument();
  });

  test('NÃO aparece no detalhe do próprio operador (o banco recusaria com SC017)', async () => {
    const { concederPermissao } = abrir({ ehVoce: true });
    await screen.findByText('operador-02@exemplo.invalid');
    expect(screen.getByText('Você')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Conceder permissão' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Conceder permissão' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Permissão')).not.toBeInTheDocument();
    expect(screen.getByText(/Este é o seu cadastro/)).toBeInTheDocument();
    expect(concederPermissao).not.toHaveBeenCalled();
  });

  test('?retomar=conceder:<código> no próprio cadastro: ignorado e removido da URL', async () => {
    abrir({
      ehVoce: true,
      caminho: `/central/operadores/${ID}?pagina=2&retomar=conceder:analisar_cadastros`,
    });
    await screen.findByText('operador-02@exemplo.invalid');
    await waitFor(() => {
      expect(local()).toBe(`/central/operadores/${ID}?pagina=2`);
    });
    expect(screen.queryByText('Código confirmado')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Permissão')).not.toBeInTheDocument();
  });

  test('oferece só as permissões ATIVAS que o operador não tem vigentes', async () => {
    abrir({
      detalhe: OPERADOR_COM_HISTORICO_FICTICIO,
      caminho: `/central/operadores/${OPERADOR_COM_HISTORICO_FICTICIO.id}`,
    });
    const opcoes = within(await screen.findByLabelText('Permissão'))
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(opcoes).toEqual([
      'Escolha a permissão…',
      'Administrar parâmetros (sensível)',
      'Analisar cadastros',
      'Aprovar alteração de parâmetro (sensível)',
      'Aprovar reajuste de taxas (sensível)',
    ]);
  });

  test('aviso fixo de dado pessoal e contador de caracteres', async () => {
    abrir();
    const motivo = await screen.findByLabelText('Motivo');
    expect(motivo).toHaveAccessibleDescription(/Não escreva dado pessoal/);
    await userEvent.type(motivo, 'abc');
    expect(screen.getByText('3 de 500 caracteres (mínimo 10).')).toBeInTheDocument();
  });

  test('validação com textos do front; nada é enviado', async () => {
    const { concederPermissao } = abrir();
    await userEvent.click(await screen.findByRole('button', { name: 'Revisar' }));
    expect(screen.getByText('Escolha a permissão.')).toBeInTheDocument();
    expect(screen.getByText('O motivo precisa ter pelo menos 10 caracteres.')).toBeInTheDocument();
    expect(screen.getByLabelText('Motivo')).toHaveAttribute('aria-invalid', 'true');
    expect(concederPermissao).not.toHaveBeenCalled();
  });
});

describe('revisão (passo 2)', () => {
  test('resumo, foco no título e "Voltar" mantém o motivo', async () => {
    abrir();
    await preencherERevisar();
    expect(screen.getByRole('heading', { name: 'Revisar a concessão' })).toHaveFocus();
    expect(screen.getByText('Analisar cadastros')).toBeInTheDocument();
    expect(screen.getByText('este operador')).toBeInTheDocument();
    expect(screen.getByText(/ficam registrados no histórico e na auditoria/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(screen.getByLabelText('Motivo')).toHaveValue(MOTIVO);
  });

  test.each([
    ['conceder_permissao', 'Atenção: administrar permissões'],
    ['aprovar_reajuste_taxa', 'Atenção: permissão sensível'],
  ])('aviso reforçado para %s', async (codigo, titulo) => {
    abrir();
    await preencherERevisar(codigo);
    expect(screen.getByText(titulo)).toBeInTheDocument();
  });

  test('sem aviso reforçado para permissão comum', async () => {
    abrir();
    await preencherERevisar('analisar_cadastros');
    expect(screen.queryByText(/^Atenção:/)).not.toBeInTheDocument();
  });
});

describe('envio', () => {
  test('sucesso: um envio com o motivo aparado, aviso, detalhe recarregado e formulário limpo', async () => {
    const { concederPermissao, operador } = abrir();
    await preencherERevisar('analisar_cadastros', `  ${MOTIVO}  `);
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e conceder' }));
    expect(await screen.findByText('Permissão concedida.')).toBeInTheDocument();
    expect(concederPermissao).toHaveBeenCalledOnce();
    expect(concederPermissao).toHaveBeenCalledWith(ID, {
      codigo: 'analisar_cadastros',
      motivo: MOTIVO,
    });
    await waitFor(() => {
      expect(operador).toHaveBeenCalledTimes(2);
    });
    expect(await screen.findByLabelText('Motivo')).toHaveValue('');
    expect(document.body.textContent).not.toContain(MOTIVO);
    expect(avisosDinamicos()).not.toContain(MOTIVO);
  });

  test('cliques rápidos: um envio só', async () => {
    let resolver: ((r: Resultado<ConcessaoCriada>) => void) | undefined;
    const { concederPermissao } = abrir({
      conceder: () =>
        new Promise((r) => {
          resolver = r;
        }),
    });
    await preencherERevisar();
    const botao = screen.getByRole('button', { name: 'Confirmar e conceder' });
    fireEvent.click(botao);
    fireEvent.click(botao);
    fireEvent.click(botao);
    expect(concederPermissao).toHaveBeenCalledOnce();
    expect(botao).toBeDisabled();
    resolver?.(criada('analisar_cadastros'));
    expect(await screen.findByText('Permissão concedida.')).toBeInTheDocument();
  });

  test.each([
    [{ status: 409, codigo: 'permissao_em_conflito' }, 'A permissão já está nessa situação.'],
    [{ status: 409, codigo: 'operador_inativo' }, 'O operador está inativo.'],
    [
      { status: 403, codigo: 'acao_sobre_si_mesmo' },
      'Esta ação não pode ser feita sobre você mesmo nem sobre o seu próprio pedido.',
    ],
    [{ status: 403, codigo: 'acesso_negado' }, 'Você não tem acesso a isto.'],
    [{ status: 422, codigo: 'dados_invalidos' }, 'Dados inválidos. Confira e tente de novo.'],
    [{ status: 404, codigo: 'nao_encontrado' }, 'Não encontrado.'],
    [
      { status: 429, codigo: 'limite_excedido', esperaSegundos: 30 },
      'Muitas tentativas. Tente de novo em 30 s.',
    ],
    // 401 que não é do código: o cliente já renovou o token uma vez; vira erro comum.
    [{ status: 401, codigo: 'token_invalido' }, 'Sua sessão terminou. Entre de novo.'],
  ] as [ErroCentral, string][])(
    'erro %j: texto do catálogo, sem pedir o código',
    async (erro, texto) => {
      const { sessao } = abrir({ conceder: () => Promise.resolve(falha(erro)) });
      await preencherERevisar();
      await userEvent.click(screen.getByRole('button', { name: 'Confirmar e conceder' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(texto);
      expect(sessao.confirmarCodigo).not.toHaveBeenCalled();
      expect(avisosDinamicos()).not.toContain(MOTIVO);
    },
  );
});

describe('step-up (código do autenticador)', () => {
  test('preventivo: com o código vencido, o PRÓPRIO clique abre o popup (síncrono) e depois envia', async () => {
    const { sessao, concederPermissao } = abrir({ otpRecente: false });
    await preencherERevisar();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar e conceder' }));
    // Ainda dentro do clique: o popup já foi pedido; nada foi enviado.
    expect(sessao.confirmarCodigo).toHaveBeenCalledOnce();
    expect(concederPermissao).not.toHaveBeenCalled();
    expect(await screen.findByText('Permissão concedida.')).toBeInTheDocument();
    expect(concederPermissao).toHaveBeenCalledOnce();
  });

  test('reativo: 401 otp_recente_exigido → "Confirmar código" → popup → repete UMA vez', async () => {
    const conceder = vi
      .fn<ClienteCentral['concederPermissao']>()
      .mockResolvedValueOnce(falha({ status: 401, codigo: 'otp_recente_exigido' }))
      .mockResolvedValue(criada('analisar_cadastros'));
    const { sessao, concederPermissao } = abrir({ conceder });
    await preencherERevisar();
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e conceder' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Confirme o código do aplicativo autenticador para continuar.',
    );
    expect(sessao.confirmarCodigo).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar código' }));
    expect(sessao.confirmarCodigo).toHaveBeenCalledOnce();
    expect(await screen.findByText('Permissão concedida.')).toBeInTheDocument();
    expect(concederPermissao).toHaveBeenCalledTimes(2);
  });

  test('um segundo 401 otp_recente_exigido não entra em laço', async () => {
    const conceder = vi.fn<ClienteCentral['concederPermissao']>(() =>
      Promise.resolve(falha({ status: 401, codigo: 'otp_recente_exigido' })),
    );
    const { sessao, concederPermissao } = abrir({ conceder });
    await preencherERevisar();
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e conceder' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Confirmar código' }));
    expect(await screen.findByText(/O código confirmado não foi aceito/)).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 30));
    expect(concederPermissao).toHaveBeenCalledTimes(2);
    expect(sessao.confirmarCodigo).toHaveBeenCalledOnce();
  });

  test('outra conta no popup: nada é enviado', async () => {
    const confirmarCodigo = vi.fn(() => Promise.resolve<ResultadoConfirmacao>('outra_conta'));
    const { concederPermissao } = abrir({ otpRecente: false, sessao: { confirmarCodigo } });
    await preencherERevisar();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar e conceder' }));
    await waitFor(() => {
      expect(confirmarCodigo).toHaveBeenCalledOnce();
    });
    await new Promise((r) => setTimeout(r, 30));
    expect(concederPermissao).not.toHaveBeenCalled();
  });

  test('popup bloqueado: "Tentar de novo" e "Continuar nesta janela" (aviso; o motivo não vai)', async () => {
    const confirmarCodigo = vi
      .fn<SessaoCentral['confirmarCodigo']>()
      .mockResolvedValueOnce('bloqueado')
      .mockResolvedValue('confirmado');
    const confirmarCodigoNestaJanela = vi.fn(() => Promise.resolve());
    const { concederPermissao } = abrir({
      otpRecente: false,
      sessao: { confirmarCodigo, confirmarCodigoNestaJanela },
    });
    await preencherERevisar('aprovar_reajuste_taxa');
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e conceder' }));
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('O navegador bloqueou a janela de confirmação do código.');
    expect(alerta).toHaveTextContent('O motivo digitado será perdido');
    await userEvent.click(screen.getByRole('button', { name: 'Continuar nesta janela' }));
    expect(confirmarCodigoNestaJanela).toHaveBeenCalledWith(
      `/central/operadores/${ID}?pagina=2&retomar=conceder:aprovar_reajuste_taxa`,
    );
    expect(JSON.stringify(confirmarCodigoNestaJanela.mock.calls)).not.toContain('Motivo');
    // "Tentar de novo" abre o popup outra vez e envia.
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(confirmarCodigo).toHaveBeenCalledTimes(2);
    expect(await screen.findByText('Permissão concedida.')).toBeInTheDocument();
    expect(concederPermissao).toHaveBeenCalledOnce();
  });

  test('cancelado: aviso e nada enviado', async () => {
    const confirmarCodigo = vi.fn(() => Promise.resolve<ResultadoConfirmacao>('cancelado'));
    const { concederPermissao } = abrir({ otpRecente: false, sessao: { confirmarCodigo } });
    await preencherERevisar();
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e conceder' }));
    expect(
      await screen.findByText('A confirmação do código foi cancelada. Nada foi enviado.'),
    ).toBeInTheDocument();
    expect(concederPermissao).not.toHaveBeenCalled();
  });

  test('enquanto o popup está aberto: aviso e "Cancelar", que aborta o sinal', async () => {
    let sinalRecebido: AbortSignal | undefined;
    const confirmarCodigo = vi.fn(
      (sinal: AbortSignal) =>
        new Promise<ResultadoConfirmacao>((resolver) => {
          sinalRecebido = sinal;
          sinal.addEventListener('abort', () => {
            resolver('cancelado');
          });
        }),
    );
    abrir({ otpRecente: false, sessao: { confirmarCodigo } });
    await preencherERevisar();
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e conceder' }));
    expect(
      screen.getByText('Confirme o código do autenticador na janela que abriu.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmar e conceder' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(sinalRecebido?.aborted).toBe(true);
    expect(await screen.findByText(/foi cancelada/)).toBeInTheDocument();
  });
});

describe('volta do redirect (?retomar=conceder:<codigo>)', () => {
  test('código oferecido: já escolhido, aviso, e o parâmetro sai da URL (replace)', async () => {
    abrir({ caminho: `/central/operadores/${ID}?pagina=2&retomar=conceder:analisar_cadastros` });
    expect(await screen.findByText('Código confirmado')).toBeInTheDocument();
    expect(screen.getByLabelText('Permissão')).toHaveValue('analisar_cadastros');
    expect(screen.getByLabelText('Motivo')).toHaveValue('');
    expect(local()).toBe(`/central/operadores/${ID}?pagina=2`);
  });

  test.each([
    ['vigente (não oferecida)', 'conceder_permissao'],
    ['inativa', 'permissao_inativa'],
    ['fora do catálogo', 'nao_existe'],
    ['fora do formato', 'Fora Do Formato'],
  ])('código %s: ignorado, mas também sai da URL', async (_nome, codigo) => {
    const detalhe = {
      ...ALVO,
      permissoes: [OPERADOR_COM_HISTORICO_FICTICIO.permissoes[0]].filter((p) => p !== undefined),
    };
    abrir({
      detalhe,
      caminho: `/central/operadores/${ID}?pagina=2&retomar=${encodeURIComponent(`conceder:${codigo}`)}`,
    });
    expect(await screen.findByLabelText('Permissão')).toHaveValue('');
    expect(screen.queryByText('Código confirmado')).not.toBeInTheDocument();
    expect(local()).toBe(`/central/operadores/${ID}?pagina=2`);
  });
});

describe('acessibilidade', () => {
  test('sem falhas no formulário, na revisão e num erro', async () => {
    const { container } = abrir({
      conceder: () => Promise.resolve(falha({ status: 409, codigo: 'permissao_em_conflito' })),
    });
    await screen.findByLabelText('Permissão');
    expect(await axe(container)).toHaveNoViolations();
    await preencherERevisar('conceder_permissao');
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e conceder' }));
    await screen.findByRole('alert');
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('robustez (revisão da etapa 6)', () => {
  test('sair da tela com o popup aberto: aborta o popup e NÃO envia, mesmo se confirmar depois', async () => {
    let confirmar: ((r: ResultadoConfirmacao) => void) | undefined;
    let sinalRecebido: AbortSignal | undefined;
    const confirmarCodigo = vi.fn(
      (sinal: AbortSignal) =>
        new Promise<ResultadoConfirmacao>((resolver) => {
          sinalRecebido = sinal;
          confirmar = resolver;
        }),
    );
    const limpar = vi.spyOn(globalThis, 'clearTimeout');
    const { concederPermissao, unmount } = abrir({
      otpRecente: false,
      sessao: { confirmarCodigo },
    });
    await preencherERevisar();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar e conceder' }));
    expect(confirmarCodigo).toHaveBeenCalledOnce();
    unmount();
    expect(sinalRecebido?.aborted).toBe(true);
    expect(limpar).toHaveBeenCalled();
    // O popup confirma DEPOIS de a tela sair: nada é enviado.
    confirmar?.('confirmado');
    await new Promise((r) => setTimeout(r, 30));
    expect(concederPermissao).not.toHaveBeenCalled();
  });

  test('exceção no envio: erro genérico do catálogo, sem a mensagem da exceção; dá para tentar de novo', async () => {
    const conceder = vi
      .fn<ClienteCentral['concederPermissao']>()
      .mockRejectedValueOnce(new Error('MENSAGEM-INTERNA-DA-EXCECAO'))
      .mockResolvedValue(criada('analisar_cadastros'));
    const { concederPermissao } = abrir({ conceder });
    await preencherERevisar();
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e conceder' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível concluir. Tente de novo.',
    );
    expect(document.body.textContent).not.toContain('MENSAGEM-INTERNA-DA-EXCECAO');
    expect(avisosDinamicos()).not.toContain(MOTIVO);
    const botao = screen.getByRole('button', { name: 'Confirmar e conceder' });
    expect(botao).toBeEnabled();
    // A trava de duplo envio foi liberada: o próximo clique envia.
    await userEvent.click(botao);
    expect(await screen.findByText('Permissão concedida.')).toBeInTheDocument();
    expect(concederPermissao).toHaveBeenCalledTimes(2);
  });

  test('exceção síncrona na ação também vira erro (nunca preso em "Enviando…")', async () => {
    const { concederPermissao } = abrir({
      conceder: () => {
        throw new Error('falha síncrona fictícia');
      },
    });
    await preencherERevisar();
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e conceder' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível concluir. Tente de novo.',
    );
    expect(screen.queryByText('Enviando…')).not.toBeInTheDocument();
    expect(concederPermissao).toHaveBeenCalledOnce();
  });
});
