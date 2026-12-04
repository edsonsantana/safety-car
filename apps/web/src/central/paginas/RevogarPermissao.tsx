import { useEffect, useId, useRef } from 'react';
import { CartaoAviso } from '../../componentes/CartaoAviso.tsx';
import type { ErroCentral } from '../api/erros.ts';
import { useSessaoCentral } from '../autenticacao/contexto.ts';
import { PainelAcao, type SituacaoPainel } from '../componentes/acao/PainelAcao.tsx';
import { destinoComRetomada } from '../componentes/acao/useRetomada.ts';
import { itemMenu } from '../menu.ts';
import { PERMISSAO_ADMINISTRAR } from './ConcederPermissao.tsx';

const CAMINHO_OPERADORES = itemMenu('operadores').caminho;

/** Rótulo da caixa obrigatória ao revogar a própria permissão. */
export const CIENCIA_REVOGAR_PROPRIA =
  'Entendo que perco esta permissão agora e que não posso devolvê-la a mim mesmo.';

/**
 * "Revogar permissão" (etapa 7a): um painel por vez, aberto pelo botão "Revogar" de uma
 * permissão vigente (também de operador inativo: a API aceita, só reduz poder).
 * - Revogar a PRÓPRIA permissão é permitido pelo banco (não há SC017 aqui): aviso forte e a
 *   caixa "Entendo" obrigatória. A própria "Administrar permissões" de quem é o único titular
 *   o banco recusa (SC023, ultimo_titular).
 * - Aviso reforçado para "Administrar permissões" e para permissão sensível.
 */
export function RevogarPermissao({
  operadorId,
  codigo,
  nome,
  sensivel,
  ehVoce,
  paginaOrigem,
  retomado,
  aoRevogar,
  aoDesatualizado,
  aoFechar,
  aoMudarSituacao,
}: {
  operadorId: string;
  codigo: string;
  nome: string;
  sensivel: boolean;
  /** O operador aberto é quem está logado (operadorId do /eu). */
  ehVoce: boolean;
  paginaOrigem: number;
  retomado: boolean;
  aoRevogar: () => void;
  aoDesatualizado: (erro: ErroCentral) => void;
  aoFechar: () => void;
  aoMudarSituacao: (situacao: SituacaoPainel) => void;
}) {
  const { cliente } = useSessaoCentral();
  const ids = useId();
  const titulo = useRef<HTMLHeadingElement>(null);

  // Aberto por um clique: o foco vai para o título do painel.
  useEffect(() => {
    titulo.current?.focus();
  }, []);

  return (
    <section aria-labelledby={`${ids}-titulo`} className="flex flex-col gap-3">
      <h2
        id={`${ids}-titulo`}
        ref={titulo}
        tabIndex={-1}
        className="text-lg font-bold text-marinho"
      >
        Revogar permissão
      </h2>
      <p className="text-texto">
        <span className="font-semibold">Permissão: </span>
        {nome}
      </p>
      <PainelAcao<Record<string, never>, unknown>
        acao="revogar"
        tituloRevisao="Revisar a revogação"
        resumo={() => [
          { termo: 'Permissão', valor: nome },
          { termo: 'De', valor: ehVoce ? 'você' : 'este operador' },
        ]}
        avisos={() => (
          <>
            {ehVoce && (
              <CartaoAviso variante="atencao" titulo="Atenção: a permissão é sua">
                <p>
                  Você perde o que esta permissão libera assim que confirmar e não pode devolvê-la a
                  si mesmo: só outro operador com &quot;Administrar permissões&quot; pode concedê-la
                  de novo.
                </p>
              </CartaoAviso>
            )}
            {codigo === PERMISSAO_ADMINISTRAR ? (
              <CartaoAviso variante="atencao" titulo="Atenção: administrar permissões">
                <p>
                  Sem esta permissão, {ehVoce ? 'você deixa' : 'o operador deixa'} de conceder e
                  revogar permissões e de cadastrar, ativar e desativar operadores.
                </p>
              </CartaoAviso>
            ) : sensivel ? (
              <CartaoAviso variante="atencao" titulo="Atenção: permissão sensível">
                <p>Esta permissão muda regras ou acessos da Central.</p>
              </CartaoAviso>
            ) : null}
          </>
        )}
        registro="A revogação e o motivo ficam registrados no histórico e na auditoria."
        ciencia={() => (ehVoce ? CIENCIA_REVOGAR_PROPRIA : undefined)}
        rotuloConfirmar="Confirmar e revogar"
        enviar={({ motivo }) => cliente.revogarPermissao(operadorId, codigo, { motivo })}
        destinoDoRedirect={() =>
          destinoComRetomada(`${CAMINHO_OPERADORES}/${operadorId}`, paginaOrigem, 'revogar', codigo)
        }
        mantidoNoRedirect="a permissão escolhida é mantida"
        aoSucesso={aoRevogar}
        aoDesatualizado={aoDesatualizado}
        retomado={retomado}
        textoRetomado="Digite o motivo de novo para concluir a revogação."
        aoFechar={aoFechar}
        aoMudarSituacao={aoMudarSituacao}
      />
    </section>
  );
}
