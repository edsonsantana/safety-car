import { useCallback, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Botao } from '../../componentes/Botao.tsx';
import { Titulo } from '../../paginas/Titulo.tsx';
import type { Resultado } from '../api/cliente.ts';
import type { CorpoSimulacaoReajuste, SimulacaoReajuste } from '../api/tipos.ts';
import { useSessaoCentral } from '../autenticacao/contexto.ts';
import { ErroCarga } from '../componentes/ErroCarga.tsx';
import { type FocoDosCampos, FormularioEscopo } from '../componentes/reajuste/FormularioEscopo.tsx';
import { ResumoSimulacao } from '../componentes/ResumoSimulacao.tsx';
import { TabelaSimulacao } from '../componentes/TabelaSimulacao.tsx';
import { useCarga } from '../componentes/useCarga.ts';
import { formatarPontosBase } from '../formatacao.ts';
import {
  type AjustePontosBase,
  type CampoFormulario,
  chaveDoCorpo,
  type ErroFormulario,
  FORMULARIO_INICIAL,
  type FormularioReajuste,
  ORDEM_CAMPOS,
  validarFormulario,
} from '../formularios/escopoReajuste.ts';
import { itemMenu } from '../menu.ts';
import { pluralRegras } from '../simulacao.ts';

const CAMINHO_REAJUSTES = itemMenu('reajustes').caminho;

/** A simulação pedida: o corpo, a chave canônica dele e a rodada (cada clique, uma). */
interface Pedido {
  corpo: CorpoSimulacaoReajuste;
  chave: string;
  rodada: number;
}

/** Sem pedido: nada vai para a rede (a carga "ociosa" resolve na hora). */
const OCIOSO: Resultado<SimulacaoReajuste | null> = { ok: true, valor: null };

/**
 * Novo pedido de reajuste, primeira parte (etapa 9-3a): percentual e escopo, e a simulação com
 * as regras de agora (POST /central/reajustes/simulacao: só leitura, SEM OTP recente). Nada é
 * gravado aqui: o motivo, o envio ★, o step-up e a retomada são da 9-3b.
 * - a validação é toda antes da rede, com o foco no primeiro campo inválido;
 * - a simulação é sob demanda; mudar QUALQUER campo descarta o resultado e cancela a chamada em
 *   andamento (a chave do useCarga volta a "ociosa"); uma resposta que chegue depois é ignorada;
 * - a linha do limite compara o percentual do CORPO que gerou a simulação, em inteiros;
 * - erros só pelo catálogo de mensagens; nada no storage nem na URL (a URL entra na 9-3b).
 * A guarda (solicitar_reajuste_taxa) fica na rota; a API confere de novo.
 */
export function NovoReajuste() {
  return (
    <>
      <Titulo>Novo pedido de reajuste</Titulo>
      <Link
        to={`${CAMINHO_REAJUSTES}?pagina=1`}
        className="self-start text-link underline underline-offset-2"
      >
        Voltar para os reajustes
      </Link>
      <p className="text-texto-sec">
        Escolha o percentual e o escopo e simule com as regras vigentes agora. Nesta tela nada é
        gravado. O valor novo de cada regra só é calculado na aprovação, por outra pessoa.
      </p>
      <Conteudo />
    </>
  );
}

function Conteudo() {
  const { cliente } = useSessaoCentral();
  const [formulario, setFormulario] = useState<FormularioReajuste>(FORMULARIO_INICIAL);
  const [erros, setErros] = useState<Partial<Record<CampoFormulario, ErroFormulario>>>({});
  const [ajuste, setAjuste] = useState<AjustePontosBase>();
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [rodadas, setRodadas] = useState(0);
  const [descartada, setDescartada] = useState(false);
  const foco = useRef<FocoDosCampos>({});

  const carregarRegioes = useCallback((sinal: AbortSignal) => cliente.regioes(sinal), [cliente]);
  const { estado: regioes, tentarDeNovo: tentarRegioes } = useCarga('regioes', carregarRegioes);

  const carregar = useCallback(
    (sinal: AbortSignal) =>
      pedido === null ? Promise.resolve(OCIOSO) : cliente.simularReajuste(pedido.corpo, sinal),
    [cliente, pedido],
  );
  const { estado, tentarDeNovo } = useCarga(
    pedido === null ? 'ociosa' : `${pedido.chave}#${String(pedido.rodada)}`,
    carregar,
  );
  const fase = pedido === null ? 'ociosa' : estado.tipo;
  const simulacao = estado.tipo === 'pronto' ? estado.valor : null;

  function aoMudar(novo: FormularioReajuste, ajusteNovo?: AjustePontosBase) {
    setFormulario(novo);
    setAjuste(ajusteNovo);
    // Erros já mostrados acompanham o que foi corrigido.
    if (Object.keys(erros).length > 0) {
      const v = validarFormulario(novo);
      setErros(v.ok ? {} : v.erros);
    }
    // Qualquer mudança descarta a simulação (e cancela a chamada em andamento).
    if (pedido !== null) {
      setPedido(null);
      setDescartada(true);
    }
  }

  function simular() {
    if (fase === 'carregando') return;
    const v = validarFormulario(formulario);
    if (!v.ok) {
      setErros(v.erros);
      const primeiro = ORDEM_CAMPOS.find((c) => v.erros[c] !== undefined);
      if (primeiro !== undefined) foco.current[primeiro]?.focus();
      return;
    }
    setErros({});
    setDescartada(false);
    setRodadas((n) => n + 1);
    setPedido({ corpo: v.corpo, chave: chaveDoCorpo(v.corpo), rodada: rodadas + 1 });
  }

  const aviso =
    fase === 'carregando'
      ? 'Simulando…'
      : fase === 'pronto' && simulacao !== null
        ? `Simulação pronta: ${pluralRegras(simulacao.itens.length)} no escopo.`
        : fase === 'ociosa' && descartada
          ? 'O escopo mudou: simule de novo.'
          : '';

  return (
    <>
      <FormularioEscopo
        valor={formulario}
        aoMudar={aoMudar}
        erros={erros}
        ajuste={ajuste}
        regioes={regioes}
        tentarRegioes={tentarRegioes}
        foco={foco}
        aoEnviar={simular}
      >
        <div className="flex flex-col gap-2">
          <Botao type="submit" className="self-start" aria-disabled={fase === 'carregando'}>
            {rodadas > 0 ? 'Simular de novo' : 'Simular'}
          </Botao>
          <p role="status" className="text-texto-sec">
            {aviso}
          </p>
        </div>
      </FormularioEscopo>
      {fase === 'erro' && estado.tipo === 'erro' && (
        <ErroCarga erro={estado.erro} tentarDeNovo={tentarDeNovo} />
      )}
      {fase === 'pronto' && simulacao !== null && pedido !== null && (
        <section aria-labelledby="resultado-simulacao" className="flex flex-col gap-3">
          <h2 id="resultado-simulacao" className="text-lg font-bold text-marinho">
            Resultado da simulação
          </h2>
          <ResumoSimulacao
            itens={simulacao.itens}
            limiteVariacaoBp={simulacao.limiteVariacaoBp}
            momento="pedido"
          />
          <p className="text-texto">
            {linhaDoLimite(pedido.corpo.percentualBp, simulacao.limiteVariacaoBp)}
          </p>
          {simulacao.itens.length > 0 && (
            <TabelaSimulacao
              itens={simulacao.itens}
              legenda="Simulação do novo reajuste: valor atual e simulado de cada regra"
            />
          )}
        </section>
      )}
    </>
  );
}

/**
 * O percentual do CORPO simulado diante do limite vigente, só em inteiros (pontos-base). Só
 * informa: quem pede o motivo da exceção é a 9-3b, e quem decide é o banco (SC025).
 */
function linhaDoLimite(percentualBp: number, limiteBp: number | null): string {
  if (limiteBp === null) return 'Limite indisponível: o pedido não poderá ser confirmado agora.';
  const percentual = formatarPontosBase(percentualBp, true);
  const limite = formatarPontosBase(limiteBp);
  return Math.abs(percentualBp) > limiteBp
    ? `${percentual} passa do limite vigente de ${limite}: o pedido vai exigir o motivo da exceção.`
    : `${percentual} está dentro do limite vigente de ${limite}.`;
}
