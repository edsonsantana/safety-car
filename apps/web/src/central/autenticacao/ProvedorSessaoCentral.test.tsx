import { act, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { describe, expect, test, vi } from 'vitest';
import { EU_FICTICIO, TOKEN_FICTICIO } from '../../testes/central.ts';
import { clienteCentralFalso, servicoCentralFalso } from '../../testes/sessaoCentral.tsx';
import type { ClienteCentral, OpcoesClienteCentral } from '../api/cliente.ts';
import { useSessaoCentral } from './contexto.ts';
import type { ServicoAutenticacaoCentral } from './oidc.ts';
import { ProvedorSessaoCentral } from './ProvedorSessaoCentral.tsx';

/** Mostra o tipo do acesso e expõe a sessão para o teste chamar as ações. */
let sessaoAtual: ReturnType<typeof useSessaoCentral> | undefined;
function Sonda() {
  const sessao = useSessaoCentral();
  // Fora da renderização (no efeito), como manda a regra dos hooks.
  useEffect(() => {
    sessaoAtual = sessao;
  });
  return <p>{`acesso: ${sessao.acesso.tipo}`}</p>;
}

function montar(
  servico: ServicoAutenticacaoCentral,
  cliente: ClienteCentral,
  caminhoInicial = '/central',
) {
  let opcoesCliente: OpcoesClienteCentral | undefined;
  render(
    <ProvedorSessaoCentral
      servico={servico}
      caminhoInicial={caminhoInicial}
      criarCliente={(opcoes) => {
        opcoesCliente = opcoes;
        return cliente;
      }}
    >
      <Sonda />
    </ProvedorSessaoCentral>,
  );
  return {
    opcoes: () => {
      if (!opcoesCliente) throw new Error('cliente não criado');
      return opcoesCliente;
    },
    sessao: () => {
      if (!sessaoAtual) throw new Error('sessão não montada');
      return sessaoAtual;
    },
  };
}

const euOk = () => vi.fn(() => Promise.resolve({ ok: true as const, valor: EU_FICTICIO }));
const sessaoOk = () => vi.fn(() => Promise.resolve({ ok: true as const, valor: undefined }));

describe('abertura (inclusive depois de um F5)', () => {
  test('sessão restaurada: consulta o /central/eu e libera; não registra sessão', async () => {
    const servico = servicoCentralFalso({
      restaurar: vi.fn(() => Promise.resolve(TOKEN_FICTICIO)),
    });
    const cliente = clienteCentralFalso({ eu: euOk(), registrarSessao: sessaoOk() });
    const { opcoes } = montar(servico, cliente);
    expect(await screen.findByText('acesso: liberado')).toBeInTheDocument();
    expect(cliente.eu).toHaveBeenCalledOnce();
    expect(cliente.registrarSessao).not.toHaveBeenCalled();
    expect(opcoes().obterToken()).toBe(TOKEN_FICTICIO);
  });

  test('sem sessão no Keycloak: anônimo, sem chamar a API', async () => {
    const servico = servicoCentralFalso();
    const cliente = clienteCentralFalso();
    montar(servico, cliente);
    expect(await screen.findByText('acesso: anonimo')).toBeInTheDocument();
    expect(cliente.eu).not.toHaveBeenCalled();
  });

  test('em /central/entrando não restaura (quem conclui é a tela de retorno)', async () => {
    const servico = servicoCentralFalso();
    montar(servico, clienteCentralFalso(), '/central/entrando');
    expect(await screen.findByText('acesso: verificando')).toBeInTheDocument();
    expect(servico.restaurar).not.toHaveBeenCalled();
  });

  test.each([
    [403, 'acesso_negado', 'restrito'],
    [401, 'segundo_fator_exigido', 'segundo_fator'],
    [503, 'servico_indisponivel', 'indisponivel'],
  ])('/central/eu %i %s: %s', async (status, codigo, tipo) => {
    const servico = servicoCentralFalso({
      restaurar: vi.fn(() => Promise.resolve(TOKEN_FICTICIO)),
    });
    const cliente = clienteCentralFalso({
      eu: vi.fn(() => Promise.resolve({ ok: false as const, erro: { status, codigo } })),
    });
    montar(servico, cliente);
    expect(await screen.findByText(`acesso: ${tipo}`)).toBeInTheDocument();
  });
});

describe('login', () => {
  test('concluir a entrada: token, /central/eu, uma sessão registrada e o destino', async () => {
    const servico = servicoCentralFalso({
      concluirEntrada: vi.fn(() =>
        Promise.resolve({ token: TOKEN_FICTICIO, destino: '/central/operadores' }),
      ),
    });
    const cliente = clienteCentralFalso({ eu: euOk(), registrarSessao: sessaoOk() });
    const { sessao, opcoes } = montar(servico, cliente, '/central/entrando');
    let destino: string | undefined;
    await act(async () => {
      destino = await sessao().concluirEntrada();
    });
    expect(destino).toBe('/central/operadores');
    expect(screen.getByText('acesso: liberado')).toBeInTheDocument();
    expect(opcoes().obterToken()).toBe(TOKEN_FICTICIO);
    await waitFor(() => {
      expect(cliente.registrarSessao).toHaveBeenCalledOnce();
    });
  });

  test('login de quem não tem acesso: restrito, sem registrar sessão', async () => {
    const cliente = clienteCentralFalso({
      eu: vi.fn(() =>
        Promise.resolve({ ok: false as const, erro: { status: 403, codigo: 'acesso_negado' } }),
      ),
      registrarSessao: sessaoOk(),
    });
    const { sessao } = montar(servicoCentralFalso(), cliente, '/central/entrando');
    await act(async () => {
      await sessao().concluirEntrada();
    });
    expect(screen.getByText('acesso: restrito')).toBeInTheDocument();
    expect(cliente.registrarSessao).not.toHaveBeenCalled();
  });

  test('falha ao registrar a sessão não impede a entrada', async () => {
    const cliente = clienteCentralFalso({
      eu: euOk(),
      registrarSessao: vi.fn(() => Promise.reject(new Error('rede'))),
    });
    const { sessao } = montar(servicoCentralFalso(), cliente, '/central/entrando');
    await act(async () => {
      await sessao().concluirEntrada();
    });
    expect(screen.getByText('acesso: liberado')).toBeInTheDocument();
  });
});

describe('token e ações', () => {
  test('renovarToken do cliente usa a renovação do serviço e guarda o token novo', async () => {
    const servico = servicoCentralFalso({
      renovar: vi.fn(() => Promise.resolve('token-ficticio-renovado')),
    });
    const { opcoes } = montar(servico, clienteCentralFalso());
    await screen.findByText('acesso: anonimo');
    const { renovarToken } = opcoes();
    expect(await renovarToken?.()).toBe('token-ficticio-renovado');
    expect(servico.renovar).toHaveBeenCalledOnce();
    expect(opcoes().obterToken()).toBe('token-ficticio-renovado');
  });

  test('token removido (expirado ou saída em outra aba): anônimo', async () => {
    let aviso: ((token: string | undefined) => void) | undefined;
    const servico = servicoCentralFalso({
      restaurar: vi.fn(() => Promise.resolve(TOKEN_FICTICIO)),
      aoMudarToken: vi.fn((f: (token: string | undefined) => void) => {
        aviso = f;
        return () => undefined;
      }),
    });
    montar(servico, clienteCentralFalso({ eu: euOk() }));
    await screen.findByText('acesso: liberado');
    act(() => {
      aviso?.(undefined);
    });
    expect(screen.getByText('acesso: anonimo')).toBeInTheDocument();
  });

  test('recarregar consulta o /eu de novo sem passar por "verificando"', async () => {
    const servico = servicoCentralFalso({
      restaurar: vi.fn(() => Promise.resolve(TOKEN_FICTICIO)),
    });
    const eu = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, valor: EU_FICTICIO })
      .mockResolvedValueOnce({
        ok: false,
        erro: { status: 401, codigo: 'segundo_fator_exigido' },
      });
    const tipos: string[] = [];
    const cliente = clienteCentralFalso({ eu });
    const { sessao } = montar(servico, cliente);
    await screen.findByText('acesso: liberado');
    tipos.push(sessao().acesso.tipo);
    const recarga = sessao().recarregar();
    tipos.push(sessao().acesso.tipo);
    await act(async () => {
      await recarga;
    });
    tipos.push(sessao().acesso.tipo);
    expect(tipos).toEqual(['liberado', 'liberado', 'segundo_fator']);
    expect(eu).toHaveBeenCalledTimes(2);
  });

  test('entrar, sair: repassados ao serviço (o destino padrão é /central)', async () => {
    const servico = servicoCentralFalso();
    const { sessao } = montar(servico, clienteCentralFalso());
    await screen.findByText('acesso: anonimo');
    await sessao().entrar();
    await sessao().entrar('/central/operadores');
    await sessao().sair();
    expect(servico.entrar).toHaveBeenNthCalledWith(1, '/central');
    expect(servico.entrar).toHaveBeenNthCalledWith(2, '/central/operadores');
    expect(servico.sair).toHaveBeenCalledOnce();
  });
});
