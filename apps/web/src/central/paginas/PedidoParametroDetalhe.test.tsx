import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, type MockInstance, test, vi } from 'vitest';
import { axe } from 'vitest-axe';
import {
  euCom,
  PARAMETROS_FICTICIOS,
  type PerfilPermissao,
  uuidFicticio,
} from '../../testes/central.ts';
import { Local } from '../../testes/RotasDetalhe.tsx';
import { clienteCentralFalso, liberado, sessaoCentralFalsa } from '../../testes/sessaoCentral.tsx';
import type { ClienteCentral, Resultado } from '../api/cliente.ts';
import type { ErroCentral } from '../api/erros.ts';
import type {
  AlteracaoParametroDetalhe,
  AprovacaoParametro,
  Eu,
  ParametroVigente,
} from '../api/tipos.ts';
import { ContextoSessaoCentral } from '../autenticacao/contexto.ts';
import type { ResultadoConfirmacao, SessaoCentral } from '../autenticacao/tipos.ts';
import { type DecisaoPedido, TEXTOS_DECISAO } from '../formularios/decisaoPedido.ts';
import { TEXTO_ERRO_MOTIVO } from '../formularios/motivo.ts';
import { itemMenu } from '../menu.ts';
import { ExigePermissao } from './ExigePermissao.tsx';
import { PedidoParametroDetalhe } from './PedidoParametroDetalhe.tsx';

// Detalhe de um pedido de alteração de parâmetro (8d-2) e a decisão (8d-3). Tudo fictício.
const ok = <T,>(valor: T): Resultado<T> => ({ ok: true, valor });
const falha = (erro: ErroCentral): Resultado<never> => ({ ok: false, erro });
const CAMINHO = '/central/pedidos-parametro';
const CHAVE = 'limite_variacao_reajuste';
const EU_ID = uuidFicticio(0xe0);
const SOLICITANTE_ID = uuidFicticio(0xb012);
const DECISOR_ID = uuidFicticio(0xb013);
const ID = uuidFicticio(0x9b03);
const CATALOGO = PARAMETROS_FICTICIOS.itens as unknown as ParametroVigente[];

const SOLICITADO: AlteracaoParametroDetalhe = {
  id: ID,
  chave: CHAVE,
  valorNovo: '25.50',
  valorNaCriacao: '20',
  situacao: 'solicitado',
  solicitadoPor: SOLICITANTE_ID,
  solicitadoEm: '2026-12-08T12:00:00.000Z',
  decididoPor: null,
  decididoEm: null,
  inicioEfetivo: null,
  motivo: '<b>Motivo</b> fictício do pedido\ncom duas linhas',
  referenciaAlinhamento: 'Referência fictícia do pedido',
  motivoDecisao: null,
};
const APROVADO: AlteracaoParametroDetalhe = {
  ...SOLICITADO,
  situacao: 'aprovado',
  decididoPor: DECISOR_ID,
  decididoEm: '2026-12-09T12:00:00.000Z',
  inicioEfetivo: '2026-12-09T12:00:00.000Z',
  motivoDecisao: 'Motivo fictício da aprovação',
};
const REJEITADO: AlteracaoParametroDetalhe = {
  ...SOLICITADO,
  situacao: 'rejeitado',
  decididoPor: DECISOR_ID,
  decididoEm: '2026-12-09T12:00:00.000Z',
  motivoDecisao: 'Motivo fictício da rejeição',
};
/** 200 da aprovação: o valor gravado (o anterior é o vigente da fixture do catálogo). */
const APROVACAO: AprovacaoParametro = {
  id: ID,
  chave: CHAVE,
  valor: '25.50',
  valorAnterior: '20.50',
  inicioVigencia: '2026-12-10T12:00:00.000Z',
  valorId: uuidFicticio(0x9a09),
};
const CANCELADO: AlteracaoParametroDetalhe = {
  ...SOLICITADO,
  situacao: 'cancelado',
  solicitadoPor: EU_ID,
  decididoPor: EU_ID,
  decididoEm: '2026-12-09T12:00:00.000Z',
  motivoDecisao: null,
};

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
  perfil = 'administrarParametros',
  caminho = `${CAMINHO}/${ID}`,
  pedido = SOLICITADO,
  otpRecente = true,
  alteracao,
  parametros,
  aprovar,
  encerrar,
  sessao: parcial,
}: {
  perfil?: PerfilPermissao;
  caminho?: string;
  pedido?: AlteracaoParametroDetalhe;
  otpRecente?: boolean;
  alteracao?: ClienteCentral['alteracaoParametro'];
  parametros?: ClienteCentral['parametros'];
  aprovar?: ClienteCentral['aprovarAlteracaoParametro'];
  encerrar?: ClienteCentral['encerrarAlteracaoParametro'];
  sessao?: Partial<SessaoCentral>;
} = {}) {
  const alteracaoParametro = vi.fn<ClienteCentral['alteracaoParametro']>(
    alteracao ?? (() => Promise.resolve(ok(pedido))),
  );
  const fParametros = vi.fn<ClienteCentral['parametros']>(
    parametros ?? (() => Promise.resolve(ok(CATALOGO))),
  );
  const aprovarAlteracaoParametro = vi.fn<ClienteCentral['aprovarAlteracaoParametro']>(
    aprovar ?? (() => Promise.resolve(ok(APROVACAO))),
  );
  const encerrarAlteracaoParametro = vi.fn<ClienteCentral['encerrarAlteracaoParametro']>(
    encerrar ?? (() => Promise.resolve(ok(undefined))),
  );
  const cliente = clienteCentralFalso({
    alteracaoParametro,
    parametros: fParametros,
    aprovarAlteracaoParametro,
    encerrarAlteracaoParametro,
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
            path="central/pedidos-parametro/:id"
            element={
              <ExigePermissao item={itemMenu('pedidos-parametro')}>
                <PedidoParametroDetalhe />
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
    alteracaoParametro,
    parametros: fParametros,
    aprovarAlteracaoParametro,
    encerrarAlteracaoParametro,
  };
}

const NOME = 'Limite de variação do reajuste';
const carregado = () => screen.findByRole('heading', { level: 2, name: NOME });
const dados = () => screen.getByRole('region', { name: NOME });
const termo = (rotulo: string) =>
  within(dados()).queryByText(rotulo, { selector: 'dt' })?.nextElementSibling ?? null;
const DATA = /^\d{2}\/12\/2026 \d{2}:\d{2}$/;
const MOTIVO = 'Motivo fictício de teste da decisão do pedido';
const MEU: AlteracaoParametroDetalhe = { ...SOLICITADO, solicitadoPor: EU_ID };
const TITULOS_DECISAO = Object.values(TEXTOS_DECISAO).map((t) => t.titulo);
/** Os botões de decisão na tela, na ordem. */
const botoesDeDecisao = () =>
  screen
    .queryAllByRole('button')
    .map((b) => b.textContent)
    .filter((t) => TITULOS_DECISAO.includes(t));

/** Abre o painel da decisão, digita o motivo e vai à revisão. */
async function revisar(decisao: DecisaoPedido, motivo = MOTIVO) {
  const textos = TEXTOS_DECISAO[decisao];
  await userEvent.click(await screen.findByRole('button', { name: textos.titulo }));
  await userEvent.type(screen.getByLabelText('Motivo'), motivo);
  await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
  return screen.findByRole('heading', { name: textos.tituloRevisao });
}
/** O aviso de sucesso no topo (role=status; o "Confirme o código…" também é status). */
const avisoDeSucesso = () =>
  screen.findByText(/^Pedido (aprovado|rejeitado|cancelado)\./, { selector: '[role="status"]' });
const confirmar = (decisao: DecisaoPedido) =>
  screen.getByRole('button', { name: TEXTOS_DECISAO[decisao].rotuloConfirmar });

/** Perfil que vê cada decisão num pedido de outra pessoa. */
const PERFIL_DA_DECISAO: Readonly<Record<DecisaoPedido, PerfilPermissao>> = {
  aprovar_parametro: 'aprovarParametro',
  rejeitar_parametro: 'aprovarParametro',
  cancelar_parametro: 'administrarParametros',
};
const DECISOES = Object.keys(TEXTOS_DECISAO) as DecisaoPedido[];

let gravacoes: MockInstance<Storage['setItem']>;
beforeEach(() => {
  gravacoes = vi.spyOn(Storage.prototype, 'setItem');
});
afterEach(() => {
  // O motivo digitado nunca vai ao storage, à URL nem ao título.
  for (const [, valor] of gravacoes.mock.calls) expect(valor).not.toContain(MOTIVO);
  gravacoes.mockRestore();
  expect(document.title).not.toContain(MOTIVO);
});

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

describe('detalhe por situação', () => {
  test('em aberto: título, foco, dados do pedido, sem decisão; volta para a lista', async () => {
    const { alteracaoParametro } = abrir();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Pedido de parâmetro' }),
    ).toBeInTheDocument();
    const titulo = await carregado();
    await waitFor(() => {
      expect(titulo).toHaveFocus();
    });
    expect(alteracaoParametro).toHaveBeenCalledWith(ID, expect.any(AbortSignal));
    expect(termo('Parâmetro')).toHaveTextContent(NOME);
    expect(termo('Situação')).toHaveTextContent('Em aberto');
    // Texto decimal: zeros à direita saem, vírgula decimal, unidade do catálogo.
    expect(termo('Valor')).toHaveTextContent('20% → 25,5%');
    expect(termo('Pedido em')?.textContent).toMatch(DATA);
    expect(termo('Pedido por')).toHaveTextContent('Outra pessoa');
    expect(termo('Referência')).toHaveTextContent('Referência fictícia do pedido');
    for (const rotulo of [
      'Decidido por',
      'Decidido em',
      'Motivo da decisão',
      'Começou a valer em',
    ]) {
      expect(termo(rotulo)).toBeNull();
    }
    expect(screen.getByRole('link', { name: 'Voltar para os pedidos' })).toHaveAttribute(
      'href',
      `${CAMINHO}?pagina=1`,
    );
    // Só administrar_parametros: cancela, mas não decide (8d-3).
    expect(botoesDeDecisao()).toEqual(['Cancelar pedido']);
    // Nenhum UUID nem e-mail na tela (fora a URL que o <Local /> do teste mostra).
    const url = screen.getByTestId('local').textContent;
    expect(document.body.textContent.replace(url, '')).not.toMatch(/00000000-|@/);
    await waitFor(() => {
      expect(document.title).toBe('Pedido de parâmetro · Safety Car');
    });
  });

  test('motivo como TEXTO (nunca HTML), com as quebras de linha', async () => {
    const { container } = abrir();
    await carregado();
    expect(termo('Motivo do pedido')?.textContent).toBe(
      '<b>Motivo</b> fictício do pedido\ncom duas linhas',
    );
    expect(container.querySelector('dd b')).toBeNull();
  });

  test('aprovado: decisão e "Começou a valer em"', async () => {
    abrir({ pedido: APROVADO });
    await carregado();
    expect(termo('Situação')).toHaveTextContent('Aprovado');
    expect(termo('Decidido por')).toHaveTextContent('Outra pessoa');
    expect(termo('Decidido em')?.textContent).toMatch(DATA);
    expect(termo('Motivo da decisão')).toHaveTextContent('Motivo fictício da aprovação');
    expect(termo('Começou a valer em')?.textContent).toMatch(DATA);
  });

  test('rejeitado: decisão, sem "Começou a valer em"', async () => {
    abrir({ pedido: REJEITADO });
    await carregado();
    expect(termo('Situação')).toHaveTextContent('Rejeitado');
    expect(termo('Decidido por')).toHaveTextContent('Outra pessoa');
    expect(termo('Motivo da decisão')).toHaveTextContent('Motivo fictício da rejeição');
    expect(termo('Começou a valer em')).toBeNull();
  });

  test('cancelado pelo próprio operador: "Você" e motivo da decisão nulo como "—"', async () => {
    abrir({ pedido: CANCELADO });
    await carregado();
    expect(termo('Situação')).toHaveTextContent('Cancelado');
    expect(termo('Pedido por')).toHaveTextContent('Você');
    expect(termo('Decidido por')).toHaveTextContent('Você');
    expect(termo('Motivo da decisão')).toHaveTextContent('—');
    expect(termo('Começou a valer em')).toBeNull();
  });

  test('valores nulos: valor na criação e referência como "—"', async () => {
    abrir({ pedido: { ...SOLICITADO, valorNaCriacao: null, referenciaAlinhamento: null } });
    await carregado();
    expect(termo('Valor')).toHaveTextContent('— → 25,5%');
    expect(termo('Referência')).toHaveTextContent('—');
  });

  test('catálogo indisponível: o detalhe segue, sem a unidade', async () => {
    abrir({
      parametros: () => Promise.resolve(falha({ status: 503, codigo: 'servico_indisponivel' })),
    });
    await carregado();
    expect(termo('Valor')).toHaveTextContent('20 → 25,5');
  });

  test('com conceder_permissao: "Ver operador" com nome acessível único', async () => {
    abrir({ perfil: 'todas', pedido: APROVADO });
    await carregado();
    expect(
      within(termo('Pedido por') as HTMLElement).getByRole('link', {
        name: 'Ver operador que fez o pedido',
      }),
    ).toHaveAttribute('href', `/central/operadores/${SOLICITANTE_ID}`);
    expect(
      within(termo('Decidido por') as HTMLElement).getByRole('link', {
        name: 'Ver operador que decidiu o pedido',
      }),
    ).toHaveAttribute('href', `/central/operadores/${DECISOR_ID}`);
  });
});

describe('não encontrado e erros', () => {
  test.each([
    ['fora do formato', `${CAMINHO}/nao-e-uuid`],
    ['quase UUID', `${CAMINHO}/${ID}0`],
  ])('id %s: "Pedido não encontrado." sem nenhuma chamada', (_nome, caminho) => {
    const { alteracaoParametro, parametros } = abrir({ caminho });
    expect(screen.getByText('Pedido não encontrado.')).toBeInTheDocument();
    expect(alteracaoParametro).not.toHaveBeenCalled();
    expect(parametros).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Voltar para os pedidos' })).toBeInTheDocument();
  });

  test('id em maiúsculas: aceito e pedido em minúsculas', async () => {
    const { alteracaoParametro } = abrir({ caminho: `${CAMINHO}/${ID.toUpperCase()}` });
    await carregado();
    expect(alteracaoParametro).toHaveBeenCalledWith(ID, expect.any(AbortSignal));
  });

  test.each([
    ['404 da API', { status: 404, codigo: 'nao_encontrado' }],
    ['404 com código desconhecido', { status: 404, codigo: 'outro_codigo' }],
  ] as [string, ErroCentral][])('%s: o mesmo "Pedido não encontrado."', async (_nome, erro) => {
    abrir({ alteracao: () => Promise.resolve(falha(erro)) });
    expect(await screen.findByText('Pedido não encontrado.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tentar de novo' })).not.toBeInTheDocument();
  });

  test('403: o texto uniforme, nunca o da API', async () => {
    abrir({ alteracao: () => Promise.resolve(falha({ status: 403, codigo: 'acesso_negado' })) });
    expect(await screen.findByRole('alert')).toHaveTextContent('Você não tem acesso a isto.');
  });

  test('503: texto do catálogo e "Tentar de novo"', async () => {
    const alteracao = vi
      .fn<ClienteCentral['alteracaoParametro']>()
      .mockResolvedValueOnce(falha({ status: 503, codigo: 'servico_indisponivel' }))
      .mockResolvedValue(ok(SOLICITADO));
    abrir({ alteracao });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A Central está indisponível no momento. Tente de novo.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await carregado();
    expect(alteracao).toHaveBeenCalledTimes(2);
  });

  test.each([['nenhuma'], ['conceder'], ['solicitarReajuste'], ['aprovarReajuste']] as [
    PerfilPermissao,
  ][])('perfil %s: "Acesso restrito", sem chamar a API', (perfil) => {
    const { alteracaoParametro, parametros } = abrir({ perfil });
    expect(screen.getByRole('heading', { level: 1, name: 'Acesso restrito' })).toBeVisible();
    expect(alteracaoParametro).not.toHaveBeenCalled();
    expect(parametros).not.toHaveBeenCalled();
  });

  test.each([['administrarParametros'], ['aprovarParametro']] as [PerfilPermissao][])(
    'perfil %s vê o detalhe',
    async (perfil) => {
      abrir({ perfil });
      await carregado();
    },
  );
});

describe('decisão (8d-3): quem vê o quê', () => {
  test.each([
    ['aprovarParametro', ['Aprovar pedido', 'Rejeitar pedido']],
    ['administrarParametros', ['Cancelar pedido']],
    ['todas', ['Aprovar pedido', 'Rejeitar pedido', 'Cancelar pedido']],
  ] as [PerfilPermissao, string[]][])(
    'perfil %s, pedido de outra pessoa: %j',
    async (perfil, esperados) => {
      abrir({ perfil });
      await carregado();
      expect(screen.getByRole('heading', { level: 2, name: 'Decisão' })).toBeInTheDocument();
      expect(botoesDeDecisao()).toEqual(esperados);
      expect(screen.queryByText(/Você pediu esta alteração/)).not.toBeInTheDocument();
    },
  );

  test.each([
    ['aprovarParametro', []],
    ['todas', ['Cancelar pedido']],
  ] as [PerfilPermissao, string[]][])(
    'o próprio pedido, perfil %s: sem aprovar nem rejeitar, e quem decide',
    async (perfil, esperados) => {
      abrir({ perfil, pedido: MEU });
      await carregado();
      expect(
        screen.getByText(
          'Você pediu esta alteração; outra pessoa com "Aprovar alteração de parâmetro" precisa decidir.',
        ),
      ).toBeInTheDocument();
      expect(botoesDeDecisao()).toEqual(esperados);
    },
  );

  test.each([
    ['aprovado', APROVADO],
    ['rejeitado', REJEITADO],
    ['cancelado', CANCELADO],
  ])('pedido %s: sem a seção "Decisão" nem botões', async (_nome, pedido) => {
    abrir({ perfil: 'todas', pedido });
    await carregado();
    expect(screen.queryByRole('heading', { name: 'Decisão' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  test('catálogo indisponível: "Aprovar pedido" desativado, com o motivo; rejeitar segue', async () => {
    abrir({
      perfil: 'aprovarParametro',
      parametros: () => Promise.resolve(falha({ status: 503, codigo: 'servico_indisponivel' })),
    });
    await carregado();
    expect(screen.getByRole('button', { name: 'Aprovar pedido' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Rejeitar pedido' })).toBeEnabled();
    expect(screen.getByText(/Para aprovar, é preciso ver o valor vigente/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  });
});

describe('aprovar', () => {
  test('painel: foco no título, motivo, "Fechar"', async () => {
    abrir({ perfil: 'aprovarParametro' });
    await userEvent.click(await screen.findByRole('button', { name: 'Aprovar pedido' }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 3, name: 'Aprovar pedido' })).toHaveFocus();
    });
    expect(screen.getByLabelText('Motivo')).toHaveValue('');
    await userEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(screen.queryByRole('heading', { level: 3 })).not.toBeInTheDocument();
  });

  test.each([
    ['vazio', '', TEXTO_ERRO_MOTIVO.motivo_curto],
    ['curto (9)', '123456789', TEXTO_ERRO_MOTIVO.motivo_curto],
    ['longo (501)', 'a'.repeat(501), TEXTO_ERRO_MOTIVO.motivo_longo],
  ])('motivo %s: erro no campo, sem revisão nem envio', async (_nome, motivo, texto) => {
    const { aprovarAlteracaoParametro } = abrir({ perfil: 'aprovarParametro' });
    await userEvent.click(await screen.findByRole('button', { name: 'Aprovar pedido' }));
    if (motivo !== '') {
      // Colado de uma vez (digitar 501 caracteres deixaria o teste lento).
      await userEvent.click(screen.getByLabelText('Motivo'));
      await userEvent.paste(motivo);
    }
    await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(screen.getByText(texto)).toBeInTheDocument();
    expect(screen.getByLabelText('Motivo')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByRole('heading', { name: 'Revisar a aprovação' })).not.toBeInTheDocument();
    expect(aprovarAlteracaoParametro).not.toHaveBeenCalled();
  });

  test('motivo de 10 e de 500 caracteres: aceitos', async () => {
    abrir({ perfil: 'aprovarParametro' });
    await userEvent.click(await screen.findByRole('button', { name: 'Aprovar pedido' }));
    await userEvent.type(screen.getByLabelText('Motivo'), '1234567890');
    await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    await screen.findByRole('heading', { name: 'Revisar a aprovação' });
    await userEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    await userEvent.clear(screen.getByLabelText('Motivo'));
    await userEvent.click(screen.getByLabelText('Motivo'));
    await userEvent.paste('a'.repeat(500));
    await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(await screen.findByRole('heading', { name: 'Revisar a aprovação' })).toBeInTheDocument();
  });

  test('revisão: foco, valor vigente AGORA e o novo, aviso forte e "o valor vigente mudou"', async () => {
    const { parametros } = abrir({ perfil: 'aprovarParametro' });
    const titulo = await revisar('aprovar_parametro');
    await waitFor(() => {
      expect(titulo).toHaveFocus();
    });
    // Abrir a aprovação relê o catálogo (o valor vigente de agora).
    expect(parametros).toHaveBeenCalledTimes(2);
    const resumo = (rotulo: string) => screen.getByText(rotulo, { selector: 'dt' }).nextSibling;
    expect(resumo('Valor vigente agora')).toHaveTextContent('20,5%');
    expect(resumo('Valor novo')).toHaveTextContent('25,5%');
    expect(resumo('Motivo')).toHaveTextContent(MOTIVO);
    expect(screen.getByText('Atenção: o valor muda na hora')).toBeInTheDocument();
    expect(
      screen.getByText('O valor vigente passa de 20,5% para 25,5% assim que você confirmar.'),
    ).toBeInTheDocument();
    // Na criação era 20; agora é 20.50.
    expect(screen.getByText('O valor vigente mudou desde o pedido')).toBeInTheDocument();
    expect(
      screen.getByText(/Quando o pedido foi feito, o valor era 20%; agora é 20,5%/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  test('vigente igual ao da criação no TEXTO normalizado ("20.5" e "20.50"): sem o aviso de mudança', async () => {
    abrir({ perfil: 'aprovarParametro', pedido: { ...SOLICITADO, valorNaCriacao: '20.5' } });
    await revisar('aprovar_parametro');
    expect(screen.getByText('Atenção: o valor muda na hora')).toBeInTheDocument();
    expect(screen.queryByText('O valor vigente mudou desde o pedido')).not.toBeInTheDocument();
  });

  test('sem valor na criação ("a definir"): avisa a mudança', async () => {
    abrir({ perfil: 'aprovarParametro', pedido: { ...SOLICITADO, valorNaCriacao: null } });
    await revisar('aprovar_parametro');
    expect(
      screen.getByText(/Quando o pedido foi feito, o valor era A definir; agora é 20,5%/),
    ).toBeInTheDocument();
  });

  test('sucesso: um envio, aviso no topo, pedido, catálogo e /eu recarregados, motivo some', async () => {
    const alteracao = vi
      .fn<ClienteCentral['alteracaoParametro']>()
      .mockResolvedValueOnce(ok(SOLICITADO))
      .mockResolvedValue(ok({ ...APROVADO, motivoDecisao: 'Motivo gravado fictício' }));
    const { aprovarAlteracaoParametro, parametros, sessao } = abrir({
      perfil: 'aprovarParametro',
      alteracao,
    });
    await revisar('aprovar_parametro', `  ${MOTIVO}  `);
    await userEvent.click(confirmar('aprovar_parametro'));
    expect(await avisoDeSucesso()).toHaveTextContent(
      'Pedido aprovado. O valor passou de 20,5% para 25,5%.',
    );
    expect(aprovarAlteracaoParametro).toHaveBeenCalledOnce();
    expect(aprovarAlteracaoParametro).toHaveBeenCalledWith(ID, { motivo: MOTIVO });
    await waitFor(() => {
      expect(termo('Situação')).toHaveTextContent('Aprovado');
    });
    expect(alteracao).toHaveBeenCalledTimes(2);
    expect(parametros).toHaveBeenCalledTimes(3);
    expect(sessao.recarregar).toHaveBeenCalledOnce();
    expect(screen.queryByRole('heading', { name: 'Decisão' })).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain(MOTIVO);
  });

  test('cliques rápidos: um envio só', async () => {
    let resolver: ((r: Resultado<AprovacaoParametro>) => void) | undefined;
    const { aprovarAlteracaoParametro } = abrir({
      perfil: 'aprovarParametro',
      aprovar: () =>
        new Promise((r) => {
          resolver = r;
        }),
    });
    await revisar('aprovar_parametro');
    const botao = confirmar('aprovar_parametro');
    fireEvent.click(botao);
    fireEvent.click(botao);
    expect(aprovarAlteracaoParametro).toHaveBeenCalledOnce();
    expect(botao).toBeDisabled();
    // Durante o envio, nenhum outro painel abre.
    expect(screen.getByRole('button', { name: 'Rejeitar pedido' })).toBeDisabled();
    resolver?.(ok(APROVACAO));
    expect(await screen.findByText(/^Pedido aprovado\./)).toBeInTheDocument();
  });

  test.each([
    [
      'SC017 (403 acao_sobre_si_mesmo)',
      { status: 403, codigo: 'acao_sobre_si_mesmo' },
      'Você não pode decidir o próprio pedido: outra pessoa precisa decidir.',
    ],
    ['403', { status: 403, codigo: 'acesso_negado' }, 'Você não tem acesso a isto.'],
    [
      '503',
      { status: 503, codigo: 'servico_indisponivel' },
      'A Central está indisponível no momento. Tente de novo.',
    ],
    [
      '422 nada_a_alterar',
      { status: 422, codigo: 'nada_a_alterar' },
      'O valor pedido já é o vigente: rejeite o pedido.',
    ],
  ] as [string, ErroCentral, string][])(
    '%s: texto do catálogo no painel, sem reenviar nem recarregar',
    async (_nome, erro, texto) => {
      const { aprovarAlteracaoParametro, alteracaoParametro } = abrir({
        perfil: 'aprovarParametro',
        aprovar: () => Promise.resolve(falha(erro)),
      });
      await revisar('aprovar_parametro');
      await userEvent.click(confirmar('aprovar_parametro'));
      expect(await screen.findByRole('alert')).toHaveTextContent(texto);
      await new Promise((r) => setTimeout(r, 30));
      expect(aprovarAlteracaoParametro).toHaveBeenCalledOnce();
      expect(alteracaoParametro).toHaveBeenCalledOnce();
      // O painel continua na revisão, com o motivo (só como texto da página).
      expect(screen.getByRole('heading', { name: 'Revisar a aprovação' })).toBeInTheDocument();
    },
  );

  test('409 ja_decidido: tela desatualizada (aviso no topo, pedido recarregado, sem a decisão)', async () => {
    const alteracao = vi
      .fn<ClienteCentral['alteracaoParametro']>()
      .mockResolvedValueOnce(ok(SOLICITADO))
      .mockResolvedValue(ok(REJEITADO));
    const { aprovarAlteracaoParametro } = abrir({
      perfil: 'aprovarParametro',
      alteracao,
      aprovar: () => Promise.resolve(falha({ status: 409, codigo: 'ja_decidido' })),
    });
    await revisar('aprovar_parametro');
    await userEvent.click(confirmar('aprovar_parametro'));
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('Este pedido já foi decidido ou cancelado.');
    expect(alerta).toHaveTextContent('Os dados foram atualizados.');
    await waitFor(() => {
      expect(termo('Situação')).toHaveTextContent('Rejeitado');
    });
    expect(alteracao).toHaveBeenCalledTimes(2);
    expect(aprovarAlteracaoParametro).toHaveBeenCalledOnce();
    expect(screen.queryByRole('heading', { name: 'Decisão' })).not.toBeInTheDocument();
  });
});

describe('rejeitar', () => {
  test('revisão: "O valor vigente não muda", sem os avisos da aprovação', async () => {
    const { parametros } = abrir({ perfil: 'aprovarParametro' });
    await revisar('rejeitar_parametro');
    expect(screen.getByText('O valor vigente não muda')).toBeInTheDocument();
    expect(screen.queryByText('Atenção: o valor muda na hora')).not.toBeInTheDocument();
    expect(screen.queryByText('O valor vigente mudou desde o pedido')).not.toBeInTheDocument();
    expect(screen.getByText('Valor pedido', { selector: 'dt' }).nextSibling).toHaveTextContent(
      '25,5%',
    );
    // Rejeitar não relê o catálogo.
    expect(parametros).toHaveBeenCalledOnce();
  });

  test('sucesso: POST …/rejeicao (204), aviso próprio, recarga e /eu', async () => {
    const { encerrarAlteracaoParametro, alteracaoParametro, sessao } = abrir({
      perfil: 'aprovarParametro',
    });
    await revisar('rejeitar_parametro');
    await userEvent.click(confirmar('rejeitar_parametro'));
    expect(await avisoDeSucesso()).toHaveTextContent(
      'Pedido rejeitado. O valor vigente não mudou.',
    );
    expect(encerrarAlteracaoParametro).toHaveBeenCalledOnce();
    expect(encerrarAlteracaoParametro).toHaveBeenCalledWith(ID, 'rejeicao', { motivo: MOTIVO });
    await waitFor(() => {
      expect(alteracaoParametro).toHaveBeenCalledTimes(2);
    });
    expect(sessao.recarregar).toHaveBeenCalledOnce();
  });

  test.each([
    [
      { status: 403, codigo: 'acao_sobre_si_mesmo' },
      'Você não pode decidir o próprio pedido: outra pessoa precisa decidir.',
    ],
    [{ status: 403, codigo: 'acesso_negado' }, 'Você não tem acesso a isto.'],
    [
      { status: 503, codigo: 'servico_indisponivel' },
      'A Central está indisponível no momento. Tente de novo.',
    ],
  ] as [ErroCentral, string][])('erro %j: texto do catálogo, sem reenviar', async (erro, texto) => {
    const { encerrarAlteracaoParametro } = abrir({
      perfil: 'aprovarParametro',
      encerrar: () => Promise.resolve(falha(erro)),
    });
    await revisar('rejeitar_parametro');
    await userEvent.click(confirmar('rejeitar_parametro'));
    expect(await screen.findByRole('alert')).toHaveTextContent(texto);
    expect(encerrarAlteracaoParametro).toHaveBeenCalledOnce();
  });

  test('409 ja_decidido: tela desatualizada', async () => {
    const { alteracaoParametro } = abrir({
      perfil: 'aprovarParametro',
      encerrar: () => Promise.resolve(falha({ status: 409, codigo: 'ja_decidido' })),
    });
    await revisar('rejeitar_parametro');
    await userEvent.click(confirmar('rejeitar_parametro'));
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('Este pedido já foi decidido ou cancelado.');
    expect(alerta).toHaveTextContent('Os dados foram atualizados.');
    await waitFor(() => {
      expect(alteracaoParametro).toHaveBeenCalledTimes(2);
    });
  });
});

describe('cancelar', () => {
  test('pedido de outra pessoa: aviso reforçado', async () => {
    abrir({ perfil: 'administrarParametros' });
    await revisar('cancelar_parametro');
    expect(screen.getByText('Atenção: o pedido é de outra pessoa')).toBeInTheDocument();
    expect(
      screen.getByText(/Você estaria cancelando o pedido de outra pessoa/),
    ).toBeInTheDocument();
    // O "Pedido por" da revisão (o outro é o dos dados do pedido).
    const revisao = screen.getByRole('heading', { name: 'Revisar o cancelamento' }).parentElement;
    if (revisao === null) throw new Error('revisão sem contêiner');
    expect(
      within(revisao).getByText('Pedido por', { selector: 'dt' }).nextSibling,
    ).toHaveTextContent('Outra pessoa');
  });

  test('o próprio pedido: sem o aviso de outra pessoa', async () => {
    abrir({ perfil: 'administrarParametros', pedido: MEU });
    await revisar('cancelar_parametro');
    expect(screen.queryByText('Atenção: o pedido é de outra pessoa')).not.toBeInTheDocument();
    expect(screen.getByText(/O seu pedido é encerrado como cancelado/)).toBeInTheDocument();
  });

  test('sucesso: POST …/cancelamento (204), aviso próprio, recarga e /eu', async () => {
    const { encerrarAlteracaoParametro, alteracaoParametro, sessao } = abrir({
      perfil: 'administrarParametros',
      pedido: MEU,
    });
    await revisar('cancelar_parametro');
    await userEvent.click(confirmar('cancelar_parametro'));
    expect(await avisoDeSucesso()).toHaveTextContent(
      'Pedido cancelado. O valor vigente não mudou.',
    );
    expect(encerrarAlteracaoParametro).toHaveBeenCalledWith(ID, 'cancelamento', {
      motivo: MOTIVO,
    });
    await waitFor(() => {
      expect(alteracaoParametro).toHaveBeenCalledTimes(2);
    });
    expect(sessao.recarregar).toHaveBeenCalledOnce();
  });

  test.each([
    [{ status: 409, codigo: 'ja_decidido' }, 'Este pedido já foi decidido ou cancelado.'],
    [{ status: 409, codigo: 'pedido_em_aberto' }, 'Já existe um pedido em aberto para o mesmo'],
  ] as [ErroCentral, string][])('%j: tela desatualizada', async (erro, texto) => {
    const { alteracaoParametro } = abrir({
      perfil: 'administrarParametros',
      encerrar: () => Promise.resolve(falha(erro)),
    });
    await revisar('cancelar_parametro');
    await userEvent.click(confirmar('cancelar_parametro'));
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent(texto);
    expect(alerta).toHaveTextContent('Os dados foram atualizados.');
    await waitFor(() => {
      expect(alteracaoParametro).toHaveBeenCalledTimes(2);
    });
  });

  test.each([
    [{ status: 403, codigo: 'acesso_negado' }, 'Você não tem acesso a isto.'],
    [
      { status: 503, codigo: 'servico_indisponivel' },
      'A Central está indisponível no momento. Tente de novo.',
    ],
  ] as [ErroCentral, string][])('erro %j: texto do catálogo', async (erro, texto) => {
    abrir({ perfil: 'administrarParametros', encerrar: () => Promise.resolve(falha(erro)) });
    await revisar('cancelar_parametro');
    await userEvent.click(confirmar('cancelar_parametro'));
    expect(await screen.findByRole('alert')).toHaveTextContent(texto);
  });
});

describe('a Decisão enquanto o pedido recarrega', () => {
  /** A 1ª leitura do pedido é imediata; a 2ª (a recarga) só responde quando o teste mandar. */
  function recargaPresa() {
    let responder: (r: Resultado<AlteracaoParametroDetalhe>) => void = () => undefined;
    const alteracao = vi
      .fn<ClienteCentral['alteracaoParametro']>()
      .mockResolvedValueOnce(ok(SOLICITADO))
      .mockReturnValueOnce(
        new Promise((r) => {
          responder = r;
        }),
      )
      .mockReturnValue(new Promise(() => undefined));
    return {
      alteracao,
      responder: (r: Resultado<AlteracaoParametroDetalhe>) => {
        responder(r);
      },
    };
  }
  const semDecisao = () => {
    expect(screen.queryByRole('heading', { name: 'Decisão' })).not.toBeInTheDocument();
    expect(botoesDeDecisao()).toEqual([]);
  };
  const FINAL: Readonly<Record<DecisaoPedido, [AlteracaoParametroDetalhe, string]>> = {
    aprovar_parametro: [APROVADO, 'Aprovado'],
    rejeitar_parametro: [REJEITADO, 'Rejeitado'],
    cancelar_parametro: [CANCELADO, 'Cancelado'],
  };

  test.each(DECISOES)(
    '%s com sucesso: sem a Decisão até a recarga responder, e depois também',
    async (decisao) => {
      const { alteracao, responder } = recargaPresa();
      abrir({ perfil: PERFIL_DA_DECISAO[decisao], alteracao });
      await revisar(decisao);
      await userEvent.click(confirmar(decisao));
      await avisoDeSucesso();
      await waitFor(() => {
        expect(alteracao).toHaveBeenCalledTimes(2);
      });
      // A recarga ainda não respondeu: o pedido na tela ainda é o "Em aberto".
      expect(termo('Situação')).toHaveTextContent('Em aberto');
      semDecisao();
      const [final, rotulo] = FINAL[decisao];
      responder(ok(final));
      await waitFor(() => {
        expect(termo('Situação')).toHaveTextContent(rotulo);
      });
      semDecisao();
    },
  );

  test('409 ja_decidido: sem a Decisão enquanto o pedido recarrega', async () => {
    const { alteracao, responder } = recargaPresa();
    abrir({
      perfil: 'aprovarParametro',
      alteracao,
      aprovar: () => Promise.resolve(falha({ status: 409, codigo: 'ja_decidido' })),
    });
    await revisar('aprovar_parametro');
    await userEvent.click(confirmar('aprovar_parametro'));
    await screen.findByRole('alert');
    await waitFor(() => {
      expect(alteracao).toHaveBeenCalledTimes(2);
    });
    semDecisao();
    responder(ok(REJEITADO));
    await waitFor(() => {
      expect(termo('Situação')).toHaveTextContent('Rejeitado');
    });
    semDecisao();
  });

  test('recarga com falha depois do sucesso: aviso, "Tentar de novo" e nenhum botão de decisão', async () => {
    const { alteracao, responder } = recargaPresa();
    abrir({ perfil: 'aprovarParametro', alteracao });
    await revisar('rejeitar_parametro');
    await userEvent.click(confirmar('rejeitar_parametro'));
    await avisoDeSucesso();
    await waitFor(() => {
      expect(alteracao).toHaveBeenCalledTimes(2);
    });
    responder(falha({ status: 503, codigo: 'servico_indisponivel' }));
    expect(await screen.findByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
    expect(await avisoDeSucesso()).toHaveTextContent('Pedido rejeitado.');
    semDecisao();
  });

  test('corrida: a recarga ainda diz "Em aberto" e a Decisão volta (a API barra a 2ª decisão)', async () => {
    const { alteracao, responder } = recargaPresa();
    abrir({ perfil: 'aprovarParametro', alteracao });
    await revisar('rejeitar_parametro');
    await userEvent.click(confirmar('rejeitar_parametro'));
    await avisoDeSucesso();
    await waitFor(() => {
      expect(alteracao).toHaveBeenCalledTimes(2);
    });
    semDecisao();
    responder(ok(SOLICITADO));
    expect(await screen.findByRole('heading', { name: 'Decisão' })).toBeInTheDocument();
    expect(botoesDeDecisao()).toEqual(['Aprovar pedido', 'Rejeitar pedido']);
  });

  test('abrir "Aprovar pedido" relê o catálogo e NÃO esconde a Decisão', async () => {
    const parametros = vi
      .fn<ClienteCentral['parametros']>()
      .mockResolvedValueOnce(ok(CATALOGO))
      .mockReturnValue(new Promise(() => undefined));
    abrir({ perfil: 'aprovarParametro', parametros });
    await userEvent.click(await screen.findByRole('button', { name: 'Aprovar pedido' }));
    await waitFor(() => {
      expect(parametros).toHaveBeenCalledTimes(2);
    });
    expect(screen.getByRole('heading', { name: 'Decisão' })).toBeInTheDocument();
    expect(botoesDeDecisao()).toEqual(['Aprovar pedido', 'Rejeitar pedido']);
    expect(screen.getByRole('heading', { level: 3, name: 'Aprovar pedido' })).toBeInTheDocument();
  });
});

describe('um painel por vez', () => {
  test('com motivo digitado, abrir outro pede confirmação', async () => {
    abrir({ perfil: 'todas' });
    await userEvent.click(await screen.findByRole('button', { name: 'Rejeitar pedido' }));
    await userEvent.type(screen.getByLabelText('Motivo'), MOTIVO);
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar pedido' }));
    expect(
      screen.getByText('Abrir "Cancelar pedido" descarta o motivo digitado em "Rejeitar pedido".'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Continuar editando' }));
    expect(screen.getByLabelText('Motivo')).toHaveValue(MOTIVO);
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar pedido' }));
    await userEvent.click(screen.getByRole('button', { name: 'Descartar e abrir' }));
    expect(screen.getByRole('heading', { level: 3, name: 'Cancelar pedido' })).toBeInTheDocument();
    expect(screen.getByLabelText('Motivo')).toHaveValue('');
  });

  test('sem motivo digitado, troca direto', async () => {
    abrir({ perfil: 'todas' });
    await userEvent.click(await screen.findByRole('button', { name: 'Rejeitar pedido' }));
    await userEvent.click(screen.getByRole('button', { name: 'Aprovar pedido' }));
    expect(screen.getByRole('heading', { level: 3, name: 'Aprovar pedido' })).toBeInTheDocument();
    expect(screen.queryByText('Há um motivo digitado')).not.toBeInTheDocument();
  });
});

describe('step-up e volta do redirect', () => {
  const chamada = (
    decisao: DecisaoPedido,
    r: ReturnType<typeof abrir>,
  ): MockInstance<(...args: never[]) => unknown> =>
    decisao === 'aprovar_parametro' ? r.aprovarAlteracaoParametro : r.encerrarAlteracaoParametro;

  test.each(DECISOES)(
    '%s, preventivo: o PRÓPRIO clique abre o popup e, confirmado, envia',
    async (decisao) => {
      const r = abrir({ perfil: PERFIL_DA_DECISAO[decisao], otpRecente: false });
      await revisar(decisao);
      fireEvent.click(confirmar(decisao));
      expect(r.sessao.confirmarCodigo).toHaveBeenCalledOnce();
      expect(chamada(decisao, r)).not.toHaveBeenCalled();
      expect(await avisoDeSucesso()).toHaveTextContent(TEXTOS_DECISAO[decisao].sucesso);
      expect(chamada(decisao, r)).toHaveBeenCalledOnce();
    },
  );

  test.each(DECISOES)(
    '%s, reativo: 401 otp_recente_exigido → "Confirmar código" → repete UMA vez',
    async (decisao) => {
      const otp = falha({ status: 401, codigo: 'otp_recente_exigido' });
      const r = abrir({
        perfil: PERFIL_DA_DECISAO[decisao],
        aprovar: vi
          .fn<ClienteCentral['aprovarAlteracaoParametro']>()
          .mockResolvedValueOnce(otp)
          .mockResolvedValue(ok(APROVACAO)),
        encerrar: vi
          .fn<ClienteCentral['encerrarAlteracaoParametro']>()
          .mockResolvedValueOnce(otp)
          .mockResolvedValue(ok(undefined)),
      });
      await revisar(decisao);
      await userEvent.click(confirmar(decisao));
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Confirme o código do aplicativo autenticador para continuar.',
      );
      expect(chamada(decisao, r)).toHaveBeenCalledOnce();
      await userEvent.click(screen.getByRole('button', { name: 'Confirmar código' }));
      expect(await avisoDeSucesso()).toHaveTextContent(TEXTOS_DECISAO[decisao].sucesso);
      expect(chamada(decisao, r)).toHaveBeenCalledTimes(2);
    },
  );

  test.each(DECISOES)('%s, outra conta no popup: nada é enviado', async (decisao) => {
    const confirmarCodigo = vi.fn(() => Promise.resolve<ResultadoConfirmacao>('outra_conta'));
    const r = abrir({
      perfil: PERFIL_DA_DECISAO[decisao],
      otpRecente: false,
      sessao: { confirmarCodigo },
    });
    await revisar(decisao);
    fireEvent.click(confirmar(decisao));
    await waitFor(() => {
      expect(confirmarCodigo).toHaveBeenCalledOnce();
    });
    await new Promise((resolver) => setTimeout(resolver, 30));
    expect(chamada(decisao, r)).not.toHaveBeenCalled();
  });

  test.each(DECISOES)(
    '%s, popup bloqueado → "Continuar nesta janela": ?retomar=<ação>, sem valor nem motivo',
    async (decisao) => {
      const confirmarCodigo = vi.fn(() => Promise.resolve<ResultadoConfirmacao>('bloqueado'));
      const confirmarCodigoNestaJanela = vi.fn<SessaoCentral['confirmarCodigoNestaJanela']>(() =>
        Promise.resolve(),
      );
      const r = abrir({
        perfil: PERFIL_DA_DECISAO[decisao],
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
        `${CAMINHO}/${ID}?pagina=1&retomar=${decisao}`,
      );
      expect(chamada(decisao, r)).not.toHaveBeenCalled();
    },
  );

  test.each(DECISOES)(
    '?retomar=%s: painel aberto com o aviso, foco no título, motivo vazio; sai da URL',
    async (decisao) => {
      abrir({
        perfil: PERFIL_DA_DECISAO[decisao],
        caminho: `${CAMINHO}/${ID}?pagina=1&retomar=${decisao}`,
      });
      expect(await screen.findByText('Código confirmado')).toBeInTheDocument();
      expect(
        screen.getByText(
          `Digite o motivo de novo para concluir ${decisao === 'cancelar_parametro' ? 'o cancelamento' : decisao === 'aprovar_parametro' ? 'a aprovação' : 'a rejeição'}.`,
        ),
      ).toBeInTheDocument();
      await waitFor(() => {
        expect(
          screen.getByRole('heading', { level: 3, name: TEXTOS_DECISAO[decisao].titulo }),
        ).toHaveFocus();
      });
      expect(screen.getByLabelText('Motivo')).toHaveValue('');
      expect(screen.getByTestId('local')).toHaveTextContent(`${CAMINHO}/${ID}?pagina=1`);
      expect(screen.getByTestId('local').textContent).not.toContain('retomar');
    },
  );

  test.each([
    ['aprovar sem a permissão', 'aprovar_parametro', 'administrarParametros', SOLICITADO],
    ['aprovar o próprio pedido', 'aprovar_parametro', 'todas', MEU],
    ['rejeitar o próprio pedido', 'rejeitar_parametro', 'aprovarParametro', MEU],
    ['cancelar sem a permissão', 'cancelar_parametro', 'aprovarParametro', SOLICITADO],
    ['aprovar com valor', 'aprovar_parametro:25', 'aprovarParametro', SOLICITADO],
    ['aprovar pedido já decidido', 'aprovar_parametro', 'todas', APROVADO],
    ['ação de outra tela', 'pedir_parametro:25', 'todas', SOLICITADO],
  ] as [string, string, PerfilPermissao, AlteracaoParametroDetalhe][])(
    '%s: ignorado, mas sai da URL',
    async (_nome, retomar, perfil, pedido) => {
      abrir({
        perfil,
        pedido,
        caminho: `${CAMINHO}/${ID}?pagina=1&retomar=${encodeURIComponent(retomar)}`,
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

describe('acessibilidade', () => {
  test('sem falhas: botões, painel, revisão da aprovação (com os dois avisos), erro e sucesso', async () => {
    const aprovar = vi
      .fn<ClienteCentral['aprovarAlteracaoParametro']>()
      .mockResolvedValueOnce(falha({ status: 503, codigo: 'servico_indisponivel' }))
      .mockResolvedValue(ok(APROVACAO));
    const { container } = abrir({ perfil: 'todas', aprovar });
    await carregado();
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.click(screen.getByRole('button', { name: 'Aprovar pedido' }));
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.type(screen.getByLabelText('Motivo'), MOTIVO);
    await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    await screen.findByText('O valor vigente mudou desde o pedido');
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.click(confirmar('aprovar_parametro'));
    await screen.findByRole('alert');
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.click(confirmar('aprovar_parametro'));
    await screen.findByText(/^Pedido aprovado\./);
    expect(await axe(container)).toHaveNoViolations();
  });

  test('o motivo nunca vai para um aviso dinâmico (status ou alert)', async () => {
    abrir({
      perfil: 'aprovarParametro',
      aprovar: () => Promise.resolve(falha({ status: 409, codigo: 'ja_decidido' })),
    });
    await revisar('aprovar_parametro');
    await userEvent.click(confirmar('aprovar_parametro'));
    await screen.findByRole('alert');
    for (const aviso of [...screen.queryAllByRole('alert'), ...screen.queryAllByRole('status')]) {
      expect(aviso.textContent).not.toContain(MOTIVO);
    }
  });

  test('sem falhas (8d-2): aprovado com links, não encontrado e erro', async () => {
    const aprovado = abrir({ perfil: 'todas', pedido: APROVADO });
    await carregado();
    expect(await axe(aprovado.container)).toHaveNoViolations();
    aprovado.unmount();

    const invalido = abrir({ caminho: `${CAMINHO}/x` });
    expect(await axe(invalido.container)).toHaveNoViolations();
    invalido.unmount();

    const erro = abrir({
      alteracao: () => Promise.resolve(falha({ status: 503, codigo: 'servico_indisponivel' })),
    });
    await screen.findByRole('alert');
    expect(await axe(erro.container)).toHaveNoViolations();
  });
});
