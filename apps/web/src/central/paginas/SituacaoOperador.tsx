import { useEffect, useId, useRef } from 'react';
import { CartaoAviso } from '../../componentes/CartaoAviso.tsx';
import type { ErroCentral } from '../api/erros.ts';
import { useSessaoCentral } from '../autenticacao/contexto.ts';
import { PainelAcao, type SituacaoPainel } from '../componentes/acao/PainelAcao.tsx';
import { destinoComRetomada } from '../componentes/acao/useRetomada.ts';
import { itemMenu } from '../menu.ts';
import { PERMISSAO_ADMINISTRAR } from './ConcederPermissao.tsx';

const CAMINHO_OPERADORES = itemMenu('operadores').caminho;

export interface PermissaoAfetada {
  codigo: string;
  nome: string;
  sensivel: boolean;
}

/**
 * "Desativar operador" e "Ativar operador" (etapa 7a), dentro da seção "Situação do operador".
 * A seção NÃO aparece para o próprio operador logado (o banco recusaria com SC017).
 * - Desativar: lista as permissões que deixam de valer (as efetivas agora). Elas continuam
 *   registradas (vigentes) e voltam a valer se ele for ativado. Desativar o único titular de
 *   "Administrar permissões" o banco recusa (SC023, ultimo_titular).
 * - Ativar: lista as vigentes que VOLTAM a valer (as de permissão ativa no catálogo), com aviso
 *   reforçado se houver sensível; se a conta do usuário não está ativa, elas só valem quando ela
 *   voltar a ativo.
 * - O corte é na Central (a pessoa continua entrando no Keycloak, mas recebe "Acesso restrito").
 */
export function SituacaoOperador({
  operadorId,
  ativar,
  afetadas,
  contaAtiva,
  paginaOrigem,
  retomado,
  aoConcluir,
  aoDesatualizado,
  aoFechar,
  aoMudarSituacao,
}: {
  operadorId: string;
  /** true: ativar; false: desativar. */
  ativar: boolean;
  /** Desativar: as que deixam de valer. Ativar: as que voltam a valer. */
  afetadas: PermissaoAfetada[];
  /** A conta do usuário (status) está ativa? */
  contaAtiva: boolean;
  paginaOrigem: number;
  retomado: boolean;
  aoConcluir: () => void;
  aoDesatualizado: (erro: ErroCentral) => void;
  aoFechar: () => void;
  aoMudarSituacao: (situacao: SituacaoPainel) => void;
}) {
  const { cliente } = useSessaoCentral();
  const ids = useId();
  const titulo = useRef<HTMLHeadingElement>(null);
  const rotulo = ativar ? 'Ativar operador' : 'Desativar operador';
  const listaAfetadas =
    afetadas.length === 0
      ? 'Nenhuma.'
      : afetadas.map((p) => (p.sensivel ? `${p.nome} (sensível)` : p.nome)).join(', ');

  useEffect(() => {
    titulo.current?.focus();
  }, []);

  return (
    <div className="flex flex-col gap-3" aria-labelledby={`${ids}-titulo`} role="group">
      <h3 id={`${ids}-titulo`} ref={titulo} tabIndex={-1} className="font-bold text-marinho">
        {rotulo}
      </h3>
      <PainelAcao<Record<string, never>, undefined>
        acao={ativar ? 'ativar' : 'desativar'}
        tituloRevisao={ativar ? 'Revisar a ativação' : 'Revisar a desativação'}
        resumo={() => [
          { termo: 'Operador', valor: 'este operador' },
          {
            termo: ativar ? 'Voltam a valer' : 'Deixam de valer',
            valor: listaAfetadas,
          },
        ]}
        avisos={() =>
          ativar ? (
            <>
              {afetadas.some((p) => p.sensivel) && (
                <CartaoAviso
                  variante="atencao"
                  titulo="Atenção: permissões sensíveis voltam a valer"
                >
                  <p>
                    Ao ativar, as permissões vigentes deste operador voltam a valer na hora,
                    inclusive as sensíveis listadas acima.
                  </p>
                </CartaoAviso>
              )}
              {!contaAtiva && (
                <p className="text-sm text-texto">
                  A conta deste usuário não está ativa: as permissões só voltam a valer quando ela
                  voltar a ativo.
                </p>
              )}
            </>
          ) : (
            <>
              <p className="text-sm text-texto">
                Ele perde o acesso à Central na próxima ação. As permissões continuam registradas,
                sem valer, e voltam a valer se ele for ativado. O acesso ao Keycloak não muda.
              </p>
              {afetadas.some((p) => p.codigo === PERMISSAO_ADMINISTRAR) && (
                <CartaoAviso variante="atencao" titulo="Atenção: administrar permissões">
                  <p>
                    Ele deixa de conceder e revogar permissões. Se for o único com essa permissão, a
                    Central recusa a desativação.
                  </p>
                </CartaoAviso>
              )}
            </>
          )
        }
        registro={`A ${ativar ? 'ativação' : 'desativação'} e o motivo ficam registrados na auditoria.`}
        rotuloConfirmar={ativar ? 'Confirmar e ativar' : 'Confirmar e desativar'}
        enviar={({ motivo }) => cliente.definirOperadorAtivo(operadorId, ativar, { motivo })}
        destinoDoRedirect={() =>
          destinoComRetomada(
            `${CAMINHO_OPERADORES}/${operadorId}`,
            paginaOrigem,
            ativar ? 'ativar' : 'desativar',
          )
        }
        mantidoNoRedirect="a ação escolhida é mantida"
        aoSucesso={aoConcluir}
        aoDesatualizado={aoDesatualizado}
        retomado={retomado}
        textoRetomado={`Digite o motivo de novo para concluir a ${ativar ? 'ativação' : 'desativação'}.`}
        aoFechar={aoFechar}
        aoMudarSituacao={aoMudarSituacao}
      />
    </div>
  );
}
