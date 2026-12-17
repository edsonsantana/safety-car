import { useCallback, useEffect, useRef } from 'react';
import { Link, useParams } from 'react-router';
import { Titulo } from '../../paginas/Titulo.tsx';
import type { ErroCentral } from '../api/erros.ts';
import { ehUuid } from '../api/guardas.ts';
import type { AlteracaoParametroDetalhe, TipoParametro } from '../api/tipos.ts';
import { useSessaoCentral } from '../autenticacao/contexto.ts';
import { ErroCarga } from '../componentes/ErroCarga.tsx';
import { Pessoa } from '../componentes/Pessoa.tsx';
import { SeloSituacaoPedido } from '../componentes/Selo.tsx';
import { useCarga } from '../componentes/useCarga.ts';
import { formatarDataHora, formatarValorParametro, nomeDoParametro } from '../formatacao.ts';
import { itemMenu } from '../menu.ts';
import { PERMISSAO_ADMINISTRAR } from './ConcederPermissao.tsx';

const CAMINHO_PEDIDOS = itemMenu('pedidos-parametro').caminho;
const PEDIDO_NAO_ENCONTRADO = 'Pedido não encontrado.';

const naoEncontrado = (erro: ErroCentral) =>
  erro.status === 404 || erro.codigo === 'nao_encontrado';

/**
 * Detalhe de um pedido de alteração de parâmetro (etapa 8d-2, SÓ LEITURA):
 * GET /central/parametro-alteracoes/:id e o catálogo (GET /central/parametros) para o tipo.
 * - :id que não é UUID: "Pedido não encontrado." sem nenhuma chamada; o 404 da API dá o mesmo
 *   texto; os demais erros, o texto do catálogo de mensagens (nunca o da API);
 * - catálogo indisponível: o detalhe segue, com os valores sem a unidade;
 * - valores em TEXTO decimal do começo ao fim (nunca number);
 * - quem pediu e quem decidiu: "Você", "Ver operador" (só com conceder_permissao) ou "Outra
 *   pessoa"; nunca e-mail nem UUID na tela; motivos como texto (o React escapa);
 * - ao carregar, o foco vai ao título do pedido (o nome do parâmetro).
 * A guarda (a mesma de "Pedidos de parâmetro") fica na rota; a API e o banco conferem de novo.
 * Aprovar, rejeitar e cancelar chegam na 8d-3.
 */
export function PedidoParametroDetalhe() {
  const { id = '' } = useParams();
  return (
    <>
      <Titulo>Pedido de parâmetro</Titulo>
      <Link
        to={`${CAMINHO_PEDIDOS}?pagina=1`}
        className="self-start text-link underline underline-offset-2"
      >
        Voltar para os pedidos
      </Link>
      {ehUuid(id) ? (
        <Conteudo key={id.toLowerCase()} id={id.toLowerCase()} />
      ) : (
        <p className="text-texto">{PEDIDO_NAO_ENCONTRADO}</p>
      )}
    </>
  );
}

function Conteudo({ id }: { id: string }) {
  const { cliente } = useSessaoCentral();
  const carregarPedido = useCallback(
    (sinal: AbortSignal) => cliente.alteracaoParametro(id, sinal),
    [cliente, id],
  );
  const carregarCatalogo = useCallback(
    (sinal: AbortSignal) => cliente.parametros(sinal),
    [cliente],
  );
  const { estado: pedido, tentarDeNovo } = useCarga(id, carregarPedido);
  const { estado: catalogo } = useCarga('parametros', carregarCatalogo);

  // Os valores esperam o catálogo (a unidade); se ele falhar, seguem sem a unidade.
  if (pedido.tipo === 'carregando' || catalogo.tipo === 'carregando') {
    return <p role="status">Carregando pedido…</p>;
  }
  if (pedido.tipo === 'erro') {
    return naoEncontrado(pedido.erro) ? (
      <p className="text-texto">{PEDIDO_NAO_ENCONTRADO}</p>
    ) : (
      <ErroCarga erro={pedido.erro} tentarDeNovo={tentarDeNovo} />
    );
  }
  const tipo =
    catalogo.tipo === 'pronto'
      ? catalogo.valor.find((p) => p.chave === pedido.valor.chave)?.tipo
      : undefined;
  return <DadosPedido pedido={pedido.valor} tipo={tipo} />;
}

function DadosPedido({
  pedido: p,
  tipo,
}: {
  pedido: AlteracaoParametroDetalhe;
  tipo: TipoParametro | undefined;
}) {
  const { acesso } = useSessaoCentral();
  const eu = acesso.tipo === 'liberado' ? acesso.eu.operadorId : undefined;
  const veOperadores =
    acesso.tipo === 'liberado' &&
    acesso.eu.permissoes.some((x) => x.codigo === PERMISSAO_ADMINISTRAR);
  const titulo = useRef<HTMLHeadingElement>(null);

  // Ao carregar o pedido, o foco vai ao título dele.
  useEffect(() => {
    titulo.current?.focus();
  }, []);

  const naCriacao =
    p.valorNaCriacao === null ? '—' : formatarValorParametro(p.valorNaCriacao, tipo);
  const valorNovo = formatarValorParametro(p.valorNovo, tipo);
  const decidido = p.situacao !== 'solicitado';

  return (
    <section aria-labelledby="dados-pedido" className="flex flex-col gap-2">
      <h2 id="dados-pedido" ref={titulo} tabIndex={-1} className="text-lg font-bold text-marinho">
        {nomeDoParametro(p.chave)}
      </h2>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-texto sm:grid-cols-[max-content_1fr]">
        <dt className="font-semibold">Parâmetro</dt>
        <dd>{nomeDoParametro(p.chave)}</dd>
        <dt className="font-semibold">Situação</dt>
        <dd>
          <SeloSituacaoPedido situacao={p.situacao} />
        </dd>
        <dt className="font-semibold">Valor</dt>
        <dd className="font-bold">{`${naCriacao} → ${valorNovo}`}</dd>
        <dt className="font-semibold">Pedido em</dt>
        <dd>{formatarDataHora(p.solicitadoEm)}</dd>
        <dt className="font-semibold">Pedido por</dt>
        <dd>
          <Pessoa
            id={p.solicitadoPor}
            eu={eu}
            veOperadores={veOperadores}
            detalhe="que fez o pedido"
          />
        </dd>
        <dt className="font-semibold">Motivo do pedido</dt>
        <dd className="break-words whitespace-pre-wrap">{p.motivo}</dd>
        <dt className="font-semibold">Referência</dt>
        <dd className="break-words">{p.referenciaAlinhamento ?? '—'}</dd>
        {decidido && (
          <>
            <dt className="font-semibold">Decidido por</dt>
            <dd>
              <Pessoa
                id={p.decididoPor}
                eu={eu}
                veOperadores={veOperadores}
                detalhe="que decidiu o pedido"
              />
            </dd>
            <dt className="font-semibold">Decidido em</dt>
            <dd>{formatarDataHora(p.decididoEm)}</dd>
            <dt className="font-semibold">Motivo da decisão</dt>
            <dd className="break-words whitespace-pre-wrap">{p.motivoDecisao ?? '—'}</dd>
          </>
        )}
        {p.situacao === 'aprovado' && (
          <>
            <dt className="font-semibold">Começou a valer em</dt>
            <dd>{formatarDataHora(p.inicioEfetivo)}</dd>
          </>
        )}
      </dl>
    </section>
  );
}
