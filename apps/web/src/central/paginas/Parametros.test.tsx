import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { euCom, PARAMETROS_FICTICIOS, type PerfilPermissao } from '../../testes/central.ts';
import {
  clienteCentralFalso,
  liberado,
  renderizarCentral,
  sessaoCentralFalsa,
} from '../../testes/sessaoCentral.tsx';
import type { ClienteCentral, Resultado } from '../api/cliente.ts';
import type { ErroCentral } from '../api/erros.ts';
import type { ParametroVigente } from '../api/tipos.ts';
import { itemMenu } from '../menu.ts';
import { EmBreve } from './EmBreve.tsx';
import { ExigePermissao } from './ExigePermissao.tsx';
import { Parametros } from './Parametros.tsx';

// Lista de parâmetros (etapa 8a, só leitura). Tudo fictício.
const ok = <T,>(valor: T): Resultado<T> => ({ ok: true, valor });
const falha = (erro: ErroCentral): Resultado<never> => ({ ok: false, erro });
function item(i: number): ParametroVigente {
  const p = (PARAMETROS_FICTICIOS.itens as unknown as ParametroVigente[])[i];
  if (p === undefined) throw new Error('fixture incompleta');
  return p;
}
const COMUM = item(0);
const SENSIVEL = item(1);

function abrir({
  perfil = 'administrarParametros',
  caminho = '/central/parametros',
  parametros = () => Promise.resolve(ok([COMUM, SENSIVEL])),
}: {
  perfil?: PerfilPermissao;
  caminho?: string;
  parametros?: ClienteCentral['parametros'];
} = {}) {
  const fParametros = vi.fn(parametros);
  const cliente = clienteCentralFalso({ parametros: fParametros });
  const sessao = sessaoCentralFalsa({ acesso: liberado(euCom(perfil)), cliente });
  // Reajustes ganhou tela na 9-1: a rota "em breve" de comparação passou a ser a primeira tarifa.
  const definicoes = itemMenu('definicoes');
  const resultado = renderizarCentral(
    <Routes>
      <Route path="central">
        <Route
          path="parametros"
          element={
            <ExigePermissao item={itemMenu('parametros')}>
              <Parametros />
            </ExigePermissao>
          }
        />
        {/* Uma rota "em breve", para comparar o texto do "Acesso restrito". */}
        <Route
          path="definicoes"
          element={
            <ExigePermissao item={definicoes}>
              <EmBreve item={definicoes} />
            </ExigePermissao>
          }
        />
      </Route>
    </Routes>,
    { sessao, caminho },
  );
  return { ...resultado, cliente, parametros: fParametros };
}

const cartao = (nome: string) => {
  const titulo = screen.getByRole('heading', { level: 3, name: nome });
  const item = titulo.closest('li');
  if (item === null) throw new Error(`sem o cartão de ${nome}`);
  return item;
};
const termo = (dentro: HTMLElement, rotulo: string) =>
  within(dentro).getByText(rotulo, { selector: 'dt' }).nextElementSibling;

let gravacoes: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  gravacoes = vi.spyOn(Storage.prototype, 'setItem');
});
afterEach(() => {
  expect(gravacoes).not.toHaveBeenCalled();
  expect(window.localStorage.length).toBe(0);
  expect(window.sessionStorage.length).toBe(0);
});

describe('lista de parâmetros', () => {
  test.each([['administrarParametros'], ['aprovarParametro'], ['todas']] as [PerfilPermissao][])(
    'perfil %s: título, aviso dos dois titulares e a contagem',
    async (perfil) => {
      const { parametros } = abrir({ perfil });
      expect(screen.getByRole('heading', { level: 1, name: 'Parâmetros' })).toBeInTheDocument();
      expect(await screen.findByText('2 parâmetros.')).toHaveAttribute('role', 'status');
      expect(parametros).toHaveBeenCalledOnce();
      expect(screen.getByText('Parâmetro sensível: dois titulares')).toBeInTheDocument();
      expect(screen.getByText(/Quem pede nunca decide o próprio pedido/)).toBeInTheDocument();
      await waitFor(() => {
        expect(document.title).toBe('Parâmetros · Safety Car');
      });
    },
  );

  test('comum: valor em dias, faixa, "Direto" e selo "Comum"', async () => {
    abrir();
    await screen.findByText('2 parâmetros.');
    const c = cartao('Alerta de vencimento de documento');
    expect(within(c).getByText('Comum')).toBeInTheDocument();
    expect(within(c).queryByText('Pedido em aberto')).not.toBeInTheDocument();
    expect(termo(c, 'Valor vigente')).toHaveTextContent('30 dias');
    expect(termo(c, 'Faixa permitida')).toHaveTextContent('de 1 dia a 180 dias');
    expect(termo(c, 'Como muda')).toHaveTextContent(/^Direto/);
    expect(termo(c, 'Chave')).toHaveTextContent('alerta_documento_dias');
    expect(within(c).getByText('Descrição fictícia do alerta de documento.')).toBeInTheDocument();
  });

  test('sensível: percentual com vírgula (texto, sem float), "Por pedido" e "Pedido em aberto"', async () => {
    abrir();
    await screen.findByText('2 parâmetros.');
    const s = cartao('Limite de variação do reajuste');
    expect(within(s).getByText('Sensível')).toBeInTheDocument();
    expect(within(s).getByText('Pedido em aberto')).toBeInTheDocument();
    expect(termo(s, 'Valor vigente')).toHaveTextContent('20,5%');
    expect(termo(s, 'Faixa permitida')).toHaveTextContent('de 1% a 50%');
    expect(termo(s, 'Como muda')).toHaveTextContent(
      /decisão de outra pessoa, com "Aprovar alteração de parâmetro"/,
    );
  });

  test('valor além da precisão de um double aparece exato', async () => {
    abrir({
      parametros: () =>
        Promise.resolve(ok([{ ...SENSIVEL, valor: '123456789.123456', maximo: '999999999' }])),
    });
    await screen.findByText('1 parâmetro.');
    expect(termo(cartao('Limite de variação do reajuste'), 'Valor vigente')).toHaveTextContent(
      '123456789,123456%',
    );
  });

  test('sem valor vigente: "A definir" (nunca zero) e "Vigente desde" vazio', async () => {
    abrir({
      parametros: () => Promise.resolve(ok([{ ...COMUM, valor: null, vigenteDesde: null }])),
    });
    await screen.findByText('1 parâmetro.');
    const c = cartao('Alerta de vencimento de documento');
    expect(termo(c, 'Valor vigente')).toHaveTextContent('A definir');
    expect(termo(c, 'Valor vigente')).not.toHaveTextContent(/\b0\b/);
    expect(termo(c, 'Vigente desde')).toHaveTextContent('—');
  });

  test('chave sem nome conhecido aparece pela própria chave', async () => {
    abrir({
      parametros: () => Promise.resolve(ok([{ ...COMUM, chave: 'parametro_novo_ficticio' }])),
    });
    expect(
      await screen.findByRole('heading', { level: 3, name: 'parametro_novo_ficticio' }),
    ).toBeInTheDocument();
  });

  test('nenhum parâmetro ativo', async () => {
    abrir({ parametros: () => Promise.resolve(ok([])) });
    expect(await screen.findByText('Nenhum parâmetro ativo.')).toBeInTheDocument();
  });

  test('erro: texto do catálogo (nunca o da API) e "Tentar de novo"', async () => {
    const parametros = vi
      .fn<ClienteCentral['parametros']>()
      .mockResolvedValueOnce(falha({ status: 503, codigo: 'servico_indisponivel' }))
      .mockResolvedValue(ok([COMUM, SENSIVEL]));
    abrir({ parametros });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A Central está indisponível no momento. Tente de novo.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('2 parâmetros.')).toBeInTheDocument();
  });

  test('403 da API: o texto uniforme', async () => {
    abrir({ parametros: () => Promise.resolve(falha({ status: 403, codigo: 'acesso_negado' })) });
    expect(await screen.findByRole('alert')).toHaveTextContent('Você não tem acesso a isto.');
  });

  test('a lista é só leitura: nenhum botão de escrita (a alteração fica no detalhe)', async () => {
    abrir({ perfil: 'todas' });
    await screen.findByText('2 parâmetros.');
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/@|00000000-/);
  });

  test('sem falhas de acessibilidade: carregando, lista e erro', async () => {
    let resolver: ((r: Resultado<ParametroVigente[]>) => void) | undefined;
    const { container, unmount } = abrir({
      parametros: () =>
        new Promise((r) => {
          resolver = r;
        }),
    });
    expect(await axe(container)).toHaveNoViolations();
    resolver?.(ok([COMUM, { ...SENSIVEL, valor: null, vigenteDesde: null }]));
    await screen.findByText('2 parâmetros.');
    expect(await axe(container)).toHaveNoViolations();
    unmount();
    const erro = abrir({
      parametros: () => Promise.resolve(falha({ status: 503, codigo: 'servico_indisponivel' })),
    });
    await screen.findByRole('alert');
    expect(await axe(erro.container)).toHaveNoViolations();
  });
});

describe('guarda (administrar_parametros ou aprovar_alteracao_parametro)', () => {
  test.each([
    ['nenhuma'],
    ['conceder'],
    // Decidido: a API deixa quem pede ou aprova reajuste ler a lista, mas a tela não aparece.
    ['solicitarReajuste'],
    ['aprovarReajuste'],
    ['analisarCadastros'],
  ] as [PerfilPermissao][])('perfil %s: "Acesso restrito", sem chamar a API', async (perfil) => {
    const { container, parametros } = abrir({ perfil });
    expect(screen.getByRole('heading', { level: 1, name: 'Acesso restrito' })).toBeInTheDocument();
    expect(screen.getByText('Você não tem acesso a isto.')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/_|permiss|parâmetro|reajuste|conceder/i);
    expect(parametros).not.toHaveBeenCalled();
    expect(await axe(container)).toHaveNoViolations();
  });

  test('o "Acesso restrito" é o mesmo texto das outras rotas', () => {
    const textos = ['/central/parametros', '/central/definicoes'].map((caminho) => {
      const { unmount } = abrir({ perfil: 'nenhuma', caminho });
      const texto = document.body.textContent;
      unmount();
      return texto;
    });
    expect(new Set(textos).size).toBe(1);
  });
});

describe('"Ver detalhe" (etapa 8b)', () => {
  test('cada cartão leva ao detalhe, com nome acessível único', async () => {
    abrir();
    await screen.findByText('2 parâmetros.');
    expect(
      screen.getByRole('link', { name: 'Ver detalhe de Alerta de vencimento de documento' }),
    ).toHaveAttribute('href', '/central/parametros/alerta_documento_dias?pagina=1');
    expect(
      screen.getByRole('link', { name: 'Ver detalhe de Limite de variação do reajuste' }),
    ).toHaveAttribute('href', '/central/parametros/limite_variacao_reajuste?pagina=1');
  });
});
