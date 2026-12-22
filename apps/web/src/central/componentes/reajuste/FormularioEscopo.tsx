import { type ReactNode, type RefObject, useId } from 'react';
import { CampoTexto } from '../../../componentes/CampoTexto.tsx';
import { COMPONENTES_TAXA, type Regiao } from '../../api/tipos.ts';
import {
  formatarPontosBase,
  nomeDoComponente,
  nomeDoServico,
  nomeDoTipoParceiro,
  SERVICOS_CONHECIDOS,
  TIPOS_PARCEIRO_CONHECIDOS,
} from '../../formatacao.ts';
import {
  type AjustePontosBase,
  alternarComponente,
  alternarItem,
  alternarPontosBase,
  type CampoFormulario,
  type ErroFormulario,
  type Escolha,
  type FormularioReajuste,
  MENSAGEM_FORMULARIO,
  TEXTO_AJUSTE_PONTOS_BASE,
} from '../../formularios/escopoReajuste.ts';
import { lerPercentual } from '../../formularios/percentual.ts';
import { ErroCarga } from '../ErroCarga.tsx';
import type { EstadoCarga } from '../useCarga.ts';

/** O primeiro controle de cada campo, para o foco no primeiro inválido. */
export type FocoDosCampos = Partial<Record<CampoFormulario, HTMLElement | null>>;

interface Props {
  valor: FormularioReajuste;
  /** Toda mudança passa por aqui (a página descarta a simulação). */
  aoMudar: (novo: FormularioReajuste, ajuste?: AjustePontosBase) => void;
  erros: Partial<Record<CampoFormulario, ErroFormulario>>;
  /** Último ajuste automático comissão ↔ pontos-base (D2), mostrado como texto visível. */
  ajuste: AjustePontosBase | undefined;
  regioes: EstadoCarga<Regiao[]>;
  tentarRegioes: () => void;
  foco: RefObject<FocoDosCampos>;
  aoEnviar: () => void;
  /** O botão "Simular" e o que vier depois dele. */
  children: ReactNode;
}

const CAIXA = 'mt-1 size-5 shrink-0 accent-marinho';
const LEGENDA = 'font-semibold text-texto';
const ERRO = 'text-sm font-semibold text-erro';
const DICA = 'text-sm text-texto-sec';

/**
 * Formulário do NOVO reajuste (etapa 9-3a): percentual (texto, nunca number) e escopo. Só a
 * apresentação: o estado e as regras ficam em formularios/escopoReajuste.ts. Nada vai para o
 * storage. Rótulos sempre visíveis, grupos com fieldset/legend, erro ligado por
 * aria-describedby; os nomes vêm de formatacao.ts (código não vai à tela).
 */
export function FormularioEscopo({
  valor: f,
  aoMudar,
  erros,
  ajuste,
  regioes,
  tentarRegioes,
  foco,
  aoEnviar,
  children,
}: Props) {
  const ids = useId();
  const erro = (campo: CampoFormulario) => {
    const e = erros[campo];
    return e === undefined ? undefined : MENSAGEM_FORMULARIO[e];
  };
  const registrar = (campo: CampoFormulario) => (el: HTMLElement | null) => {
    foco.current[campo] = el;
  };
  const percentual = lerPercentual(f.percentual);
  const idDicaNacional = `${ids}-dica-nacional`;
  const idDicaPb = `${ids}-dica-pb`;
  const idErroAbrangencia = `${ids}-erro-abrangencia`;
  const idErroComponentes = `${ids}-erro-componentes`;

  return (
    <form
      noValidate
      aria-label="Novo reajuste"
      onSubmit={(e) => {
        e.preventDefault();
        aoEnviar();
      }}
      className="flex flex-col gap-5 rounded-xl border border-borda bg-branco p-4"
    >
      <div className="flex flex-col gap-1">
        <CampoTexto
          ref={registrar('percentual')}
          rotulo="Percentual do reajuste"
          dica="De -50 a +50, diferente de zero; vírgula ou ponto; até 2 casas. Exemplo: 5,5 ou -3."
          type="text"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          value={f.percentual}
          {...(erros.percentual === undefined
            ? {}
            : { erro: MENSAGEM_FORMULARIO[erros.percentual] })}
          onChange={(e) => {
            aoMudar({ ...f, percentual: e.target.value });
          }}
          className="max-w-xs"
        />
        {percentual.ok && (
          <p className={DICA}>{`Equivale a ${formatarPontosBase(percentual.bp, true)}.`}</p>
        )}
      </div>

      <GrupoEscolha
        legenda="Tipos de parceiro"
        nome={`${ids}-tipos`}
        escolha={f.tipos}
        codigos={TIPOS_PARCEIRO_CONHECIDOS}
        nomeDe={nomeDoTipoParceiro}
        erro={erro('tipos')}
        primeiro={registrar('tipos')}
        aoMudar={(tipos) => {
          aoMudar({ ...f, tipos });
        }}
      />

      <GrupoEscolha
        legenda="Serviços"
        nome={`${ids}-servicos`}
        escolha={f.servicos}
        codigos={SERVICOS_CONHECIDOS}
        nomeDe={nomeDoServico}
        erro={erro('servicos')}
        primeiro={registrar('servicos')}
        aoMudar={(servicos) => {
          aoMudar({ ...f, servicos });
        }}
      />

      <fieldset
        className="flex flex-col gap-2"
        aria-describedby={erros.abrangencia ? idErroAbrangencia : undefined}
      >
        <legend className={LEGENDA}>Abrangência</legend>
        <div className="flex items-start gap-2">
          <input
            id={`${ids}-nacional`}
            type="checkbox"
            checked={f.incluiNacional}
            aria-describedby={idDicaNacional}
            onChange={(e) => {
              aoMudar({ ...f, incluiNacional: e.target.checked });
            }}
            className={CAIXA}
          />
          <label htmlFor={`${ids}-nacional`} className="text-texto">
            Incluir a regra nacional
          </label>
        </div>
        <p id={idDicaNacional} className={DICA}>
          A regra nacional vale para as UFs sem regra própria. Não dá para pedir só a regra nacional
          quando já existe regra estadual no mesmo tipo e serviço: as UFs escolhidas, ou todas,
          entram junto.
        </p>
        <Opcao
          id={`${ids}-ufs-todas`}
          nome={`${ids}-ufs`}
          marcada={f.todasUfs}
          aoMarcar={() => {
            aoMudar({ ...f, todasUfs: true });
          }}
        >
          Todas as UFs com regra própria
        </Opcao>
        <Opcao
          id={`${ids}-ufs-escolher`}
          nome={`${ids}-ufs`}
          marcada={!f.todasUfs}
          ref={registrar('abrangencia')}
          aoMarcar={() => {
            aoMudar({ ...f, todasUfs: false });
          }}
        >
          Escolher UFs e regiões
        </Opcao>
        {!f.todasUfs && (
          <EscolhaUfs
            formulario={f}
            regioes={regioes}
            tentarRegioes={tentarRegioes}
            aoMudar={aoMudar}
            ids={ids}
          />
        )}
        {erros.abrangencia && (
          <p id={idErroAbrangencia} className={ERRO}>
            {erro('abrangencia')}
          </p>
        )}
      </fieldset>

      <fieldset
        className="flex flex-col gap-2"
        aria-describedby={erros.componentes ? idErroComponentes : undefined}
      >
        <legend className={LEGENDA}>Componentes</legend>
        {COMPONENTES_TAXA.map((c, i) => (
          <div key={c} className="flex items-start gap-2">
            <input
              id={`${ids}-componente-${c}`}
              ref={i === 0 ? registrar('componentes') : undefined}
              type="checkbox"
              checked={f.componentes.includes(c)}
              aria-describedby={c === 'comissao_plataforma' ? idDicaPb : undefined}
              onChange={(e) => {
                const r = alternarComponente(f, c, e.target.checked);
                aoMudar(r.formulario, r.ajuste);
              }}
              className={CAIXA}
            />
            <label htmlFor={`${ids}-componente-${c}`} className="text-texto">
              {nomeDoComponente(c)}
            </label>
          </div>
        ))}
        <div className="flex items-start gap-2">
          <input
            id={`${ids}-pb`}
            type="checkbox"
            checked={f.incluiPontosBase}
            aria-describedby={idDicaPb}
            onChange={(e) => {
              const r = alternarPontosBase(f, e.target.checked);
              aoMudar(r.formulario, r.ajuste);
            }}
            className={CAIXA}
          />
          <label htmlFor={`${ids}-pb`} className="text-texto">
            Incluir valores em pontos-base
          </label>
        </div>
        <p id={idDicaPb} className={DICA}>
          A comissão da plataforma, e o cancelamento quando é percentual, são valores em
          pontos-base. Marcar a comissão marca esta opção; desmarcar esta opção tira a comissão.
        </p>
        <p role="status" className="text-sm text-texto">
          {ajuste === undefined ? '' : TEXTO_AJUSTE_PONTOS_BASE[ajuste]}
        </p>
        {erros.componentes && (
          <p id={idErroComponentes} className={ERRO}>
            {erro('componentes')}
          </p>
        )}
      </fieldset>

      {children}
    </form>
  );
}

function Opcao({
  id,
  nome,
  marcada,
  aoMarcar,
  ref,
  children,
}: {
  id: string;
  nome: string;
  marcada: boolean;
  aoMarcar: () => void;
  ref?: ((el: HTMLElement | null) => void) | undefined;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start gap-2">
      <input
        id={id}
        ref={ref}
        type="radio"
        name={nome}
        checked={marcada}
        onChange={aoMarcar}
        className={CAIXA}
      />
      <label htmlFor={id} className="text-texto">
        {children}
      </label>
    </div>
  );
}

/** "Todos" ou escolher na lista (tipos de parceiro, serviços). */
function GrupoEscolha({
  legenda,
  nome,
  escolha,
  codigos,
  nomeDe,
  erro,
  primeiro,
  aoMudar,
}: {
  legenda: string;
  nome: string;
  escolha: Escolha;
  codigos: readonly string[];
  nomeDe: (codigo: string) => string;
  erro: string | undefined;
  primeiro: (el: HTMLElement | null) => void;
  aoMudar: (e: Escolha) => void;
}) {
  const idErro = `${nome}-erro`;
  return (
    <fieldset className="flex flex-col gap-2" aria-describedby={erro ? idErro : undefined}>
      <legend className={LEGENDA}>{legenda}</legend>
      <Opcao
        id={`${nome}-todos`}
        nome={nome}
        marcada={escolha.todos}
        aoMarcar={() => {
          aoMudar({ ...escolha, todos: true });
        }}
      >
        Todos
      </Opcao>
      <Opcao
        id={`${nome}-escolher`}
        nome={nome}
        marcada={!escolha.todos}
        ref={primeiro}
        aoMarcar={() => {
          aoMudar({ ...escolha, todos: false });
        }}
      >
        Escolher
      </Opcao>
      {!escolha.todos && (
        <div className="flex flex-col gap-2 pl-7">
          {codigos.map((codigo) => (
            <div key={codigo} className="flex items-start gap-2">
              <input
                id={`${nome}-${codigo}`}
                type="checkbox"
                checked={escolha.escolhidos.includes(codigo)}
                onChange={(e) => {
                  aoMudar({
                    ...escolha,
                    escolhidos: alternarItem(escolha.escolhidos, codigo, e.target.checked),
                  });
                }}
                className={CAIXA}
              />
              <label htmlFor={`${nome}-${codigo}`} className="text-texto">
                {nomeDe(codigo)}
              </label>
            </div>
          ))}
        </div>
      )}
      {erro && (
        <p id={idErro} className={ERRO}>
          {erro}
        </p>
      )}
    </fieldset>
  );
}

/** Regiões (atalho, enviadas como escolhidas: D3) e UFs agrupadas por região. */
function EscolhaUfs({
  formulario: f,
  regioes,
  tentarRegioes,
  aoMudar,
  ids,
}: {
  formulario: FormularioReajuste;
  regioes: EstadoCarga<Regiao[]>;
  tentarRegioes: () => void;
  aoMudar: (novo: FormularioReajuste) => void;
  ids: string;
}) {
  if (regioes.tipo === 'carregando') {
    return <p className={DICA}>Carregando as regiões e UFs…</p>;
  }
  if (regioes.tipo === 'erro') {
    return <ErroCarga erro={regioes.erro} tentarDeNovo={tentarRegioes} />;
  }
  return (
    <div className="flex flex-col gap-3 pl-7">
      <fieldset className="flex flex-col gap-2">
        <legend className={LEGENDA}>Regiões inteiras</legend>
        <p className={DICA}>
          Uma região marcada inclui todas as UFs dela; as UFs marcadas abaixo somam-se às regiões.
        </p>
        {regioes.valor.map((r) => (
          <div key={r.codigo} className="flex items-start gap-2">
            <input
              id={`${ids}-regiao-${r.codigo}`}
              type="checkbox"
              checked={f.regioes.includes(r.codigo)}
              onChange={(e) => {
                aoMudar({ ...f, regioes: alternarItem(f.regioes, r.codigo, e.target.checked) });
              }}
              className={CAIXA}
            />
            <label htmlFor={`${ids}-regiao-${r.codigo}`} className="text-texto">
              {`${r.nome} (${r.ufs.join(', ')})`}
            </label>
          </div>
        ))}
      </fieldset>
      {regioes.valor.map((r) => (
        <fieldset key={r.codigo} className="flex flex-col gap-2">
          <legend className={LEGENDA}>{`UFs do ${r.nome}`}</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {r.ufs.map((uf) => (
              <div key={uf} className="flex items-start gap-2">
                <input
                  id={`${ids}-uf-${uf}`}
                  type="checkbox"
                  checked={f.ufs.includes(uf)}
                  onChange={(e) => {
                    aoMudar({ ...f, ufs: alternarItem(f.ufs, uf, e.target.checked) });
                  }}
                  className={CAIXA}
                />
                <label htmlFor={`${ids}-uf-${uf}`} className="text-texto">
                  {uf}
                </label>
              </div>
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
