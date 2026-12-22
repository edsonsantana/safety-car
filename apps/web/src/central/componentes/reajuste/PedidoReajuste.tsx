import { type RefObject, useCallback, useEffect, useState } from 'react';
import { CampoTexto } from '../../../componentes/CampoTexto.tsx';
import { CartaoAviso } from '../../../componentes/CartaoAviso.tsx';
import type { Resultado } from '../../api/cliente.ts';
import type { ErroCentral } from '../../api/erros.ts';
import type {
  CorpoPedidoReajuste,
  CorpoSimulacaoReajuste,
  EscopoReajuste,
  ReajusteCriado,
} from '../../api/tipos.ts';
import { descreverEscopo, formatarPontosBase } from '../../formatacao.ts';
import {
  INDICE_MAXIMO,
  TEXTO_ERRO_INDICE,
  type ErroIndice,
  validarIndice,
} from '../../formularios/indiceReferencia.ts';
import {
  type ErroMotivo,
  MOTIVO_MAXIMO,
  MOTIVO_MINIMO,
  validarMotivo,
} from '../../formularios/motivo.ts';
import { pluralRegras } from '../../simulacao.ts';
import { CampoMotivo } from '../acao/CampoMotivo.tsx';
import { PainelAcao, type SituacaoPainel } from '../acao/PainelAcao.tsx';
import type { ItemResumo } from '../acao/RevisaoAcao.tsx';

/** Os campos próprios do pedido (além do motivo), já conferidos e aparados. */
interface CamposPedido {
  motivoExcecao?: string;
  indiceReferencia?: string;
}

const AVISO_EXCECAO =
  'Por que o percentual passa do limite de variação. Vai para o histórico e para a auditoria: não escreva dado pessoal (nome, e-mail, CPF ou telefone).';

const TEXTO_ERRO_EXCECAO: Readonly<Record<ErroMotivo, string>> = {
  motivo_curto: `O motivo da exceção precisa ter pelo menos ${String(MOTIVO_MINIMO)} caracteres.`,
  motivo_longo: `O motivo da exceção pode ter no máximo ${String(MOTIVO_MAXIMO)} caracteres.`,
  motivo_invalido: 'O motivo da exceção tem caracteres que não são aceitos.',
};

/** O valor novo é calculado na aprovação: o mesmo texto na revisão e no passo final. */
const TEXTO_CALCULO_NA_APROVACAO =
  'Outra pessoa, com "Aprovar reajuste de taxas", aprova ou rejeita o pedido. O valor novo de cada regra é calculado na aprovação, sobre a tarifa vigente naquele momento: pode diferir desta simulação.';

/**
 * A revisão do pedido (etapa 9-3b): o percentual, o escopo como o banco vai gravar (as regiões já
 * somadas às UFs, por escopoDoCorpo), a simulação em números e o limite vigente, com o aviso de
 * que o valor novo só é calculado na aprovação. Nenhum texto livre aqui.
 */
export function RevisaoPedido({
  corpo,
  escopo,
  totalRegras,
  regrasQueMudam,
  limiteBp,
  exigeExcecao,
  tituloRef,
}: {
  corpo: CorpoSimulacaoReajuste;
  escopo: EscopoReajuste;
  totalRegras: number;
  regrasQueMudam: number;
  limiteBp: number;
  exigeExcecao: boolean;
  tituloRef: RefObject<HTMLHeadingElement | null>;
}) {
  const percentual = formatarPontosBase(corpo.percentualBp, true);
  const limite = formatarPontosBase(limiteBp);
  return (
    <section aria-labelledby="revisao-pedido" className="flex flex-col gap-3">
      <h2
        id="revisao-pedido"
        ref={tituloRef}
        tabIndex={-1}
        className="text-lg font-bold text-marinho"
      >
        Revisão do pedido
      </h2>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-texto sm:grid-cols-[max-content_1fr]">
        <dt className="font-semibold">Percentual</dt>
        <dd>{percentual}</dd>
        {descreverEscopo(escopo).map(({ rotulo, texto }) => (
          <Par key={rotulo} termo={rotulo}>
            {texto}
          </Par>
        ))}
        <dt className="font-semibold">Simulação agora</dt>
        <dd>{`${pluralRegras(totalRegras)} no escopo; ${String(regrasQueMudam)} ${regrasQueMudam === 1 ? 'mudaria' : 'mudariam'} de valor.`}</dd>
        <dt className="font-semibold">Limite vigente</dt>
        <dd>{limite}</dd>
      </dl>
      <CartaoAviso titulo="O valor novo é calculado na aprovação">
        <p>{TEXTO_CALCULO_NA_APROVACAO}</p>
      </CartaoAviso>
      {exigeExcecao && (
        <p className="text-texto">{`${percentual} passa do limite vigente de ${limite}: informe o motivo da exceção.`}</p>
      )}
    </section>
  );
}

function Par({ termo, children }: { termo: string; children: string }) {
  return (
    <>
      <dt className="font-semibold">{termo}</dt>
      <dd>{children}</dd>
    </>
  );
}

/**
 * O pedido em si (etapa 9-3b), no PainelAcao comum: motivo, motivo da exceção (só quando exigido)
 * e índice de referência (opcional, D7) → revisão → "Confirmar e pedir", com o step-up de sempre.
 * - Os três textos ficam só no estado deste componente e do painel: nunca na URL, no storage, no
 *   título, em aviso dinâmico nem no console; na tela, só como texto da revisão.
 * - Todo erro da API fica no painel com o texto da ação (nenhum conta como tela desatualizada);
 *   a página é avisada (`aoErro`) para vencer a simulação ou exigir a exceção.
 */
export function PainelPedido({
  corpo,
  escopo,
  limiteBp,
  exigeExcecao,
  retomado,
  enviar,
  destinoDoRedirect,
  aoSucesso,
  aoErro,
  aoMudarSituacao,
}: {
  corpo: CorpoSimulacaoReajuste;
  escopo: EscopoReajuste;
  limiteBp: number;
  exigeExcecao: boolean;
  retomado: boolean;
  enviar: (corpo: CorpoPedidoReajuste) => Promise<Resultado<ReajusteCriado>>;
  destinoDoRedirect: () => string;
  aoSucesso: (criado: ReajusteCriado) => void;
  aoErro: (erro: ErroCentral) => void;
  aoMudarSituacao: (situacao: SituacaoPainel) => void;
}) {
  const [excecao, setExcecao] = useState('');
  const [indice, setIndice] = useState('');
  const [erroExcecao, setErroExcecao] = useState<ErroMotivo | undefined>();
  const [erroIndice, setErroIndice] = useState<ErroIndice | undefined>();
  const [situacaoPainel, setSituacaoPainel] = useState<SituacaoPainel>({
    sujo: false,
    ocupado: false,
  });

  // Sujo: qualquer dos três textos digitado (trocar de tela os descartaria).
  const sujo = situacaoPainel.sujo || excecao.trim() !== '' || indice.trim() !== '';
  const ocupado = situacaoPainel.ocupado;
  useEffect(() => {
    aoMudarSituacao({ sujo, ocupado });
  }, [aoMudarSituacao, sujo, ocupado]);

  function validarCampos(): { ok: true; valor: CamposPedido } | { ok: false } {
    const doIndice = validarIndice(indice);
    setErroIndice(doIndice.ok ? undefined : doIndice.erro);
    let motivoExcecao: string | undefined;
    if (exigeExcecao) {
      const daExcecao = validarMotivo(excecao);
      setErroExcecao(daExcecao.ok ? undefined : daExcecao.erro);
      if (!daExcecao.ok) return { ok: false };
      motivoExcecao = daExcecao.motivo;
    } else {
      setErroExcecao(undefined);
    }
    if (!doIndice.ok) return { ok: false };
    return {
      ok: true,
      valor: {
        ...(motivoExcecao === undefined ? {} : { motivoExcecao }),
        ...(doIndice.indice === undefined ? {} : { indiceReferencia: doIndice.indice }),
      },
    };
  }

  const percentual = formatarPontosBase(corpo.percentualBp, true);
  const limite = formatarPontosBase(limiteBp);

  const resumo = (p: CamposPedido): ItemResumo[] => [
    { termo: 'Percentual', valor: percentual },
    ...descreverEscopo(escopo).map(({ rotulo, texto }) => ({ termo: rotulo, valor: texto })),
    { termo: 'Limite vigente', valor: limite },
    ...(p.indiceReferencia === undefined
      ? []
      : [{ termo: 'Índice de referência', valor: p.indiceReferencia }]),
    ...(p.motivoExcecao === undefined
      ? []
      : [
          {
            termo: 'Motivo da exceção',
            valor: <span className="break-words whitespace-pre-wrap">{p.motivoExcecao}</span>,
          },
        ]),
  ];

  const enviarPedido = useCallback(
    (p: CamposPedido & { motivo: string }) => enviar({ ...corpo, ...p }),
    [corpo, enviar],
  );

  const semDesatualizado = useCallback(() => false, []);
  const nada = useCallback(() => undefined, []);

  return (
    <PainelAcao<CamposPedido, ReajusteCriado>
      acao="pedir_reajuste"
      camposDepoisDoMotivo={
        <>
          {exigeExcecao && (
            <CampoMotivo
              rotulo="Motivo da exceção"
              aviso={AVISO_EXCECAO}
              textosErro={TEXTO_ERRO_EXCECAO}
              valor={excecao}
              erro={erroExcecao}
              aoMudar={(texto) => {
                setExcecao(texto);
                if (erroExcecao !== undefined && validarMotivo(texto).ok) {
                  setErroExcecao(undefined);
                }
              }}
            />
          )}
          <CampoTexto
            rotulo="Índice de referência (opcional)"
            dica={`Até ${String(INDICE_MAXIMO)} caracteres, numa linha. Exemplo: IPCA de 12 meses. Vai para o histórico e para a auditoria.`}
            autoComplete="off"
            value={indice}
            {...(erroIndice === undefined ? {} : { erro: TEXTO_ERRO_INDICE[erroIndice] })}
            onChange={(e) => {
              setIndice(e.target.value);
              if (erroIndice !== undefined && validarIndice(e.target.value).ok) {
                setErroIndice(undefined);
              }
            }}
          />
        </>
      }
      validarCampos={validarCampos}
      tituloRevisao="Confirmar o pedido de reajuste"
      resumo={resumo}
      avisos={(p) => (
        <>
          <CartaoAviso titulo="O valor novo é calculado na aprovação">
            <p>{TEXTO_CALCULO_NA_APROVACAO}</p>
          </CartaoAviso>
          {p.motivoExcecao !== undefined && (
            <p className="text-texto">{`O percentual passa do limite de variação: o pedido leva o motivo da exceção.`}</p>
          )}
        </>
      )}
      registro="O pedido, o motivo, o motivo da exceção e o índice ficam registrados no histórico e na auditoria."
      rotuloConfirmar="Confirmar e pedir"
      enviar={enviarPedido}
      destinoDoRedirect={destinoDoRedirect}
      mantidoNoRedirect="o motivo da exceção e o índice de referência também se perdem; o percentual e o escopo são mantidos, e a simulação precisa ser refeita"
      aoSucesso={aoSucesso}
      aoDesatualizado={nada}
      desatualizado={semDesatualizado}
      aoErro={aoErro}
      retomado={retomado}
      textoRetomado="Digite o motivo de novo (e o motivo da exceção e o índice, se houver): eles não passam pelo redirect."
      aoMudarSituacao={setSituacaoPainel}
    />
  );
}
