import { useCallback } from 'react';
import { Link } from 'react-router';
import { CartaoAviso } from '../../componentes/CartaoAviso.tsx';
import { Titulo } from '../../paginas/Titulo.tsx';
import type { ParametroVigente } from '../api/tipos.ts';
import { useSessaoCentral } from '../autenticacao/contexto.ts';
import { ErroCarga } from '../componentes/ErroCarga.tsx';
import { Selo } from '../componentes/Selo.tsx';
import { useCarga } from '../componentes/useCarga.ts';
import { formatarDataHora, formatarValorParametro, nomeDoParametro } from '../formatacao.ts';
import { itemMenu } from '../menu.ts';

const CAMINHO_PARAMETROS = itemMenu('parametros').caminho;

/**
 * Parâmetros de negócio (etapa 8a, só leitura): GET /central/parametros.
 * - o valor é TEXTO decimal do começo ao fim (formatarValorParametro só mexe no texto);
 * - sem valor vigente: "A definir" (nunca vale como zero);
 * - o caminho vem do catálogo: comum muda direto; sensível, por pedido e decisão de OUTRA pessoa
 *   (dois titulares, um de cada permissão);
 * - "Pedido em aberto" é só um sinal: os pedidos chegam nas sub-etapas 8c e 8d;
 * - "Ver detalhe" abre o histórico e, no comum, a alteração direta (8b).
 * A guarda (administrar_parametros ou aprovar_alteracao_parametro) fica na rota; a API e o banco
 * conferem de novo.
 */
export function Parametros() {
  const { cliente } = useSessaoCentral();
  const carregar = useCallback((sinal: AbortSignal) => cliente.parametros(sinal), [cliente]);
  const { estado, tentarDeNovo } = useCarga('parametros', carregar);

  return (
    <>
      <Titulo>Parâmetros</Titulo>
      <p className="text-texto-sec">
        Valores que regulam a operação da Central. Cada mudança cria uma nova versão do valor; a
        anterior continua no histórico.
      </p>
      <CartaoAviso titulo="Parâmetro sensível: dois titulares">
        <p>
          Um parâmetro sensível só muda com duas pessoas: uma com &quot;Administrar parâmetros&quot;
          pede, e outra com &quot;Aprovar alteração de parâmetro&quot; decide. Quem pede nunca
          decide o próprio pedido.
        </p>
      </CartaoAviso>

      <section aria-labelledby="titulo-lista-parametros" className="flex flex-col gap-3">
        <h2 id="titulo-lista-parametros" className="text-lg font-bold text-marinho">
          Lista de parâmetros
        </h2>
        <p role="status" className="text-sm text-texto-sec">
          {estado.tipo === 'carregando'
            ? 'Carregando parâmetros…'
            : estado.tipo === 'pronto'
              ? `${String(estado.valor.length)} ${estado.valor.length === 1 ? 'parâmetro' : 'parâmetros'}.`
              : ''}
        </p>
        {estado.tipo === 'erro' && <ErroCarga erro={estado.erro} tentarDeNovo={tentarDeNovo} />}
        {estado.tipo === 'pronto' &&
          (estado.valor.length === 0 ? (
            <p className="text-texto">Nenhum parâmetro ativo.</p>
          ) : (
            <ul aria-label="Parâmetros" className="flex flex-col gap-3">
              {estado.valor.map((p) => (
                <CartaoParametro key={p.chave} parametro={p} />
              ))}
            </ul>
          ))}
      </section>
    </>
  );
}

function CartaoParametro({ parametro: p }: { parametro: ParametroVigente }) {
  const nome = nomeDoParametro(p.chave);
  const faixa = `de ${formatarValorParametro(p.minimo, p.tipo)} a ${formatarValorParametro(p.maximo, p.tipo)}`;
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-borda bg-branco p-4 text-texto">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-bold text-marinho">{nome}</h3>
        {p.sensivel ? <Selo texto="Sensível" tom="atencao" /> : <Selo texto="Comum" tom="neutro" />}
        {p.pedidoEmAberto && <Selo texto="Pedido em aberto" tom="atencao" />}
      </div>
      <p className="text-sm text-texto-sec">{p.descricao}</p>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">
        <dt className="font-semibold">Valor vigente</dt>
        <dd>
          {p.valor === null ? (
            <span className="flex flex-wrap items-center gap-2">
              <Selo texto="A definir" tom="negativo" />
              <span>Sem valor: o que depende dele é recusado até haver um.</span>
            </span>
          ) : (
            <span className="text-base font-bold">{formatarValorParametro(p.valor, p.tipo)}</span>
          )}
        </dd>
        <dt className="font-semibold">Vigente desde</dt>
        <dd>{formatarDataHora(p.vigenteDesde)}</dd>
        <dt className="font-semibold">Faixa permitida</dt>
        <dd>{faixa}</dd>
        <dt className="font-semibold">Como muda</dt>
        <dd>
          {p.caminho === 'direto'
            ? 'Direto, por quem tem "Administrar parâmetros".'
            : 'Por pedido de quem tem "Administrar parâmetros" e decisão de outra pessoa, com "Aprovar alteração de parâmetro".'}
        </dd>
        <dt className="font-semibold">Chave</dt>
        <dd>
          <code className="break-all">{p.chave}</code>
        </dd>
      </dl>
      <Link
        to={`${CAMINHO_PARAMETROS}/${p.chave}?pagina=1`}
        // O nome acessível começa pelo texto visível (WCAG 2.5.3) e o completa.
        aria-label={`Ver detalhe de ${nome}`}
        className="inline-flex min-h-11 items-center self-start font-semibold text-link underline underline-offset-2"
      >
        Ver detalhe
      </Link>
    </li>
  );
}
