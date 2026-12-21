import { useId, useState } from 'react';
import { Botao } from '../../componentes/Botao.tsx';
import type { ItemSimulacao } from '../api/tipos.ts';
import {
  abrangenciaDaRegra,
  formatarValorRegra,
  nomeDoComponente,
  nomeDoServico,
  nomeDoTipoParceiro,
  ROTULO_PROBLEMA_SIMULACAO,
} from '../formatacao.ts';
import { LINHAS_VISIVEIS_SIMULACAO, linhasVisiveis, pluralRegras } from '../simulacao.ts';

interface Props {
  /** Na ordem da API; nunca vazia aqui (o escopo vazio é só o resumo). */
  itens: readonly ItemSimulacao[];
  /** Legenda da tabela (lida pelo leitor de tela). */
  legenda: string;
}

const COLUNAS = [
  'Tipo de parceiro',
  'Serviço',
  'Abrangência',
  'Componente',
  'Atual',
  'Simulado',
  'Problema',
] as const;

/**
 * Tabela de uma simulação de reajuste (etapa 9-2b; a 9-3a e a revisão da aprovação reaproveitam).
 * Não depende do lote: só os itens. Recolhida, mostra só as regras com problema (até 50) ou, se
 * nenhuma tem, as primeiras 50; um botão alterna para todas (a API não pagina: até ~1.180). O
 * foco fica no botão. A regra "a definir" mostra "A definir" (o 0 do banco não é zero), e o id
 * da regra só serve de chave: nunca vai à tela.
 */
export function TabelaSimulacao({ itens, legenda }: Props) {
  const [todas, setTodas] = useState(false);
  const idTabela = useId();
  const total = itens.length;
  const recolhida = linhasVisiveis(itens, false);
  const { linhas, filtro } = todas ? linhasVisiveis(itens, true) : recolhida;
  const alterna = recolhida.linhas.length < total;

  const situacao =
    filtro === 'com_problema'
      ? `Mostrando ${String(linhas.length)} de ${pluralRegras(total)}: só as com problema.`
      : linhas.length < total
        ? `Mostrando ${String(linhas.length)} de ${pluralRegras(total)}.`
        : `${pluralRegras(total)}.`;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-texto-sec">{situacao}</p>
      <div className="overflow-x-auto rounded-xl border border-borda bg-branco">
        <table
          id={idTabela}
          className="w-full min-w-[840px] border-collapse text-left text-sm text-texto"
        >
          <caption className="sr-only">{legenda}</caption>
          <thead className="bg-fundo text-marinho">
            <tr>
              {COLUNAS.map((coluna) => (
                <th key={coluna} scope="col" className="px-3 py-2 font-bold">
                  {coluna}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {linhas.map((r) => {
              const aDefinir = r.situacao === 'a_definir';
              return (
                <tr key={r.regraId} className="border-t border-borda">
                  <td className="px-3 py-2">{nomeDoTipoParceiro(r.tipoParceiro)}</td>
                  <td className="px-3 py-2">{nomeDoServico(r.servico)}</td>
                  <td className="px-3 py-2">{abrangenciaDaRegra(r.uf)}</td>
                  <td className="px-3 py-2">{nomeDoComponente(r.componente)}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {aDefinir ? 'A definir' : formatarValorRegra(r.valorAtual, r.unidade)}
                  </td>
                  <td className="px-3 py-2 font-semibold whitespace-nowrap">
                    {aDefinir ? '—' : formatarValorRegra(r.valorNovo, r.unidade)}
                  </td>
                  <td className="px-3 py-2">
                    {r.problema === null ? '—' : ROTULO_PROBLEMA_SIMULACAO[r.problema]}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {alterna && (
        <Botao
          variante="secundario"
          className="self-start"
          aria-controls={idTabela}
          aria-expanded={todas}
          onClick={() => {
            setTodas((atual) => !atual);
          }}
        >
          {!todas
            ? `Mostrar todas as ${pluralRegras(total)}`
            : recolhida.filtro === 'com_problema'
              ? 'Mostrar só as regras com problema'
              : `Mostrar só as primeiras ${String(LINHAS_VISIVEIS_SIMULACAO)}`}
        </Botao>
      )}
    </div>
  );
}
