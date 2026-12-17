import { render, screen, waitFor, within } from '@testing-library/react';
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
import type { AlteracaoParametroDetalhe, ParametroVigente } from '../api/tipos.ts';
import { ContextoSessaoCentral } from '../autenticacao/contexto.ts';
import { itemMenu } from '../menu.ts';
import { ExigePermissao } from './ExigePermissao.tsx';
import { PedidoParametroDetalhe } from './PedidoParametroDetalhe.tsx';

// Detalhe de um pedido de alteração de parâmetro (etapa 8d-2, só leitura). Tudo fictício.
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
const CANCELADO: AlteracaoParametroDetalhe = {
  ...SOLICITADO,
  situacao: 'cancelado',
  solicitadoPor: EU_ID,
  decididoPor: EU_ID,
  decididoEm: '2026-12-09T12:00:00.000Z',
  motivoDecisao: null,
};

function abrir({
  perfil = 'administrarParametros',
  caminho = `${CAMINHO}/${ID}`,
  pedido = SOLICITADO,
  alteracao,
  parametros,
}: {
  perfil?: PerfilPermissao;
  caminho?: string;
  pedido?: AlteracaoParametroDetalhe;
  alteracao?: ClienteCentral['alteracaoParametro'];
  parametros?: ClienteCentral['parametros'];
} = {}) {
  const alteracaoParametro = vi.fn<ClienteCentral['alteracaoParametro']>(
    alteracao ?? (() => Promise.resolve(ok(pedido))),
  );
  const fParametros = vi.fn<ClienteCentral['parametros']>(
    parametros ?? (() => Promise.resolve(ok(CATALOGO))),
  );
  const cliente = clienteCentralFalso({ alteracaoParametro, parametros: fParametros });
  const sessao = sessaoCentralFalsa({
    acesso: liberado({ ...euCom(perfil), operadorId: EU_ID }),
    cliente,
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
  return { ...resultado, alteracaoParametro, parametros: fParametros };
}

const NOME = 'Limite de variação do reajuste';
const carregado = () => screen.findByRole('heading', { level: 2, name: NOME });
const dados = () => screen.getByRole('region', { name: NOME });
const termo = (rotulo: string) =>
  within(dados()).queryByText(rotulo, { selector: 'dt' })?.nextElementSibling ?? null;
const DATA = /^\d{2}\/12\/2026 \d{2}:\d{2}$/;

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
    expect(await carregado()).toHaveFocus();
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
    // Só leitura: nenhum botão de decisão (8d-3).
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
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

describe('acessibilidade', () => {
  test('sem falhas: aprovado com links, não encontrado e erro', async () => {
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
