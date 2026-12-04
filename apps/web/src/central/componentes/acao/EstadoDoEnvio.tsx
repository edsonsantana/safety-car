import { Botao } from '../../../componentes/Botao.tsx';
import { CartaoAviso } from '../../../componentes/CartaoAviso.tsx';
import { CODIGOS_LOCAIS, type ErroCentral, mensagemDoErro } from '../../api/erros.ts';
import type { EstadoAcao } from '../../passoCodigo/useAcaoComCodigo.ts';

/**
 * O que a tela mostra durante e depois do envio de uma escrita ★ (etapa 6, agora comum):
 * enviando; popup do código aberto (com "Cancelar"); "Confirmar código" depois do 401
 * otp_recente_exigido; popup bloqueado ou com falha ("Tentar de novo" ou "Continuar nesta
 * janela", com o aviso de que o motivo se perde); cancelado; e o erro, com o texto da ação.
 * Nenhum texto repete o motivo.
 */
export function EstadoDoEnvio({
  estado,
  mensagem,
  ocultarErro,
  mantido,
  confirmarEEnviar,
  cancelar,
  continuarNestaJanela,
}: {
  estado: EstadoAcao<unknown>;
  /** Texto do erro (o da ação, ou o do catálogo). */
  mensagem: (erro: ErroCentral) => string;
  /** Erros que a página mostra no lugar deste (ex.: tela desatualizada, que recarrega). */
  ocultarErro?: (erro: ErroCentral) => boolean;
  /** O que o redirect mantém (ex.: "a permissão escolhida é mantida"). */
  mantido: string;
  confirmarEEnviar: () => void;
  cancelar: () => void;
  continuarNestaJanela: () => Promise<void>;
}) {
  switch (estado.tipo) {
    case 'enviando':
      return <p role="status">Enviando…</p>;
    case 'confirmando_codigo':
      return (
        <div className="flex flex-col gap-2">
          <p role="status">Confirme o código do autenticador na janela que abriu.</p>
          <Botao variante="secundario" className="self-start" onClick={cancelar}>
            Cancelar
          </Botao>
        </div>
      );
    case 'precisa_codigo':
      return (
        <CartaoAviso variante="erro" reacaoAAcao>
          <p>{mensagemDoErro({ status: 401, codigo: 'otp_recente_exigido' })}</p>
          {estado.depoisDeConfirmar && <p>O código confirmado não foi aceito. Confirme de novo.</p>}
          <Botao variante="secundario" className="mt-2" onClick={confirmarEEnviar}>
            Confirmar código
          </Botao>
        </CartaoAviso>
      );
    case 'codigo_falhou':
      return (
        <CartaoAviso variante="erro" reacaoAAcao>
          <p>
            {mensagemDoErro({
              status: null,
              codigo:
                estado.motivo === 'bloqueado'
                  ? CODIGOS_LOCAIS.codigoBloqueado
                  : CODIGOS_LOCAIS.codigoFalhou,
            })}
          </p>
          <p className="mt-2">
            Continuar nesta janela sai desta página para confirmar o código.{' '}
            <strong>O motivo digitado será perdido</strong> e precisará ser digitado de novo;{' '}
            {mantido}.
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
    case 'codigo_cancelado':
      return (
        <p className="text-texto">
          {mensagemDoErro({ status: null, codigo: CODIGOS_LOCAIS.codigoCancelado })}
        </p>
      );
    case 'erro':
      if (ocultarErro?.(estado.erro)) return null;
      return (
        <CartaoAviso variante="erro" reacaoAAcao>
          <p>{mensagem(estado.erro)}</p>
        </CartaoAviso>
      );
    default:
      return null;
  }
}
