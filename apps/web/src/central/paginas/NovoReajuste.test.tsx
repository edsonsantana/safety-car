import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, type MockInstance, test, vi } from 'vitest';
import { axe } from 'vitest-axe';
import {
  euCom,
  itemSimulacaoFicticio,
  type PerfilPermissao,
  REGIOES_FICTICIAS,
  SIMULACAO_FICTICIA,
} from '../../testes/central.ts';
import { local } from '../../testes/detalheOperador.tsx';
import { Local } from '../../testes/RotasDetalhe.tsx';
import { clienteCentralFalso, liberado, sessaoCentralFalsa } from '../../testes/sessaoCentral.tsx';
import type { ClienteCentral, Resultado } from '../api/cliente.ts';
import type { ErroCentral } from '../api/erros.ts';
import type { SimulacaoReajuste } from '../api/tipos.ts';
import { ContextoSessaoCentral } from '../autenticacao/contexto.ts';
import type { ResultadoConfirmacao } from '../autenticacao/tipos.ts';
import { NOVO_REAJUSTE } from '../menu.ts';
import { ExigePermissao } from './ExigePermissao.tsx';
import { NovoReajuste } from './NovoReajuste.tsx';

// Novo pedido de reajuste, percentual, escopo e simulação (etapa 9-3a). Tudo fictício.
const ok = <T,>(valor: T): Resultado<T> => ({ ok: true, valor });
const falha = (erro: ErroCentral): Resultado<never> => ({ ok: false, erro });

function abrir({
  perfil = 'solicitarReajuste',
  regioes,
  simularReajuste,
}: {
  perfil?: PerfilPermissao;
  regioes?: ClienteCentral['regioes'];
  simularReajuste?: ClienteCentral['simularReajuste'];
} = {}) {
  const fRegioes = vi.fn<ClienteCentral['regioes']>(
    regioes ?? (() => Promise.resolve(ok(REGIOES_FICTICIAS))),
  );
  const fSimular = vi.fn<ClienteCentral['simularReajuste']>(
    simularReajuste ?? (() => Promise.resolve(ok(SIMULACAO_FICTICIA))),
  );
  const confirmarCodigo = vi.fn(() => Promise.resolve<ResultadoConfirmacao>('confirmado'));
  const sessao = sessaoCentralFalsa({
    acesso: liberado(euCom(perfil)),
    cliente: clienteCentralFalso({ regioes: fRegioes, simularReajuste: fSimular }),
    confirmarCodigo,
  });
  const resultado = render(
    <ContextoSessaoCentral value={sessao}>
      <MemoryRouter initialEntries={[NOVO_REAJUSTE.caminho]}>
        <Routes>
          <Route
            path="central/reajustes/novo"
            element={
              <ExigePermissao item={NOVO_REAJUSTE}>
                <NovoReajuste />
              </ExigePermissao>
            }
          />
          <Route path="central/reajustes" element={<p>lista</p>} />
        </Routes>
        <Local />
      </MemoryRouter>
    </ContextoSessaoCentral>,
  );
  return { ...resultado, regioes: fRegioes, simularReajuste: fSimular, confirmarCodigo };
}

const campoPercentual = () => screen.getByRole('textbox', { name: 'Percentual do reajuste' });
const grupo = (nome: string) => screen.getByRole('group', { name: nome });
const botaoSimular = () => screen.getByRole('button', { name: /^Simular( de novo)?$/ });
async function digitarPercentual(texto: string) {
  await userEvent.clear(campoPercentual());
  if (texto !== '') await userEvent.type(campoPercentual(), texto);
}
/** O texto da página, sem o <Local /> do teste. */
const textoDaTela = () =>
  [...document.body.querySelectorAll('main, form, section, h1, h2, p:not([data-testid="local"])')]
    .map((x) => x.textContent)
    .join(' ');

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

describe('guarda e entrada (bloco b)', () => {
  test.each(['nenhuma', 'aprovarReajuste', 'conceder', 'administrarParametros'] as const)(
    '%s (sem solicitar_reajuste_taxa): "Acesso restrito" e nenhuma chamada',
    (perfil) => {
      const { regioes, simularReajuste } = abrir({ perfil });
      expect(screen.getByRole('heading', { level: 1, name: 'Acesso restrito' })).toBeVisible();
      expect(regioes).not.toHaveBeenCalled();
      expect(simularReajuste).not.toHaveBeenCalled();
    },
  );

  test('com solicitar: título, "Voltar" e nada simulado ao abrir', async () => {
    const { simularReajuste } = abrir();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Novo pedido de reajuste' }),
    ).toBeVisible();
    await waitFor(() => {
      expect(document.title).toBe('Novo pedido de reajuste · Safety Car');
    });
    expect(simularReajuste).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('link', { name: 'Voltar para os reajustes' }));
    expect(local()).toBe('/central/reajustes?pagina=1');
  });
});

describe('formulário (bloco b)', () => {
  test('percentual: type=text, inputMode=decimal, autoComplete=off; prévia formatada', async () => {
    abrir();
    const campo = campoPercentual();
    expect(campo).toHaveAttribute('type', 'text');
    expect(campo).toHaveAttribute('inputmode', 'decimal');
    expect(campo).toHaveAttribute('autocomplete', 'off');
    await digitarPercentual('5,5');
    expect(screen.getByText('Equivale a +5,5%.')).toBeVisible();
    await digitarPercentual('-3');
    expect(screen.getByText('Equivale a -3%.')).toBeVisible();
    await digitarPercentual('abc');
    expect(screen.queryByText(/^Equivale a/)).not.toBeInTheDocument();
  });

  test('padrão (D2): "Todos" nos tipos e serviços, nacional e todas as UFs; 4 componentes', () => {
    abrir();
    expect(within(grupo('Tipos de parceiro')).getByRole('radio', { name: 'Todos' })).toBeChecked();
    expect(within(grupo('Serviços')).getByRole('radio', { name: 'Todos' })).toBeChecked();
    const abrangencia = grupo('Abrangência');
    expect(
      within(abrangencia).getByRole('checkbox', { name: 'Incluir a regra nacional' }),
    ).toBeChecked();
    expect(
      within(abrangencia).getByRole('radio', { name: 'Todas as UFs com regra própria' }),
    ).toBeChecked();
    const componentes = grupo('Componentes');
    const marcados = within(componentes)
      .getAllByRole('checkbox')
      .filter((c) => (c as HTMLInputElement).checked)
      .map((c) => c.closest('div')?.textContent);
    expect(marcados).toEqual(['Base', 'Por km', 'Mínimo', 'Cancelamento']);
    expect(
      within(componentes).getByRole('checkbox', { name: 'Não comparecimento' }),
    ).not.toBeChecked();
    expect(
      within(componentes).getByRole('checkbox', { name: 'Comissão da plataforma' }),
    ).not.toBeChecked();
    expect(
      within(componentes).getByRole('checkbox', { name: 'Incluir valores em pontos-base' }),
    ).not.toBeChecked();
  });

  test('D1: o aviso de que não dá para pedir só a regra nacional, ligado à caixa', () => {
    abrir();
    const nacional = screen.getByRole('checkbox', { name: 'Incluir a regra nacional' });
    expect(nacional).toHaveAccessibleDescription(
      /Não dá para pedir só a regra nacional quando já existe regra estadual no mesmo tipo e serviço/,
    );
  });

  test('D2: marcar a comissão marca os pontos-base, com o texto visível; desmarcar volta', async () => {
    abrir();
    const componentes = grupo('Componentes');
    const comissao = within(componentes).getByRole('checkbox', { name: 'Comissão da plataforma' });
    const pb = within(componentes).getByRole('checkbox', {
      name: 'Incluir valores em pontos-base',
    });
    expect(comissao).toHaveAccessibleDescription(/Marcar a comissão marca esta opção/);
    expect(pb).toHaveAccessibleDescription(/desmarcar esta opção tira a comissão/);

    await userEvent.click(comissao);
    expect(comissao).toBeChecked();
    expect(pb).toBeChecked();
    const status = within(componentes).getByRole('status');
    expect(status).toHaveTextContent(
      'A comissão da plataforma é em pontos-base: "Incluir valores em pontos-base" foi marcado.',
    );

    await userEvent.click(pb);
    expect(pb).not.toBeChecked();
    expect(comissao).not.toBeChecked();
    expect(status).toHaveTextContent(
      'Sem os valores em pontos-base, a comissão da plataforma não entra: ela foi desmarcada.',
    );
    // Outra mudança limpa o aviso.
    await userEvent.click(within(componentes).getByRole('checkbox', { name: 'Mínimo' }));
    expect(status).toHaveTextContent('');
  });

  test('escolher tipos e serviços: as opções por nome (nunca o código)', async () => {
    abrir();
    await userEvent.click(
      within(grupo('Tipos de parceiro')).getByRole('radio', { name: 'Escolher' }),
    );
    expect(
      within(grupo('Tipos de parceiro'))
        .getAllByRole('checkbox')
        .map((c) => c.closest('div')?.textContent),
    ).toEqual(['Guincho', 'Mecânica', 'Chaveiro', 'Seguros']);
    await userEvent.click(within(grupo('Serviços')).getByRole('radio', { name: 'Escolher' }));
    expect(
      within(grupo('Serviços')).getByRole('checkbox', { name: 'Troca de pneu' }),
    ).toBeVisible();
    expect(textoDaTela()).not.toMatch(/guincho_leve|mecanica\b|_/);
  });

  test('escolher UFs e regiões: regiões com as UFs (da API) e as 27 UFs agrupadas', async () => {
    const { regioes } = abrir();
    expect(regioes).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('radio', { name: 'Escolher UFs e regiões' }));
    const inteiras = await screen.findByRole('group', { name: 'Regiões inteiras' });
    expect(within(inteiras).getAllByRole('checkbox')).toHaveLength(5);
    expect(
      within(inteiras).getByRole('checkbox', { name: 'Sudeste (ES, MG, RJ, SP)' }),
    ).toBeVisible();
    const ufs = REGIOES_FICTICIAS.flatMap((r) =>
      within(grupo(`UFs do ${r.nome}`)).getAllByRole('checkbox'),
    );
    expect(ufs).toHaveLength(27);
  });

  test('regiões com erro: o texto do catálogo e "Tentar de novo"; "Todas as UFs" continua', async () => {
    let vez = 0;
    const { regioes } = abrir({
      regioes: () => {
        vez += 1;
        return Promise.resolve(
          vez === 1 ? falha({ status: null, codigo: 'rede' }) : ok(REGIOES_FICTICIAS),
        );
      },
    });
    await userEvent.click(screen.getByRole('radio', { name: 'Escolher UFs e regiões' }));
    expect(
      await screen.findByText('A Central está indisponível no momento. Tente de novo.'),
    ).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByRole('group', { name: 'Regiões inteiras' })).toBeVisible();
    expect(regioes).toHaveBeenCalledTimes(2);
  });

  test('erros locais: um por campo, foco no primeiro inválido, nada vai para a rede', async () => {
    const { simularReajuste } = abrir();
    await userEvent.click(
      within(grupo('Tipos de parceiro')).getByRole('radio', { name: 'Escolher' }),
    );
    await userEvent.click(screen.getByRole('radio', { name: 'Escolher UFs e regiões' }));
    await screen.findByRole('group', { name: 'Regiões inteiras' });
    for (const nome of ['Base', 'Por km', 'Mínimo', 'Cancelamento']) {
      await userEvent.click(within(grupo('Componentes')).getByRole('checkbox', { name: nome }));
    }
    await userEvent.click(botaoSimular());

    expect(simularReajuste).not.toHaveBeenCalled();
    expect(campoPercentual()).toHaveFocus();
    expect(campoPercentual()).toHaveAttribute('aria-invalid', 'true');
    expect(campoPercentual()).toHaveAccessibleDescription(/Informe o percentual\./);
    expect(grupo('Tipos de parceiro')).toHaveAccessibleDescription(
      'Escolha ao menos um tipo de parceiro.',
    );
    expect(grupo('Abrangência')).toHaveAccessibleDescription('Escolha ao menos uma UF ou região.');
    expect(grupo('Componentes')).toHaveAccessibleDescription('Escolha ao menos um componente.');
    expect(grupo('Serviços')).not.toHaveAccessibleDescription();

    // Corrigido o percentual, o foco vai ao próximo inválido; o erro corrigido some.
    await digitarPercentual('5');
    expect(campoPercentual()).not.toHaveAttribute('aria-invalid');
    await userEvent.click(botaoSimular());
    expect(
      within(grupo('Tipos de parceiro')).getByRole('radio', { name: 'Escolher' }),
    ).toHaveFocus();
  });

  test.each([
    ['0', 'O percentual não pode ser zero.'],
    ['50,01', 'O percentual vai de -50% a +50%.'],
    ['1e2', 'Use até 2 dígitos e até 2 casas, com vírgula ou ponto.'],
  ])('percentual %j: "%s"', async (texto, mensagem) => {
    abrir();
    await digitarPercentual(texto);
    await userEvent.click(botaoSimular());
    expect(campoPercentual()).toHaveAccessibleDescription(
      new RegExp(mensagem.replace(/[.+]/g, '\\$&')),
    );
  });

  test('nada do formulário vai para o storage', async () => {
    abrir();
    await digitarPercentual('7,5');
    await userEvent.click(within(grupo('Serviços')).getByRole('radio', { name: 'Escolher' }));
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  test('sem violações do axe (padrão e com UFs, erros e aviso de pontos-base)', async () => {
    const { container } = abrir();
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.click(screen.getByRole('radio', { name: 'Escolher UFs e regiões' }));
    await screen.findByRole('group', { name: 'Regiões inteiras' });
    await userEvent.click(
      within(grupo('Componentes')).getByRole('checkbox', { name: 'Comissão da plataforma' }),
    );
    await userEvent.click(botaoSimular());
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('simulação (bloco c)', () => {
  const statusDoBotao = () => {
    const status = botaoSimular().nextElementSibling;
    if (!(status instanceof HTMLElement)) throw new Error('sem o status do botão');
    return status;
  };
  const resultado = () => screen.queryByRole('region', { name: 'Resultado da simulação' });
  const PADRAO = {
    percentualBp: 550,
    incluiNacional: true,
    componentes: ['base', 'por_km', 'minimo', 'cancelamento'],
    incluiPontosBase: false,
  };

  /** simularReajuste que só termina quando `resolvedores[i]` é chamado; guarda os sinais. */
  function adiada() {
    const sinais: AbortSignal[] = [];
    const resolvedores: ((r: Resultado<SimulacaoReajuste>) => void)[] = [];
    const simularReajuste: ClienteCentral['simularReajuste'] = (_corpo, sinal) =>
      new Promise((resolver, rejeitar) => {
        if (sinal !== undefined) {
          sinais.push(sinal);
          sinal.addEventListener('abort', () => {
            rejeitar(new DOMException('cancelada', 'AbortError'));
          });
        }
        resolvedores.push(resolver);
      });
    return { simularReajuste, sinais, resolvedores };
  }

  async function simularCom(percentual: string) {
    await digitarPercentual(percentual);
    await userEvent.click(botaoSimular());
  }

  test('padrão: o corpo exato (sem "todos" nem null), sem OTP; resumo, limite e tabela', async () => {
    const { simularReajuste, confirmarCodigo } = abrir();
    expect(statusDoBotao()).toHaveTextContent('');
    await simularCom('5,5');
    expect(await screen.findByText('4 regras no escopo; 4 mudariam de valor.')).toBeVisible();
    expect(simularReajuste).toHaveBeenCalledTimes(1);
    expect(simularReajuste).toHaveBeenCalledWith(PADRAO, expect.any(AbortSignal));
    expect(confirmarCodigo).not.toHaveBeenCalled();
    expect(statusDoBotao()).toHaveTextContent('Simulação pronta: 4 regras no escopo.');
    expect(botaoSimular()).toHaveTextContent('Simular de novo');
    expect(screen.getByText('+5,5% está dentro do limite vigente de 20%.')).toBeVisible();
    expect(screen.getByText('Limite vigente: 20%')).toBeVisible();
    // Antes do pedido não há limite copiado: sem a nota do pedido.
    expect(screen.queryByText(/limite registrado no pedido/)).not.toBeInTheDocument();
    const tabela = screen.getByRole('table', {
      name: 'Simulação do novo reajuste: valor atual e simulado de cada regra',
    });
    expect(within(tabela).getAllByRole('row')).toHaveLength(5);
    expect(screen.queryByText(/seria recusad/)).not.toBeInTheDocument();
    expect(textoDaTela()).not.toMatch(/00000000-|@|SC0/);
  });

  test('escolhas: listas ordenadas e regiões como escolhidas (D3), sem expandir em UFs', async () => {
    const { simularReajuste } = abrir();
    await userEvent.click(
      within(grupo('Tipos de parceiro')).getByRole('radio', { name: 'Escolher' }),
    );
    await userEvent.click(screen.getByRole('checkbox', { name: 'Mecânica' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Guincho' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Incluir a regra nacional' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Escolher UFs e regiões' }));
    await screen.findByRole('group', { name: 'Regiões inteiras' });
    await userEvent.click(screen.getByRole('checkbox', { name: 'Sul (PR, RS, SC)' }));
    await userEvent.click(within(grupo('UFs do Sudeste')).getByRole('checkbox', { name: 'SP' }));
    await userEvent.click(within(grupo('UFs do Nordeste')).getByRole('checkbox', { name: 'BA' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Comissão da plataforma' }));
    await simularCom('-3');
    await screen.findByText('4 regras no escopo; 4 mudariam de valor.');
    expect(simularReajuste).toHaveBeenCalledWith(
      {
        percentualBp: -300,
        tiposParceiro: ['guincho', 'mecanica'],
        ufs: ['BA', 'SP'],
        regioes: ['sul'],
        incluiNacional: false,
        componentes: ['base', 'por_km', 'minimo', 'cancelamento', 'comissao_plataforma'],
        incluiPontosBase: true,
      },
      expect.any(AbortSignal),
    );
  });

  test('acima do limite: a linha usa o percentual do CORPO simulado', async () => {
    abrir();
    await simularCom('30');
    expect(
      await screen.findByText(
        '+30% passa do limite vigente de 20%: o pedido vai exigir o motivo da exceção.',
      ),
    ).toBeVisible();
  });

  test.each([
    [
      '-20,01',
      2000,
      '-20,01% passa do limite vigente de 20%: o pedido vai exigir o motivo da exceção.',
    ],
    ['-20', 2000, '-20% está dentro do limite vigente de 20%.'],
    [
      '10,26',
      1025,
      '+10,26% passa do limite vigente de 10,25%: o pedido vai exigir o motivo da exceção.',
    ],
  ])('limite em inteiros: %s com %i pb', async (percentual, limite, texto) => {
    abrir({
      simularReajuste: () =>
        Promise.resolve(ok({ ...SIMULACAO_FICTICIA, limiteVariacaoBp: limite })),
    });
    await simularCom(percentual);
    expect(await screen.findByText(texto)).toBeVisible();
  });

  test('limite nulo: "Limite indisponível: o pedido não poderá ser confirmado agora."', async () => {
    abrir({
      simularReajuste: () => Promise.resolve(ok({ ...SIMULACAO_FICTICIA, limiteVariacaoBp: null })),
    });
    await simularCom('5');
    expect(
      await screen.findByText('Limite indisponível: o pedido não poderá ser confirmado agora.'),
    ).toBeVisible();
  });

  test.each([
    [
      'o percentual',
      async () => {
        await userEvent.type(campoPercentual(), '1');
      },
    ],
    [
      'o tipo de parceiro',
      async () => {
        await userEvent.click(
          within(grupo('Tipos de parceiro')).getByRole('radio', { name: 'Escolher' }),
        );
      },
    ],
    [
      'o serviço',
      async () => {
        await userEvent.click(within(grupo('Serviços')).getByRole('radio', { name: 'Escolher' }));
      },
    ],
    [
      'a regra nacional',
      async () => {
        await userEvent.click(screen.getByRole('checkbox', { name: 'Incluir a regra nacional' }));
      },
    ],
    [
      'a abrangência',
      async () => {
        await userEvent.click(screen.getByRole('radio', { name: 'Escolher UFs e regiões' }));
      },
    ],
    [
      'um componente',
      async () => {
        await userEvent.click(screen.getByRole('checkbox', { name: 'Mínimo' }));
      },
    ],
    [
      'os pontos-base',
      async () => {
        await userEvent.click(
          screen.getByRole('checkbox', { name: 'Incluir valores em pontos-base' }),
        );
      },
    ],
  ])('mudar %s descarta o resultado e pede nova simulação', async (_nome, mudar) => {
    const { simularReajuste } = abrir();
    await simularCom('5');
    await screen.findByText('4 regras no escopo; 4 mudariam de valor.');
    await mudar();
    expect(resultado()).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(statusDoBotao()).toHaveTextContent('O escopo mudou: simule de novo.');
    expect(simularReajuste).toHaveBeenCalledTimes(1);
  });

  test('mudar durante a simulação cancela a chamada; a resposta tardia é ignorada', async () => {
    const adiado = adiada();
    abrir({ simularReajuste: adiado.simularReajuste });
    await simularCom('5');
    expect(statusDoBotao()).toHaveTextContent('Simulando…');
    expect(adiado.sinais[0]?.aborted).toBe(false);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Mínimo' }));
    expect(adiado.sinais[0]?.aborted).toBe(true);
    adiado.resolvedores[0]?.(ok(SIMULACAO_FICTICIA));
    await waitFor(() => {
      expect(statusDoBotao()).toHaveTextContent('O escopo mudou: simule de novo.');
    });
    expect(resultado()).not.toBeInTheDocument();
  });

  test('"Simulando…" em role=status; o botão fica aria-disabled e não chama de novo', async () => {
    const adiado = adiada();
    const { simularReajuste } = abrir({ simularReajuste: adiado.simularReajuste });
    await simularCom('5');
    expect(statusDoBotao()).toHaveAttribute('role', 'status');
    expect(statusDoBotao()).toHaveTextContent('Simulando…');
    expect(botaoSimular()).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(botaoSimular());
    expect(simularReajuste).toHaveBeenCalledTimes(1);
    adiado.resolvedores[0]?.(ok(SIMULACAO_FICTICIA));
    expect(await screen.findByText('Simulação pronta: 4 regras no escopo.')).toBeVisible();
    expect(botaoSimular()).toHaveAttribute('aria-disabled', 'false');
  });

  test('"Simular de novo" com o mesmo escopo: nova chamada e o novo resultado', async () => {
    let vez = 0;
    const { simularReajuste } = abrir({
      simularReajuste: () => {
        vez += 1;
        return Promise.resolve(
          ok(
            vez === 1
              ? SIMULACAO_FICTICIA
              : { limiteVariacaoBp: 2500, itens: [itemSimulacaoFicticio(1)] },
          ),
        );
      },
    });
    await simularCom('5');
    await screen.findByText('4 regras no escopo; 4 mudariam de valor.');
    await userEvent.click(botaoSimular());
    expect(await screen.findByText('1 regra no escopo; 1 mudaria de valor.')).toBeVisible();
    expect(simularReajuste).toHaveBeenCalledTimes(2);
    expect(screen.getByText('+5% está dentro do limite vigente de 25%.')).toBeVisible();
  });

  test('escopo vazio: "0 regras", aviso do PEDIDO por extenso e sem tabela', async () => {
    abrir({ simularReajuste: () => Promise.resolve(ok({ limiteVariacaoBp: 2000, itens: [] })) });
    await simularCom('5');
    const titulo = await screen.findByText('O pedido seria recusado agora');
    expect(titulo.nextElementSibling?.textContent).toBe(
      'Se fosse pedido agora, seria recusado: nenhuma regra vigente está no escopo.',
    );
    expect(screen.getByText('0 regras no escopo; 0 mudariam de valor.')).toBeVisible();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByText('A aprovação seria recusada agora')).not.toBeInTheDocument();
  });

  test.each([
    [{ status: 422, codigo: 'dados_invalidos' }, 'Dados inválidos. Confira e tente de novo.'],
    [{ status: 403, codigo: 'acesso_negado' }, 'Você não tem acesso a isto.'],
    [
      { status: 429, codigo: 'limite_excedido', esperaSegundos: 7 },
      'Muitas tentativas. Tente de novo em 7 s.',
    ],
  ] as const)('erro %o: o texto do catálogo e "Tentar de novo"', async (erro, texto) => {
    let vez = 0;
    const { simularReajuste } = abrir({
      simularReajuste: () => {
        vez += 1;
        return Promise.resolve(vez === 1 ? falha({ ...erro }) : ok(SIMULACAO_FICTICIA));
      },
    });
    await simularCom('5');
    expect(await screen.findByText(texto)).toBeVisible();
    expect(statusDoBotao()).toHaveTextContent('');
    expect(textoDaTela()).not.toMatch(
      /dados_invalidos|acesso_negado|limite_excedido|Mensagem da API/,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('4 regras no escopo; 4 mudariam de valor.')).toBeVisible();
    expect(simularReajuste).toHaveBeenCalledTimes(2);
  });

  test('1.180 regras: as primeiras 50 e o botão para todas', async () => {
    const itens = Array.from({ length: 1180 }, (_, i) => itemSimulacaoFicticio(i));
    abrir({ simularReajuste: () => Promise.resolve(ok({ limiteVariacaoBp: 2000, itens })) });
    await simularCom('5');
    expect(await screen.findByText('Mostrando 50 de 1180 regras.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Mostrar todas as 1180 regras' })).toBeVisible();
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(51);
  });

  test('sair da página durante a simulação cancela a chamada', async () => {
    const adiado = adiada();
    const { unmount } = abrir({ simularReajuste: adiado.simularReajuste });
    await simularCom('5');
    unmount();
    expect(adiado.sinais[0]?.aborted).toBe(true);
  });

  test('nada no storage depois de simular', async () => {
    abrir();
    await simularCom('7,5');
    await screen.findByText('4 regras no escopo; 4 mudariam de valor.');
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  test('sem violações do axe com o resultado e com a recusa', async () => {
    const { container } = abrir({
      simularReajuste: () =>
        Promise.resolve(
          ok({
            limiteVariacaoBp: 2000,
            itens: [itemSimulacaoFicticio(1, { problema: 'sem_alteracao', valorNovo: 8000 })],
          }),
        ),
    });
    await simularCom('5');
    await screen.findByText('O pedido seria recusado agora');
    expect(await axe(container)).toHaveNoViolations();
  });
});
