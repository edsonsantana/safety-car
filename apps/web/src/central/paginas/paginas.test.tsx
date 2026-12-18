import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router';
import { describe, expect, test, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { EU_FICTICIO, euCom, type PerfilPermissao } from '../../testes/central.ts';
import {
  clienteCentralFalso,
  liberado,
  renderizarCentral,
  sessaoCentralFalsa,
} from '../../testes/sessaoCentral.tsx';
import { ITENS_MENU } from '../menu.ts';
import { EmBreve } from './EmBreve.tsx';
import { ExigePermissao } from './ExigePermissao.tsx';
import type { AcessoCentral } from '../autenticacao/tipos.ts';
import { EntrandoCentral } from './EntrandoCentral.tsx';
import { PainelCentral } from './PainelCentral.tsx';
import { RotaCentralProtegida } from './RotaCentralProtegida.tsx';

function Local() {
  const local = useLocation();
  return <p>{`em ${local.pathname}${local.search}`}</p>;
}

/** Rota protegida com um conteúdo simples, como na AreaCentral. */
function protegida(acesso: AcessoCentral, caminho = '/central/operadores?pagina=2') {
  const sessao = sessaoCentralFalsa({ acesso });
  const resultado = renderizarCentral(
    <Routes>
      <Route path="central" element={<RotaCentralProtegida />}>
        <Route path="*" element={<p>conteúdo protegido</p>} />
        <Route index element={<p>conteúdo protegido</p>} />
      </Route>
    </Routes>,
    { sessao, caminho },
  );
  return { sessao, ...resultado };
}

describe('RotaCentralProtegida', () => {
  test('liberado: mostra o conteúdo', () => {
    protegida(liberado());
    expect(screen.getByText('conteúdo protegido')).toBeInTheDocument();
  });

  test('verificando: tela de carregamento, sem o conteúdo', () => {
    protegida({ tipo: 'verificando' });
    expect(screen.getByRole('status')).toHaveTextContent('Entrando…');
    expect(screen.queryByText('conteúdo protegido')).not.toBeInTheDocument();
  });

  test('anônimo: entrada da Central, que volta ao mesmo endereço depois do login', async () => {
    const { sessao } = protegida({ tipo: 'anonimo' });
    expect(
      screen.getByRole('heading', { level: 1, name: 'Entrar na Central' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/código do aplicativo autenticador/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Entrar na Central' }));
    expect(sessao.entrar).toHaveBeenCalledWith('/central/operadores?pagina=2');
    await waitFor(() => {
      expect(document.title).toBe('Entrar na Central · Central · Safety Car');
    });
  });

  test('falha ao ir ao Keycloak: aviso e botão de volta', async () => {
    const sessao = sessaoCentralFalsa({ entrar: vi.fn(() => Promise.reject(new Error('x'))) });
    renderizarCentral(
      <Routes>
        <Route path="central" element={<RotaCentralProtegida />} />
      </Routes>,
      { sessao },
    );
    await userEvent.click(screen.getByRole('button', { name: 'Entrar na Central' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível continuar');
    expect(screen.getByRole('button', { name: 'Entrar na Central' })).toBeEnabled();
  });

  test('restrito: texto uniforme, sem dizer o motivo; "Sair" encerra a sessão', async () => {
    const { sessao } = protegida({ tipo: 'restrito' });
    expect(screen.getByRole('heading', { level: 1, name: 'Acesso restrito' })).toBeInTheDocument();
    const texto = document.body.textContent;
    for (const motivo of ['suspens', 'operador', 'permissão', 'bloque', 'inativ']) {
      expect(texto.toLowerCase()).not.toContain(` ${motivo}`);
    }
    await userEvent.click(screen.getByRole('button', { name: 'Sair' }));
    expect(sessao.sair).toHaveBeenCalledOnce();
  });

  test('segundo fator exigido: pede o código de novo (entrar) ou sair', async () => {
    const { sessao } = protegida({ tipo: 'segundo_fator' });
    expect(
      screen.getByRole('heading', { level: 1, name: 'Confirme o código do autenticador' }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Entrar de novo' }));
    expect(sessao.entrar).toHaveBeenCalledWith('/central/operadores?pagina=2');
    await userEvent.click(screen.getByRole('button', { name: 'Sair' }));
    expect(sessao.sair).toHaveBeenCalledOnce();
  });

  test('sessão trocada (popup com outra conta): texto do catálogo e só "Sair"', async () => {
    const { sessao } = protegida({ tipo: 'sessao_trocada' });
    expect(screen.getByRole('heading', { level: 1, name: 'Sessão encerrada' })).toBeInTheDocument();
    expect(screen.getByText(/confirmado com outra conta/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Entrar/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Sair' }));
    expect(sessao.sair).toHaveBeenCalledOnce();
  });

  test('indisponível: texto do catálogo (nunca o da API) e "Tentar de novo"', async () => {
    const { sessao } = protegida({
      tipo: 'indisponivel',
      erro: { status: 429, codigo: 'limite_excedido', esperaSegundos: 12 },
    });
    expect(screen.getByText('Muitas tentativas. Tente de novo em 12 s.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(sessao.recarregar).toHaveBeenCalledOnce();
  });

  test.each([
    ['anônimo', { tipo: 'anonimo' }],
    ['restrito', { tipo: 'restrito' }],
    ['segundo fator', { tipo: 'segundo_fator' }],
    [
      'indisponível',
      { tipo: 'indisponivel', erro: { status: 503, codigo: 'servico_indisponivel' } },
    ],
  ] as [string, AcessoCentral][])('%s sem falhas de acessibilidade', async (_nome, acesso) => {
    const { container } = protegida(acesso);
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('EntrandoCentral', () => {
  function abrir(acesso: AcessoCentral, concluir: () => Promise<string>) {
    const sessao = sessaoCentralFalsa({ acesso, concluirEntrada: vi.fn(concluir) });
    const resultado = renderizarCentral(
      <Routes>
        <Route path="central/entrando" element={<EntrandoCentral />} />
        <Route path="*" element={<Local />} />
      </Routes>,
      { sessao, caminho: '/central/entrando?code=ficticio&state=ficticio' },
    );
    return { sessao, ...resultado };
  }

  test('conclui e segue para o destino, trocando a entrada do histórico', async () => {
    const { sessao } = abrir(liberado(), () => Promise.resolve('/central/operadores'));
    expect(await screen.findByText('em /central/operadores')).toBeInTheDocument();
    expect(sessao.concluirEntrada).toHaveBeenCalledOnce();
    expect(screen.queryByText(/code=/)).not.toBeInTheDocument();
  });

  test('enquanto o /eu não respondeu, continua em "Entrando…"', async () => {
    abrir({ tipo: 'verificando' }, () => Promise.resolve('/central'));
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Entrando…');
    });
    expect(screen.queryByText(/^em /)).not.toBeInTheDocument();
  });

  test('restrito também segue para o destino (a rota protegida mostra o aviso)', async () => {
    abrir({ tipo: 'restrito' }, () => Promise.resolve('/central'));
    expect(await screen.findByText('em /central')).toBeInTheDocument();
  });

  test('falha no retorno: aviso e "Tentar de novo", que volta ao Keycloak para /central', async () => {
    const { sessao } = abrir({ tipo: 'verificando' }, () => Promise.reject(new Error('state')));
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível entrar');
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(sessao.entrar).toHaveBeenCalledWith('/central');
  });
});

describe('PainelCentral', () => {
  const verificadoEm = new Date(2026, 11, 2, 9, 5, 7);

  test('sessão ativa: até quando o código vale e quando foi verificada', async () => {
    const validoAte = new Date(2026, 11, 2, 9, 15, 0).toISOString();
    renderizarCentral(<PainelCentral />, {
      sessao: sessaoCentralFalsa({
        acesso: liberado({ ...EU_FICTICIO, otp: { recente: true, validoAte } }, verificadoEm),
      }),
    });
    expect(
      screen.getByRole('heading', { level: 1, name: 'Painel da Central' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/não pedem o código até 09:15/)).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Sessão verificada às 09:05:07.');
    await waitFor(() => {
      expect(document.title).toBe('Painel da Central · Safety Car');
    });
  });

  test('código vencido: avisa que as ações sensíveis vão pedi-lo', () => {
    renderizarCentral(<PainelCentral />, {
      sessao: sessaoCentralFalsa({
        acesso: liberado({ ...EU_FICTICIO, otp: { recente: false, validoAte: null } }),
      }),
    });
    expect(screen.getByText(/venceu: as ações sensíveis vão pedir o código/)).toBeInTheDocument();
  });

  test('"Verificar sessão" consulta de novo (o "Sair" fica no cabeçalho do layout)', async () => {
    const sessao = sessaoCentralFalsa({ acesso: liberado() });
    renderizarCentral(<PainelCentral />, { sessao });
    await userEvent.click(screen.getByRole('button', { name: 'Verificar sessão' }));
    expect(sessao.recarregar).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Sair' })).not.toBeInTheDocument();
  });

  test('ao abrir, nenhuma chamada nova à API (tudo vem do /eu em memória)', () => {
    const cliente = clienteCentralFalso();
    renderizarCentral(<PainelCentral />, {
      sessao: sessaoCentralFalsa({ acesso: liberado(euCom('todas')), cliente }),
    });
    for (const chamada of Object.values(cliente)) expect(chamada).not.toHaveBeenCalled();
  });

  test.each([
    ['nenhuma', 'Você ainda não tem permissões na Central.', []],
    ['conceder', 'Você tem 1 permissão.', []],
    // Reajustes ganhou tela na 9-1: só a primeira tarifa continua "em breve".
    ['todas', 'Você tem 6 permissões.', ['Primeira tarifa (em breve)']],
  ] as [PerfilPermissao, string, string[]][])(
    'perfil %s: contagem e atalhos pelo mesmo mapa do menu',
    (perfil, contagem, emBreve) => {
      renderizarCentral(<PainelCentral />, {
        sessao: sessaoCentralFalsa({ acesso: liberado(euCom(perfil)) }),
      });
      expect(screen.getByText(contagem, { exact: false })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Ver minhas permissões' })).toHaveAttribute(
        'href',
        '/central/minhas-permissoes',
      );
      const atalhos = screen.getByRole('region', { name: 'Atalhos' });
      expect(within(atalhos).getByRole('link', { name: 'Minhas permissões' })).toBeInTheDocument();
      expect(
        within(atalhos)
          .queryAllByText(/\(em breve\)$/)
          .map((e) => e.textContent),
      ).toEqual(emBreve);
    },
  );

  test('sem falhas de acessibilidade', async () => {
    const { container } = renderizarCentral(<PainelCentral />, {
      sessao: sessaoCentralFalsa({ acesso: liberado(euCom('todas')) }),
    });
    expect(await axe(container)).toHaveNoViolations();
  });

  test('sem e-mail, sub nem id na tela', () => {
    renderizarCentral(<PainelCentral />, { sessao: sessaoCentralFalsa({ acesso: liberado() }) });
    expect(document.body.textContent).not.toMatch(/@|00000000-/);
  });
});

describe('guarda (ExigePermissao) e "Em breve"', () => {
  /** Por padrão, as rotas "em breve"; `itens` troca a lista (a guarda vem antes da página). */
  function abrirRota(
    perfil: PerfilPermissao,
    caminho: string,
    itens = ITENS_MENU.filter((i) => !i.pronto),
  ) {
    const cliente = clienteCentralFalso();
    const sessao = sessaoCentralFalsa({ acesso: liberado(euCom(perfil)), cliente });
    const resultado = renderizarCentral(
      <Routes>
        <Route path="central">
          {itens.map((item) => (
            <Route
              key={item.id}
              path={item.caminho.replace(/^\/central\//, '')}
              element={
                <ExigePermissao item={item}>
                  <EmBreve item={item} />
                </ExigePermissao>
              }
            />
          ))}
        </Route>
      </Routes>,
      { sessao, caminho },
    );
    return { cliente, ...resultado };
  }

  test.each([
    ['solicitarReajuste', '/central/definicoes', 'Primeira tarifa'],
    ['aprovarReajuste', '/central/definicoes', 'Primeira tarifa'],
    // Parâmetros ganhou tela na 8a e Reajustes na 9-1: as guardas delas estão em
    // Parametros.test.tsx e Reajustes.test.tsx.
  ] as [PerfilPermissao, string, string][])(
    'com a permissão (%s), %s mostra "Em breve", sem chamar a API',
    (perfil, caminho, titulo) => {
      const { cliente } = abrirRota(perfil, caminho);
      expect(screen.getByRole('heading', { level: 1, name: titulo })).toBeInTheDocument();
      expect(screen.getByText(/ainda não está disponível/)).toBeInTheDocument();
      for (const chamada of Object.values(cliente)) expect(chamada).not.toHaveBeenCalled();
    },
  );

  test.each([
    ['nenhuma', '/central/definicoes'],
    ['conceder', '/central/definicoes'],
    ['administrarParametros', '/central/definicoes'],
  ] as [PerfilPermissao, string][])(
    'sem a permissão (%s), %s mostra o "Acesso restrito" uniforme',
    async (perfil, caminho) => {
      const { container } = abrirRota(perfil, caminho);
      expect(
        screen.getByRole('heading', { level: 1, name: 'Acesso restrito' }),
      ).toBeInTheDocument();
      expect(screen.getByText('Você não tem acesso a isto.')).toBeInTheDocument();
      // Não diz qual permissão falta.
      expect(document.body.textContent).not.toMatch(/_|permiss|parâmetro|reajuste|conceder/i);
      await waitFor(() => {
        expect(document.title).toBe('Acesso restrito · Safety Car');
      });
      expect(await axe(container)).toHaveNoViolations();
    },
  );

  test('o "Acesso restrito" é o mesmo texto em todas as rotas', () => {
    // Todas as rotas com permissão (prontas ou não): a guarda responde antes da página.
    const comPermissao = ITENS_MENU.filter((i) => i.exige.tipo === 'alguma');
    const textos = comPermissao.map((item) => {
      const { unmount } = abrirRota('nenhuma', item.caminho, comPermissao);
      const texto = document.body.textContent;
      unmount();
      return texto;
    });
    expect(new Set(textos).size).toBe(1);
  });
});
