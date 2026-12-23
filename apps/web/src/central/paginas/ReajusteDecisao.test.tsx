import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, type MockInstance, test, vi } from 'vitest';
import { axe } from 'vitest-axe';
import {
  euCom,
  type PerfilPermissao,
  REAJUSTE_ABERTO_DETALHE_FICTICIO,
  uuidFicticio,
} from '../../testes/central.ts';
import { Local } from '../../testes/RotasDetalhe.tsx';
import { clienteCentralFalso, liberado, sessaoCentralFalsa } from '../../testes/sessaoCentral.tsx';
import type { ClienteCentral, Resultado } from '../api/cliente.ts';
import type { ErroCentral } from '../api/erros.ts';
import type { Eu, ReajusteDetalhe as Lote } from '../api/tipos.ts';
import { ContextoSessaoCentral } from '../autenticacao/contexto.ts';
import type { ResultadoConfirmacao, SessaoCentral } from '../autenticacao/tipos.ts';
import {
  type DecisaoReajuste,
  TEXTO_LOTE_ANTIGO,
  TEXTO_PROPRIO_PEDIDO,
  TEXTOS_DECISAO_REAJUSTE,
} from '../formularios/decisaoReajuste.ts';
import { TEXTO_ERRO_MOTIVO } from '../formularios/motivo.ts';
import { itemMenu } from '../menu.ts';
import { ExigePermissao } from './ExigePermissao.tsx';
import { ReajusteDetalhe } from './ReajusteDetalhe.tsx';

// Decisão do lote de reajuste no detalhe (etapa 9-4b: rejeitar e cancelar). Tudo fictício.
const ok = <T,>(valor: T): Resultado<T> => ({ ok: true, valor });
const falha = (erro: ErroCentral): Resultado<never> => ({ ok: false, erro });
const CAMINHO = '/central/reajustes';
const EU_ID = uuidFicticio(0xe0);
const ABERTO = REAJUSTE_ABERTO_DETALHE_FICTICIO;
const ID = ABERTO.id;
const MEU: Lote = { ...ABERTO, solicitadoPor: EU_ID };
const ANTIGO: Lote = { ...ABERTO, percentualBp: null, limiteBpNaCriacao: null };
const MOTIVO = 'Motivo fictício de teste da decisão do reajuste';
const decidido = (situacao: 'rejeitado' | 'cancelado'): Lote => ({
  ...ABERTO,
  situacao,
  decididoPor: EU_ID,
  decididoEm: '2026-12-02T10:00:00.000Z',
  motivoDecisao: 'Motivo fictício gravado da decisão',
});
const REJEITADO = decidido('rejeitado');
const CANCELADO = decidido('cancelado');

const APROVAR = TEXTOS_DECISAO_REAJUSTE.aprovar_reajuste;
const REJEITAR = TEXTOS_DECISAO_REAJUSTE.rejeitar_reajuste;
const CANCELAR = TEXTOS_DECISAO_REAJUSTE.cancelar_reajuste;
const TITULOS = Object.values(TEXTOS_DECISAO_REAJUSTE).map((t) => t.titulo);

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
  perfil = 'aprovarReajuste',
  lote = ABERTO,
  caminho = `${CAMINHO}/${ID}`,
  otpRecente = true,
  reajuste,
  encerrar,
  sessao: parcial,
}: {
  perfil?: PerfilPermissao;
  lote?: Lote;
  caminho?: string;
  otpRecente?: boolean;
  reajuste?: ClienteCentral['reajuste'];
  encerrar?: ClienteCentral['encerrarReajuste'];
  sessao?: Partial<SessaoCentral>;
} = {}) {
  const fReajuste = vi.fn<ClienteCentral['reajuste']>(
    reajuste ?? (() => Promise.resolve(ok(lote))),
  );
  const encerrarReajuste = vi.fn<ClienteCentral['encerrarReajuste']>(
    encerrar ?? (() => Promise.resolve(ok(undefined))),
  );
  const aprovarReajuste = vi.fn<ClienteCentral['aprovarReajuste']>();
  const cliente = clienteCentralFalso({ reajuste: fReajuste, encerrarReajuste, aprovarReajuste });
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
            path="central/reajustes/:id"
            element={
              <ExigePermissao item={itemMenu('reajustes')}>
                <ReajusteDetalhe />
              </ExigePermissao>
            }
          />
        </Routes>
        <Local />
      </MemoryRouter>
    </ContextoSessaoCentral>,
  );
  return { ...resultado, sessao, reajuste: fReajuste, encerrarReajuste, aprovarReajuste };
}

const carregado = () => screen.findByRole('heading', { level: 2, name: /^Reajuste de / });
/** O texto do <dd> que segue o <dt> com este rótulo, nos dados do lote. */
const termo = (rotulo: string) =>
  within(screen.getByRole('region', { name: /^Reajuste de / })).queryByText(rotulo, {
    selector: 'dt',
  })?.nextElementSibling ?? null;
const botoesDeDecisao = () =>
  screen
    .queryAllByRole('button')
    .map((b) => b.textContent)
    .filter((t) => TITULOS.includes(t));
const semDecisao = () => {
  expect(screen.queryByRole('heading', { name: 'Decisão' })).not.toBeInTheDocument();
  expect(botoesDeDecisao()).toEqual([]);
};

/** Abre o painel da decisão, digita o motivo e vai à revisão. */
async function revisar(decisao: DecisaoReajuste, motivo = MOTIVO) {
  const textos = TEXTOS_DECISAO_REAJUSTE[decisao];
  await userEvent.click(await screen.findByRole('button', { name: textos.titulo }));
  await userEvent.type(screen.getByLabelText('Motivo'), motivo);
  await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
  return screen.findByRole('heading', { name: textos.tituloRevisao });
}
const confirmar = (decisao: DecisaoReajuste) =>
  screen.getByRole('button', { name: TEXTOS_DECISAO_REAJUSTE[decisao].rotuloConfirmar });
/** O aviso de sucesso no topo (role=status). */
const avisoDeSucesso = () =>
  screen.findByText(/^(Reajuste rejeitado|Pedido de reajuste cancelado)\./, {
    selector: '[role="status"]',
  });
const espera = () => new Promise((resolver) => setTimeout(resolver, 30));

let gravacoes: MockInstance<Storage['setItem']>;
let erroNoConsole: MockInstance<typeof console.error>;
const registros: MockInstance[] = [];
beforeEach(() => {
  gravacoes = vi.spyOn(Storage.prototype, 'setItem');
  // Todo aviso do React vai ao console.error: aqui, falha o teste.
  erroNoConsole = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  for (const metodo of ['log', 'info', 'warn', 'debug'] as const) {
    registros.push(vi.spyOn(console, metodo).mockImplementation(() => undefined));
  }
});
afterEach(() => {
  // O motivo digitado nunca vai ao storage, ao título, à URL nem ao console.
  for (const [, valor] of gravacoes.mock.calls) expect(valor).not.toContain(MOTIVO);
  gravacoes.mockRestore();
  expect(document.title).not.toContain(MOTIVO);
  expect(screen.queryByTestId('local')?.textContent ?? '').not.toContain('Motivo');
  for (const registro of registros.splice(0)) {
    for (const chamada of registro.mock.calls) expect(String(chamada)).not.toContain(MOTIVO);
    registro.mockRestore();
  }
  const chamadas = erroNoConsole.mock.calls.map((argumentos) => argumentos.map(String).join(' '));
  erroNoConsole.mockRestore();
  expect(chamadas, 'console.error durante o teste').toEqual([]);
});

describe('quem vê o quê (D12, D17)', () => {
  test.each([
    ['aprovarReajuste', [APROVAR.titulo, REJEITAR.titulo, CANCELAR.titulo]],
    ['todas', [APROVAR.titulo, REJEITAR.titulo, CANCELAR.titulo]],
  ] as [PerfilPermissao, string[]][])(
    '%s, lote de outra pessoa: aprovar (9-4c), rejeitar e cancelar',
    async (perfil, esperado) => {
      abrir({ perfil });
      expect(await screen.findByRole('heading', { level: 2, name: 'Decisão' })).toBeVisible();
      expect(botoesDeDecisao()).toEqual(esperado);
      expect(screen.queryByText(TEXTO_PROPRIO_PEDIDO)).not.toBeInTheDocument();
      expect(screen.queryByText(TEXTO_LOTE_ANTIGO)).not.toBeInTheDocument();
    },
  );

  test('só solicitar, lote de outra pessoa: sem a seção', async () => {
    abrir({ perfil: 'solicitarReajuste' });
    await carregado();
    semDecisao();
  });

  test.each(['solicitarReajuste', 'aprovarReajuste', 'todas'] as PerfilPermissao[])(
    'próprio pedido (%s): o aviso de que outra pessoa decide e só "Cancelar"',
    async (perfil) => {
      abrir({ perfil, lote: MEU });
      expect(await screen.findByText(TEXTO_PROPRIO_PEDIDO)).toBeVisible();
      expect(botoesDeDecisao()).toEqual([CANCELAR.titulo]);
    },
  );

  test('lote antigo: o aviso no lugar do "Aprovar"; rejeitar e cancelar seguem', async () => {
    abrir({ lote: ANTIGO });
    expect(await screen.findByText(TEXTO_LOTE_ANTIGO)).toBeVisible();
    expect(botoesDeDecisao()).toEqual([REJEITAR.titulo, CANCELAR.titulo]);
  });

  test.each([REJEITADO, CANCELADO])(
    'lote $situacao: sem a seção, nem para quem tem tudo',
    async (lote) => {
      abrir({ perfil: 'todas', lote });
      await carregado();
      semDecisao();
    },
  );
});

describe('rejeitar', () => {
  test('painel: foco no título; motivo inválido não vai à revisão nem à rede; "Fechar"', async () => {
    const { encerrarReajuste } = abrir();
    await userEvent.click(await screen.findByRole('button', { name: REJEITAR.titulo }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 3, name: REJEITAR.titulo })).toHaveFocus();
    });
    await userEvent.type(screen.getByLabelText('Motivo'), 'curto');
    await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(screen.getByText(TEXTO_ERRO_MOTIVO.motivo_curto)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: REJEITAR.tituloRevisao })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(screen.queryByRole('heading', { level: 3 })).not.toBeInTheDocument();
    expect(encerrarReajuste).not.toHaveBeenCalled();
  });

  test('revisão: percentual, escopo e "Outra pessoa"; "As tarifas não mudam"; sem "Entendo"', async () => {
    abrir();
    const titulo = await revisar('rejeitar_reajuste');
    const revisao = titulo.parentElement;
    if (revisao === null) throw new Error('revisão sem contêiner');
    const item = (t: string) => within(revisao).getByText(t, { selector: 'dt' }).nextSibling;
    expect(item('Reajuste')).toHaveTextContent('+30%');
    expect(item('Tipos de parceiro')).toHaveTextContent('Mecânica');
    expect(item('Pedido por')).toHaveTextContent('Outra pessoa');
    expect(screen.getByText('As tarifas não mudam')).toBeInTheDocument();
    expect(screen.queryByText('Atenção: o pedido é de outra pessoa')).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  test('lote antigo: o item "Reajuste" da revisão com o texto do detalhe (nunca null, NaN nem vazio)', async () => {
    abrir({ lote: ANTIGO });
    const titulo = await revisar('rejeitar_reajuste');
    const revisao = titulo.parentElement;
    if (revisao === null) throw new Error('revisão sem contêiner');
    const valor = within(revisao).getByText('Reajuste', { selector: 'dt' }).nextSibling;
    expect(valor).toHaveTextContent('Lote antigo, sem percentual');
    expect(valor?.textContent).not.toMatch(/null|NaN|undefined/);
    expect(valor?.textContent?.trim()).not.toBe('');
  });

  test('sucesso: um envio, aviso no topo, lote e /eu recarregados; a decisão no detalhe e sem simulação', async () => {
    const reajuste = vi
      .fn<ClienteCentral['reajuste']>()
      .mockResolvedValueOnce(ok(ABERTO))
      .mockResolvedValue(ok(REJEITADO));
    const { encerrarReajuste, sessao } = abrir({ reajuste });
    expect(
      await screen.findByRole('heading', { name: 'Simulação com as regras de agora' }),
    ).toBeInTheDocument();
    await revisar('rejeitar_reajuste');
    await userEvent.click(confirmar('rejeitar_reajuste'));
    expect(await avisoDeSucesso()).toHaveTextContent(REJEITAR.sucesso);
    expect(encerrarReajuste).toHaveBeenCalledOnce();
    expect(encerrarReajuste).toHaveBeenCalledWith(ID, 'rejeicao', { motivo: MOTIVO });
    await waitFor(() => {
      expect(termo('Situação')).toHaveTextContent('Rejeitado');
    });
    expect(reajuste).toHaveBeenCalledTimes(2);
    expect(sessao.recarregar).toHaveBeenCalledOnce();
    expect(termo('Motivo da decisão')).toHaveTextContent('Motivo fictício gravado da decisão');
    expect(termo('Decidido por')).toHaveTextContent('Você');
    expect(
      screen.queryByRole('heading', { name: 'Simulação com as regras de agora' }),
    ).not.toBeInTheDocument();
    semDecisao();
  });

  test.each([
    [
      { status: 403, codigo: 'acao_sobre_si_mesmo' },
      'Você não pode rejeitar o próprio pedido de reajuste',
    ],
    [{ status: 403, codigo: 'acesso_negado' }, 'Você não tem acesso a isto.'],
    [
      { status: 429, codigo: 'muitas_requisicoes', esperaSegundos: 7 },
      'Muitas tentativas. Tente de novo em 7 s.',
    ],
    [
      { status: 503, codigo: 'servico_indisponivel' },
      'A Central está indisponível no momento. Tente de novo.',
    ],
  ] as [ErroCentral, string][])(
    'erro %j: fica no painel, sem recarga nem reenvio',
    async (erro, texto) => {
      const { encerrarReajuste, reajuste, sessao } = abrir({
        encerrar: () => Promise.resolve(falha(erro)),
      });
      await revisar('rejeitar_reajuste');
      await userEvent.click(confirmar('rejeitar_reajuste'));
      expect(await screen.findByRole('alert')).toHaveTextContent(texto);
      await espera();
      expect(encerrarReajuste).toHaveBeenCalledOnce();
      expect(reajuste).toHaveBeenCalledOnce();
      expect(sessao.recarregar).not.toHaveBeenCalled();
      expect(screen.getByRole('heading', { name: REJEITAR.tituloRevisao })).toBeInTheDocument();
    },
  );
});

describe('cancelar', () => {
  test('lote de outra pessoa (quem aprova): aviso de atenção na revisão', async () => {
    abrir();
    await revisar('cancelar_reajuste');
    expect(screen.getByText('Atenção: o pedido é de outra pessoa')).toBeInTheDocument();
    expect(screen.getByText(/^Este pedido é de outra pessoa\./)).toBeInTheDocument();
    expect(screen.getByText('As tarifas não mudam')).toBeInTheDocument();
  });

  test('o próprio pedido: sem o aviso de outra pessoa; POST …/cancelamento e sucesso', async () => {
    const reajuste = vi
      .fn<ClienteCentral['reajuste']>()
      .mockResolvedValueOnce(ok(MEU))
      .mockResolvedValue(ok({ ...CANCELADO, solicitadoPor: EU_ID }));
    const { encerrarReajuste } = abrir({ perfil: 'solicitarReajuste', reajuste });
    await revisar('cancelar_reajuste');
    expect(screen.queryByText('Atenção: o pedido é de outra pessoa')).not.toBeInTheDocument();
    expect(screen.getByText('As tarifas não mudam')).toBeInTheDocument();
    await userEvent.click(confirmar('cancelar_reajuste'));
    expect(await avisoDeSucesso()).toHaveTextContent(CANCELAR.sucesso);
    expect(encerrarReajuste).toHaveBeenCalledWith(ID, 'cancelamento', { motivo: MOTIVO });
    await waitFor(() => {
      expect(termo('Situação')).toHaveTextContent('Cancelado');
    });
    semDecisao();
  });
});

describe('tela desatualizada e resultado ambíguo (D15)', () => {
  test('409 ja_decidido: aviso no topo, lote e /eu recarregados, sem reenvio', async () => {
    const reajuste = vi
      .fn<ClienteCentral['reajuste']>()
      .mockResolvedValueOnce(ok(ABERTO))
      .mockResolvedValue(ok(CANCELADO));
    const { encerrarReajuste, sessao } = abrir({
      reajuste,
      encerrar: () => Promise.resolve(falha({ status: 409, codigo: 'ja_decidido' })),
    });
    await revisar('rejeitar_reajuste');
    await userEvent.click(confirmar('rejeitar_reajuste'));
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('Este reajuste já foi decidido ou cancelado.');
    expect(alerta).toHaveTextContent('Os dados foram atualizados.');
    await waitFor(() => {
      expect(termo('Situação')).toHaveTextContent('Cancelado');
    });
    expect(sessao.recarregar).toHaveBeenCalledOnce();
    expect(encerrarReajuste).toHaveBeenCalledOnce();
    semDecisao();
  });

  test.each([
    [{ status: null, codigo: 'rede' }],
    [{ status: null, codigo: 'tempo_esgotado' }],
    [{ status: 204, codigo: 'resposta_invalida' }],
  ] as [ErroCentral][])(
    '%j: avisa que pode ter sido gravado, recarrega e NUNCA reenvia',
    async (erro) => {
      const reajuste = vi
        .fn<ClienteCentral['reajuste']>()
        .mockResolvedValueOnce(ok(ABERTO))
        .mockResolvedValue(ok(CANCELADO));
      const { encerrarReajuste } = abrir({
        reajuste,
        encerrar: () => Promise.resolve(falha(erro)),
      });
      await revisar('cancelar_reajuste');
      await userEvent.click(confirmar('cancelar_reajuste'));
      const alerta = await screen.findByRole('alert');
      expect(alerta).toHaveTextContent(
        'Não foi possível confirmar se o cancelamento foi gravado. A tela foi recarregada',
      );
      expect(alerta).not.toHaveTextContent('Os dados foram atualizados.');
      await waitFor(() => {
        expect(reajuste).toHaveBeenCalledTimes(2);
      });
      await espera();
      expect(encerrarReajuste).toHaveBeenCalledOnce();
    },
  );

  test('a Decisão some enquanto o lote recarrega; na corrida (ainda em aberto) ela volta', async () => {
    let responder: (r: Resultado<Lote>) => void = () => undefined;
    const reajuste = vi
      .fn<ClienteCentral['reajuste']>()
      .mockResolvedValueOnce(ok(ABERTO))
      .mockReturnValueOnce(
        new Promise((r) => {
          responder = r;
        }),
      )
      .mockReturnValue(new Promise(() => undefined));
    abrir({ reajuste });
    await revisar('rejeitar_reajuste');
    await userEvent.click(confirmar('rejeitar_reajuste'));
    await avisoDeSucesso();
    await waitFor(() => {
      expect(reajuste).toHaveBeenCalledTimes(2);
    });
    // A recarga ainda não respondeu: o lote na tela é o "Em aberto", sem a Decisão.
    expect(termo('Situação')).toHaveTextContent('Em aberto');
    semDecisao();
    responder(ok(ABERTO));
    expect(await screen.findByRole('heading', { name: 'Decisão' })).toBeInTheDocument();
    expect(botoesDeDecisao()).toEqual([APROVAR.titulo, REJEITAR.titulo, CANCELAR.titulo]);
    // Sem painel aberto: a seção volta do zero.
    expect(screen.queryByRole('heading', { level: 3 })).not.toBeInTheDocument();
  });
});

describe('um painel por vez', () => {
  test('com motivo digitado, abrir outro pede confirmação; sem motivo, troca direto', async () => {
    abrir();
    await userEvent.click(await screen.findByRole('button', { name: REJEITAR.titulo }));
    await userEvent.click(screen.getByRole('button', { name: CANCELAR.titulo }));
    expect(screen.getByRole('heading', { level: 3, name: CANCELAR.titulo })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Motivo'), MOTIVO);
    await userEvent.click(screen.getByRole('button', { name: REJEITAR.titulo }));
    expect(
      screen.getByText(
        `Abrir "${REJEITAR.titulo}" descarta o motivo digitado em "${CANCELAR.titulo}".`,
      ),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Continuar editando' }));
    expect(screen.getByLabelText('Motivo')).toHaveValue(MOTIVO);
    await userEvent.click(screen.getByRole('button', { name: REJEITAR.titulo }));
    await userEvent.click(screen.getByRole('button', { name: 'Descartar e abrir' }));
    expect(screen.getByRole('heading', { level: 3, name: REJEITAR.titulo })).toBeInTheDocument();
    expect(screen.getByLabelText('Motivo')).toHaveValue('');
  });

  test('motivo digitado e "Fechar": o próximo painel abre direto, sem ConfirmarTroca', async () => {
    abrir();
    await userEvent.click(await screen.findByRole('button', { name: REJEITAR.titulo }));
    await userEvent.type(screen.getByLabelText('Motivo'), MOTIVO);
    await userEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(screen.queryByRole('heading', { level: 3 })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: CANCELAR.titulo }));
    expect(screen.getByRole('heading', { level: 3, name: CANCELAR.titulo })).toBeInTheDocument();
    expect(screen.queryByText('Há um motivo digitado')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Motivo')).toHaveValue('');
  });
});

describe('step-up e volta do redirect', () => {
  test('preventivo: o PRÓPRIO clique abre o código e, confirmado, envia', async () => {
    const { sessao, encerrarReajuste } = abrir({ otpRecente: false });
    await revisar('rejeitar_reajuste');
    fireEvent.click(confirmar('rejeitar_reajuste'));
    expect(sessao.confirmarCodigo).toHaveBeenCalledOnce();
    expect(encerrarReajuste).not.toHaveBeenCalled();
    expect(await avisoDeSucesso()).toHaveTextContent(REJEITAR.sucesso);
    expect(encerrarReajuste).toHaveBeenCalledOnce();
  });

  test('reativo: 401 otp_recente_exigido → "Confirmar código" → repete UMA vez', async () => {
    const { encerrarReajuste } = abrir({
      encerrar: vi
        .fn<ClienteCentral['encerrarReajuste']>()
        .mockResolvedValueOnce(falha({ status: 401, codigo: 'otp_recente_exigido' }))
        .mockResolvedValue(ok(undefined)),
    });
    await revisar('cancelar_reajuste');
    await userEvent.click(confirmar('cancelar_reajuste'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Confirme o código do aplicativo autenticador para continuar.',
    );
    expect(encerrarReajuste).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar código' }));
    expect(await avisoDeSucesso()).toHaveTextContent(CANCELAR.sucesso);
    expect(encerrarReajuste).toHaveBeenCalledTimes(2);
  });

  test.each(['rejeitar_reajuste', 'cancelar_reajuste'] as DecisaoReajuste[])(
    '%s, popup bloqueado → "Continuar nesta janela": ?retomar=<ação>, sem valor nem motivo',
    async (decisao) => {
      const confirmarCodigo = vi.fn(() => Promise.resolve<ResultadoConfirmacao>('bloqueado'));
      const confirmarCodigoNestaJanela = vi.fn<SessaoCentral['confirmarCodigoNestaJanela']>(() =>
        Promise.resolve(),
      );
      const { encerrarReajuste } = abrir({
        otpRecente: false,
        sessao: { confirmarCodigo, confirmarCodigoNestaJanela },
      });
      await revisar(decisao);
      await userEvent.click(confirmar(decisao));
      const alerta = await screen.findByRole('alert');
      expect(alerta).toHaveTextContent('O motivo digitado será perdido');
      expect(alerta).toHaveTextContent('a ação escolhida é mantida');
      await userEvent.click(screen.getByRole('button', { name: 'Continuar nesta janela' }));
      expect(confirmarCodigoNestaJanela).toHaveBeenCalledWith(
        `${CAMINHO}/${ID}?retomar=${decisao}`,
      );
      expect(encerrarReajuste).not.toHaveBeenCalled();
    },
  );

  test.each([
    ['rejeitar_reajuste', 'aprovarReajuste', ABERTO, 'a rejeição'],
    ['cancelar_reajuste', 'solicitarReajuste', MEU, 'o cancelamento'],
  ] as [DecisaoReajuste, PerfilPermissao, Lote, string][])(
    '?retomar=%s: painel aberto com o aviso, foco no título, motivo vazio; sai da URL',
    async (decisao, perfil, lote, substantivo) => {
      abrir({ perfil, lote, caminho: `${CAMINHO}/${ID}?retomar=${decisao}` });
      expect(await screen.findByText('Código confirmado')).toBeInTheDocument();
      expect(
        screen.getByText(`Digite o motivo de novo para concluir ${substantivo}.`),
      ).toBeVisible();
      await waitFor(() => {
        expect(
          screen.getByRole('heading', {
            level: 3,
            name: TEXTOS_DECISAO_REAJUSTE[decisao].titulo,
          }),
        ).toHaveFocus();
      });
      expect(screen.getByLabelText('Motivo')).toHaveValue('');
      expect(screen.getByTestId('local')).toHaveTextContent(`${CAMINHO}/${ID}`);
      expect(screen.getByTestId('local').textContent).not.toContain('retomar');
    },
  );

  test.each([
    // Desde a 9-4c, aprovar vale (ReajusteAprovacao.test.tsx); só não vale onde não é oferecido.
    ['aprovar o próprio pedido', 'aprovar_reajuste', 'todas', MEU],
    ['aprovar o lote antigo', 'aprovar_reajuste', 'todas', ANTIGO],
    ['rejeitar o próprio pedido', 'rejeitar_reajuste', 'aprovarReajuste', MEU],
    [
      'cancelar sem a permissão (lote de outra pessoa)',
      'cancelar_reajuste',
      'solicitarReajuste',
      ABERTO,
    ],
    ['lote já decidido', 'cancelar_reajuste', 'todas', REJEITADO],
    ['com valor', 'rejeitar_reajuste:1', 'aprovarReajuste', ABERTO],
  ] as [string, string, PerfilPermissao, Lote][])(
    '%s: ignorado, mas sai da URL',
    async (_nome, retomar, perfil, lote) => {
      abrir({
        perfil,
        lote,
        caminho: `${CAMINHO}/${ID}?retomar=${encodeURIComponent(retomar)}`,
      });
      await carregado();
      expect(screen.queryByText('Código confirmado')).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { level: 3 })).not.toBeInTheDocument();
      await waitFor(() => {
        expect(screen.getByTestId('local').textContent).not.toContain('retomar');
      });
    },
  );
});

describe('privacidade e acessibilidade', () => {
  test('o motivo nunca vai para um aviso dinâmico (status ou alert)', async () => {
    abrir({ encerrar: () => Promise.resolve(falha({ status: 409, codigo: 'ja_decidido' })) });
    await revisar('rejeitar_reajuste');
    // Na revisão, o motivo aparece só como texto do resumo.
    expect(screen.getByText(MOTIVO)).toBeInTheDocument();
    await userEvent.click(confirmar('rejeitar_reajuste'));
    await screen.findByRole('alert');
    for (const aviso of [...screen.queryAllByRole('alert'), ...screen.queryAllByRole('status')]) {
      expect(aviso.textContent).not.toContain(MOTIVO);
    }
  });

  test('sem falhas: seção, painel, revisão (cancelar de outra pessoa), erro e sucesso', async () => {
    const encerrar = vi
      .fn<ClienteCentral['encerrarReajuste']>()
      .mockResolvedValueOnce(falha({ status: 503, codigo: 'servico_indisponivel' }))
      .mockResolvedValue(ok(undefined));
    const reajuste = vi
      .fn<ClienteCentral['reajuste']>()
      .mockResolvedValueOnce(ok(ABERTO))
      .mockResolvedValue(ok(CANCELADO));
    const { container } = abrir({ perfil: 'todas', encerrar, reajuste });
    await screen.findByRole('heading', { name: 'Decisão' });
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.click(screen.getByRole('button', { name: CANCELAR.titulo }));
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.type(screen.getByLabelText('Motivo'), MOTIVO);
    await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    await screen.findByText('Atenção: o pedido é de outra pessoa');
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.click(confirmar('cancelar_reajuste'));
    await screen.findByRole('alert');
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.click(confirmar('cancelar_reajuste'));
    await avisoDeSucesso();
    await waitFor(() => {
      expect(termo('Situação')).toHaveTextContent('Cancelado');
    });
    expect(await axe(container)).toHaveNoViolations();
  });
});
