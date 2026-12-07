import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { CATALOGO_COMPLETO_FICTICIO } from '../../testes/central.ts';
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
import type { OperadorDetalhe } from '../api/tipos.ts';
import type { ResultadoConfirmacao, SessaoCentral } from '../autenticacao/tipos.ts';

// Desativar e ativar operador (etapa 7a). Tudo fictício.
const MOTIVO = 'Motivo fictício de teste da situação';
const ID = ALVO.id;
const sucesso: ClienteCentral['definirOperadorAtivo'] = () =>
  Promise.resolve<Resultado<undefined>>(ok(undefined));

/** Inativo, com vigentes NÃO efetivas: uma sensível, uma comum e uma de permissão inativa. */
const INATIVO: OperadorDetalhe = {
  ...ALVO,
  ativo: false,
  permissoes: [
    vigente('analisar_cadastros', false, false),
    vigente('aprovar_reajuste_taxa', true, false),
    vigente('permissao_inativa', false, false),
  ],
};
const CATALOGO_COM_INATIVA = [
  ...CATALOGO_COMPLETO_FICTICIO,
  {
    codigo: 'permissao_inativa',
    nome: 'Permissão inativa',
    descricao: null,
    sensivel: false,
    ativo: false,
  },
];

function abrir(
  opcoes: Parameters<typeof abrirDetalhe>[0] & {
    definir?: ClienteCentral['definirOperadorAtivo'];
  } = {},
) {
  const definirOperadorAtivo = vi.fn(opcoes.definir ?? sucesso);
  const aberto = abrirDetalhe({
    ...opcoes,
    cliente: {
      definirOperadorAtivo,
      catalogo: () => Promise.resolve(ok(CATALOGO_COM_INATIVA)),
      ...opcoes.cliente,
    },
  });
  return { ...aberto, definirOperadorAtivo };
}

async function revisar(acao: 'Desativar operador' | 'Ativar operador', motivo = MOTIVO) {
  await userEvent.click(await screen.findByRole('button', { name: acao }));
  await userEvent.type(screen.getByLabelText('Motivo'), motivo);
  await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
  await screen.findByRole('heading', {
    name: acao === 'Ativar operador' ? 'Revisar a ativação' : 'Revisar a desativação',
  });
}

let gravacoes: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  gravacoes = vi.spyOn(Storage.prototype, 'setItem');
});
afterEach(() => {
  conferirQueOMotivoNaoVazou(MOTIVO, gravacoes);
});

describe('seção "Situação do operador"', () => {
  test('operador ativo: explica o corte na Central e oferece "Desativar operador"', async () => {
    abrir();
    expect(
      await screen.findByRole('heading', { name: 'Situação do operador' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/O corte é na Central: o acesso ao Keycloak não muda/),
    ).toBeInTheDocument();
    expect(screen.getByText(/diferente do status da conta do usuário/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Desativar operador' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ativar operador' })).not.toBeInTheDocument();
  });

  test('operador inativo: "Ativar operador"', async () => {
    abrir({ detalhe: INATIVO });
    expect(await screen.findByRole('button', { name: 'Ativar operador' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Desativar operador' })).not.toBeInTheDocument();
  });

  test('o próprio operador logado: a seção NÃO aparece (o banco recusaria, SC017)', async () => {
    abrir({ ehVoce: true });
    expect(await screen.findByText('Você')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Situação do operador' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /operador$/ })).not.toBeInTheDocument();
  });
});

describe('desativar', () => {
  test('revisão: foco, as permissões que deixam de valer e o aviso de "Administrar permissões"', async () => {
    abrir();
    await userEvent.click(await screen.findByRole('button', { name: 'Desativar operador' }));
    expect(screen.getByRole('heading', { name: 'Desativar operador' })).toHaveFocus();
    await userEvent.type(screen.getByLabelText('Motivo'), MOTIVO);
    await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(screen.getByRole('heading', { name: 'Revisar a desativação' })).toHaveFocus();
    expect(
      screen.getByText(
        'Analisar cadastros, Aprovar reajuste de taxas (sensível), Administrar permissões (sensível)',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Atenção: administrar permissões')).toBeInTheDocument();
    expect(
      screen.getByText(/O acesso ao Keycloak não muda/, { selector: 'p.text-sm.text-texto' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  test('sucesso: um envio (ativo=false), aviso, detalhe recarregado, motivo some', async () => {
    const { definirOperadorAtivo, operador, sessao } = abrir();
    await revisar('Desativar operador', `  ${MOTIVO}  `);
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e desativar' }));
    expect(await screen.findByText('Operador desativado.')).toBeInTheDocument();
    expect(definirOperadorAtivo).toHaveBeenCalledWith(ID, false, { motivo: MOTIVO });
    await waitFor(() => {
      expect(operador).toHaveBeenCalledTimes(2);
    });
    // Só a revogação recarrega o /eu.
    expect(sessao.recarregar).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain(MOTIVO);
  });

  test.each([
    [
      { status: 409, codigo: 'ultimo_titular' },
      'Não é possível desativar: este operador é o único com "Administrar permissões" valendo.',
    ],
    [
      { status: 403, codigo: 'acao_sobre_si_mesmo' },
      'Você não pode desativar o próprio cadastro de operador.',
    ],
    [
      { status: 429, codigo: 'limite_excedido', esperaSegundos: 12 },
      'Muitas tentativas. Tente de novo em 12 s.',
    ],
  ] as [ErroCentral, string][])('erro %j: texto da ação, no painel', async (erro, texto) => {
    const { operador } = abrir({ definir: () => Promise.resolve(falha(erro)) });
    await revisar('Desativar operador');
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e desativar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(texto);
    expect(operador).toHaveBeenCalledOnce();
    expect(avisosDinamicos()).not.toContain(MOTIVO);
  });

  test('409 situacao_ja_aplicada: texto da ação no detalhe, que é recarregado', async () => {
    const { operador } = abrir({
      definir: () => Promise.resolve(falha({ status: 409, codigo: 'situacao_ja_aplicada' })),
    });
    await revisar('Desativar operador');
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e desativar' }));
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('O operador já estava inativo.');
    expect(alerta).toHaveTextContent('Os dados foram atualizados.');
    await waitFor(() => {
      expect(operador).toHaveBeenCalledTimes(2);
    });
  });

  test('cliques rápidos: um envio só', async () => {
    let resolver: ((r: Resultado<undefined>) => void) | undefined;
    const { definirOperadorAtivo } = abrir({
      definir: () =>
        new Promise((r) => {
          resolver = r;
        }),
    });
    await revisar('Desativar operador');
    const botao = screen.getByRole('button', { name: 'Confirmar e desativar' });
    fireEvent.click(botao);
    fireEvent.click(botao);
    expect(definirOperadorAtivo).toHaveBeenCalledOnce();
    expect(botao).toBeDisabled();
    resolver?.(ok(undefined));
    expect(await screen.findByText('Operador desativado.')).toBeInTheDocument();
  });
});

describe('ativar', () => {
  test('revisão: as vigentes que VOLTAM a valer (sem a de permissão inativa) e o aviso de sensível', async () => {
    abrir({ detalhe: INATIVO });
    await revisar('Ativar operador');
    expect(
      screen.getByText('Analisar cadastros, Aprovar reajuste de taxas (sensível)'),
    ).toBeInTheDocument();
    expect(screen.getByText('Atenção: permissões sensíveis voltam a valer')).toBeInTheDocument();
    expect(screen.queryByText(/A conta deste usuário não está ativa/)).not.toBeInTheDocument();
  });

  test('conta do usuário não ativa: avisa que as permissões só valem quando ela voltar a ativo', async () => {
    abrir({ detalhe: { ...INATIVO, status: 'suspenso' } });
    await revisar('Ativar operador');
    expect(screen.getByText(/A conta deste usuário não está ativa/)).toBeInTheDocument();
  });

  test('sem vigentes: "Nenhuma." e sem aviso de sensível', async () => {
    abrir({ detalhe: { ...INATIVO, permissoes: [] } });
    await revisar('Ativar operador');
    expect(screen.getByText('Nenhuma.')).toBeInTheDocument();
    expect(screen.queryByText(/^Atenção:/)).not.toBeInTheDocument();
  });

  test('sucesso: ativo=true e "Operador ativado."', async () => {
    const { definirOperadorAtivo } = abrir({ detalhe: INATIVO });
    await revisar('Ativar operador');
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e ativar' }));
    expect(await screen.findByText('Operador ativado.')).toBeInTheDocument();
    expect(definirOperadorAtivo).toHaveBeenCalledWith(ID, true, { motivo: MOTIVO });
  });

  test('409 situacao_ja_aplicada: "já estava ativo", recarrega', async () => {
    abrir({
      detalhe: INATIVO,
      definir: () => Promise.resolve(falha({ status: 409, codigo: 'situacao_ja_aplicada' })),
    });
    await revisar('Ativar operador');
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e ativar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('O operador já estava ativo.');
  });
});

describe('step-up e volta do redirect', () => {
  test('preventivo: o PRÓPRIO clique abre o popup e, confirmado, envia', async () => {
    const { sessao, definirOperadorAtivo } = abrir({ otpRecente: false });
    await revisar('Desativar operador');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar e desativar' }));
    expect(sessao.confirmarCodigo).toHaveBeenCalledOnce();
    expect(definirOperadorAtivo).not.toHaveBeenCalled();
    expect(await screen.findByText('Operador desativado.')).toBeInTheDocument();
  });

  test('popup bloqueado → "Continuar nesta janela": ?retomar=desativar, sem o motivo', async () => {
    const confirmarCodigo = vi.fn(() => Promise.resolve<ResultadoConfirmacao>('bloqueado'));
    const confirmarCodigoNestaJanela = vi.fn<SessaoCentral['confirmarCodigoNestaJanela']>(() =>
      Promise.resolve(),
    );
    abrir({ otpRecente: false, sessao: { confirmarCodigo, confirmarCodigoNestaJanela } });
    await revisar('Desativar operador');
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e desativar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('a ação escolhida é mantida');
    await userEvent.click(screen.getByRole('button', { name: 'Continuar nesta janela' }));
    expect(confirmarCodigoNestaJanela).toHaveBeenCalledWith(
      `/central/operadores/${ID}?pagina=2&retomar=desativar`,
    );
  });

  test('?retomar=desativar num operador ativo: painel aberto e aviso; o parâmetro sai da URL', async () => {
    abrir({ caminho: `/central/operadores/${ID}?pagina=2&retomar=desativar` });
    expect(await screen.findByText('Código confirmado')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Desativar operador' })).toBeInTheDocument();
    expect(local()).toBe(`/central/operadores/${ID}?pagina=2`);
  });

  test.each([
    ['ativar num operador ativo', 'ativar', ALVO, false],
    ['desativar num operador inativo', 'desativar', INATIVO, false],
    ['desativar sobre si mesmo', 'desativar', ALVO, true],
    ['desativar com valor', 'desativar:analisar_cadastros', ALVO, false],
  ])('%s: ignorado, mas sai da URL', async (_nome, retomar, detalhe, ehVoce) => {
    abrir({
      detalhe,
      ehVoce,
      caminho: `/central/operadores/${ID}?pagina=2&retomar=${encodeURIComponent(retomar)}`,
    });
    // Desde a 7b, "Conceder permissão" não aparece no próprio cadastro: espera-se o detalhe.
    expect(
      await screen.findByRole('heading', {
        name: ehVoce ? 'Permissões vigentes' : 'Conceder permissão',
      }),
    ).toBeInTheDocument();
    await screen.findByRole('list', { name: 'Permissões vigentes' });
    expect(screen.queryByText('Código confirmado')).not.toBeInTheDocument();
    expect(local()).toBe(`/central/operadores/${ID}?pagina=2`);
  });
});

describe('acessibilidade', () => {
  test('sem falhas: seção, painel, revisão de ativar (com sensível) e erro', async () => {
    const { container } = abrir({
      detalhe: INATIVO,
      definir: () => Promise.resolve(falha({ status: 409, codigo: 'ultimo_titular' })),
    });
    await screen.findByRole('button', { name: 'Ativar operador' });
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.click(screen.getByRole('button', { name: 'Ativar operador' }));
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.type(screen.getByLabelText('Motivo'), MOTIVO);
    await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar e ativar' }));
    await screen.findByRole('alert');
    expect(await axe(container)).toHaveNoViolations();
  });
});
