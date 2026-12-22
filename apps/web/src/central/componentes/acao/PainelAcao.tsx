import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { Botao } from '../../../componentes/Botao.tsx';
import { CartaoAviso } from '../../../componentes/CartaoAviso.tsx';
import type { Resultado } from '../../api/cliente.ts';
import {
  type AcaoOperador,
  CODIGOS_DESATUALIZADO,
  type ErroCentral,
  mensagemDaAcao,
} from '../../api/erros.ts';
import { type ErroMotivo, validarMotivo } from '../../formularios/motivo.ts';
import { useAcaoComCodigo } from '../../passoCodigo/useAcaoComCodigo.ts';
import { CampoMotivo } from './CampoMotivo.tsx';
import { EstadoDoEnvio } from './EstadoDoEnvio.tsx';
import { type ItemResumo, RevisaoAcao } from './RevisaoAcao.tsx';

/** Situação do painel que a página precisa saber (um painel aberto por vez). */
export interface SituacaoPainel {
  /** Há motivo digitado (abrir outro painel o descartaria). */
  sujo: boolean;
  /** Envio ou confirmação do código em andamento (nada mais abre). */
  ocupado: boolean;
}

const ehDesatualizado = (erro: ErroCentral) => CODIGOS_DESATUALIZADO.includes(erro.codigo);

/**
 * Uma escrita ★ da Central em dois passos, dentro da página (sem modal): editar (campos
 * próprios + motivo) → revisar (resumo, avisos, "Entendo" quando pedida) → confirmar, pelo
 * step-up do useAcaoComCodigo (preventivo e reativo, repetição única, outra conta, abort ao
 * desmontar, exceção vira erro, um envio por vez).
 *
 * - O motivo fica só no estado deste componente: nunca no log, no storage, na URL, no título
 *   nem em aviso ao leitor de tela. Some no sucesso e ao fechar.
 * - O erro do motivo só nasce no "Revisar"; digitar nunca o cria. Na tela, ele some assim que o
 *   motivo fica válido (10 a 500 caracteres depois do trim), sem esperar outro "Revisar"; se o
 *   motivo voltar a ficar inválido, o erro só reaparece no próximo "Revisar".
 * - `X` são os campos próprios da ação (ex.: o código da permissão na concessão); quem usa o
 *   painel os controla e os valida em `validarCampos`, mostrando os próprios erros.
 * - Erro de tela desatualizada (CODIGOS_DESATUALIZADO): o painel não o mostra; avisa a página
 *   (`aoDesatualizado`), que mostra o texto da ação e recarrega o detalhe.
 * - Opcionais da 9-3b (sem eles, o painel é exatamente o de sempre): `camposDepoisDoMotivo`
 *   (campos próprios depois do motivo), `desatualizado` (quais erros contam como tela
 *   desatualizada; padrão: CODIGOS_DESATUALIZADO) e `aoErro` (a página é avisada de todo erro
 *   da API, para reagir sem esconder o texto).
 */
export function PainelAcao<X extends object, T>({
  acao,
  campos,
  camposDepoisDoMotivo,
  validarCampos,
  tituloRevisao,
  resumo,
  avisos,
  registro,
  ciencia,
  rotuloConfirmar,
  enviar,
  destinoDoRedirect,
  mantidoNoRedirect,
  aoSucesso,
  aoDesatualizado,
  desatualizado = ehDesatualizado,
  aoErro,
  retomado,
  textoRetomado,
  aoFechar,
  aoMudarSituacao,
}: {
  acao: AcaoOperador;
  campos?: ReactNode;
  camposDepoisDoMotivo?: ReactNode;
  validarCampos?: () => { ok: true; valor: X } | { ok: false };
  tituloRevisao: string;
  resumo: (pedido: X) => ItemResumo[];
  avisos?: (pedido: X) => ReactNode;
  registro: string;
  ciencia?: (pedido: X) => string | undefined;
  rotuloConfirmar: string;
  enviar: (pedido: X & { motivo: string }) => Promise<Resultado<T>>;
  destinoDoRedirect: (pedido: X) => string;
  mantidoNoRedirect: string;
  aoSucesso: (valor: T) => void;
  aoDesatualizado: (erro: ErroCentral) => void;
  desatualizado?: (erro: ErroCentral) => boolean;
  aoErro?: ((erro: ErroCentral) => void) | undefined;
  /** Volta do redirect do step-up: aviso para digitar o motivo de novo. */
  retomado: boolean;
  textoRetomado: string;
  /** Botão "Fechar" no primeiro passo (painéis que não ficam abertos por padrão). */
  aoFechar?: () => void;
  aoMudarSituacao?: ((situacao: SituacaoPainel) => void) | undefined;
}) {
  const [passo, setPasso] = useState<'editar' | 'revisar'>('editar');
  const [motivo, setMotivo] = useState('');
  const [erroMotivo, setErroMotivo] = useState<ErroMotivo | undefined>();
  const [avisoRetorno, setAvisoRetorno] = useState(retomado);
  // O pedido revisado (o motivo já aparado); só em memória.
  const [pedido, setPedido] = useState<(X & { motivo: string }) | undefined>();

  const executarAcao = useCallback(async () => {
    if (pedido === undefined) throw new Error('escrita sem revisão');
    const resultado = await enviar(pedido);
    if (!resultado.ok) {
      aoErro?.(resultado.erro);
      if (desatualizado(resultado.erro)) aoDesatualizado(resultado.erro);
    }
    return resultado;
  }, [aoDesatualizado, aoErro, desatualizado, enviar, pedido]);

  const destino = useCallback(() => {
    if (pedido === undefined) throw new Error('redirect sem revisão');
    return destinoDoRedirect(pedido);
  }, [destinoDoRedirect, pedido]);

  const sucesso = useCallback(
    (valor: T) => {
      // O motivo some da memória do painel.
      setPedido(undefined);
      setMotivo('');
      setErroMotivo(undefined);
      setPasso('editar');
      setAvisoRetorno(false);
      aoSucesso(valor);
    },
    [aoSucesso],
  );

  const { estado, executar, confirmarEEnviar, cancelar, continuarNestaJanela, reiniciar } =
    useAcaoComCodigo(executarAcao, destino, { aoSucesso: sucesso });

  const ocupado = estado.tipo === 'enviando' || estado.tipo === 'confirmando_codigo';
  const sujo = motivo.trim() !== '';
  useEffect(() => {
    aoMudarSituacao?.({ sujo, ocupado });
  }, [aoMudarSituacao, sujo, ocupado]);
  useEffect(
    () => () => {
      aoMudarSituacao?.({ sujo: false, ocupado: false });
    },
    [aoMudarSituacao],
  );

  // Digitar nunca cria erro; só o tira quando o motivo fica válido (sem piscar a cada tecla).
  function mudarMotivo(texto: string) {
    setMotivo(texto);
    if (erroMotivo !== undefined && validarMotivo(texto).ok) setErroMotivo(undefined);
  }

  function revisar(evento: { preventDefault: () => void }) {
    evento.preventDefault();
    // Valida tudo (para mostrar todos os erros de uma vez).
    const proprios = validarCampos ? validarCampos() : { ok: true as const, valor: {} as X };
    const doMotivo = validarMotivo(motivo);
    setErroMotivo(doMotivo.ok ? undefined : doMotivo.erro);
    if (!proprios.ok || !doMotivo.ok) return;
    setPedido({ ...proprios.valor, motivo: doMotivo.motivo });
    reiniciar();
    setPasso('revisar');
  }

  const mensagem = useCallback((erro: ErroCentral) => mensagemDaAcao(acao, erro), [acao]);

  return (
    <div className="flex flex-col gap-3">
      {passo === 'editar' && (
        <>
          {avisoRetorno && (
            <CartaoAviso titulo="Código confirmado">
              <p>{textoRetomado}</p>
            </CartaoAviso>
          )}
          <form noValidate onSubmit={revisar} className="flex flex-col gap-3">
            {campos}
            <CampoMotivo valor={motivo} aoMudar={mudarMotivo} erro={erroMotivo} />
            {camposDepoisDoMotivo}
            <div className="flex flex-wrap gap-3">
              <Botao type="submit">Revisar</Botao>
              {aoFechar && (
                <Botao variante="secundario" onClick={aoFechar}>
                  Fechar
                </Botao>
              )}
            </div>
          </form>
        </>
      )}

      {passo === 'revisar' && pedido && (
        <RevisaoAcao
          titulo={tituloRevisao}
          itens={resumo(pedido)}
          motivo={pedido.motivo}
          avisos={avisos?.(pedido)}
          registro={registro}
          ciencia={ciencia?.(pedido)}
          rotuloConfirmar={rotuloConfirmar}
          ocupado={ocupado}
          executar={executar}
          voltar={() => {
            reiniciar();
            setPasso('editar');
          }}
        >
          <EstadoDoEnvio
            estado={estado}
            mensagem={mensagem}
            ocultarErro={desatualizado}
            mantido={mantidoNoRedirect}
            confirmarEEnviar={confirmarEEnviar}
            cancelar={cancelar}
            continuarNestaJanela={continuarNestaJanela}
          />
        </RevisaoAcao>
      )}
    </div>
  );
}
