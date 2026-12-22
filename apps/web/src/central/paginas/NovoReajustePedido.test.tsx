import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useNavigationType } from 'react-router';
import { afterEach, beforeEach, describe, expect, type MockInstance, test, vi } from 'vitest';
import { axe } from 'vitest-axe';
import {
  euCom,
  REGIOES_FICTICIAS,
  SIMULACAO_FICTICIA,
  uuidFicticio,
} from '../../testes/central.ts';
import { local } from '../../testes/detalheOperador.tsx';
import { Local } from '../../testes/RotasDetalhe.tsx';
import { clienteCentralFalso, liberado, sessaoCentralFalsa } from '../../testes/sessaoCentral.tsx';
import type { ClienteCentral, Resultado } from '../api/cliente.ts';
import type { ErroCentral } from '../api/erros.ts';
import type { ReajusteCriado } from '../api/tipos.ts';
import { ContextoSessaoCentral } from '../autenticacao/contexto.ts';
import type { ResultadoConfirmacao, SessaoCentral } from '../autenticacao/tipos.ts';
import { NOVO_REAJUSTE } from '../menu.ts';
import { ExigePermissao } from './ExigePermissao.tsx';
import { NovoReajuste } from './NovoReajuste.tsx';

// Novo pedido de reajuste: motivo, exceção, índice, envio e step-up (etapa 9-3b). Tudo fictício.
const ok = <T,>(valor: T): Resultado<T> => ({ ok: true, valor });
const falha = (erro: ErroCentral): Resultado<never> => ({ ok: false, erro });

const CAMINHO = NOVO_REAJUSTE.caminho;
const ID = uuidFicticio(0x9c09);
const MOTIVO = 'Motivo fictício do pedido de reajuste';
const EXCECAO = 'Exceção fictícia acima do limite';
const INDICE = 'IPCA fictício de 12 meses';
const QUERY_30 = 'bp=3000&nacional=1&componentes=base%2Cpor_km%2Cminimo%2Ccancelamento&pb=0';
const CORPO_PADRAO = {
  incluiNacional: true,
  componentes: ['base', 'por_km', 'minimo', 'cancelamento'],
  incluiPontosBase: false,
};
const criadoCom = (parcial: Partial<ReajusteCriado> = {}): ReajusteCriado => ({
  id: ID,
  percentualBp: 500,
  limiteBpNaCriacao: 2000,
  acimaDoLimite: false,
  ...parcial,
});

/** O tipo da última navegação (o espelho da URL usa REPLACE, nunca PUSH). */
function Navegacao() {
  return <p data-testid="navegacao">{useNavigationType()}</p>;
}

function abrir({
  caminho = CAMINHO,
  otpRecente = true,
  simularReajuste,
  pedirReajuste,
  sessao = {},
}: {
  caminho?: string;
  otpRecente?: boolean;
  simularReajuste?: ClienteCentral['simularReajuste'];
  pedirReajuste?: ClienteCentral['pedirReajuste'];
  sessao?: Partial<SessaoCentral>;
} = {}) {
  const fSimular = vi.fn<ClienteCentral['simularReajuste']>(
    simularReajuste ?? (() => Promise.resolve(ok(SIMULACAO_FICTICIA))),
  );
  const fPedir = vi.fn<ClienteCentral['pedirReajuste']>(
    pedirReajuste ??
      ((corpo) => Promise.resolve(ok(criadoCom({ percentualBp: corpo.percentualBp })))),
  );
  const confirmarCodigo = vi.fn<SessaoCentral['confirmarCodigo']>(() =>
    Promise.resolve<ResultadoConfirmacao>('confirmado'),
  );
  const eu = {
    ...euCom('solicitarReajuste'),
    otp: otpRecente
      ? { recente: true, validoAte: new Date(Date.now() + 5 * 60_000).toISOString() }
      : { recente: false, validoAte: null },
  };
  const valorSessao = sessaoCentralFalsa({
    acesso: liberado(eu),
    cliente: clienteCentralFalso({
      regioes: () => Promise.resolve(ok(REGIOES_FICTICIAS)),
      simularReajuste: fSimular,
      pedirReajuste: fPedir,
    }),
    confirmarCodigo,
    ...sessao,
  });
  const resultado = render(
    <ContextoSessaoCentral value={valorSessao}>
      <MemoryRouter initialEntries={[caminho]}>
        <Routes>
          <Route
            path="central/reajustes/novo"
            element={
              <ExigePermissao item={NOVO_REAJUSTE}>
                <NovoReajuste />
              </ExigePermissao>
            }
          />
        </Routes>
        <Local />
        <Navegacao />
      </MemoryRouter>
    </ContextoSessaoCentral>,
  );
  return {
    ...resultado,
    simularReajuste: fSimular,
    pedirReajuste: fPedir,
    confirmarCodigo,
    sessao: valorSessao,
  };
}

const campoPercentual = () => screen.getByRole('textbox', { name: 'Percentual do reajuste' });
const campo = (nome: string) => screen.getByRole('textbox', { name: nome });
const botao = (nome: string) => screen.getByRole('button', { name: nome });
const definir = (elemento: HTMLElement, texto: string) => {
  fireEvent.change(elemento, { target: { value: texto } });
};

/** Percentual → Simular → espera o resultado. */
async function simular(percentual: string) {
  definir(campoPercentual(), percentual);
  await userEvent.click(screen.getByRole('button', { name: /^Simular( de novo)?$/ }));
  await screen.findByRole('heading', { level: 2, name: 'Resultado da simulação' });
}
/** Simula e segue para a revisão. */
async function chegarAoPedido(percentual = '5') {
  await simular(percentual);
  await userEvent.click(await screen.findByRole('button', { name: 'Continuar para a revisão' }));
  await screen.findByRole('heading', { level: 2, name: 'Revisão do pedido' });
}
/** Preenche os textos do pedido e vai ao passo final. */
async function preencherERevisar({
  motivo = MOTIVO,
  excecao,
  indice,
}: { motivo?: string; excecao?: string; indice?: string } = {}) {
  definir(campo('Motivo'), motivo);
  if (excecao !== undefined) definir(campo('Motivo da exceção'), excecao);
  if (indice !== undefined) definir(campo('Índice de referência (opcional)'), indice);
  await userEvent.click(botao('Revisar'));
}
const confirmar = () => userEvent.click(botao('Confirmar e pedir'));
/** O texto da página, sem os auxiliares do teste. */
const textoDaTela = () =>
  [...document.body.querySelectorAll('main, form, section, h1, h2, p:not([data-testid]), dd')]
    .map((x) => x.textContent)
    .join(' ');

/** Cada teste percorre várias telas (simular, continuar, preencher, revisar e confirmar). */
const FLUXO_LONGO = { timeout: 15_000 };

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

describe('continuar para a revisão (D11)', FLUXO_LONGO, () => {
  test('dentro do limite: a revisão com o escopo por extenso, o foco no título e sem exceção', async () => {
    abrir();
    await chegarAoPedido('5');
    expect(screen.getByRole('heading', { level: 2, name: 'Revisão do pedido' })).toHaveFocus();
    const revisao = screen.getByRole('region', { name: 'Revisão do pedido' });
    const pares = within(revisao)
      .getAllByRole('term')
      .map((dt) => `${dt.textContent}: ${dt.nextElementSibling?.textContent ?? ''}`);
    expect(pares).toEqual([
      'Percentual: +5%',
      'Tipos de parceiro: Todos',
      'Serviços: Todos',
      'Abrangência: Regra nacional + todas as UFs com regra própria',
      'Componentes: Base, Por km, Mínimo, Cancelamento',
      'Simulação agora: 4 regras no escopo; 4 mudariam de valor.',
      'Limite vigente: 20%',
    ]);
    expect(
      within(revisao).getByText(/O valor novo de cada regra é calculado na aprovação/),
    ).toBeVisible();
    // O formulário do escopo some; o da exceção não aparece.
    expect(
      screen.queryByRole('textbox', { name: 'Percentual do reajuste' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Motivo da exceção' })).not.toBeInTheDocument();
    expect(campo('Motivo')).toHaveValue('');
  });

  test('só regiões: a revisão mostra as UFs delas, como o detalhe do lote vai mostrar', async () => {
    const { pedirReajuste } = abrir();
    await userEvent.click(screen.getByRole('radio', { name: 'Escolher UFs e regiões' }));
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Sul (PR, RS, SC)' }));
    await chegarAoPedido('5');
    const revisao = screen.getByRole('region', { name: 'Revisão do pedido' });
    expect(
      within(revisao).getByText('Regra nacional + UFs: PR, RS, SC (regiões: Sul)'),
    ).toBeVisible();
    await preencherERevisar();
    await confirmar();
    await screen.findByRole('heading', { name: 'Pedido de reajuste enviado' });
    // D3: as regiões vão como escolhidas, sem UFs.
    expect(pedirReajuste.mock.calls[0]?.[0]).toEqual({
      percentualBp: 500,
      regioes: ['sul'],
      ...CORPO_PADRAO,
      motivo: MOTIVO,
    });
  });

  test('limite nulo: sem "Continuar", com a linha do limite', async () => {
    abrir({
      simularReajuste: () => Promise.resolve(ok({ ...SIMULACAO_FICTICIA, limiteVariacaoBp: null })),
    });
    await simular('5');
    expect(
      screen.getByText('Limite indisponível: o pedido não poderá ser confirmado agora.'),
    ).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Continuar para a revisão' }),
    ).not.toBeInTheDocument();
  });

  test('recusa prevista: sem "Continuar", com o motivo e "Simular de novo"', async () => {
    abrir({ simularReajuste: () => Promise.resolve(ok({ limiteVariacaoBp: 2000, itens: [] })) });
    await simular('5');
    expect(screen.getByText('O pedido seria recusado agora')).toBeVisible();
    expect(
      screen.getByText(
        'Para continuar, a simulação não pode prever recusa: mude o escopo e simule de novo.',
      ),
    ).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Continuar para a revisão' }),
    ).not.toBeInTheDocument();
    expect(botao('Simular de novo')).toBeVisible();
  });
});

describe(
  'motivo da exceção: só ACIMA do limite (inteiros, com o percentual simulado)',
  FLUXO_LONGO,
  () => {
    test.each([
      ['30', 3000, true],
      ['-25', -2500, true],
      ['20,01', 2001, true],
      ['20', 2000, false],
      ['-20', -2000, false],
      ['5', 500, false],
    ])(
      '%s (%i pb) contra o limite de 2000 pb: exige exceção = %s',
      async (percentual, bp, exige) => {
        const { pedirReajuste } = abrir();
        await chegarAoPedido(percentual);
        const temCampo = screen.queryByRole('textbox', { name: 'Motivo da exceção' }) !== null;
        expect(temCampo).toBe(exige);
        await preencherERevisar(exige ? { excecao: `  ${EXCECAO}  ` } : {});
        await confirmar();
        await screen.findByRole('heading', { name: 'Pedido de reajuste enviado' });
        expect(pedirReajuste.mock.calls[0]?.[0]).toEqual({
          percentualBp: bp,
          ...CORPO_PADRAO,
          motivo: MOTIVO,
          ...(exige ? { motivoExcecao: EXCECAO } : {}),
        });
      },
    );

    test('acima do limite sem a exceção: erro no campo, nada vai para a rede', async () => {
      const { pedirReajuste } = abrir();
      await chegarAoPedido('30');
      expect(
        screen.getByText('+30% passa do limite vigente de 20%: informe o motivo da exceção.'),
      ).toBeVisible();
      await preencherERevisar();
      const excecao = campo('Motivo da exceção');
      expect(excecao).toHaveAttribute('aria-invalid', 'true');
      expect(excecao).toHaveAccessibleDescription(
        /O motivo da exceção precisa ter pelo menos 10 caracteres\./,
      );
      expect(screen.queryByRole('button', { name: 'Confirmar e pedir' })).not.toBeInTheDocument();
      // O erro some quando o texto fica válido.
      definir(excecao, EXCECAO);
      expect(excecao).toHaveAttribute('aria-invalid', 'false');
      expect(pedirReajuste).not.toHaveBeenCalled();
    });
  },
);

describe('textos do pedido antes da rede (as regras da API)', FLUXO_LONGO, () => {
  test.each([
    [
      'motivo curto em code points (😀 conta 1)',
      { motivo: '😀abcdefgh' },
      'Motivo',
      /pelo menos 10/,
    ],
    [
      'motivo com controle',
      { motivo: 'Motivo fictício\u0007 do pedido' },
      'Motivo',
      /não são aceitos/,
    ],
    [
      'motivo com UTF-16 malformado',
      { motivo: 'Motivo fictício \uD800 do pedido' },
      'Motivo',
      /não são aceitos/,
    ],
    [
      'índice com tabulação no meio',
      { indice: 'IPCA\t12 meses' },
      'Índice de referência (opcional)',
      /numa linha só/,
    ],
    [
      'índice com 101 caracteres',
      { indice: 'x'.repeat(101) },
      'Índice de referência (opcional)',
      /no máximo 100/,
    ],
  ])('%s: erro no campo, sem envio', async (_nome, textos, rotulo, erro) => {
    const { pedirReajuste } = abrir();
    await chegarAoPedido('5');
    await preencherERevisar(textos);
    expect(campo(rotulo)).toHaveAttribute('aria-invalid', 'true');
    expect(campo(rotulo)).toHaveAccessibleDescription(erro);
    expect(pedirReajuste).not.toHaveBeenCalled();
  });

  test('aparados no envio; índice vazio: a chave sai; o índice e a exceção aparecem só na revisão', async () => {
    const { pedirReajuste } = abrir();
    await chegarAoPedido('5');
    await preencherERevisar({ motivo: `\t ${MOTIVO} \n`, indice: `  ${INDICE}  ` });
    const final = screen.getByRole('heading', { name: 'Confirmar o pedido de reajuste' });
    expect(final).toHaveFocus();
    expect(screen.getByText(INDICE)).toBeVisible();
    expect(screen.getByText(MOTIVO)).toBeVisible();
    await confirmar();
    await screen.findByRole('heading', { name: 'Pedido de reajuste enviado' });
    expect(pedirReajuste.mock.calls[0]?.[0]).toEqual({
      percentualBp: 500,
      ...CORPO_PADRAO,
      motivo: MOTIVO,
      indiceReferencia: INDICE,
    });

    // Outro pedido, com o índice só de espaços: sem a chave.
    await userEvent.click(botao('Fazer outro pedido'));
    await chegarAoPedido('5');
    await preencherERevisar({ indice: '   ' });
    await confirmar();
    await screen.findByRole('heading', { name: 'Pedido de reajuste enviado' });
    expect(Object.keys(pedirReajuste.mock.calls[1]?.[0] ?? {})).not.toContain('indiceReferencia');
  });
});

describe('envio e sucesso (D8)', FLUXO_LONGO, () => {
  test('preventivo: o clique abre o código antes do envio; cartão com "Ver reajuste" e URL limpa', async () => {
    const { pedirReajuste, confirmarCodigo } = abrir({ otpRecente: false });
    await chegarAoPedido('5');
    expect(local()).toBe(
      `${CAMINHO}?bp=500&nacional=1&componentes=base%2Cpor_km%2Cminimo%2Ccancelamento&pb=0`,
    );
    await preencherERevisar();
    await confirmar();
    const titulo = await screen.findByRole('heading', {
      level: 2,
      name: 'Pedido de reajuste enviado',
    });
    expect(confirmarCodigo).toHaveBeenCalledOnce();
    expect(confirmarCodigo.mock.invocationCallOrder[0]).toBeLessThan(
      pedirReajuste.mock.invocationCallOrder[0] ?? 0,
    );
    expect(titulo).toHaveFocus();
    expect(
      screen.getByText(/^Percentual de \+5%\. Outra pessoa, com "Aprovar reajuste de taxas"/),
    ).toBeVisible();
    expect(screen.getByText('Limite de variação registrado no pedido: 20%.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Ver reajuste' })).toHaveAttribute(
      'href',
      `/central/reajustes/${ID}`,
    );
    // A URL fica limpa (o F5 não traz o pedido enviado); nada de id, e-mail ou código na tela.
    await waitFor(() => {
      expect(local()).toBe(CAMINHO);
    });
    expect(textoDaTela()).not.toMatch(/00000000-|@|_|SC0/);
    expect(textoDaTela()).not.toContain(MOTIVO);
  });

  test('acima do limite: o cartão diz que o pedido leva o motivo da exceção', async () => {
    abrir({
      pedirReajuste: () =>
        Promise.resolve(
          ok(criadoCom({ percentualBp: 3000, limiteBpNaCriacao: 2000, acimaDoLimite: true })),
        ),
    });
    await chegarAoPedido('30');
    await preencherERevisar({ excecao: EXCECAO });
    await confirmar();
    expect(
      await screen.findByText(
        'Limite de variação registrado no pedido: 20%. O percentual passa desse limite: o pedido leva o motivo da exceção.',
      ),
    ).toBeVisible();
  });

  test('"Fazer outro pedido": o formulário inicial, sem simulação e com o foco no percentual livre', async () => {
    const { simularReajuste } = abrir();
    await chegarAoPedido('5');
    await preencherERevisar();
    await confirmar();
    await userEvent.click(await screen.findByRole('button', { name: 'Fazer outro pedido' }));
    expect(campoPercentual()).toHaveValue('');
    expect(
      screen.queryByRole('heading', { name: 'Resultado da simulação' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Código confirmado')).not.toBeInTheDocument();
    expect(local()).toBe(CAMINHO);
    expect(simularReajuste).toHaveBeenCalledOnce();
  });

  test('duplo clique em "Confirmar e pedir": um envio só', async () => {
    let resolver: (r: Resultado<ReajusteCriado>) => void = () => undefined;
    const { pedirReajuste } = abrir({
      pedirReajuste: () =>
        new Promise((r) => {
          resolver = r;
        }),
    });
    await chegarAoPedido('5');
    await preencherERevisar();
    const confirmarBotao = botao('Confirmar e pedir');
    fireEvent.click(confirmarBotao);
    fireEvent.click(confirmarBotao);
    expect(await screen.findByText('Enviando…')).toBeVisible();
    expect(confirmarBotao).toBeDisabled();
    expect(botao('Alterar percentual ou escopo')).toBeDisabled();
    expect(pedirReajuste).toHaveBeenCalledOnce();
    resolver(ok(criadoCom()));
    expect(
      await screen.findByRole('heading', { name: 'Pedido de reajuste enviado' }),
    ).toBeVisible();
  });

  test('sair da página durante o envio: a resposta tardia é ignorada, sem aviso', async () => {
    let resolver: (r: Resultado<ReajusteCriado>) => void = () => undefined;
    const { unmount } = abrir({
      pedirReajuste: () =>
        new Promise((r) => {
          resolver = r;
        }),
    });
    await chegarAoPedido('5');
    await preencherERevisar();
    await confirmar();
    unmount();
    resolver(ok(criadoCom()));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText('Pedido de reajuste enviado')).not.toBeInTheDocument();
  });
});

describe('recusas da API: o texto da ação, nunca o da API', FLUXO_LONGO, () => {
  test.each([
    [
      { status: 409, codigo: 'pedido_em_aberto' },
      /^Já existe um pedido de reajuste em aberto com regra em comum com este escopo\./,
      false,
    ],
    [
      { status: 409, codigo: 'valor_a_definir' },
      /^Há valores ainda a definir no escopo, ou o limite de variação está sem valor\./,
      true,
    ],
    [{ status: 422, codigo: 'escopo_vazio' }, /^Nenhuma regra vigente está mais no escopo\./, true],
    [{ status: 409, codigo: 'regra_futura' }, /^Há regra com vigência futura no escopo\./, true],
    [
      { status: 422, codigo: 'nada_a_alterar' },
      /^Com as regras de agora, alguma regra ficaria inválida/,
      true,
    ],
    [
      { status: 422, codigo: 'dados_invalidos' },
      /^A Central não aceitou os dados do pedido\./,
      true,
    ],
    [{ status: 403, codigo: 'acesso_negado' }, /^Você não tem acesso a isto\.$/, false],
    [
      { status: 429, codigo: 'limite_excedido', esperaSegundos: 9 },
      /^Muitas tentativas\. Tente de novo em 9 s\.$/,
      false,
    ],
    [
      { status: 409, codigo: 'tente_novamente' },
      /^Outra operação estava em andamento\. Tente de novo\.$/,
      false,
    ],
    [
      { status: null, codigo: 'rede' },
      /^Não foi possível confirmar se o pedido foi gravado\. Confira a lista de reajustes/,
      false,
    ],
    [
      { status: null, codigo: 'tempo_esgotado' },
      /^Não foi possível confirmar se o pedido foi gravado\./,
      false,
    ],
    [
      { status: 201, codigo: 'resposta_invalida' },
      /^Não foi possível confirmar se o pedido foi gravado\./,
      false,
    ],
    [
      { status: 503, codigo: 'servico_indisponivel' },
      /^A Central está indisponível no momento\./,
      false,
    ],
  ] as const)('%o', async (erro, texto, vence) => {
    abrir({ pedirReajuste: () => Promise.resolve(falha({ ...erro })) });
    await chegarAoPedido('5');
    await preencherERevisar();
    await confirmar();
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent(texto);
    expect(alerta.textContent).not.toMatch(/Mensagem da API|SC0|_/);
    // O painel fica na revisão (o motivo não se perde); voltar ao escopo pede confirmação.
    expect(botao('Confirmar e pedir')).toBeVisible();
    await userEvent.click(botao('Alterar percentual ou escopo'));
    await userEvent.click(botao('Descartar e abrir'));
    expect(campoPercentual()).toHaveFocus();
    if (vence) {
      // As regras mudaram desde a simulação: sem "Continuar" até simular de novo.
      expect(
        screen.getByText('As regras mudaram desde a simulação: simule de novo para continuar.'),
      ).toBeVisible();
      expect(
        screen.queryByRole('button', { name: 'Continuar para a revisão' }),
      ).not.toBeInTheDocument();
      await userEvent.click(botao('Simular de novo'));
      expect(await screen.findByRole('button', { name: 'Continuar para a revisão' })).toBeVisible();
    } else {
      expect(botao('Continuar para a revisão')).toBeVisible();
    }
  });

  test('motivo_excecao_exigido: o campo da exceção aparece e o motivo fica', async () => {
    let vez = 0;
    const { pedirReajuste } = abrir({
      pedirReajuste: (corpo) => {
        vez += 1;
        return Promise.resolve(
          vez === 1
            ? falha({ status: 422, codigo: 'motivo_excecao_exigido' })
            : ok(
                criadoCom({
                  limiteBpNaCriacao: 400,
                  acimaDoLimite: true,
                  percentualBp: corpo.percentualBp,
                }),
              ),
        );
      },
    });
    await chegarAoPedido('5');
    await preencherERevisar();
    await confirmar();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'O limite de variação mudou desde a simulação e o percentual passa dele agora. Volte, informe o motivo da exceção e confirme de novo.',
    );
    await userEvent.click(botao('Voltar'));
    expect(campo('Motivo')).toHaveValue(MOTIVO);
    definir(campo('Motivo da exceção'), EXCECAO);
    await userEvent.click(botao('Revisar'));
    await confirmar();
    await screen.findByRole('heading', { name: 'Pedido de reajuste enviado' });
    expect(pedirReajuste.mock.calls[1]?.[0]).toMatchObject({
      motivo: MOTIVO,
      motivoExcecao: EXCECAO,
    });
  });
});

describe('alterar o escopo durante o pedido', FLUXO_LONGO, () => {
  test('sem texto digitado: volta direto, com a simulação mantida e o foco no percentual', async () => {
    const { simularReajuste } = abrir();
    await chegarAoPedido('5');
    await userEvent.click(botao('Alterar percentual ou escopo'));
    expect(campoPercentual()).toHaveFocus();
    expect(campoPercentual()).toHaveValue('5');
    expect(botao('Continuar para a revisão')).toBeVisible();
    expect(simularReajuste).toHaveBeenCalledOnce();
  });

  test.each(['Motivo', 'Índice de referência (opcional)'])(
    'com %s digitado: confirmação; "Continuar editando" mantém',
    async (rotulo) => {
      abrir();
      await chegarAoPedido('5');
      definir(campo(rotulo), MOTIVO);
      await userEvent.click(botao('Alterar percentual ou escopo'));
      expect(
        screen.getByText(
          'Abrir "Alterar percentual ou escopo" descarta o motivo digitado em "Pedido de reajuste".',
        ),
      ).toBeVisible();
      expect(botao('Descartar e abrir')).toHaveFocus();
      await userEvent.click(botao('Continuar editando'));
      expect(campo(rotulo)).toHaveValue(MOTIVO);
      await userEvent.click(botao('Alterar percentual ou escopo'));
      await userEvent.click(botao('Descartar e abrir'));
      expect(campoPercentual()).toBeVisible();
    },
  );
});

describe('step-up e retomada (D10)', FLUXO_LONGO, () => {
  test('reativo: 401 otp_recente_exigido → "Confirmar código" → repete UMA vez', async () => {
    let vez = 0;
    const { pedirReajuste, confirmarCodigo } = abrir({
      pedirReajuste: () => {
        vez += 1;
        return Promise.resolve(
          vez === 1 ? falha({ status: 401, codigo: 'otp_recente_exigido' }) : ok(criadoCom()),
        );
      },
    });
    await chegarAoPedido('5');
    await preencherERevisar();
    await confirmar();
    await userEvent.click(await screen.findByRole('button', { name: 'Confirmar código' }));
    await screen.findByRole('heading', { name: 'Pedido de reajuste enviado' });
    expect(confirmarCodigo).toHaveBeenCalledOnce();
    expect(pedirReajuste).toHaveBeenCalledTimes(2);
  });

  test('popup bloqueado: "Continuar nesta janela" leva o escopo e retomar, nunca os textos', async () => {
    const confirmarCodigo = vi
      .fn<SessaoCentral['confirmarCodigo']>()
      .mockResolvedValue('bloqueado');
    const confirmarCodigoNestaJanela = vi.fn(() => Promise.resolve());
    const { pedirReajuste } = abrir({
      otpRecente: false,
      sessao: { confirmarCodigo, confirmarCodigoNestaJanela },
    });
    await chegarAoPedido('30');
    await preencherERevisar({ excecao: EXCECAO, indice: INDICE });
    await confirmar();
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('O motivo digitado será perdido');
    expect(alerta).toHaveTextContent(
      'o motivo da exceção e o índice de referência também se perdem; o percentual e o escopo são mantidos, e a simulação precisa ser refeita',
    );
    await userEvent.click(botao('Continuar nesta janela'));
    expect(confirmarCodigoNestaJanela).toHaveBeenCalledWith(
      `${CAMINHO}?${QUERY_30}&retomar=pedir_reajuste`,
    );
    const chamadas = JSON.stringify(confirmarCodigoNestaJanela.mock.calls);
    for (const texto of [MOTIVO, EXCECAO, INDICE, 'IPCA', 'Motivo']) {
      expect(chamadas).not.toContain(texto);
    }
    expect(pedirReajuste).not.toHaveBeenCalled();
  });

  test('volta do redirect: formulário da URL, aviso, ?retomar removido, simulação a refazer e textos vazios', async () => {
    const { simularReajuste } = abrir({ caminho: `${CAMINHO}?${QUERY_30}&retomar=pedir_reajuste` });
    expect(campoPercentual()).toHaveValue('30');
    expect(screen.getByText('Código confirmado')).toBeVisible();
    expect(
      screen.getByText(/O percentual e o escopo foram mantidos\. Simule de novo para continuar/),
    ).toBeVisible();
    await waitFor(() => {
      expect(local()).toBe(`${CAMINHO}?${QUERY_30}`);
    });
    expect(screen.getByTestId('navegacao')).toHaveTextContent('REPLACE');
    expect(simularReajuste).not.toHaveBeenCalled();

    await chegarAoPedido('30');
    // O painel lembra de digitar os textos de novo; todos começam vazios.
    expect(
      screen.getByText(
        'Digite o motivo de novo (e o motivo da exceção e o índice, se houver): eles não passam pelo redirect.',
      ),
    ).toBeVisible();
    expect(campo('Motivo')).toHaveValue('');
    expect(campo('Motivo da exceção')).toHaveValue('');
    expect(campo('Índice de referência (opcional)')).toHaveValue('');
  });

  test.each([
    ['formulário inválido (sem percentual)', `${CAMINHO}?retomar=pedir_reajuste`, CAMINHO],
    [
      'retomar com valor',
      `${CAMINHO}?${QUERY_30}&retomar=pedir_reajuste:550`,
      `${CAMINHO}?${QUERY_30}`,
    ],
    [
      'retomar de outra ação',
      `${CAMINHO}?${QUERY_30}&retomar=pedir_parametro:25`,
      `${CAMINHO}?${QUERY_30}`,
    ],
  ])('%s: retomada ignorada e ?retomar removido', async (_nome, caminho, depois) => {
    abrir({ caminho });
    await waitFor(() => {
      expect(local()).toBe(depois);
    });
    expect(screen.queryByText('Código confirmado')).not.toBeInTheDocument();
  });

  test('espelho da URL: replace a cada mudança; limpa quando volta ao inicial; nunca os textos', async () => {
    abrir();
    expect(local()).toBe(CAMINHO);
    definir(campoPercentual(), '5');
    await waitFor(() => {
      expect(local()).toBe(
        `${CAMINHO}?bp=500&nacional=1&componentes=base%2Cpor_km%2Cminimo%2Ccancelamento&pb=0`,
      );
    });
    expect(screen.getByTestId('navegacao')).toHaveTextContent('REPLACE');
    definir(campoPercentual(), '5,'); // inválido: sem bp, igual ao inicial
    await waitFor(() => {
      expect(local()).toBe(CAMINHO);
    });
    await chegarAoPedido('5');
    definir(campo('Motivo'), MOTIVO);
    definir(campo('Índice de referência (opcional)'), INDICE);
    expect(local()).not.toMatch(/Motivo|IPCA|motivo|indice/);
  });
});

describe('privacidade e acessibilidade', FLUXO_LONGO, () => {
  test('motivo, exceção e índice: nunca na URL, no storage, no título, em role=status nem no console', async () => {
    const gravacoes = vi.spyOn(Storage.prototype, 'setItem');
    const consoles = (['log', 'info', 'warn', 'debug'] as const).map((nivel) =>
      vi.spyOn(console, nivel).mockImplementation(() => undefined),
    );
    abrir({
      pedirReajuste: () => Promise.resolve(falha({ status: 409, codigo: 'pedido_em_aberto' })),
    });
    await chegarAoPedido('30');
    await preencherERevisar({ excecao: EXCECAO, indice: INDICE });
    // Na revisão, como texto da página.
    expect(screen.getByText(MOTIVO)).toBeVisible();
    expect(screen.getByText(EXCECAO)).toBeVisible();
    expect(screen.getByText(INDICE)).toBeVisible();
    await confirmar();
    await screen.findByRole('alert');
    for (const texto of [MOTIVO, EXCECAO, INDICE]) {
      expect(local()).not.toContain(texto);
      expect(document.title).not.toContain(texto);
      for (const status of screen.queryAllByRole('status')) {
        expect(status.textContent).not.toContain(texto);
      }
      expect(screen.getByRole('alert').textContent).not.toContain(texto);
    }
    expect(gravacoes).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    for (const espiao of consoles) expect(espiao).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  test('sem violações do axe: revisão, passo final com erro e cartão de sucesso', async () => {
    let vez = 0;
    const { container } = abrir({
      pedirReajuste: () => {
        vez += 1;
        return Promise.resolve(
          vez === 1
            ? falha({ status: 409, codigo: 'pedido_em_aberto' })
            : ok(criadoCom({ percentualBp: 3000, acimaDoLimite: true })),
        );
      },
    });
    await chegarAoPedido('30');
    await preencherERevisar();
    expect(await axe(container)).toHaveNoViolations();
    definir(campo('Motivo da exceção'), EXCECAO);
    definir(campo('Índice de referência (opcional)'), INDICE);
    await userEvent.click(botao('Revisar'));
    await confirmar();
    await screen.findByRole('alert');
    expect(await axe(container)).toHaveNoViolations();
    await confirmar();
    await screen.findByRole('heading', { name: 'Pedido de reajuste enviado' });
    expect(await axe(container)).toHaveNoViolations();
  });
});
