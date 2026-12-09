import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react';
import { CartaoAviso } from '../../componentes/CartaoAviso.tsx';
import type { Resultado } from '../api/cliente.ts';
import type { ErroCentral } from '../api/erros.ts';
import type {
  CaminhoParametro,
  ParametroVigente,
  PedidoParametroCriado,
  TrocaDeValorParametro,
} from '../api/tipos.ts';
import { useSessaoCentral } from '../autenticacao/contexto.ts';
import type { ItemResumo } from '../componentes/acao/RevisaoAcao.tsx';
import { PainelAcao } from '../componentes/acao/PainelAcao.tsx';
import { destinoComRetomada } from '../componentes/acao/useRetomada.ts';
import { formatarValorParametro, nomeDoParametro, valorParaTela } from '../formatacao.ts';
import {
  ACAO_DO_CAMINHO,
  dicaDoValor,
  type ErroValor,
  TEXTO_ERRO_VALOR,
  validarNovoValor,
} from '../formularios/valorParametro.ts';
import { itemMenu } from '../menu.ts';

const CAMINHO_PARAMETROS = itemMenu('parametros').caminho;

const TEXTO_PEDIDO_REGISTRADO = 'Pedido registrado. O valor só muda quando outra pessoa aprovar.';

type Resposta = TrocaDeValorParametro | PedidoParametroCriado;

interface Modo {
  titulo: string;
  rotuloCampo: string;
  tituloRevisao: string;
  comeca: string;
  avisos: ReactNode;
  registro: string;
  rotuloConfirmar: string;
  mantido: string;
  textoRetomado: string;
}

const MODOS: Readonly<Record<CaminhoParametro, Modo>> = {
  direto: {
    titulo: 'Alterar valor',
    rotuloCampo: 'Novo valor',
    tituloRevisao: 'Revisar a alteração do valor',
    comeca: 'Assim que você confirmar.',
    avisos: (
      <CartaoAviso variante="atencao" titulo="Atenção: a mudança vale na hora">
        <p>
          Nada é apagado: o valor atual fica no histórico. Um valor errado só se corrige com uma
          nova alteração.
        </p>
      </CartaoAviso>
    ),
    registro: 'A alteração e o motivo ficam registrados no histórico do parâmetro e na auditoria.',
    rotuloConfirmar: 'Confirmar e alterar o valor',
    mantido: 'o novo valor é mantido',
    textoRetomado: 'Digite o motivo de novo para concluir a alteração do valor.',
  },
  pedido: {
    titulo: 'Pedir alteração',
    rotuloCampo: 'Valor pedido',
    tituloRevisao: 'Revisar o pedido de alteração',
    comeca: 'Só depois que outra pessoa aprovar o pedido.',
    avisos: (
      <CartaoAviso variante="atencao" titulo="Atenção: o valor NÃO muda agora">
        <p>
          O valor pedido só vale depois que OUTRA pessoa, com &quot;Aprovar alteração de
          parâmetro&quot;, aprovar o pedido. Até lá, o valor atual continua valendo.
        </p>
        <p>Quem pede nunca decide o próprio pedido, nem tendo as duas permissões.</p>
        <p>O pedido fica registrado com o motivo.</p>
      </CartaoAviso>
    ),
    registro: 'O pedido e o motivo ficam registrados nos pedidos do parâmetro e na auditoria.',
    rotuloConfirmar: 'Confirmar e pedir a alteração',
    mantido: 'o valor pedido é mantido',
    textoRetomado: 'Digite o motivo de novo para concluir o pedido de alteração.',
  },
};

/**
 * O valor de um parâmetro pelo caminho do catálogo (quem usa confere a permissão e o caminho):
 * - "direto" (comum, etapa 8b): "Alterar valor", ★ PUT /central/parametros/:chave, vale na hora;
 * - "pedido" (sensível, etapa 8c): "Pedir alteração", ★ POST /central/parametro-alteracoes; o
 *   valor só muda quando OUTRA pessoa, com aprovar_alteracao_parametro, aprovar (8d).
 * Nos dois:
 * - o valor é TEXTO do começo ao fim: aceita vírgula ou ponto, vai com ponto, sem number;
 *   formato, casas, faixa e "igual ao vigente" são recusados aqui, antes da rede;
 * - revisão "valor atual → novo/pedido" com o aviso reforçado (sem caixa "Entendo", decidido);
 * - o motivo fica só no estado do PainelAcao; no redirect do step-up vai só o valor
 *   (?retomar=alterar_parametro:<valor> ou pedir_parametro:<valor>);
 * - `aoConcluir` recebe o texto do aviso de sucesso (sem o motivo).
 */
export function AlterarParametro({
  modo,
  parametro,
  valorInicial,
  paginaHistorico,
  aoConcluir,
  aoDesatualizado,
  aoFechar,
}: {
  modo: CaminhoParametro;
  parametro: ParametroVigente;
  /** Valor digitado antes do redirect do step-up (já validado contra o parâmetro). */
  valorInicial: string | undefined;
  paginaHistorico: number;
  aoConcluir: (textoDoAviso: string) => void;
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
  const textos = MODOS[modo];
  const acao = ACAO_DO_CAMINHO[modo];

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

  const enviar = ({
    valor,
    motivo,
  }: {
    valor: string;
    motivo: string;
  }): Promise<Resultado<Resposta>> =>
    modo === 'direto'
      ? cliente.alterarParametro(chave, { valor, motivo })
      : cliente.solicitarAlteracaoParametro(chave, { valor, motivo });

  const aoSucesso = (resposta: Resposta) => {
    aoConcluir(
      'situacao' in resposta
        ? TEXTO_PEDIDO_REGISTRADO
        : `Valor alterado de ${valorParaTela(resposta.valorAnterior, tipo)} para ${formatarValorParametro(resposta.valor, tipo)}.`,
    );
  };

  const resumo = ({ valor }: { valor: string }): ItemResumo[] => [
    { termo: 'Parâmetro', valor: nomeDoParametro(chave) },
    { termo: 'Valor', valor: `${atual} → ${formatarValorParametro(valor, tipo)}` },
    { termo: 'Começa a valer', valor: textos.comeca },
  ];

  return (
    <div className="flex flex-col gap-3" aria-labelledby={`${ids}-titulo`} role="group">
      <h3 id={`${ids}-titulo`} ref={titulo} tabIndex={-1} className="font-bold text-marinho">
        {textos.titulo}
      </h3>
      <PainelAcao<{ valor: string }, Resposta>
        acao={acao}
        campos={
          <div className="flex flex-col gap-1">
            <label htmlFor={idValor} className="font-semibold text-texto">
              {textos.rotuloCampo}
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
        tituloRevisao={textos.tituloRevisao}
        resumo={resumo}
        avisos={() => textos.avisos}
        registro={textos.registro}
        rotuloConfirmar={textos.rotuloConfirmar}
        enviar={enviar}
        destinoDoRedirect={({ valor }) =>
          destinoComRetomada(`${CAMINHO_PARAMETROS}/${chave}`, paginaHistorico, acao, valor)
        }
        mantidoNoRedirect={textos.mantido}
        aoSucesso={aoSucesso}
        aoDesatualizado={aoDesatualizado}
        retomado={valorInicial !== undefined}
        textoRetomado={textos.textoRetomado}
        aoFechar={aoFechar}
      />
    </div>
  );
}
