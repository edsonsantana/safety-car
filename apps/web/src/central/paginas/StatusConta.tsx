import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { CartaoAviso } from '../../componentes/CartaoAviso.tsx';
import type { ErroCentral } from '../api/erros.ts';
import type { StatusAlteravel } from '../api/tipos.ts';
import { useSessaoCentral } from '../autenticacao/contexto.ts';
import { PainelAcao, type SituacaoPainel } from '../componentes/acao/PainelAcao.tsx';
import { destinoComRetomada } from '../componentes/acao/useRetomada.ts';
import { statusOferecidos, validarNovoStatus } from '../formularios/status.ts';
import { ROTULO_STATUS_USUARIO } from '../formatacao.ts';
import { itemMenu } from '../menu.ts';
import { PERMISSAO_ADMINISTRAR } from './ConcederPermissao.tsx';
import type { PermissaoAfetada } from './SituacaoOperador.tsx';

const CAMINHO_OPERADORES = itemMenu('operadores').caminho;

const nomeDaOpcao = (novo: StatusAlteravel, atual: StatusAlteravel) =>
  novo !== 'ativo'
    ? ROTULO_STATUS_USUARIO[novo]
    : atual === 'bloqueado'
      ? 'Ativo (desbloquear a conta)'
      : 'Ativo (reativar a conta)';

const listaDe = (permissoes: PermissaoAfetada[]) =>
  permissoes.length === 0
    ? 'Nenhuma.'
    : permissoes.map((p) => (p.sensivel ? `${p.nome} (sensível)` : p.nome)).join(', ');

/**
 * "Alterar status da conta" (etapa 7b), na seção "Status da conta" do detalhe do operador, que
 * NÃO aparece para o próprio operador logado (o banco recusaria com SC017).
 * - Só entre ativo, suspenso e bloqueado (a API não aceita outro); pendente ou excluído não muda
 *   por aqui.
 * - Suspenso e bloqueado têm o MESMO efeito de acesso: a Central devolve 403 ("Acesso
 *   restrito"); as permissões continuam vigentes, sem valer. O Keycloak não muda.
 * - Reativar ou desbloquear (→ ativo): aviso forte com as permissões vigentes que VOLTAM a
 *   valer, inclusive as sensíveis.
 * - Suspender ou bloquear o único titular de "Administrar permissões" valendo: o banco recusa
 *   (SC023, ultimo_titular).
 */
export function StatusConta({
  operadorId,
  atual,
  operadorAtivo,
  deixamDeValer,
  voltamAValer,
  statusInicial,
  paginaOrigem,
  aoConcluir,
  aoDesatualizado,
  aoFechar,
  aoMudarSituacao,
}: {
  operadorId: string;
  atual: StatusAlteravel;
  /** O cadastro de operador está ativo? (inativo: as permissões não valem de todo jeito) */
  operadorAtivo: boolean;
  /** As permissões efetivas agora (deixam de valer ao suspender ou bloquear uma conta ativa). */
  deixamDeValer: PermissaoAfetada[];
  /** As vigentes de permissão ativa no catálogo (voltam a valer ao reativar ou desbloquear). */
  voltamAValer: PermissaoAfetada[];
  /** Status escolhido antes do redirect do step-up (já validado contra os oferecidos). */
  statusInicial: StatusAlteravel | undefined;
  paginaOrigem: number;
  aoConcluir: (novo: StatusAlteravel) => void;
  aoDesatualizado: (erro: ErroCentral) => void;
  aoFechar: () => void;
  aoMudarSituacao: (situacao: SituacaoPainel) => void;
}) {
  const { cliente } = useSessaoCentral();
  const ids = useId();
  const titulo = useRef<HTMLHeadingElement>(null);
  const oferecidos = statusOferecidos(atual);
  const [novo, setNovo] = useState<string>(statusInicial ?? '');
  const [erroNovo, setErroNovo] = useState(false);
  const idNovo = `${ids}-novo`;
  const idErroNovo = `${ids}-erro-novo`;

  // Aberto por um clique (ou pela volta do redirect): o foco vai para o título do painel.
  useEffect(() => {
    titulo.current?.focus();
  }, []);

  const validarCampos = useCallback(() => {
    const resultado = validarNovoStatus(novo, atual);
    setErroNovo(!resultado.ok);
    return resultado.ok
      ? { ok: true as const, valor: { status: resultado.status } }
      : { ok: false as const };
  }, [novo, atual]);

  return (
    <div className="flex flex-col gap-3" aria-labelledby={`${ids}-titulo`} role="group">
      <h3 id={`${ids}-titulo`} ref={titulo} tabIndex={-1} className="font-bold text-marinho">
        Alterar status da conta
      </h3>
      <PainelAcao<{ status: StatusAlteravel }, StatusAlteravel>
        acao="status"
        campos={
          <div className="flex flex-col gap-1">
            <label htmlFor={idNovo} className="font-semibold text-texto">
              Novo status
            </label>
            <select
              id={idNovo}
              value={novo}
              onChange={(e) => {
                setNovo(e.target.value);
              }}
              aria-invalid={erroNovo}
              aria-describedby={erroNovo ? idErroNovo : undefined}
              className="min-h-11 rounded-lg border-2 border-borda-campo bg-branco px-3 text-texto"
            >
              <option value="">Escolha o novo status…</option>
              {oferecidos.map((s) => (
                <option key={s} value={s}>
                  {nomeDaOpcao(s, atual)}
                </option>
              ))}
            </select>
            {erroNovo && (
              <p id={idErroNovo} className="text-sm font-semibold text-erro">
                Escolha o novo status.
              </p>
            )}
          </div>
        }
        validarCampos={validarCampos}
        tituloRevisao="Revisar o status da conta"
        resumo={({ status }) => [
          { termo: 'Conta', valor: 'deste operador' },
          { termo: 'Status atual', valor: ROTULO_STATUS_USUARIO[atual] },
          { termo: 'Novo status', valor: ROTULO_STATUS_USUARIO[status] },
          status === 'ativo'
            ? { termo: 'Voltam a valer', valor: listaDe(voltamAValer) }
            : {
                termo: 'Deixam de valer',
                valor: atual === 'ativo' ? listaDe(deixamDeValer) : 'Nenhuma (já sem acesso).',
              },
        ]}
        avisos={({ status }) =>
          status === 'ativo' ? (
            <CartaoAviso
              variante="atencao"
              titulo={
                atual === 'bloqueado'
                  ? 'Atenção: desbloquear devolve o acesso'
                  : 'Atenção: reativar devolve o acesso'
              }
            >
              <p>
                {voltamAValer.length === 0
                  ? 'A pessoa volta a acessar a Central, sem nenhuma permissão vigente.'
                  : 'A pessoa volta a acessar a Central e as permissões vigentes listadas acima voltam a valer assim que você confirmar, inclusive as sensíveis.'}
              </p>
              {!operadorAtivo && (
                <p>
                  O cadastro de operador está inativo: as permissões só valem quando ele for
                  ativado.
                </p>
              )}
            </CartaoAviso>
          ) : (
            <>
              <p className="text-sm text-texto">
                Suspenso e bloqueado têm o mesmo efeito de acesso: a Central recusa (403,
                &quot;Acesso restrito&quot;) a próxima ação desta pessoa e as permissões deixam de
                valer, sem ser revogadas. O Keycloak não muda: ela continua conseguindo entrar lá.
              </p>
              {atual === 'ativo' &&
                deixamDeValer.some((p) => p.codigo === PERMISSAO_ADMINISTRAR) && (
                  <CartaoAviso variante="atencao" titulo="Atenção: administrar permissões">
                    <p>
                      Ela deixa de conceder e revogar permissões. Se for a única com essa permissão
                      valendo, a Central recusa a mudança.
                    </p>
                  </CartaoAviso>
                )}
            </>
          )
        }
        registro="A mudança de status e o motivo ficam registrados na auditoria."
        rotuloConfirmar="Confirmar e alterar o status"
        enviar={async ({ status, motivo }) => {
          const resultado = await cliente.definirStatusUsuario(operadorId, { status, motivo });
          // O sucesso leva o status ENVIADO (o da revisão), para o aviso da página.
          return resultado.ok ? { ok: true, valor: status } : resultado;
        }}
        destinoDoRedirect={({ status }) =>
          destinoComRetomada(`${CAMINHO_OPERADORES}/${operadorId}`, paginaOrigem, 'status', status)
        }
        mantidoNoRedirect="o status escolhido é mantido"
        aoSucesso={aoConcluir}
        aoDesatualizado={aoDesatualizado}
        retomado={statusInicial !== undefined}
        textoRetomado="Digite o motivo de novo para concluir a mudança de status."
        aoFechar={aoFechar}
        aoMudarSituacao={aoMudarSituacao}
      />
    </div>
  );
}
