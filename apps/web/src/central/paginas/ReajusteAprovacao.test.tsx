import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, type MockInstance, test, vi } from 'vitest';
import { axe } from 'vitest-axe';
import {
  euCom,
  itemSimulacaoFicticio,
  type PerfilPermissao,
  REAJUSTE_ABERTO_DETALHE_FICTICIO,
  regrasReajustadasFicticias,
  SIMULACAO_FICTICIA,
  uuidFicticio,
} from '../../testes/central.ts';
import { Local } from '../../testes/RotasDetalhe.tsx';
import { clienteCentralFalso, liberado, sessaoCentralFalsa } from '../../testes/sessaoCentral.tsx';
import type { ClienteCentral, Resultado } from '../api/cliente.ts';
import type { ErroCentral } from '../api/erros.ts';
import type {
  AprovacaoReajuste,
  Eu,
  ReajusteDetalhe as Lote,
  SimulacaoReajuste,
} from '../api/tipos.ts';
import { ContextoSessaoCentral } from '../autenticacao/contexto.ts';
import type { ResultadoConfirmacao, SessaoCentral } from '../autenticacao/tipos.ts';
import {
  CIENCIA_APROVACAO,
  sucessoDaAprovacao,
  TEXTO_LOTE_ANTIGO,
  TEXTO_PROPRIO_PEDIDO,
  TEXTOS_DECISAO_REAJUSTE,
} from '../formularios/decisaoReajuste.ts';
import { itemMenu } from '../menu.ts';
import { ExigePermissao } from './ExigePermissao.tsx';
import { ReajusteDetalhe } from './ReajusteDetalhe.tsx';

// Aprovação do lote de reajuste no detalhe (etapa 9-4c). Tudo fictício.
const ok = <T,>(valor: T): Resultado<T> => ({ ok: true, valor });
const falha = (erro: ErroCentral): Resultado<never> => ({ ok: false, erro });
const CAMINHO = '/central/reajustes';
const EU_ID = uuidFicticio(0xe0);
const ABERTO = REAJUSTE_ABERTO_DETALHE_FICTICIO;
const ID = ABERTO.id;
const MEU: Lote = { ...ABERTO, solicitadoPor: EU_ID };
const ANTIGO: Lote = { ...ABERTO, percentualBp: null, limiteBpNaCriacao: null };
const MOTIVO = 'Motivo fictício de teste da aprovação do reajuste';
const APROVADO: Lote = {
  ...ABERTO,
  situacao: 'aprovado',
  decididoPor: EU_ID,
  decididoEm: '2026-12-02T10:00:00.000Z',
  motivoDecisao: 'Motivo fictício gravado da aprovação',
  regras: regrasReajustadasFicticias(4),
};
const APROVACAO: AprovacaoReajuste = {
  id: ID,
  regrasAfetadas: 4,
  inicioEfetivo: '2026-12-02T10:00:00.000Z',
  regras: regrasReajustadasFicticias(4),
};
/** 3 regras no escopo, 2 mudam (a terceira fica igual): N ≠ M no aviso forte. */
const SIM_PARCIAL: SimulacaoReajuste = {
  limiteVariacaoBp: 2000,
  itens: [
    itemSimulacaoFicticio(1),
    itemSimulacaoFicticio(2, { componente: 'minimo' }),
    itemSimulacaoFicticio(3, {
      componente: 'cancelamento',
      valorNovo: 8000,
      problema: 'sem_alteracao',
    }),
  ],
};
const SIM_VAZIA: SimulacaoReajuste = { limiteVariacaoBp: 2000, itens: [] };

const APROVAR = TEXTOS_DECISAO_REAJUSTE.aprovar_reajuste;
const REJEITAR = TEXTOS_DECISAO_REAJUSTE.rejeitar_reajuste;
const CANCELAR = TEXTOS_DECISAO_REAJUSTE.cancelar_reajuste;

function eu(perfil: PerfilPermissao, otpRecente: boolean): Eu {
  return {
    ...euCom(perfil),
    operadorId: EU_ID,
    otp: otpRecente
      ? { recente: true, validoAte: new Date(Date.now() + 5 * 60_000).toISOString() }
      : { recente: false, validoAte: null },
  };
}

/**
 * `simularLote` só é chamado pelo painel (a seção da página só simula com um clique). `simular`
 * sem nada: toda simulação devolve SIMULACAO_FICTICIA.
 */
function abrir({
  perfil = 'aprovarReajuste',
  lote = ABERTO,
  caminho = `${CAMINHO}/${ID}`,
  otpRecente = true,
  reajuste,
  simular,
  aprovar,
  sessao: parcial,
}: {
  perfil?: PerfilPermissao;
  lote?: Lote;
  caminho?: string;
  otpRecente?: boolean;
  reajuste?: ClienteCentral['reajuste'];
  simular?: ClienteCentral['simularLote'];
  aprovar?: ClienteCentral['aprovarReajuste'];
  sessao?: Partial<SessaoCentral>;
} = {}) {
  const fReajuste = vi.fn<ClienteCentral['reajuste']>(
    reajuste ?? (() => Promise.resolve(ok(lote))),
  );
  const simularLote = vi.fn<ClienteCentral['simularLote']>(
    simular ?? (() => Promise.resolve(ok(SIMULACAO_FICTICIA))),
  );
  const aprovarReajuste = vi.fn<ClienteCentral['aprovarReajuste']>(
    aprovar ?? (() => Promise.resolve(ok(APROVACAO))),
  );
  const encerrarReajuste = vi.fn<ClienteCentral['encerrarReajuste']>();
  const cliente = clienteCentralFalso({
    reajuste: fReajuste,
    simularLote,
    aprovarReajuste,
    encerrarReajuste,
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
  return {
    ...resultado,
    sessao,
    reajuste: fReajuste,
    simularLote,
    aprovarReajuste,
    encerrarReajuste,
  };
}

/** Simulações do painel, em sequência; depois, SIMULACAO_FICTICIA. */
function simulacoes(...respostas: (Resultado<SimulacaoReajuste> | 'pendente')[]) {
  const f = vi.fn<ClienteCentral['simularLote']>();
  for (const r of respostas) {
    if (r === 'pendente') f.mockReturnValueOnce(new Promise(() => undefined));
    else f.mockResolvedValueOnce(r);
  }
  return f.mockResolvedValue(ok(SIMULACAO_FICTICIA));
}

const carregado = () => screen.findByRole('heading', { level: 2, name: /^Reajuste de / });
const painel = () => screen.getByRole('group', { name: APROVAR.titulo });
const termo = (rotulo: string) =>
  within(screen.getByRole('region', { name: /^Reajuste de / })).queryByText(rotulo, {
    selector: 'dt',
  })?.nextElementSibling ?? null;

/** Abre o painel e espera a simulação dele. */
async function abrirPainel() {
  await userEvent.click(await screen.findByRole('button', { name: APROVAR.titulo }));
  await within(painel()).findByText(/mudaria(m)? de valor\.$/);
}
/** Abre o painel, espera a simulação, digita o motivo e vai à revisão. */
async function revisar(motivo = MOTIVO) {
  await abrirPainel();
  await userEvent.type(screen.getByLabelText('Motivo'), motivo);
  await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
  return screen.findByRole('heading', { name: APROVAR.tituloRevisao });
}
const botaoConfirmar = () => screen.getByRole('button', { name: APROVAR.rotuloConfirmar });
/** Marca o "Entendo" e confirma. */
async function confirmar() {
  await userEvent.click(screen.getByRole('checkbox', { name: CIENCIA_APROVACAO }));
  await userEvent.click(botaoConfirmar());
}
const avisoDeSucesso = () =>
  screen.findByText(/^Reajuste aprovado:/, { selector: '[role="status"]' });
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
  for (const aviso of [...screen.queryAllByRole('alert'), ...screen.queryAllByRole('status')]) {
    expect(aviso.textContent).not.toContain(MOTIVO);
  }
  for (const registro of registros.splice(0)) {
    for (const chamada of registro.mock.calls) expect(String(chamada)).not.toContain(MOTIVO);
    registro.mockRestore();
  }
  const chamadas = erroNoConsole.mock.calls.map((argumentos) => argumentos.map(String).join(' '));
  erroNoConsole.mockRestore();
  expect(chamadas, 'console.error durante o teste').toEqual([]);
});

describe('quem vê "Aprovar" (D12, D17)', () => {
  test.each(['aprovarReajuste', 'todas'] as PerfilPermissao[])(
    '%s, lote de outra pessoa em aberto: "Aprovar" primeiro, depois rejeitar e cancelar',
    async (perfil) => {
      abrir({ perfil });
      await screen.findByRole('heading', { name: 'Decisão' });
      const decisao = screen.getByRole('region', { name: 'Decisão' });
      expect(
        within(decisao)
          .getAllByRole('button')
          .map((b) => b.textContent),
      ).toEqual([APROVAR.titulo, REJEITAR.titulo, CANCELAR.titulo]);
    },
  );

  test.each([
    ['só solicitar', 'solicitarReajuste', ABERTO, null],
    ['o próprio pedido', 'todas', MEU, TEXTO_PROPRIO_PEDIDO],
    ['o lote antigo', 'todas', ANTIGO, TEXTO_LOTE_ANTIGO],
    ['o lote aprovado', 'todas', APROVADO, null],
  ] as [string, PerfilPermissao, Lote, string | null][])(
    '%s: sem "Aprovar"',
    async (_nome, perfil, lote, aviso) => {
      const { simularLote } = abrir({ perfil, lote });
      await carregado();
      if (aviso !== null) expect(await screen.findByText(aviso)).toBeVisible();
      expect(screen.queryByRole('button', { name: APROVAR.titulo })).not.toBeInTheDocument();
      await espera();
      expect(simularLote).not.toHaveBeenCalled();
    },
  );
});

describe('simulação do painel (D13)', () => {
  test('roda ao abrir, com o mesmo resumo da seção; é cancelada ao fechar o painel', async () => {
    const { simularLote } = abrir({ simular: simulacoes('pendente') });
    await userEvent.click(await screen.findByRole('button', { name: APROVAR.titulo }));
    expect(within(painel()).getByText('Simulando…')).toBeInTheDocument();
    expect(simularLote).toHaveBeenCalledOnce();
    expect(simularLote).toHaveBeenLastCalledWith(ID, expect.any(AbortSignal));
    const sinal = simularLote.mock.calls[0]?.[1];
    expect(sinal?.aborted).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(sinal?.aborted).toBe(true);
  });

  test('é cancelada ao sair da tela', async () => {
    const { simularLote, unmount } = abrir({
      simular: simulacoes('pendente'),
    });
    await userEvent.click(await screen.findByRole('button', { name: APROVAR.titulo }));
    const sinal = simularLote.mock.calls[0]?.[1];
    unmount();
    expect(sinal?.aborted).toBe(true);
  });

  test('resumo pronto: contagens e o limite registrado no pedido, como na seção', async () => {
    abrir();
    await abrirPainel();
    const p = painel();
    expect(within(p).getByText('4 regras no escopo; 4 mudariam de valor.')).toBeInTheDocument();
    expect(
      within(p).getByText(/a aprovação usa o limite registrado no pedido \(20%\)/),
    ).toBeInTheDocument();
    expect(within(p).queryByText('Simulando…')).not.toBeInTheDocument();
  });

  test('enquanto simula, "Revisar" não passa e avisa', async () => {
    abrir({ simular: simulacoes('pendente') });
    await userEvent.click(await screen.findByRole('button', { name: APROVAR.titulo }));
    await userEvent.type(screen.getByLabelText('Motivo'), MOTIVO);
    await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Aguarde o fim da simulação para revisar.');
    expect(screen.queryByRole('heading', { name: APROVAR.tituloRevisao })).not.toBeInTheDocument();
  });

  test('falha: texto do catálogo, "Tentar de novo"; "Revisar" bloqueado até simular', async () => {
    const { simularLote } = abrir({
      simular: simulacoes(falha({ status: 503, codigo: 'servico_indisponivel' })),
    });
    await userEvent.click(await screen.findByRole('button', { name: APROVAR.titulo }));
    const p = painel();
    expect(
      await within(p).findByText('A Central está indisponível no momento. Tente de novo.'),
    ).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Motivo'), MOTIVO);
    await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(
      within(p).getByText('Sem a simulação não é possível revisar: tente de novo.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: APROVAR.tituloRevisao })).not.toBeInTheDocument();
    await userEvent.click(within(p).getByRole('button', { name: 'Tentar de novo' }));
    await within(p).findByText('4 regras no escopo; 4 mudariam de valor.');
    expect(simularLote).toHaveBeenCalledTimes(2);
    await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(await screen.findByRole('heading', { name: APROVAR.tituloRevisao })).toBeInTheDocument();
  });

  test('recusa prevista: o motivo do SimulacaoLote e nada de revisão', async () => {
    const { aprovarReajuste } = abrir({ simular: simulacoes(ok(SIM_VAZIA)) });
    await userEvent.click(await screen.findByRole('button', { name: APROVAR.titulo }));
    const p = painel();
    expect(await within(p).findByText('A aprovação seria recusada agora')).toBeInTheDocument();
    expect(
      within(p).getByText(
        'Se fosse aprovado agora, o pedido seria recusado: nenhuma regra vigente está no escopo.',
      ),
    ).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Motivo'), MOTIVO);
    await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Com as regras de agora, a aprovação seria recusada: não é possível revisar.',
    );
    expect(screen.queryByRole('heading', { name: APROVAR.tituloRevisao })).not.toBeInTheDocument();
    expect(aprovarReajuste).not.toHaveBeenCalled();
  });
});

describe('revisão (D14)', () => {
  test('percentual, escopo, limite do pedido, aviso forte com N e M; sem "tarifas mudam para todas"', async () => {
    abrir({ simular: simulacoes(ok(SIM_PARCIAL)) });
    const titulo = await revisar();
    const revisao = titulo.parentElement;
    if (revisao === null) throw new Error('revisão sem contêiner');
    const item = (t: string) => within(revisao).getByText(t, { selector: 'dt' }).nextSibling;
    expect(item('Reajuste')).toHaveTextContent('+30%');
    expect(item('Tipos de parceiro')).toHaveTextContent('Mecânica');
    expect(item('Pedido por')).toHaveTextContent('Outra pessoa');
    expect(item('Limite registrado no pedido')).toHaveTextContent(
      '20% (é este que vale, não o vigente)',
    );
    expect(
      screen.getByText('3 regras do escopo recebem nova versão agora; 2 mudam de valor.'),
    ).toBeInTheDocument();
    // No aviso forte e na caixa "Entendo".
    expect(
      screen.getAllByText(/Esta tela não desfaz a aprovação; a correção é um novo reajuste\.$/),
    ).toHaveLength(2);
    expect(revisao.textContent).not.toMatch(/tarifas mudam para todas/);
  });

  test('"Entendo" obrigatório: sem marcar, confirmar fica bloqueado', async () => {
    const { aprovarReajuste } = abrir();
    await revisar();
    expect(botaoConfirmar()).toBeDisabled();
    await userEvent.click(botaoConfirmar());
    expect(aprovarReajuste).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('checkbox', { name: CIENCIA_APROVACAO }));
    expect(botaoConfirmar()).toBeEnabled();
  });
});

describe('envio', () => {
  test('sucesso: aviso com regras e início, lote e /eu recarregados, tabela uma só vez', async () => {
    const reajuste = vi
      .fn<ClienteCentral['reajuste']>()
      .mockResolvedValueOnce(ok(ABERTO))
      .mockResolvedValue(ok(APROVADO));
    const { aprovarReajuste, sessao } = abrir({ reajuste });
    await revisar();
    await confirmar();
    const aviso = await avisoDeSucesso();
    expect(aviso).toHaveTextContent(sucessoDaAprovacao(APROVACAO));
    expect(aviso.textContent).toMatch(/^Reajuste aprovado: 4 regras receberam nova versão/);
    expect(aprovarReajuste).toHaveBeenCalledOnce();
    expect(aprovarReajuste).toHaveBeenCalledWith(ID, { motivo: MOTIVO });
    await waitFor(() => {
      expect(termo('Situação')).toHaveTextContent('Aprovado');
    });
    expect(reajuste).toHaveBeenCalledTimes(2);
    expect(sessao.recarregar).toHaveBeenCalledOnce();
    expect(screen.getAllByRole('heading', { name: 'Regras reajustadas' })).toHaveLength(1);
    expect(screen.getAllByRole('table')).toHaveLength(1);
    expect(screen.queryByRole('heading', { name: 'Decisão' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Simulação com as regras de agora' }),
    ).not.toBeInTheDocument();
  });

  test.each([
    [{ status: 422, codigo: 'escopo_vazio' }, 'Nenhuma regra vigente está mais no escopo'],
    [{ status: 422, codigo: 'nada_a_alterar' }, 'nenhuma mudaria de valor'],
    [{ status: 409, codigo: 'valor_a_definir' }, 'Há regra ainda a definir no escopo agora'],
    [{ status: 409, codigo: 'regra_futura' }, 'Há regra com vigência futura no escopo'],
    [{ status: 422, codigo: 'dados_invalidos' }, 'Um lote pedido antes das regras atuais'],
  ] as [ErroCentral, string][])(
    'recusa %j: fica no painel, simula de novo UMA vez e mantém o motivo',
    async (erro, texto) => {
      const { aprovarReajuste, simularLote, reajuste, sessao } = abrir({
        aprovar: () => Promise.resolve(falha(erro)),
      });
      await revisar();
      expect(simularLote).toHaveBeenCalledOnce();
      await confirmar();
      expect(await screen.findByRole('alert')).toHaveTextContent(texto);
      expect(await screen.findByText('Simulação refeita depois da recusa')).toBeInTheDocument();
      await waitFor(() => {
        expect(simularLote).toHaveBeenCalledTimes(2);
      });
      await espera();
      expect(simularLote).toHaveBeenCalledTimes(2);
      expect(aprovarReajuste).toHaveBeenCalledOnce();
      expect(reajuste).toHaveBeenCalledOnce();
      expect(sessao.recarregar).not.toHaveBeenCalled();
      await userEvent.click(screen.getByRole('button', { name: 'Voltar' }));
      expect(screen.getByLabelText('Motivo')).toHaveValue(MOTIVO);
    },
  );

  test.each([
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
    'erro %j: fica no painel, sem simular de novo',
    async (erro, texto) => {
      const { simularLote, reajuste } = abrir({ aprovar: () => Promise.resolve(falha(erro)) });
      await revisar();
      await confirmar();
      expect(await screen.findByRole('alert')).toHaveTextContent(texto);
      await espera();
      expect(simularLote).toHaveBeenCalledOnce();
      expect(reajuste).toHaveBeenCalledOnce();
      expect(screen.queryByText('Simulação refeita depois da recusa')).not.toBeInTheDocument();
    },
  );

  test('409 ja_decidido: aviso no topo, lote e /eu recarregados, sem reenvio', async () => {
    const reajuste = vi
      .fn<ClienteCentral['reajuste']>()
      .mockResolvedValueOnce(ok(ABERTO))
      .mockResolvedValue(ok(APROVADO));
    const { aprovarReajuste, sessao } = abrir({
      reajuste,
      aprovar: () => Promise.resolve(falha({ status: 409, codigo: 'ja_decidido' })),
    });
    await revisar();
    await confirmar();
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('Este reajuste já foi decidido ou cancelado.');
    expect(alerta).toHaveTextContent('Os dados foram atualizados.');
    await waitFor(() => {
      expect(termo('Situação')).toHaveTextContent('Aprovado');
    });
    expect(sessao.recarregar).toHaveBeenCalledOnce();
    expect(aprovarReajuste).toHaveBeenCalledOnce();
  });

  test.each([
    [{ status: null, codigo: 'rede' }],
    [{ status: 200, codigo: 'resposta_invalida' }],
  ] as [ErroCentral][])('%j: pode ter sido gravada; recarrega e NUNCA reenvia', async (erro) => {
    const reajuste = vi
      .fn<ClienteCentral['reajuste']>()
      .mockResolvedValueOnce(ok(ABERTO))
      .mockResolvedValue(ok(APROVADO));
    const { aprovarReajuste } = abrir({ reajuste, aprovar: () => Promise.resolve(falha(erro)) });
    await revisar();
    await confirmar();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível confirmar se a aprovação foi gravada. A tela foi recarregada',
    );
    await waitFor(() => {
      expect(reajuste).toHaveBeenCalledTimes(2);
    });
    await espera();
    expect(aprovarReajuste).toHaveBeenCalledOnce();
  });
});

describe('step-up e volta do redirect', () => {
  test('preventivo: o PRÓPRIO clique abre o código e, confirmado, envia', async () => {
    const { sessao, aprovarReajuste } = abrir({ otpRecente: false });
    await revisar();
    await userEvent.click(screen.getByRole('checkbox', { name: CIENCIA_APROVACAO }));
    fireEvent.click(botaoConfirmar());
    expect(sessao.confirmarCodigo).toHaveBeenCalledOnce();
    expect(aprovarReajuste).not.toHaveBeenCalled();
    await avisoDeSucesso();
    expect(aprovarReajuste).toHaveBeenCalledOnce();
  });

  test('reativo: 401 otp_recente_exigido → "Confirmar código" → repete UMA vez', async () => {
    const { aprovarReajuste } = abrir({
      aprovar: vi
        .fn<ClienteCentral['aprovarReajuste']>()
        .mockResolvedValueOnce(falha({ status: 401, codigo: 'otp_recente_exigido' }))
        .mockResolvedValue(ok(APROVACAO)),
    });
    await revisar();
    await confirmar();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Confirme o código do aplicativo autenticador para continuar.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar código' }));
    await avisoDeSucesso();
    expect(aprovarReajuste).toHaveBeenCalledTimes(2);
  });

  test('popup bloqueado → "Continuar nesta janela": ?retomar=aprovar_reajuste, sem motivo', async () => {
    const confirmarCodigo = vi.fn(() => Promise.resolve<ResultadoConfirmacao>('bloqueado'));
    const confirmarCodigoNestaJanela = vi.fn<SessaoCentral['confirmarCodigoNestaJanela']>(() =>
      Promise.resolve(),
    );
    const { aprovarReajuste } = abrir({
      otpRecente: false,
      sessao: { confirmarCodigo, confirmarCodigoNestaJanela },
    });
    await revisar();
    await confirmar();
    expect(await screen.findByRole('alert')).toHaveTextContent('O motivo digitado será perdido');
    await userEvent.click(screen.getByRole('button', { name: 'Continuar nesta janela' }));
    expect(confirmarCodigoNestaJanela).toHaveBeenCalledWith(
      `${CAMINHO}/${ID}?retomar=aprovar_reajuste`,
    );
    expect(aprovarReajuste).not.toHaveBeenCalled();
  });

  test('?retomar=aprovar_reajuste: painel aberto e simulando, foco, motivo vazio; sai da URL', async () => {
    const { simularLote } = abrir({ caminho: `${CAMINHO}/${ID}?retomar=aprovar_reajuste` });
    expect(await screen.findByText('Código confirmado')).toBeInTheDocument();
    expect(screen.getByText('Digite o motivo de novo para concluir a aprovação.')).toBeVisible();
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 3, name: APROVAR.titulo })).toHaveFocus();
    });
    expect(screen.getByLabelText('Motivo')).toHaveValue('');
    await within(painel()).findByText('4 regras no escopo; 4 mudariam de valor.');
    expect(simularLote).toHaveBeenCalledOnce();
    expect(screen.getByTestId('local').textContent).toBe(`${CAMINHO}/${ID}`);
  });

  test('?retomar=aprovar_reajuste sem a permissão de aprovar: ignorado, mas sai da URL', async () => {
    abrir({
      perfil: 'solicitarReajuste',
      caminho: `${CAMINHO}/${ID}?retomar=aprovar_reajuste`,
    });
    await carregado();
    expect(screen.queryByText('Código confirmado')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 3 })).not.toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId('local').textContent).not.toContain('retomar');
    });
  });
});

describe('acessibilidade', () => {
  test('sem falhas: painel com a simulação, revisão, recusa e sucesso', async () => {
    const aprovar = vi
      .fn<ClienteCentral['aprovarReajuste']>()
      .mockResolvedValueOnce(falha({ status: 409, codigo: 'regra_futura' }))
      .mockResolvedValue(ok(APROVACAO));
    const reajuste = vi
      .fn<ClienteCentral['reajuste']>()
      .mockResolvedValueOnce(ok(ABERTO))
      .mockResolvedValue(ok(APROVADO));
    const { container } = abrir({ aprovar, reajuste });
    await abrirPainel();
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.type(screen.getByLabelText('Motivo'), MOTIVO);
    await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    await screen.findByRole('heading', { name: APROVAR.tituloRevisao });
    expect(await axe(container)).toHaveNoViolations();
    await confirmar();
    await screen.findByText('Simulação refeita depois da recusa');
    await within(painel()).findByText('4 regras no escopo; 4 mudariam de valor.');
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.click(botaoConfirmar());
    await avisoDeSucesso();
    await waitFor(() => {
      expect(termo('Situação')).toHaveTextContent('Aprovado');
    });
    expect(await axe(container)).toHaveNoViolations();
  });
});
