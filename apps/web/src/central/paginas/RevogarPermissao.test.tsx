import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { CATALOGO_COMPLETO_FICTICIO, uuidFicticio } from '../../testes/central.ts';
import {
  abrirDetalhe,
  abrirDetalheComSessaoMutavel,
  ALVO,
  avisosDinamicos,
  conferirQueOMotivoNaoVazou,
  euDoTeste,
  falha,
  local,
  ok,
} from '../../testes/detalheOperador.tsx';
import { clienteCentralFalso } from '../../testes/sessaoCentral.tsx';
import type { ClienteCentral, Resultado } from '../api/cliente.ts';
import type { ErroCentral } from '../api/erros.ts';
import type { RevogacaoCriada } from '../api/tipos.ts';
import type { ResultadoConfirmacao, SessaoCentral } from '../autenticacao/tipos.ts';
import { CIENCIA_REVOGAR_PROPRIA } from './RevogarPermissao.tsx';

// Revogar permissão (etapa 7a). Tudo fictício: o motivo é inventado e serve para conferir que
// ele não vaza para URL, storage, título ou avisos.
const MOTIVO = 'Motivo fictício de teste da revogação';
const ID = ALVO.id;
const criada = (codigo: string) => ok<RevogacaoCriada>({ revogacaoId: uuidFicticio(0xd1), codigo });
const revogarOk: ClienteCentral['revogarPermissao'] = (_id, codigo) =>
  Promise.resolve(criada(codigo));

function abrir(
  opcoes: Parameters<typeof abrirDetalhe>[0] & {
    revogar?: ClienteCentral['revogarPermissao'];
  } = {},
) {
  const revogarPermissao = vi.fn(opcoes.revogar ?? revogarOk);
  const aberto = abrirDetalhe({
    ...opcoes,
    cliente: { revogarPermissao, ...opcoes.cliente },
  });
  return { ...aberto, revogarPermissao };
}

/** Abre o painel de revogação de `nome`, digita o motivo e revisa. */
async function revisarRevogacao(nome = 'Analisar cadastros', motivo = MOTIVO) {
  await userEvent.click(await screen.findByRole('button', { name: `Revogar ${nome}` }));
  await userEvent.type(screen.getByLabelText('Motivo'), motivo);
  await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
  await screen.findByRole('heading', { name: 'Revisar a revogação' });
}

let gravacoes: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  gravacoes = vi.spyOn(Storage.prototype, 'setItem');
});
afterEach(() => {
  conferirQueOMotivoNaoVazou(MOTIVO, gravacoes);
});

describe('quem vê', () => {
  test('um "Revogar" por permissão vigente, só com conceder_permissao; nada nas revogadas', async () => {
    abrir({
      detalhe: {
        ...ALVO,
        permissoes: [
          ...ALVO.permissoes,
          {
            codigo: 'solicitar_reajuste_taxa',
            sensivel: false,
            vigente: false,
            efetiva: false,
            concedidaEm: '2026-11-01T10:00:00.000Z',
            concedidaPor: null,
            revogadaEm: '2026-11-02T10:00:00.000Z',
            revogadaPor: null,
          },
        ],
      },
    });
    await screen.findByText('operador-02@exemplo.invalid');
    const botoes = screen.getAllByRole('button', { name: /^Revogar / });
    expect(botoes.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Revogar Analisar cadastros',
      'Revogar Aprovar reajuste de taxas',
      'Revogar Administrar permissões',
    ]);
  });

  test('sem conceder_permissao: nenhum "Revogar" (a guarda já mostraria "Acesso restrito")', async () => {
    abrir({ semPermissao: true });
    expect(await screen.findByText('Acesso restrito')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Revogar/ })).not.toBeInTheDocument();
  });

  test('operador inativo também pode ter a permissão revogada', async () => {
    abrir({ detalhe: { ...ALVO, ativo: false } });
    expect(
      await screen.findByRole('button', { name: 'Revogar Analisar cadastros' }),
    ).toBeInTheDocument();
  });
});

describe('painel e revisão', () => {
  test('abre um painel por vez, com foco no título; "Fechar" volta à concessão', async () => {
    abrir();
    expect(await screen.findByLabelText('Permissão')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Revogar Analisar cadastros' }));
    expect(screen.getByRole('heading', { name: 'Revogar permissão' })).toHaveFocus();
    // A concessão fechou (um painel por vez): só o botão para reabri-la.
    expect(screen.queryByLabelText('Permissão')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Conceder permissão' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(screen.queryByRole('heading', { name: 'Revogar permissão' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Permissão')).toBeInTheDocument();
  });

  test('revisão: resumo, foco, "De: este operador" e sem aviso para permissão comum', async () => {
    abrir();
    await revisarRevogacao();
    expect(screen.getByRole('heading', { name: 'Revisar a revogação' })).toHaveFocus();
    expect(screen.getByText('este operador')).toBeInTheDocument();
    expect(screen.queryByText(/^Atenção:/)).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(screen.getByLabelText('Motivo')).toHaveValue(MOTIVO);
  });

  test.each([
    ['Aprovar reajuste de taxas', 'Atenção: permissão sensível'],
    ['Administrar permissões', 'Atenção: administrar permissões'],
  ])('aviso reforçado ao revogar %s', async (nome, titulo) => {
    abrir();
    await revisarRevogacao(nome);
    expect(screen.getByText(titulo)).toBeInTheDocument();
  });

  test('a PRÓPRIA permissão: selo "Você", aviso forte e "Entendo" obrigatório antes de confirmar', async () => {
    const { revogarPermissao } = abrir({ ehVoce: true });
    expect(await screen.findByText('Você')).toBeInTheDocument();
    await revisarRevogacao('Aprovar reajuste de taxas');
    expect(screen.getByText('você')).toBeInTheDocument();
    expect(screen.getByText('Atenção: a permissão é sua')).toBeInTheDocument();
    const confirmar = screen.getByRole('button', { name: 'Confirmar e revogar' });
    const ciencia = screen.getByRole('checkbox', { name: CIENCIA_REVOGAR_PROPRIA });
    expect(confirmar).toBeDisabled();
    fireEvent.click(confirmar);
    expect(revogarPermissao).not.toHaveBeenCalled();
    await userEvent.click(ciencia);
    expect(confirmar).toBeEnabled();
    await userEvent.click(confirmar);
    expect(await screen.findByText('Permissão revogada.')).toBeInTheDocument();
    expect(revogarPermissao).toHaveBeenCalledOnce();
  });
});

describe('envio', () => {
  test('sucesso: um envio, motivo aparado, aviso, detalhe e /eu recarregados, motivo some', async () => {
    const { revogarPermissao, operador, sessao } = abrir();
    await revisarRevogacao('Analisar cadastros', `  ${MOTIVO}  `);
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e revogar' }));
    expect(await screen.findByText('Permissão revogada.')).toBeInTheDocument();
    expect(revogarPermissao).toHaveBeenCalledWith(ID, 'analisar_cadastros', { motivo: MOTIVO });
    await waitFor(() => {
      expect(operador).toHaveBeenCalledTimes(2);
    });
    expect(sessao.recarregar).toHaveBeenCalledOnce();
    expect(document.body.textContent).not.toContain(MOTIVO);
    expect(avisosDinamicos()).not.toContain(MOTIVO);
  });

  test('revogar a própria "Administrar permissões" (havendo outro titular): o /eu novo tira o acesso e a guarda mostra "Acesso restrito"', async () => {
    const revogarPermissao = vi.fn(revogarOk);
    const cliente = clienteCentralFalso({
      operador: () => Promise.resolve(ok(ALVO)),
      catalogo: () => Promise.resolve(ok(CATALOGO_COMPLETO_FICTICIO)),
      revogarPermissao,
    });
    const inicial = euDoTeste({ ehVoce: true });
    abrirDetalheComSessaoMutavel({
      inicial,
      depoisDeRecarregar: { ...inicial, permissoes: [] },
      cliente,
      caminho: `/central/operadores/${ID}`,
    });
    await revisarRevogacao('Administrar permissões');
    await userEvent.click(screen.getByRole('checkbox', { name: CIENCIA_REVOGAR_PROPRIA }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e revogar' }));
    expect(await screen.findByText('Acesso restrito')).toBeInTheDocument();
    expect(revogarPermissao).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: /^Revogar/ })).not.toBeInTheDocument();
  });

  test('cliques rápidos: um envio só', async () => {
    let resolver: ((r: Resultado<RevogacaoCriada>) => void) | undefined;
    const { revogarPermissao } = abrir({
      revogar: () =>
        new Promise((r) => {
          resolver = r;
        }),
    });
    await revisarRevogacao();
    const botao = screen.getByRole('button', { name: 'Confirmar e revogar' });
    fireEvent.click(botao);
    fireEvent.click(botao);
    expect(revogarPermissao).toHaveBeenCalledOnce();
    expect(botao).toBeDisabled();
    // Durante o envio, nada mais abre.
    expect(
      screen.getByRole('button', { name: 'Revogar Aprovar reajuste de taxas' }),
    ).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Desativar operador' })).toBeDisabled();
    resolver?.(criada('analisar_cadastros'));
    expect(await screen.findByText('Permissão revogada.')).toBeInTheDocument();
  });

  test.each([
    [
      { status: 409, codigo: 'ultimo_titular' },
      'Não é possível revogar: este operador é o único com "Administrar permissões".',
    ],
    [{ status: 404, codigo: 'nao_encontrado' }, 'Operador ou permissão não encontrado.'],
    [{ status: 403, codigo: 'acesso_negado' }, 'Você não tem acesso a isto.'],
    [
      { status: 429, codigo: 'limite_excedido', esperaSegundos: 30 },
      'Muitas tentativas. Tente de novo em 30 s.',
    ],
  ] as [ErroCentral, string][])('erro %j: texto da ação ou do catálogo', async (erro, texto) => {
    const { operador } = abrir({ revogar: () => Promise.resolve(falha(erro)) });
    await revisarRevogacao();
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e revogar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(texto);
    // Não é tela desatualizada: o detalhe não é recarregado e o painel continua.
    expect(operador).toHaveBeenCalledOnce();
    expect(screen.getByRole('heading', { name: 'Revisar a revogação' })).toBeInTheDocument();
    expect(avisosDinamicos()).not.toContain(MOTIVO);
  });

  test('409 permissao_em_conflito: texto da ação no detalhe, que é recarregado', async () => {
    const { operador } = abrir({
      revogar: () => Promise.resolve(falha({ status: 409, codigo: 'permissao_em_conflito' })),
    });
    await revisarRevogacao();
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e revogar' }));
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('Esta permissão já não estava vigente.');
    expect(alerta).toHaveTextContent('Os dados foram atualizados.');
    await waitFor(() => {
      expect(operador).toHaveBeenCalledTimes(2);
    });
    expect(screen.queryByRole('heading', { name: 'Revogar permissão' })).not.toBeInTheDocument();
  });

  test('exceção no envio: erro genérico, sem a mensagem da exceção', async () => {
    abrir({
      revogar: () => {
        throw new Error('MENSAGEM-INTERNA-DA-EXCECAO');
      },
    });
    await revisarRevogacao();
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e revogar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível concluir. Tente de novo.',
    );
    expect(document.body.textContent).not.toContain('MENSAGEM-INTERNA-DA-EXCECAO');
    expect(screen.getByRole('button', { name: 'Confirmar e revogar' })).toBeEnabled();
  });
});

describe('step-up (código do autenticador)', () => {
  test('preventivo: o PRÓPRIO clique abre o popup e, confirmado, envia', async () => {
    const { sessao, revogarPermissao } = abrir({ otpRecente: false });
    await revisarRevogacao();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar e revogar' }));
    expect(sessao.confirmarCodigo).toHaveBeenCalledOnce();
    expect(revogarPermissao).not.toHaveBeenCalled();
    expect(await screen.findByText('Permissão revogada.')).toBeInTheDocument();
    expect(revogarPermissao).toHaveBeenCalledOnce();
  });

  test('reativo: 401 otp_recente_exigido → "Confirmar código" → repete UMA vez', async () => {
    const revogar = vi
      .fn<ClienteCentral['revogarPermissao']>()
      .mockResolvedValueOnce(falha({ status: 401, codigo: 'otp_recente_exigido' }))
      .mockResolvedValue(criada('analisar_cadastros'));
    const { sessao, revogarPermissao } = abrir({ revogar });
    await revisarRevogacao();
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e revogar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar código' }));
    expect(sessao.confirmarCodigo).toHaveBeenCalledOnce();
    expect(await screen.findByText('Permissão revogada.')).toBeInTheDocument();
    expect(revogarPermissao).toHaveBeenCalledTimes(2);
  });

  test('popup bloqueado → "Continuar nesta janela": ?retomar=revogar:<codigo>, sem o motivo', async () => {
    const confirmarCodigo = vi.fn(() => Promise.resolve<ResultadoConfirmacao>('bloqueado'));
    const confirmarCodigoNestaJanela = vi.fn<SessaoCentral['confirmarCodigoNestaJanela']>(() =>
      Promise.resolve(),
    );
    abrir({ otpRecente: false, sessao: { confirmarCodigo, confirmarCodigoNestaJanela } });
    await revisarRevogacao('Aprovar reajuste de taxas');
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e revogar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('O motivo digitado será perdido');
    await userEvent.click(screen.getByRole('button', { name: 'Continuar nesta janela' }));
    expect(confirmarCodigoNestaJanela).toHaveBeenCalledWith(
      `/central/operadores/${ID}?pagina=2&retomar=revogar:aprovar_reajuste_taxa`,
    );
    expect(JSON.stringify(confirmarCodigoNestaJanela.mock.calls)).not.toContain('Motivo');
  });

  test('sair da tela com o popup aberto: aborta e NÃO envia, mesmo se confirmar depois', async () => {
    let confirmar: ((r: ResultadoConfirmacao) => void) | undefined;
    let sinalRecebido: AbortSignal | undefined;
    const confirmarCodigo = vi.fn(
      (sinal: AbortSignal) =>
        new Promise<ResultadoConfirmacao>((resolver) => {
          sinalRecebido = sinal;
          confirmar = resolver;
        }),
    );
    const { revogarPermissao, unmount } = abrir({ otpRecente: false, sessao: { confirmarCodigo } });
    await revisarRevogacao();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar e revogar' }));
    unmount();
    expect(sinalRecebido?.aborted).toBe(true);
    confirmar?.('confirmado');
    await new Promise((r) => setTimeout(r, 30));
    expect(revogarPermissao).not.toHaveBeenCalled();
  });
});

describe('volta do redirect (?retomar=revogar:<codigo>)', () => {
  test('permissão vigente: painel aberto, aviso, e o parâmetro sai da URL', async () => {
    abrir({ caminho: `/central/operadores/${ID}?pagina=2&retomar=revogar:aprovar_reajuste_taxa` });
    expect(await screen.findByText('Código confirmado')).toBeInTheDocument();
    const painel = screen.getByRole('region', { name: 'Revogar permissão' });
    expect(within(painel).getByText('Aprovar reajuste de taxas')).toBeInTheDocument();
    expect(screen.getByLabelText('Motivo')).toHaveValue('');
    expect(local()).toBe(`/central/operadores/${ID}?pagina=2`);
  });

  test.each([
    ['não vigente', 'revogar:solicitar_reajuste_taxa'],
    ['sem valor', 'revogar'],
    ['fora do formato', 'revogar:Fora Do Formato'],
    ['ação desconhecida', 'cadastrar:analisar_cadastros'],
  ])('%s: ignorado (abre a concessão), mas também sai da URL', async (_nome, retomar) => {
    abrir({
      caminho: `/central/operadores/${ID}?pagina=2&retomar=${encodeURIComponent(retomar)}`,
    });
    expect(await screen.findByLabelText('Permissão')).toBeInTheDocument();
    expect(screen.queryByText('Código confirmado')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Revogar permissão' })).not.toBeInTheDocument();
    expect(local()).toBe(`/central/operadores/${ID}?pagina=2`);
  });
});

describe('um painel por vez, com motivo digitado', () => {
  test('abrir outro painel pede confirmação; "Continuar editando" mantém o motivo', async () => {
    abrir();
    await userEvent.type(await screen.findByLabelText('Motivo'), MOTIVO);
    await userEvent.click(screen.getByRole('button', { name: 'Revogar Analisar cadastros' }));
    expect(screen.getByText('Há um motivo digitado')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Abrir "Revogar Analisar cadastros" descarta o motivo digitado em "Conceder permissão".',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Descartar e abrir' })).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Continuar editando' }));
    expect(screen.getByLabelText('Motivo')).toHaveValue(MOTIVO);
    expect(screen.queryByRole('heading', { name: 'Revogar permissão' })).not.toBeInTheDocument();
  });

  test('"Descartar e abrir": o outro painel abre e o motivo anterior some', async () => {
    abrir();
    await userEvent.type(await screen.findByLabelText('Motivo'), MOTIVO);
    await userEvent.click(screen.getByRole('button', { name: 'Desativar operador' }));
    await userEvent.click(screen.getByRole('button', { name: 'Descartar e abrir' }));
    expect(screen.getByRole('heading', { name: 'Desativar operador' })).toHaveFocus();
    expect(screen.getByLabelText('Motivo')).toHaveValue('');
    expect(document.body.textContent).not.toContain(MOTIVO);
  });

  test('sem motivo digitado: abre direto', async () => {
    abrir();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Revogar Analisar cadastros' }),
    );
    expect(screen.queryByText('Há um motivo digitado')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Revogar permissão' })).toBeInTheDocument();
  });
});

describe('acessibilidade', () => {
  test('sem falhas: lista com botões, painel, revisão da própria (com "Entendo") e erro', async () => {
    const { container } = abrir({
      ehVoce: true,
      revogar: () => Promise.resolve(falha({ status: 409, codigo: 'ultimo_titular' })),
    });
    await screen.findByRole('button', { name: 'Revogar Analisar cadastros' });
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.click(screen.getByRole('button', { name: 'Revogar Administrar permissões' }));
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.type(screen.getByLabelText('Motivo'), MOTIVO);
    await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.click(screen.getByRole('checkbox', { name: CIENCIA_REVOGAR_PROPRIA }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e revogar' }));
    await screen.findByRole('alert');
    expect(await axe(container)).toHaveNoViolations();
  });
});
