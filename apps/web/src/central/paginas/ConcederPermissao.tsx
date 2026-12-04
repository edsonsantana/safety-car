import { useCallback, useId, useState } from 'react';
import { CartaoAviso } from '../../componentes/CartaoAviso.tsx';
import type { ErroCentral } from '../api/erros.ts';
import type { PermissaoCatalogo } from '../api/tipos.ts';
import { useSessaoCentral } from '../autenticacao/contexto.ts';
import { PainelAcao, type SituacaoPainel } from '../componentes/acao/PainelAcao.tsx';
import { destinoComRetomada } from '../componentes/acao/useRetomada.ts';
import { type ErroCodigo, TEXTO_ERRO_FORMULARIO, validarCodigo } from '../formularios/concessao.ts';
import { itemMenu } from '../menu.ts';

const CAMINHO_OPERADORES = itemMenu('operadores').caminho;
export const PERMISSAO_ADMINISTRAR = 'conceder_permissao';

/**
 * "Conceder permissão" (etapa 6; desde a 7a, sobre o PainelAcao comum): o código da permissão,
 * o motivo, a revisão e a confirmação pelo step-up. É o painel aberto por padrão no detalhe.
 * Só existe na rota do detalhe, que já exige conceder_permissao; a API e o banco conferem de
 * novo (e recusam conceder a si mesmo, SC017).
 */
export function ConcederPermissao({
  operadorId,
  oferecidas,
  codigoInicial,
  paginaOrigem,
  aoConceder,
  aoDesatualizado,
  aoMudarSituacao,
}: {
  operadorId: string;
  /** Permissões ATIVAS do catálogo que o operador não tem vigentes. */
  oferecidas: PermissaoCatalogo[];
  /** Permissão escolhida antes do redirect do step-up (já validada contra `oferecidas`). */
  codigoInicial: string | undefined;
  paginaOrigem: number;
  aoConceder: () => void;
  aoDesatualizado: (erro: ErroCentral) => void;
  aoMudarSituacao?: ((situacao: SituacaoPainel) => void) | undefined;
}) {
  const { cliente } = useSessaoCentral();
  const ids = useId();
  const [codigo, setCodigo] = useState(codigoInicial ?? '');
  const [erroCodigo, setErroCodigo] = useState<ErroCodigo | undefined>();
  const idCodigo = `${ids}-codigo`;
  const idErroCodigo = `${ids}-erro-codigo`;

  const validarCampos = useCallback(() => {
    const resultado = validarCodigo(codigo);
    setErroCodigo(resultado.ok ? undefined : resultado.erro);
    return resultado.ok ? { ok: true as const, valor: { codigo } } : { ok: false as const };
  }, [codigo]);

  const nomeDe = (escolhido: string) =>
    oferecidas.find((p) => p.codigo === escolhido)?.nome ?? escolhido;
  const sensivel = (escolhido: string) =>
    oferecidas.find((p) => p.codigo === escolhido)?.sensivel === true;

  return (
    <section aria-labelledby={`${ids}-titulo`} className="flex flex-col gap-3">
      <h2 id={`${ids}-titulo`} className="text-lg font-bold text-marinho">
        Conceder permissão
      </h2>
      {oferecidas.length === 0 ? (
        <p className="text-texto">Este operador já tem todas as permissões ativas.</p>
      ) : (
        <PainelAcao<{ codigo: string }, unknown>
          acao="conceder"
          campos={
            <div className="flex flex-col gap-1">
              <label htmlFor={idCodigo} className="font-semibold text-texto">
                Permissão
              </label>
              <select
                id={idCodigo}
                value={codigo}
                onChange={(e) => {
                  setCodigo(e.target.value);
                }}
                aria-invalid={erroCodigo !== undefined}
                aria-describedby={erroCodigo ? idErroCodigo : undefined}
                className="min-h-11 rounded-lg border-2 border-borda-campo bg-branco px-3 text-texto"
              >
                <option value="">Escolha a permissão…</option>
                {oferecidas.map((p) => (
                  <option key={p.codigo} value={p.codigo}>
                    {p.sensivel ? `${p.nome} (sensível)` : p.nome}
                  </option>
                ))}
              </select>
              {erroCodigo && (
                <p id={idErroCodigo} className="text-sm font-semibold text-erro">
                  {TEXTO_ERRO_FORMULARIO[erroCodigo]}
                </p>
              )}
            </div>
          }
          validarCampos={validarCampos}
          tituloRevisao="Revisar a concessão"
          resumo={(pedido) => [
            { termo: 'Permissão', valor: nomeDe(pedido.codigo) },
            { termo: 'Para', valor: 'este operador' },
          ]}
          avisos={(pedido) =>
            pedido.codigo === PERMISSAO_ADMINISTRAR ? (
              <CartaoAviso variante="atencao" titulo="Atenção: administrar permissões">
                <p>
                  Com esta permissão, o operador poderá conceder e revogar qualquer permissão,
                  inclusive esta, e cadastrar, ativar e desativar operadores.
                </p>
              </CartaoAviso>
            ) : sensivel(pedido.codigo) ? (
              <CartaoAviso variante="atencao" titulo="Atenção: permissão sensível">
                <p>
                  As ações desta permissão mudam regras ou acessos da Central e pedem o código do
                  autenticador confirmado há pouco.
                </p>
              </CartaoAviso>
            ) : null
          }
          registro="A concessão e o motivo ficam registrados no histórico e na auditoria."
          rotuloConfirmar="Confirmar e conceder"
          enviar={(pedido) => cliente.concederPermissao(operadorId, pedido)}
          destinoDoRedirect={(pedido) =>
            destinoComRetomada(
              `${CAMINHO_OPERADORES}/${operadorId}`,
              paginaOrigem,
              'conceder',
              pedido.codigo,
            )
          }
          mantidoNoRedirect="a permissão escolhida é mantida"
          aoSucesso={aoConceder}
          aoDesatualizado={aoDesatualizado}
          retomado={codigoInicial !== undefined}
          textoRetomado="Digite o motivo de novo para concluir a concessão."
          aoMudarSituacao={aoMudarSituacao}
        />
      )}
    </section>
  );
}
