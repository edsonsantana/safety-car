import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Botao } from '../../componentes/Botao.tsx';
import { CartaoAviso } from '../../componentes/CartaoAviso.tsx';
import { CODIGOS_LOCAIS, mensagemDoErro } from '../api/erros.ts';
import type { PermissaoCatalogo } from '../api/tipos.ts';
import { useSessaoCentral } from '../autenticacao/contexto.ts';
import {
  type ErroCodigo,
  type ErroMotivo,
  MOTIVO_MAXIMO,
  MOTIVO_MINIMO,
  tamanhoMotivo,
  TEXTO_ERRO_FORMULARIO,
  validarConcessao,
} from '../formularios/concessao.ts';
import { useAcaoComCodigo } from '../passoCodigo/useAcaoComCodigo.ts';

interface Props {
  operadorId: string;
  /** Permissões ATIVAS do catálogo que o operador não tem vigentes. */
  oferecidas: PermissaoCatalogo[];
  /** Permissão escolhida antes do redirect do step-up (já validada contra `oferecidas`). */
  codigoInicial: string | undefined;
  paginaOrigem: number;
  /** Depois do sucesso: recarrega o detalhe. */
  aoConceder: () => void;
}

const PERMISSAO_ADMINISTRAR = 'conceder_permissao';

/**
 * "Conceder permissão" (etapa 6, a primeira escrita): formulário → revisão → confirmação.
 * - Validação com as regras da API (zod/mini); os textos de erro são do front.
 * - "Confirmar e conceder" passa pelo step-up (useAcaoComCodigo); um envio por vez.
 * - O motivo fica só no estado deste componente: nunca no log, no storage, na URL nem em
 *   aviso ao leitor de tela (o aviso de sucesso, no detalhe, não o repete). Some no sucesso.
 * - Só existe na rota do detalhe, que já exige conceder_permissao; a API e o banco conferem
 *   de novo (e recusam conceder a si mesmo, SC017).
 */
export function ConcederPermissao({
  operadorId,
  oferecidas,
  codigoInicial,
  paginaOrigem,
  aoConceder,
}: Props) {
  const { cliente } = useSessaoCentral();
  const ids = useId();
  const [passo, setPasso] = useState<'editar' | 'revisar'>('editar');
  const [codigo, setCodigo] = useState(codigoInicial ?? '');
  const [motivo, setMotivo] = useState('');
  const [erros, setErros] = useState<{ codigo?: ErroCodigo; motivo?: ErroMotivo }>({});
  const [avisoRetorno, setAvisoRetorno] = useState(codigoInicial !== undefined);
  // O pedido revisado (o motivo já aparado); só em memória.
  const [pedido, setPedido] = useState<{ codigo: string; motivo: string } | undefined>();
  const tituloRevisao = useRef<HTMLHeadingElement>(null);

  const acao = useCallback(() => {
    if (pedido === undefined) throw new Error('concessão sem revisão');
    return cliente.concederPermissao(operadorId, pedido);
  }, [cliente, operadorId, pedido]);

  const destinoDoRedirect = useCallback(
    () =>
      `/central/operadores/${operadorId}?pagina=${String(paginaOrigem)}&conceder=${pedido?.codigo ?? ''}`,
    [operadorId, paginaOrigem, pedido],
  );

  const aoSucesso = useCallback(() => {
    // O motivo some da memória do formulário.
    setPedido(undefined);
    setMotivo('');
    setCodigo('');
    setErros({});
    setPasso('editar');
    setAvisoRetorno(false);
    aoConceder();
  }, [aoConceder]);

  const { estado, executar, confirmarEEnviar, cancelar, continuarNestaJanela, reiniciar } =
    useAcaoComCodigo(acao, destinoDoRedirect, { aoSucesso });

  useEffect(() => {
    if (passo === 'revisar') tituloRevisao.current?.focus();
  }, [passo]);

  function revisar(evento: { preventDefault: () => void }) {
    evento.preventDefault();
    const resultado = validarConcessao({ codigo, motivo });
    if (!resultado.ok) {
      setErros(resultado.erros);
      return;
    }
    setErros({});
    setPedido(resultado.valor);
    reiniciar();
    setPasso('revisar');
  }

  const ocupado = estado.tipo === 'enviando' || estado.tipo === 'confirmando_codigo';
  const escolhida = oferecidas.find((p) => p.codigo === pedido?.codigo);
  const idCodigo = `${ids}-codigo`;
  const idMotivo = `${ids}-motivo`;
  const idAviso = `${ids}-aviso`;
  const idContador = `${ids}-contador`;
  const idErroCodigo = `${ids}-erro-codigo`;
  const idErroMotivo = `${ids}-erro-motivo`;

  return (
    <section aria-labelledby={`${ids}-titulo`} className="flex flex-col gap-3">
      <h2 id={`${ids}-titulo`} className="text-lg font-bold text-marinho">
        Conceder permissão
      </h2>

      {passo === 'editar' && (
        <>
          {avisoRetorno && (
            <CartaoAviso titulo="Código confirmado">
              <p>Digite o motivo de novo para concluir a concessão.</p>
            </CartaoAviso>
          )}
          {oferecidas.length === 0 ? (
            <p className="text-texto">Este operador já tem todas as permissões ativas.</p>
          ) : (
            <form noValidate onSubmit={revisar} className="flex flex-col gap-3">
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
                  aria-invalid={erros.codigo !== undefined}
                  aria-describedby={erros.codigo ? idErroCodigo : undefined}
                  className="min-h-11 rounded-lg border-2 border-borda-campo bg-branco px-3 text-texto"
                >
                  <option value="">Escolha a permissão…</option>
                  {oferecidas.map((p) => (
                    <option key={p.codigo} value={p.codigo}>
                      {p.sensivel ? `${p.nome} (sensível)` : p.nome}
                    </option>
                  ))}
                </select>
                {erros.codigo && (
                  <p id={idErroCodigo} className="text-sm font-semibold text-erro">
                    {TEXTO_ERRO_FORMULARIO[erros.codigo]}
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor={idMotivo} className="font-semibold text-texto">
                  Motivo
                </label>
                <p id={idAviso} className="text-sm text-texto-sec">
                  O motivo vai para o histórico e para a auditoria. Não escreva dado pessoal: nome,
                  e-mail, CPF ou telefone.
                </p>
                <textarea
                  id={idMotivo}
                  value={motivo}
                  onChange={(e) => {
                    setMotivo(e.target.value);
                  }}
                  rows={4}
                  autoComplete="off"
                  spellCheck
                  aria-invalid={erros.motivo !== undefined}
                  aria-describedby={[idAviso, idContador, erros.motivo ? idErroMotivo : '']
                    .filter(Boolean)
                    .join(' ')}
                  className="rounded-lg border-2 border-borda-campo bg-branco p-3 text-texto"
                />
                <p id={idContador} className="text-sm text-texto-sec">
                  {`${String(tamanhoMotivo(motivo))} de ${String(MOTIVO_MAXIMO)} caracteres (mínimo ${String(MOTIVO_MINIMO)}).`}
                </p>
                {erros.motivo && (
                  <p id={idErroMotivo} className="text-sm font-semibold text-erro">
                    {TEXTO_ERRO_FORMULARIO[erros.motivo]}
                  </p>
                )}
              </div>

              <Botao type="submit" className="self-start">
                Revisar
              </Botao>
            </form>
          )}
        </>
      )}

      {passo === 'revisar' && pedido && (
        <div className="flex flex-col gap-3">
          <h3 ref={tituloRevisao} tabIndex={-1} className="font-bold text-marinho">
            Revisar a concessão
          </h3>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-texto sm:grid-cols-[max-content_1fr]">
            <dt className="font-semibold">Permissão</dt>
            <dd>{escolhida?.nome ?? pedido.codigo}</dd>
            <dt className="font-semibold">Para</dt>
            <dd>este operador</dd>
            <dt className="font-semibold">Motivo</dt>
            <dd className="break-words whitespace-pre-wrap">{pedido.motivo}</dd>
          </dl>

          {pedido.codigo === PERMISSAO_ADMINISTRAR ? (
            <CartaoAviso variante="atencao" titulo="Atenção: administrar permissões">
              <p>
                Com esta permissão, o operador poderá conceder e revogar qualquer permissão,
                inclusive esta, e cadastrar, ativar e desativar operadores.
              </p>
            </CartaoAviso>
          ) : escolhida?.sensivel ? (
            <CartaoAviso variante="atencao" titulo="Atenção: permissão sensível">
              <p>
                As ações desta permissão mudam regras ou acessos da Central e pedem o código do
                autenticador confirmado há pouco.
              </p>
            </CartaoAviso>
          ) : null}
          <p className="text-sm text-texto-sec">
            A concessão e o motivo ficam registrados no histórico e na auditoria.
          </p>

          <EstadoDoEnvio
            estado={estado.tipo}
            erro={estado.tipo === 'erro' ? estado.erro : undefined}
            motivoFalha={estado.tipo === 'codigo_falhou' ? estado.motivo : undefined}
            depoisDeConfirmar={estado.tipo === 'precisa_codigo' && estado.depoisDeConfirmar}
            confirmarEEnviar={confirmarEEnviar}
            cancelar={cancelar}
            continuarNestaJanela={continuarNestaJanela}
          />

          <div className="flex flex-wrap gap-3">
            <Botao disabled={ocupado} onClick={executar}>
              Confirmar e conceder
            </Botao>
            <Botao
              variante="secundario"
              disabled={ocupado}
              onClick={() => {
                reiniciar();
                setPasso('editar');
              }}
            >
              Voltar
            </Botao>
          </div>
        </div>
      )}
    </section>
  );
}

function EstadoDoEnvio({
  estado,
  erro,
  motivoFalha,
  depoisDeConfirmar,
  confirmarEEnviar,
  cancelar,
  continuarNestaJanela,
}: {
  estado: string;
  erro: Parameters<typeof mensagemDoErro>[0] | undefined;
  motivoFalha: 'bloqueado' | 'falhou' | undefined;
  depoisDeConfirmar: boolean;
  confirmarEEnviar: () => void;
  cancelar: () => void;
  continuarNestaJanela: () => Promise<void>;
}) {
  if (estado === 'enviando') return <p role="status">Enviando…</p>;
  if (estado === 'confirmando_codigo') {
    return (
      <div className="flex flex-col gap-2">
        <p role="status">Confirme o código do autenticador na janela que abriu.</p>
        <Botao variante="secundario" className="self-start" onClick={cancelar}>
          Cancelar
        </Botao>
      </div>
    );
  }
  if (estado === 'precisa_codigo') {
    return (
      <CartaoAviso variante="erro" reacaoAAcao>
        <p>{mensagemDoErro({ status: 401, codigo: 'otp_recente_exigido' })}</p>
        {depoisDeConfirmar && <p>O código confirmado não foi aceito. Confirme de novo.</p>}
        <Botao variante="secundario" className="mt-2" onClick={confirmarEEnviar}>
          Confirmar código
        </Botao>
      </CartaoAviso>
    );
  }
  if (estado === 'codigo_falhou' && motivoFalha) {
    return (
      <CartaoAviso variante="erro" reacaoAAcao>
        <p>
          {mensagemDoErro({
            status: null,
            codigo:
              motivoFalha === 'bloqueado'
                ? CODIGOS_LOCAIS.codigoBloqueado
                : CODIGOS_LOCAIS.codigoFalhou,
          })}
        </p>
        <p className="mt-2">
          Continuar nesta janela sai desta página para confirmar o código.{' '}
          <strong>O motivo digitado será perdido</strong> e precisará ser digitado de novo; a
          permissão escolhida é mantida.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Botao variante="secundario" onClick={confirmarEEnviar}>
            Tentar de novo
          </Botao>
          <Botao
            variante="secundario"
            onClick={() => {
              void continuarNestaJanela();
            }}
          >
            Continuar nesta janela
          </Botao>
        </div>
      </CartaoAviso>
    );
  }
  if (estado === 'codigo_cancelado') {
    return (
      <p className="text-texto">
        {mensagemDoErro({ status: null, codigo: CODIGOS_LOCAIS.codigoCancelado })}
      </p>
    );
  }
  if (estado === 'erro' && erro) {
    return (
      <CartaoAviso variante="erro" reacaoAAcao>
        <p>{mensagemDoErro(erro)}</p>
      </CartaoAviso>
    );
  }
  return null;
}
