import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { CartaoAviso } from '../../componentes/CartaoAviso.tsx';
import type { ErroCentral } from '../api/erros.ts';
import type { ParametroVigente, TrocaDeValorParametro } from '../api/tipos.ts';
import { useSessaoCentral } from '../autenticacao/contexto.ts';
import { PainelAcao } from '../componentes/acao/PainelAcao.tsx';
import { destinoComRetomada } from '../componentes/acao/useRetomada.ts';
import { formatarValorParametro, nomeDoParametro, valorParaTela } from '../formatacao.ts';
import {
  dicaDoValor,
  type ErroValor,
  TEXTO_ERRO_VALOR,
  validarNovoValor,
} from '../formularios/valorParametro.ts';
import { itemMenu } from '../menu.ts';

const CAMINHO_PARAMETROS = itemMenu('parametros').caminho;

/**
 * "Alterar valor" de um parâmetro COMUM (etapa 8b): ★ PUT /central/parametros/:chave.
 * - Só aparece com administrar_parametros e caminho "direto" (quem usa confere); o sensível é
 *   por pedido e aprovação de outra pessoa (8c);
 * - o valor é TEXTO do começo ao fim: aceita vírgula ou ponto, vai com ponto, sem number;
 *   formato, casas, faixa e "igual ao vigente" são recusados aqui, antes da rede;
 * - revisão "valor atual → novo valor" com o aviso reforçado (sem caixa "Entendo", decidido);
 * - o motivo fica só no estado do PainelAcao; no redirect do step-up vai só o valor
 *   (?retomar=alterar_parametro:<valor>).
 */
export function AlterarParametro({
  parametro,
  valorInicial,
  paginaHistorico,
  aoConcluir,
  aoDesatualizado,
  aoFechar,
}: {
  parametro: ParametroVigente;
  /** Valor digitado antes do redirect do step-up (já validado contra o parâmetro). */
  valorInicial: string | undefined;
  paginaHistorico: number;
  aoConcluir: (troca: TrocaDeValorParametro) => void;
  aoDesatualizado: (erro: ErroCentral) => void;
  aoFechar: () => void;
}) {
  const { cliente } = useSessaoCentral();
  const ids = useId();
  const titulo = useRef<HTMLHeadingElement>(null);
  const [digitado, setDigitado] = useState(valorInicial?.replace('.', ',') ?? '');
  const [erroValor, setErroValor] = useState<ErroValor | undefined>();
  const idValor = `${ids}-valor`;
  const idDica = `${ids}-dica`;
  const idErro = `${ids}-erro`;
  const { chave, tipo } = parametro;
  const atual = valorParaTela(parametro.valor, tipo);

  // Aberto por um clique (ou pela volta do redirect): o foco vai para o título do painel.
  useEffect(() => {
    titulo.current?.focus();
  }, []);

  const validarCampos = useCallback(() => {
    const resultado = validarNovoValor(digitado, parametro);
    setErroValor(resultado.ok ? undefined : resultado.erro);
    return resultado.ok
      ? { ok: true as const, valor: { valor: resultado.valor } }
      : { ok: false as const };
  }, [digitado, parametro]);

  return (
    <div className="flex flex-col gap-3" aria-labelledby={`${ids}-titulo`} role="group">
      <h3 id={`${ids}-titulo`} ref={titulo} tabIndex={-1} className="font-bold text-marinho">
        Alterar valor
      </h3>
      <PainelAcao<{ valor: string }, TrocaDeValorParametro>
        acao="alterar_parametro"
        campos={
          <div className="flex flex-col gap-1">
            <label htmlFor={idValor} className="font-semibold text-texto">
              Novo valor
            </label>
            <p id={idDica} className="text-sm text-texto-sec">
              {`Valor atual: ${atual}. ${dicaDoValor(tipo, parametro.minimo, parametro.maximo)}`}
            </p>
            <input
              id={idValor}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              spellCheck={false}
              value={digitado}
              onChange={(e) => {
                setDigitado(e.target.value);
              }}
              aria-invalid={erroValor !== undefined}
              aria-describedby={[idDica, erroValor ? idErro : ''].filter(Boolean).join(' ')}
              className="min-h-11 max-w-60 rounded-lg border-2 border-borda-campo bg-branco px-3 text-texto"
            />
            {erroValor && (
              <p id={idErro} className="text-sm font-semibold text-erro">
                {TEXTO_ERRO_VALOR[erroValor]}
              </p>
            )}
          </div>
        }
        validarCampos={validarCampos}
        tituloRevisao="Revisar a alteração do valor"
        resumo={({ valor }) => [
          { termo: 'Parâmetro', valor: nomeDoParametro(chave) },
          { termo: 'Valor', valor: `${atual} → ${formatarValorParametro(valor, tipo)}` },
          { termo: 'Começa a valer', valor: 'Assim que você confirmar.' },
        ]}
        avisos={() => (
          <CartaoAviso variante="atencao" titulo="Atenção: a mudança vale na hora">
            <p>
              Nada é apagado: o valor atual fica no histórico. Um valor errado só se corrige com uma
              nova alteração.
            </p>
          </CartaoAviso>
        )}
        registro="A alteração e o motivo ficam registrados no histórico do parâmetro e na auditoria."
        rotuloConfirmar="Confirmar e alterar o valor"
        enviar={({ valor, motivo }) => cliente.alterarParametro(chave, { valor, motivo })}
        destinoDoRedirect={({ valor }) =>
          destinoComRetomada(
            `${CAMINHO_PARAMETROS}/${chave}`,
            paginaHistorico,
            'alterar_parametro',
            valor,
          )
        }
        mantidoNoRedirect="o novo valor é mantido"
        aoSucesso={aoConcluir}
        aoDesatualizado={aoDesatualizado}
        retomado={valorInicial !== undefined}
        textoRetomado="Digite o motivo de novo para concluir a alteração do valor."
        aoFechar={aoFechar}
      />
    </div>
  );
}
