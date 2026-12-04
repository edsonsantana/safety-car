// Apoio dos testes das escritas no detalhe do operador (etapa 7a): abre o detalhe com sessão e
// cliente falsos, sem Keycloak nem API. Tudo fictício (@exemplo.invalid, 00000000-…).
import { render, screen } from '@testing-library/react';
import { type ReactNode, useMemo, useState } from 'react';
import { MemoryRouter } from 'react-router';
import { expect, vi } from 'vitest';
import type { ClienteCentral, Resultado } from '../central/api/cliente.ts';
import type { ErroCentral } from '../central/api/erros.ts';
import type { ConcessaoOperador, Eu, OperadorDetalhe as Detalhe } from '../central/api/tipos.ts';
import { ContextoSessaoCentral } from '../central/autenticacao/contexto.ts';
import type { AcessoCentral, SessaoCentral } from '../central/autenticacao/tipos.ts';
import { RotasDetalhe } from './RotasDetalhe.tsx';
import { CATALOGO_COMPLETO_FICTICIO, euCom, operadorFicticio, uuidFicticio } from './central.ts';
import { clienteCentralFalso, liberado, sessaoCentralFalsa } from './sessaoCentral.tsx';

export const ok = <T,>(valor: T): Resultado<T> => ({ ok: true, valor });
export const falha = (erro: ErroCentral): Resultado<never> => ({ ok: false, erro });

/** Concessão vigente fictícia. */
export const vigente = (codigo: string, sensivel: boolean, efetiva = true): ConcessaoOperador => ({
  codigo,
  sensivel,
  vigente: true,
  efetiva,
  concedidaEm: '2026-11-10T10:00:00.000Z',
  concedidaPor: uuidFicticio(0xb009),
  revogadaEm: null,
  revogadaPor: null,
});

/** Operador-alvo fictício (operador-02), ativo, com três permissões vigentes e efetivas. */
export const ALVO: Detalhe = {
  ...operadorFicticio(2),
  ativo: true,
  status: 'ativo',
  permissoes: [
    vigente('analisar_cadastros', false),
    vigente('aprovar_reajuste_taxa', true),
    vigente('conceder_permissao', true),
  ],
};

export const local = () => screen.getByTestId('local').textContent;

/** Textos dos avisos dinâmicos (status, alerta): o motivo nunca vai neles. */
export const avisosDinamicos = () =>
  [...document.querySelectorAll('[role="status"], [role="alert"], [aria-live]')]
    .map((e) => e.textContent)
    .join(' | ');

export interface OpcoesDetalhe {
  detalhe?: Detalhe;
  caminho?: string;
  /** O operador aberto é "você" (operadorId do /eu). */
  ehVoce?: boolean;
  otpRecente?: boolean;
  semPermissao?: boolean;
  cliente?: Partial<ClienteCentral>;
  sessao?: Partial<SessaoCentral>;
}

export function euDoTeste({
  detalhe = ALVO,
  ehVoce = false,
  otpRecente = true,
  semPermissao = false,
}: OpcoesDetalhe = {}): Eu {
  return {
    ...euCom(semPermissao ? 'aprovarParametro' : 'conceder'),
    operadorId: ehVoce ? detalhe.id : uuidFicticio(0xe0),
    otp: otpRecente
      ? { recente: true, validoAte: new Date(Date.now() + 5 * 60_000).toISOString() }
      : { recente: false, validoAte: null },
  };
}

/** Abre /central/operadores/:id (com a guarda da rota, como no app). */
export function abrirDetalhe(opcoes: OpcoesDetalhe = {}) {
  const detalhe = opcoes.detalhe ?? ALVO;
  const operador = vi.fn<ClienteCentral['operador']>(() => Promise.resolve(ok(detalhe)));
  const catalogo = vi.fn<ClienteCentral['catalogo']>(() =>
    Promise.resolve(ok(CATALOGO_COMPLETO_FICTICIO)),
  );
  const cliente = clienteCentralFalso({ operador, catalogo, ...opcoes.cliente });
  const sessao = sessaoCentralFalsa({
    acesso: liberado(euDoTeste(opcoes)),
    cliente,
    ...opcoes.sessao,
  });
  const resultado = render(
    <ContextoSessaoCentral value={sessao}>
      <MemoryRouter
        initialEntries={[opcoes.caminho ?? `/central/operadores/${detalhe.id}?pagina=2`]}
      >
        <RotasDetalhe />
      </MemoryRouter>
    </ContextoSessaoCentral>,
  );
  return { ...resultado, sessao, cliente, operador };
}

/**
 * Sessão que MUDA: o recarregar() troca o /eu (ex.: a pessoa revogou a própria permissão e o
 * /eu novo já não a traz), como o provedor real faz.
 */
export function abrirDetalheComSessaoMutavel({
  inicial,
  depoisDeRecarregar,
  cliente,
  caminho,
}: {
  inicial: Eu;
  depoisDeRecarregar: Eu;
  cliente: ClienteCentral;
  caminho: string;
}) {
  const recarregar = vi.fn<() => Promise<void>>();
  function Provedor({ children }: { children: ReactNode }) {
    const [acesso, setAcesso] = useState<AcessoCentral>(() => liberado(inicial));
    recarregar.mockImplementation(() => {
      setAcesso(liberado(depoisDeRecarregar));
      return Promise.resolve();
    });
    const sessao = useMemo(() => sessaoCentralFalsa({ acesso, cliente, recarregar }), [acesso]);
    return <ContextoSessaoCentral value={sessao}>{children}</ContextoSessaoCentral>;
  }
  const resultado = render(
    <Provedor>
      <MemoryRouter initialEntries={[caminho]}>
        <RotasDetalhe />
      </MemoryRouter>
    </Provedor>,
  );
  return { ...resultado, recarregar };
}

/** Verificações comuns de que o motivo não vazou (storage, título, URL). */
export function conferirQueOMotivoNaoVazou(motivo: string, gravacoes: ReturnType<typeof vi.spyOn>) {
  expect(gravacoes).not.toHaveBeenCalled();
  expect(window.localStorage.length).toBe(0);
  expect(window.sessionStorage.length).toBe(0);
  expect(document.title).not.toContain(motivo);
  expect(screen.queryByTestId('local')?.textContent ?? '').not.toContain('Motivo');
}
