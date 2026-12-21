import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, type MockInstance, test, vi } from 'vitest';
import { axe } from 'vitest-axe';
import {
  euCom,
  type PerfilPermissao,
  REAJUSTE_ABERTO_DETALHE_FICTICIO,
  REAJUSTE_APROVADO_DETALHE_FICTICIO,
  itemSimulacaoFicticio,
  regrasReajustadasFicticias,
  SIMULACAO_FICTICIA,
  uuidFicticio,
} from '../../testes/central.ts';
import { local } from '../../testes/detalheOperador.tsx';
import { Local } from '../../testes/RotasDetalhe.tsx';
import { clienteCentralFalso, liberado, sessaoCentralFalsa } from '../../testes/sessaoCentral.tsx';
import type { ClienteCentral, Resultado } from '../api/cliente.ts';
import type { ErroCentral } from '../api/erros.ts';
import type { ReajusteDetalhe as Lote, SimulacaoReajuste } from '../api/tipos.ts';
import { ContextoSessaoCentral } from '../autenticacao/contexto.ts';
import type { ResultadoConfirmacao } from '../autenticacao/tipos.ts';
import { itemMenu } from '../menu.ts';
import { ExigePermissao } from './ExigePermissao.tsx';
import { REGRAS_VISIVEIS, ReajusteDetalhe } from './ReajusteDetalhe.tsx';

// Detalhe do lote de reajuste (etapa 9-2a, só leitura). Tudo fictício.
const ok = <T,>(valor: T): Resultado<T> => ({ ok: true, valor });
const falha = (erro: ErroCentral): Resultado<never> => ({ ok: false, erro });
const EU_ID = uuidFicticio(0xe0);
const ABERTO = REAJUSTE_ABERTO_DETALHE_FICTICIO;
const APROVADO = REAJUSTE_APROVADO_DETALHE_FICTICIO;

function abrir({
  perfil = 'solicitarReajuste',
  id = ABERTO.id,
  reajuste,
  simularLote,
}: {
  perfil?: PerfilPermissao;
  id?: string;
  reajuste?: ClienteCentral['reajuste'];
  simularLote?: ClienteCentral['simularLote'];
} = {}) {
  const fReajuste = vi.fn<ClienteCentral['reajuste']>(
    reajuste ?? (() => Promise.resolve(ok(ABERTO))),
  );
  const fSimular = vi.fn<ClienteCentral['simularLote']>(
    simularLote ?? (() => Promise.resolve(ok(SIMULACAO_FICTICIA))),
  );
  const confirmarCodigo = vi.fn(() => Promise.resolve<ResultadoConfirmacao>('confirmado'));
  const cliente = clienteCentralFalso({ reajuste: fReajuste, simularLote: fSimular });
  const sessao = sessaoCentralFalsa({
    acesso: liberado({ ...euCom(perfil), operadorId: EU_ID }),
    cliente,
    confirmarCodigo,
  });
  const resultado = render(
    <ContextoSessaoCentral value={sessao}>
      <MemoryRouter initialEntries={[`/central/reajustes/${id}`]}>
        <Routes>
          <Route
            path="central/reajustes/:id"
            element={
              <ExigePermissao item={itemMenu('reajustes')}>
                <ReajusteDetalhe />
              </ExigePermissao>
            }
          />
          <Route path="central/reajustes" element={<p>lista</p>} />
        </Routes>
        <Local />
      </MemoryRouter>
    </ContextoSessaoCentral>,
  );
  return { ...resultado, reajuste: fReajuste, simularLote: fSimular, confirmarCodigo };
}

const dados = () => screen.findByRole('heading', { level: 2, name: /^Reajuste de / });
/** O texto do <dd> que segue o <dt> com este rótulo. */
const campo = (rotulo: string) => {
  const dt = [...document.querySelectorAll('dt')].find((x) => x.textContent === rotulo);
  if (dt === undefined) throw new Error(`sem o campo ${rotulo}`);
  let dd = dt.nextElementSibling;
  while (dd !== null && dd.tagName !== 'DD') dd = dd.nextElementSibling;
  if (dd === null) throw new Error(`sem o valor de ${rotulo}`);
  return dd as HTMLElement;
};
const rotulos = () => [...document.querySelectorAll('dt')].map((x) => x.textContent);
/** O texto da página, sem o <Local /> do teste (que mostra o caminho, com o id). */
const textoDaTela = () =>
  [...document.body.querySelectorAll('h1, a, dl, h2, p:not([data-testid="local"]), table, button')]
    .map((x) => x.textContent)
    .join(' ');
const linhasDeDados = () => within(screen.getByRole('table')).getAllByRole('row').slice(1);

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

describe('carga', () => {
  test('busca pelo id em minúsculas; o foco vai ao título dos dados; o título da página', async () => {
    const { reajuste } = abrir({ id: ABERTO.id.toUpperCase() });
    expect(screen.getByRole('heading', { level: 1, name: 'Reajuste' })).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('Carregando reajuste…');
    const titulo = await dados();
    expect(titulo).toHaveTextContent('Reajuste de +30%');
    // O foco vem de um efeito, depois do render: espera, como no detalhe do pedido (8d-2).
    await waitFor(() => {
      expect(titulo).toHaveFocus();
    });
    expect(reajuste).toHaveBeenCalledWith(ABERTO.id, expect.any(AbortSignal));
    await waitFor(() => {
      expect(document.title).toBe('Reajuste · Safety Car');
    });
  });

  test('"Voltar para os reajustes" leva à 1ª página da lista', async () => {
    abrir();
    await dados();
    await userEvent.click(screen.getByRole('link', { name: 'Voltar para os reajustes' }));
    expect(local()).toBe('/central/reajustes?pagina=1');
  });

  test.each(['nao-e-uuid', '123', `${uuidFicticio(1)}x`])(
    'id fora do formato (%j): "Reajuste não encontrado." sem chamar a API',
    (id) => {
      const { reajuste } = abrir({ id });
      expect(screen.getByText('Reajuste não encontrado.')).toBeVisible();
      expect(reajuste).not.toHaveBeenCalled();
    },
  );

  test('404 da API: o mesmo "Reajuste não encontrado.", sem "Tentar de novo"', async () => {
    abrir({
      reajuste: () => Promise.resolve(falha({ status: 404, codigo: 'nao_encontrado' })),
    });
    expect(await screen.findByText('Reajuste não encontrado.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Tentar de novo' })).not.toBeInTheDocument();
  });

  test('outro erro: o texto do catálogo e "Tentar de novo" busca de novo', async () => {
    let vez = 0;
    const { reajuste } = abrir({
      reajuste: () => {
        vez += 1;
        return Promise.resolve(
          vez === 1 ? falha({ status: 200, codigo: 'resposta_invalida' }) : ok(ABERTO),
        );
      },
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }));
    await dados();
    expect(reajuste).toHaveBeenCalledTimes(2);
  });
});

describe('dados do lote', () => {
  test('em aberto: percentual, situação, escopo, limite copiado acima do limite, motivos e pessoa', async () => {
    abrir();
    await dados();
    expect(campo('Percentual')).toHaveTextContent('+30%');
    expect(campo('Situação')).toHaveTextContent('Em aberto');
    expect(campo('Tipos de parceiro')).toHaveTextContent('Mecânica');
    expect(campo('Serviços')).toHaveTextContent('Carga e troca de bateria');
    expect(campo('Abrangência')).toHaveTextContent(
      'Regra nacional + todas as UFs com regra própria',
    );
    expect(campo('Componentes')).toHaveTextContent('Base, Por km, Mínimo, Cancelamento');
    // O limite copiado no pedido (20%), não o vigente; +30% passou dele.
    expect(campo('Limite de variação no pedido')).toHaveTextContent(
      '20%; o pedido passou do limite',
    );
    expect(campo('Pedido em')).toHaveTextContent(/^\d{2}\/12\/2026 \d{2}:\d{2}$/);
    expect(campo('Pedido por')).toHaveTextContent('Outra pessoa');
    expect(campo('Motivo do pedido')).toHaveTextContent('Motivo fictício do pedido');
    expect(campo('Motivo da exceção')).toHaveTextContent('Exceção fictícia acima do limite');
    expect(campo('Índice de referência')).toHaveTextContent('—');
    // Sem decisão: nada de "Decidido por", nem regras.
    expect(rotulos()).not.toContain('Decidido por');
    expect(rotulos()).not.toContain('Começou a valer em');
    expect(screen.queryByRole('heading', { name: 'Regras reajustadas' })).not.toBeInTheDocument();
    // Só o botão da simulação (9-2b); a decisão chega na 9-4.
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Simular com as regras de agora',
    ]);
  });

  test('dentro do limite: só o limite; limite nulo: "Sem limite registrado"; lote antigo', async () => {
    const dentro: Lote = { ...ABERTO, percentualBp: -1500, motivoExcecao: null };
    const { unmount } = abrir({ reajuste: () => Promise.resolve(ok(dentro)) });
    await dados();
    expect(campo('Percentual')).toHaveTextContent('-15%');
    expect(campo('Limite de variação no pedido').textContent).toBe('20%');
    expect(campo('Motivo da exceção')).toHaveTextContent('—');
    unmount();

    const antigo: Lote = { ...ABERTO, percentualBp: null, limiteBpNaCriacao: null };
    abrir({ reajuste: () => Promise.resolve(ok(antigo)) });
    expect(await dados()).toHaveTextContent('Reajuste de Lote antigo, sem percentual');
    expect(campo('Limite de variação no pedido').textContent).toBe('Sem limite registrado');
  });

  test('motivos são TEXTO: marcação aparece escrita, nunca interpretada', async () => {
    const comMarcacao: Lote = {
      ...ABERTO,
      motivo: '<b>negrito</b>\nsegunda linha',
      motivoExcecao: '<img src=x onerror=alert(1)>',
      indiceReferencia: '<i>índice</i>',
    };
    abrir({ reajuste: () => Promise.resolve(ok(comMarcacao)) });
    await dados();
    expect(campo('Motivo do pedido').textContent).toBe('<b>negrito</b>\nsegunda linha');
    expect(campo('Motivo do pedido')).toHaveClass('whitespace-pre-wrap');
    expect(campo('Motivo da exceção').textContent).toBe('<img src=x onerror=alert(1)>');
    expect(campo('Índice de referência').textContent).toBe('<i>índice</i>');
    expect(document.querySelector('dd b, dd img, dd i')).toBeNull();
  });

  test.each([
    ['rejeitado', 'Rejeitado'],
    ['cancelado', 'Cancelado'],
  ] as const)('%s: a decisão (por, em, motivo), sem regras', async (situacao, rotulo) => {
    const decidido: Lote = {
      ...ABERTO,
      situacao,
      decididoPor: EU_ID,
      decididoEm: '2026-12-02T12:00:00.000Z',
      motivoDecisao: null,
    };
    abrir({ reajuste: () => Promise.resolve(ok(decidido)) });
    await dados();
    expect(campo('Situação')).toHaveTextContent(rotulo);
    expect(campo('Decidido por')).toHaveTextContent('Você');
    expect(campo('Decidido em')).toHaveTextContent(/^\d{2}\/12\/2026 \d{2}:\d{2}$/);
    expect(campo('Motivo da decisão')).toHaveTextContent('—');
    expect(rotulos()).not.toContain('Começou a valer em');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  test('pessoas: "Ver operador" só com conceder_permissao, com nome acessível próprio', async () => {
    abrir({ perfil: 'todas', reajuste: () => Promise.resolve(ok(APROVADO)) });
    await dados();
    expect(
      within(campo('Pedido por')).getByRole('link', { name: 'Ver operador que fez o pedido' }),
    ).toHaveAttribute('href', `/central/operadores/${APROVADO.solicitadoPor}`);
    // Quem decidiu foi o próprio operador logado.
    expect(campo('Decidido por')).toHaveTextContent('Você');
    expect(within(campo('Decidido por')).queryByRole('link')).not.toBeInTheDocument();
  });
});

describe('regras reajustadas (aprovado)', () => {
  test('dados da aprovação e a tabela antes → depois, na unidade de cada regra', async () => {
    abrir({ reajuste: () => Promise.resolve(ok(APROVADO)) });
    await dados();
    expect(campo('Começou a valer em')).toHaveTextContent(/^\d{2}\/12\/2026 \d{2}:\d{2}$/);
    expect(campo('Regras reajustadas').textContent).toBe('12');
    expect(campo('Motivo da decisão')).toHaveTextContent('Motivo fictício da decisão');
    expect(campo('Índice de referência')).toHaveTextContent('Índice fictício');
    expect(screen.getByRole('heading', { level: 2, name: 'Regras reajustadas' })).toBeVisible();
    expect(screen.getByText('2 regras.')).toBeVisible();
    expect(
      within(screen.getByRole('table'))
        .getAllByRole('columnheader')
        .map((c) => c.textContent),
    ).toEqual(['Tipo de parceiro', 'Serviço', 'Abrangência', 'Componente', 'Antes', 'Depois']);
    expect(linhasDeDados().map((tr) => [...tr.children].map((c) => c.textContent))).toEqual([
      ['Guincho', 'Guincho leve', 'Nacional', 'Base', 'R$ 150,00', 'R$ 165,00'],
      ['Guincho', 'Guincho leve', 'SP', 'Por km', 'R$ 5,00/km', 'R$ 5,50/km'],
    ]);
    // Até 50 regras, sem o botão.
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(textoDaTela()).not.toMatch(/00000000-|@|por_km|centavos|guincho_leve/);
  });

  test('aprovado sem regras na resposta: "Nenhuma regra registrada."', async () => {
    abrir({ reajuste: () => Promise.resolve(ok({ ...APROVADO, regras: [] })) });
    await dados();
    expect(screen.getByText('Nenhuma regra registrada.')).toBeVisible();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  test('1.180 regras: as primeiras 50, "Mostrar todas as 1180 regras", foco no botão; e de volta', async () => {
    const regras = regrasReajustadasFicticias(1180);
    abrir({
      reajuste: () => Promise.resolve(ok({ ...APROVADO, regrasAfetadas: 1180, regras })),
    });
    await dados();
    expect(linhasDeDados()).toHaveLength(REGRAS_VISIVEIS);
    expect(screen.getByText('Mostrando 50 de 1180 regras.')).toBeVisible();
    const botao = screen.getByRole('button', { name: 'Mostrar todas as 1180 regras' });
    expect(botao).toHaveAttribute('aria-expanded', 'false');
    expect(botao).toHaveAttribute('aria-controls', screen.getByRole('table').id);

    const inicio = performance.now();
    await userEvent.click(botao);
    await waitFor(() => {
      expect(linhasDeDados()).toHaveLength(1180);
    });
    // Medido na 9-2a (jsdom): de ~290 a ~315 ms para as 1180 linhas. Folga ampla, só contra
    // um render que trave; não é a medida do navegador.
    expect(performance.now() - inicio).toBeLessThan(10_000);
    expect(screen.getByText('1180 regras.')).toBeVisible();
    const deVolta = screen.getByRole('button', { name: 'Mostrar só as primeiras 50' });
    expect(deVolta).toHaveFocus();
    expect(deVolta).toHaveAttribute('aria-expanded', 'true');

    await userEvent.click(deVolta);
    expect(linhasDeDados()).toHaveLength(REGRAS_VISIVEIS);
    expect(screen.getByRole('button', { name: 'Mostrar todas as 1180 regras' })).toHaveFocus();
  });

  test('exatamente 50 regras: todas, sem o botão', async () => {
    abrir({
      reajuste: () =>
        Promise.resolve(ok({ ...APROVADO, regras: regrasReajustadasFicticias(REGRAS_VISIVEIS) })),
    });
    await dados();
    expect(linhasDeDados()).toHaveLength(REGRAS_VISIVEIS);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('simulação do lote em aberto (etapa 9-2b)', () => {
  const botaoSimular = () =>
    screen.getByRole('button', { name: /^Simular (com as regras de agora|de novo)$/ });
  const statusSimulacao = () =>
    within(screen.getByRole('region', { name: 'Simulação com as regras de agora' })).getByRole(
      'status',
    );
  /** simularLote que só termina quando `resolver` é chamado; guarda o sinal recebido. */
  function adiada() {
    const sinais: AbortSignal[] = [];
    const resolvedores: ((r: Resultado<SimulacaoReajuste>) => void)[] = [];
    const simularLote: ClienteCentral['simularLote'] = (_id, sinal) =>
      new Promise((resolver, rejeitar) => {
        if (sinal !== undefined) {
          sinais.push(sinal);
          sinal.addEventListener('abort', () => {
            rejeitar(new DOMException('cancelada', 'AbortError'));
          });
        }
        resolvedores.push(resolver);
      });
    return { simularLote, sinais, resolvedores };
  }

  test('nada é chamado ao abrir; o clique simula, sem OTP; o resultado e "Simular de novo"', async () => {
    const { simularLote, confirmarCodigo } = abrir();
    await dados();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Simulação com as regras de agora' }),
    ).toBeVisible();
    expect(simularLote).not.toHaveBeenCalled();
    expect(statusSimulacao()).toHaveTextContent('');

    await userEvent.click(botaoSimular());
    expect(await screen.findByText('4 regras no escopo; 4 mudariam de valor.')).toBeVisible();
    expect(simularLote).toHaveBeenCalledTimes(1);
    expect(simularLote).toHaveBeenCalledWith(ABERTO.id, expect.any(AbortSignal));
    expect(confirmarCodigo).not.toHaveBeenCalled();
    expect(statusSimulacao()).toHaveTextContent('Simulação pronta: 4 regras no escopo.');
    expect(botaoSimular()).toHaveTextContent('Simular de novo');
    expect(botaoSimular()).toHaveFocus();
    // Limite vigente informativo e o do pedido, que vale na aprovação.
    expect(screen.getByText('Limite vigente: 20%')).toBeVisible();
    expect(
      screen.getByText('Só para informação: a aprovação usa o limite registrado no pedido (20%).'),
    ).toBeVisible();
    const tabela = screen.getByRole('table', {
      name: 'Simulação do reajuste: valor atual e simulado de cada regra',
    });
    expect(within(tabela).getAllByRole('row')).toHaveLength(5);
    expect(screen.queryByText('A aprovação seria recusada agora')).not.toBeInTheDocument();
    expect(textoDaTela()).not.toMatch(/00000000-|@|_|SC0/);
  });

  test('"Simulando…" em role="status"; durante a carga o botão fica aria-disabled e não chama de novo', async () => {
    const adiado = adiada();
    const { simularLote } = abrir({ simularLote: adiado.simularLote });
    await dados();
    await userEvent.click(botaoSimular());
    expect(statusSimulacao()).toHaveTextContent('Simulando…');
    expect(botaoSimular()).toHaveAttribute('aria-disabled', 'true');
    expect(botaoSimular()).toHaveTextContent('Simular com as regras de agora');
    await userEvent.click(botaoSimular());
    expect(simularLote).toHaveBeenCalledTimes(1);

    adiado.resolvedores[0]?.(ok(SIMULACAO_FICTICIA));
    expect(await screen.findByText('Simulação pronta: 4 regras no escopo.')).toBeVisible();
    expect(botaoSimular()).toHaveAttribute('aria-disabled', 'false');
  });

  test('"Simular de novo": nova chamada, o resultado antigo some e o novo o substitui', async () => {
    const adiado = adiada();
    const { simularLote } = abrir({ simularLote: adiado.simularLote });
    await dados();
    await userEvent.click(botaoSimular());
    adiado.resolvedores[0]?.(ok(SIMULACAO_FICTICIA));
    await screen.findByText('4 regras no escopo; 4 mudariam de valor.');

    await userEvent.click(botaoSimular());
    expect(simularLote).toHaveBeenCalledTimes(2);
    expect(statusSimulacao()).toHaveTextContent('Simulando…');
    expect(botaoSimular()).toHaveTextContent('Simular de novo');
    expect(screen.queryByText('4 regras no escopo; 4 mudariam de valor.')).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();

    const uma = { limiteVariacaoBp: 2500, itens: [itemSimulacaoFicticio(1)] };
    adiado.resolvedores[1]?.(ok(uma));
    expect(await screen.findByText('1 regra no escopo; 1 mudaria de valor.')).toBeVisible();
    expect(screen.getByText('Limite vigente: 25%')).toBeVisible();
  });

  test('sair da página durante a simulação cancela a chamada', async () => {
    const adiado = adiada();
    const { unmount } = abrir({ simularLote: adiado.simularLote });
    await dados();
    await userEvent.click(botaoSimular());
    expect(adiado.sinais[0]?.aborted).toBe(false);
    unmount();
    expect(adiado.sinais[0]?.aborted).toBe(true);
  });

  test('erro: o texto do catálogo (nunca o código) e "Tentar de novo" simula de novo', async () => {
    let vez = 0;
    const { simularLote } = abrir({
      simularLote: () => {
        vez += 1;
        return Promise.resolve(
          vez === 1 ? falha({ status: null, codigo: 'rede' }) : ok(SIMULACAO_FICTICIA),
        );
      },
    });
    await dados();
    await userEvent.click(botaoSimular());
    expect(
      await screen.findByText('A Central está indisponível no momento. Tente de novo.'),
    ).toBeVisible();
    expect(statusSimulacao()).toHaveTextContent('');
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('4 regras no escopo; 4 mudariam de valor.')).toBeVisible();
    expect(simularLote).toHaveBeenCalledTimes(2);
  });

  test('403 na simulação: o texto uniforme de acesso', async () => {
    abrir({
      simularLote: () => Promise.resolve(falha({ status: 403, codigo: 'acesso_negado' })),
    });
    await dados();
    await userEvent.click(botaoSimular());
    expect(await screen.findByText('Você não tem acesso a isto.')).toBeVisible();
  });

  test('com problemas: resumo, aviso da recusa por extenso e só as linhas com problema', async () => {
    const itens = [
      itemSimulacaoFicticio(1),
      itemSimulacaoFicticio(2, {
        uf: 'SP',
        situacao: 'a_definir',
        valorAtual: 0,
        valorNovo: 0,
        problema: 'a_definir',
      }),
    ];
    abrir({ simularLote: () => Promise.resolve(ok({ limiteVariacaoBp: null, itens })) });
    await dados();
    await userEvent.click(botaoSimular());
    expect(await screen.findByText('2 regras no escopo; 1 mudaria de valor.')).toBeVisible();
    expect(screen.getByText('Valor ainda a definir: 1 regra')).toBeVisible();
    expect(
      screen.getByText(
        'Se fosse aprovado agora, o pedido seria recusado: há valores ainda a definir.',
      ),
    ).toBeVisible();
    expect(screen.getByText('Limite vigente: indisponível')).toBeVisible();
    const linhas = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(linhas.map((tr) => [...tr.children].map((c) => c.textContent))).toEqual([
      [
        'Mecânica',
        'Carga e troca de bateria',
        'SP',
        'Base',
        'A definir',
        '—',
        'Valor ainda a definir',
      ],
    ]);
    expect(textoDaTela()).not.toMatch(/00000000-|a_definir|valor_a_definir|SC013/);
  });

  test('escopo vazio: o resumo e o aviso, sem tabela', async () => {
    abrir({ simularLote: () => Promise.resolve(ok({ limiteVariacaoBp: 2000, itens: [] })) });
    await dados();
    await userEvent.click(botaoSimular());
    expect(await screen.findByText('0 regras no escopo; 0 mudariam de valor.')).toBeVisible();
    expect(
      screen.getByText(
        'Se fosse aprovado agora, o pedido seria recusado: nenhuma regra vigente está no escopo.',
      ),
    ).toBeVisible();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  test.each(['aprovado', 'rejeitado', 'cancelado'] as const)(
    '%s: sem a seção de simulação',
    async (situacao) => {
      const lote: Lote =
        situacao === 'aprovado'
          ? APROVADO
          : { ...ABERTO, situacao, decididoPor: EU_ID, decididoEm: '2026-12-02T12:00:00.000Z' };
      const { simularLote } = abrir({ reajuste: () => Promise.resolve(ok(lote)) });
      await dados();
      expect(
        screen.queryByRole('heading', { name: 'Simulação com as regras de agora' }),
      ).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Simular/ })).not.toBeInTheDocument();
      expect(simularLote).not.toHaveBeenCalled();
    },
  );

  test.each(['solicitarReajuste', 'aprovarReajuste'] as const)(
    '%s: pode simular',
    async (perfil) => {
      abrir({ perfil });
      await dados();
      await userEvent.click(botaoSimular());
      expect(await screen.findByText('4 regras no escopo; 4 mudariam de valor.')).toBeVisible();
    },
  );
});

describe('guarda e acessibilidade', () => {
  test.each(['nenhuma', 'conceder', 'administrarParametros', 'aprovarParametro'] as const)(
    'sem permissão de reajuste (%s): "Acesso restrito" e nenhuma chamada',
    (perfil) => {
      const { reajuste } = abrir({ perfil });
      expect(screen.getByRole('heading', { level: 1, name: 'Acesso restrito' })).toBeVisible();
      expect(reajuste).not.toHaveBeenCalled();
    },
  );

  test.each(['solicitarReajuste', 'aprovarReajuste'] as const)(
    '%s: vê o detalhe',
    async (perfil) => {
      abrir({ perfil });
      expect(await dados()).toBeVisible();
    },
  );

  test('sem violações do axe (em aberto, com a simulação pronta, e aprovado com o botão)', async () => {
    const { container, unmount } = abrir();
    await dados();
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.click(screen.getByRole('button', { name: 'Simular com as regras de agora' }));
    await screen.findByText('4 regras no escopo; 4 mudariam de valor.');
    expect(await axe(container)).toHaveNoViolations();
    unmount();
    const aprovado = abrir({
      reajuste: () => Promise.resolve(ok({ ...APROVADO, regras: regrasReajustadasFicticias(60) })),
    });
    await dados();
    expect(await axe(aprovado.container)).toHaveNoViolations();
  });
});
