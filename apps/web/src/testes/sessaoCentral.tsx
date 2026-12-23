// Apoio dos testes da Central: serviço de autenticação e sessão falsos (sem Keycloak) e
// renderização com rotas em memória. Nenhum token real.
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { vi } from 'vitest';
import type { ClienteCentral } from '../central/api/cliente.ts';
import type { Eu } from '../central/api/tipos.ts';
import { ContextoSessaoCentral } from '../central/autenticacao/contexto.ts';
import type { ResultadoCodigo, ServicoAutenticacaoCentral } from '../central/autenticacao/oidc.ts';
import type {
  AcessoCentral,
  ResultadoConfirmacao,
  SessaoCentral,
} from '../central/autenticacao/tipos.ts';
import { EU_FICTICIO, TOKEN_FICTICIO } from './central.ts';

export function servicoCentralFalso(
  parcial: Partial<ServicoAutenticacaoCentral> = {},
): ServicoAutenticacaoCentral {
  return {
    restaurar: vi.fn(() => Promise.resolve<string | undefined>(undefined)),
    concluirEntrada: vi.fn(() => Promise.resolve({ token: TOKEN_FICTICIO, destino: '/central' })),
    entrar: vi.fn(() => Promise.resolve()),
    sair: vi.fn(() => Promise.resolve()),
    renovar: vi.fn(() => Promise.resolve<string | undefined>(undefined)),
    aoMudarToken: vi.fn(() => () => undefined),
    confirmarCodigo: vi.fn(() =>
      Promise.resolve<ResultadoCodigo>({ resultado: 'confirmado', token: TOKEN_FICTICIO }),
    ),
    confirmarCodigoNestaJanela: vi.fn(() => Promise.resolve()),
    descartarSessaoLocal: vi.fn(() => Promise.resolve()),
    ...parcial,
  };
}

const naoUsado = () => Promise.reject(new Error('não usado neste teste'));

export function clienteCentralFalso(parcial: Partial<ClienteCentral> = {}): ClienteCentral {
  return {
    eu: vi.fn(naoUsado),
    registrarSessao: vi.fn(naoUsado),
    permissoes: vi.fn(naoUsado),
    catalogo: vi.fn(naoUsado),
    operadores: vi.fn(naoUsado),
    operador: vi.fn(naoUsado),
    concederPermissao: vi.fn(naoUsado),
    revogarPermissao: vi.fn(naoUsado),
    definirOperadorAtivo: vi.fn(naoUsado),
    definirStatusUsuario: vi.fn(naoUsado),
    usuariosSemOperador: vi.fn(naoUsado),
    cadastrarOperador: vi.fn(naoUsado),
    parametros: vi.fn(naoUsado),
    historicoParametro: vi.fn(naoUsado),
    alteracoesParametro: vi.fn(naoUsado),
    alteracaoParametro: vi.fn(naoUsado),
    alterarParametro: vi.fn(naoUsado),
    solicitarAlteracaoParametro: vi.fn(naoUsado),
    aprovarAlteracaoParametro: vi.fn(naoUsado),
    encerrarAlteracaoParametro: vi.fn(naoUsado),
    reajustes: vi.fn(naoUsado),
    reajuste: vi.fn(naoUsado),
    simularLote: vi.fn(naoUsado),
    simularReajuste: vi.fn(naoUsado),
    regioes: vi.fn(naoUsado),
    pedirReajuste: vi.fn(naoUsado),
    aprovarReajuste: vi.fn(naoUsado),
    encerrarReajuste: vi.fn(naoUsado),
    ...parcial,
  };
}

export const liberado = (eu: Eu = EU_FICTICIO, verificadoEm = new Date()): AcessoCentral => ({
  tipo: 'liberado',
  eu,
  verificadoEm,
});

export function sessaoCentralFalsa(parcial: Partial<SessaoCentral> = {}): SessaoCentral {
  return {
    acesso: { tipo: 'anonimo' },
    cliente: clienteCentralFalso(),
    entrar: vi.fn(() => Promise.resolve()),
    concluirEntrada: vi.fn(() => Promise.resolve('/central')),
    recarregar: vi.fn(() => Promise.resolve()),
    sair: vi.fn(() => Promise.resolve()),
    confirmarCodigo: vi.fn(() => Promise.resolve<ResultadoConfirmacao>('confirmado')),
    confirmarCodigoNestaJanela: vi.fn(() => Promise.resolve()),
    ...parcial,
  };
}

export function renderizarCentral(
  ui: ReactNode,
  { sessao = sessaoCentralFalsa(), caminho = '/central' } = {},
) {
  return render(
    <ContextoSessaoCentral value={sessao}>
      <MemoryRouter initialEntries={[caminho]}>{ui}</MemoryRouter>
    </ContextoSessaoCentral>,
  );
}
