import { useCallback, useEffect, useRef, useState } from 'react';
import type { Resultado } from '../api/cliente.ts';
import { type ErroCentral } from '../api/erros.ts';
import { useSessaoCentral } from '../autenticacao/contexto.ts';
import type { AcessoCentral } from '../autenticacao/tipos.ts';

/** O código vale até `validoAte`; abaixo desta margem, o preventivo já pede de novo. */
export const MARGEM_CODIGO_MS = 60_000;
/** Tempo máximo do popup aberto (o fechamento manual não é detectável com COOP). */
export const TEMPO_LIMITE_POPUP_MS = 5 * 60_000;

/**
 * O /eu diz que o código precisa ser confirmado agora? (só indicação: o relógio do navegador
 * pode diferir; quem decide é o 401 otp_recente_exigido da API)
 */
export function precisaConfirmarCodigo(acesso: AcessoCentral, agora: number): boolean {
  if (acesso.tipo !== 'liberado') return false;
  const { recente, validoAte } = acesso.eu.otp;
  if (!recente || validoAte === null) return true;
  return Date.parse(validoAte) - agora < MARGEM_CODIGO_MS;
}

export type EstadoAcao<T> =
  | { tipo: 'ocioso' }
  | { tipo: 'enviando' }
  | { tipo: 'confirmando_codigo' }
  /** 401 otp_recente_exigido: um clique em "Confirmar código" abre o popup. */
  | { tipo: 'precisa_codigo'; depoisDeConfirmar: boolean }
  | { tipo: 'codigo_falhou'; motivo: 'bloqueado' | 'falhou' }
  | { tipo: 'codigo_cancelado' }
  | { tipo: 'sucesso'; valor: T }
  | { tipo: 'erro'; erro: ErroCentral };

const OTP_RECENTE = 'otp_recente_exigido';
/** Exceção inesperada no envio: o texto genérico do catálogo (nada da exceção vai para a tela). */
const ERRO_INESPERADO: ErroCentral = { status: null, codigo: 'erro_interno' };

/**
 * Uma ação ★ (escrita) com o step-up do código do autenticador:
 * - executar() vem do clique "Confirmar e conceder". Se o preventivo diz que o código venceu,
 *   o PRÓPRIO clique abre o popup (window.open síncrono, sem await antes) e, confirmado, envia;
 * - 401 otp_recente_exigido: estado "precisa_codigo"; confirmarEEnviar() (outro clique) abre o
 *   popup e repete a ação UMA vez. Um segundo 401 desses volta a "precisa_codigo" (sem laço:
 *   só outro clique tenta de novo);
 * - 401 de outro tipo e os demais erros: estado "erro", com o texto do catálogo (o cliente já
 *   renovou o token uma vez, como nas leituras);
 * - popup bloqueado ou com falha: "codigo_falhou", com "tentar de novo" ou "continuar nesta
 *   janela" (redirect; o formulário se perde, com aviso na tela);
 * - um envio por vez: cliques repetidos enquanto algo está em andamento são ignorados;
 * - exceção no envio vira "erro" com o texto genérico do catálogo (nunca preso em "enviando");
 * - ao desmontar (o operador saiu da tela): o popup é abortado, o tempo-limite limpo e NENHUM
 *   envio começa depois. Se o popup já tinha confirmado, o token novo pode ser guardado pelo
 *   provedor, mas a ação não é enviada (nenhuma escrita sem a tela visível). Um envio que já
 *   estava em andamento não é cancelado no servidor; só o resultado é ignorado.
 */
export function useAcaoComCodigo<T>(
  acao: () => Promise<Resultado<T>>,
  destinoDoRedirect: () => string,
  { aoSucesso, agora = Date.now }: { aoSucesso?: (valor: T) => void; agora?: () => number } = {},
) {
  const { acesso, confirmarCodigo, confirmarCodigoNestaJanela } = useSessaoCentral();
  const [estado, setEstado] = useState<EstadoAcao<T>>({ tipo: 'ocioso' });
  const ocupado = useRef(false);
  const cancelador = useRef<AbortController | undefined>(undefined);
  const limitePopup = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const montado = useRef(false);
  // Função (e não leitura direta): o TypeScript não "estreita" o valor através do await.
  const estaMontado = useCallback(() => montado.current, []);

  // Na montagem (de novo, no StrictMode) vale; na desmontagem, aborta o popup e limpa o prazo.
  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
      cancelador.current?.abort(new Error('tela fechada'));
      clearTimeout(limitePopup.current);
    };
  }, []);

  const enviar = useCallback(
    async (depoisDeConfirmar: boolean) => {
      // Nenhuma escrita sem a tela visível.
      if (!estaMontado()) return;
      setEstado({ tipo: 'enviando' });
      try {
        const resultado = await acao();
        if (!estaMontado()) return;
        if (resultado.ok) {
          aoSucesso?.(resultado.valor);
          setEstado({ tipo: 'sucesso', valor: resultado.valor });
        } else if (resultado.erro.status === 401 && resultado.erro.codigo === OTP_RECENTE) {
          setEstado({ tipo: 'precisa_codigo', depoisDeConfirmar });
        } else {
          setEstado({ tipo: 'erro', erro: resultado.erro });
        }
      } catch {
        // Nada da exceção (nem o motivo) vai para a tela: só o texto genérico do catálogo.
        if (estaMontado()) setEstado({ tipo: 'erro', erro: ERRO_INESPERADO });
      }
    },
    [acao, aoSucesso, estaMontado],
  );

  /** Abre o popup (síncrono) e, confirmado, envia UMA vez. Só a partir de um clique. */
  const confirmarDepoisEnviar = useCallback(() => {
    const controle = new AbortController();
    cancelador.current = controle;
    limitePopup.current = setTimeout(() => {
      controle.abort(new Error('tempo-limite da confirmação do código'));
    }, TEMPO_LIMITE_POPUP_MS);
    setEstado({ tipo: 'confirmando_codigo' });
    // Sem await antes desta chamada: o window.open acontece aqui, dentro do clique.
    void confirmarCodigo(controle.signal)
      .then(async (resultado) => {
        // Saiu da tela com o popup aberto: nada é enviado (o token pode ter sido guardado).
        if (!estaMontado()) return;
        if (resultado === 'confirmado') await enviar(true);
        else if (resultado === 'cancelado') setEstado({ tipo: 'codigo_cancelado' });
        else if (resultado === 'bloqueado' || resultado === 'falhou') {
          setEstado({ tipo: 'codigo_falhou', motivo: resultado });
        } else {
          // outra_conta: a sessão já foi descartada; nada é repetido.
          setEstado({ tipo: 'ocioso' });
        }
      })
      .catch(() => {
        if (estaMontado()) setEstado({ tipo: 'erro', erro: ERRO_INESPERADO });
      })
      .finally(() => {
        clearTimeout(limitePopup.current);
        limitePopup.current = undefined;
        cancelador.current = undefined;
        ocupado.current = false;
      });
  }, [confirmarCodigo, enviar, estaMontado]);

  /** Clique em "Confirmar e conceder". */
  const executar = useCallback(() => {
    if (ocupado.current) return;
    ocupado.current = true;
    if (precisaConfirmarCodigo(acesso, agora())) {
      confirmarDepoisEnviar();
      return;
    }
    void enviar(false).finally(() => {
      ocupado.current = false;
    });
  }, [acesso, agora, confirmarDepoisEnviar, enviar]);

  /** Clique em "Confirmar código" (depois do 401) ou "Tentar de novo" (popup bloqueado). */
  const confirmarEEnviar = useCallback(() => {
    if (ocupado.current) return;
    ocupado.current = true;
    confirmarDepoisEnviar();
  }, [confirmarDepoisEnviar]);

  const cancelar = useCallback(() => {
    cancelador.current?.abort(new Error('confirmação cancelada'));
  }, []);

  /** Redirect: sai da página (o formulário se perde; a tela avisa antes). */
  const continuarNestaJanela = useCallback(
    () => confirmarCodigoNestaJanela(destinoDoRedirect()),
    [confirmarCodigoNestaJanela, destinoDoRedirect],
  );

  const reiniciar = useCallback(() => {
    setEstado({ tipo: 'ocioso' });
  }, []);

  return { estado, executar, confirmarEEnviar, cancelar, continuarNestaJanela, reiniciar };
}
