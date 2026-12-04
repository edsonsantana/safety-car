import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { Botao } from '../../../componentes/Botao.tsx';

export interface ItemResumo {
  termo: string;
  valor: ReactNode;
}

/**
 * O segundo passo de toda escrita: o resumo (com o motivo, que só aparece aqui, como texto da
 * página e nunca em aviso dinâmico), os avisos reforçados, o registro na auditoria e, quando a
 * ação pede, a caixa "Entendo" obrigatória antes de confirmar. O foco vai para o título ao
 * abrir. `children` é o estado do envio (EstadoDoEnvio).
 */
export function RevisaoAcao({
  titulo,
  itens,
  motivo,
  avisos,
  registro,
  ciencia,
  rotuloConfirmar,
  ocupado,
  executar,
  voltar,
  children,
}: {
  titulo: string;
  itens: ItemResumo[];
  motivo: string;
  avisos?: ReactNode;
  registro: string;
  /** Rótulo da caixa "Entendo"; sem ele, não há caixa. */
  ciencia?: string | undefined;
  rotuloConfirmar: string;
  ocupado: boolean;
  executar: () => void;
  voltar: () => void;
  children?: ReactNode;
}) {
  const ids = useId();
  const tituloRef = useRef<HTMLHeadingElement>(null);
  const [ciente, setCiente] = useState(false);

  useEffect(() => {
    tituloRef.current?.focus();
  }, []);

  const falta = ciencia !== undefined && !ciente;

  return (
    <div className="flex flex-col gap-3">
      <h3 ref={tituloRef} tabIndex={-1} className="font-bold text-marinho">
        {titulo}
      </h3>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-texto sm:grid-cols-[max-content_1fr]">
        {itens.map((item) => (
          <ItemDl key={item.termo} termo={item.termo}>
            {item.valor}
          </ItemDl>
        ))}
        <dt className="font-semibold">Motivo</dt>
        <dd className="break-words whitespace-pre-wrap">{motivo}</dd>
      </dl>

      {avisos}
      <p className="text-sm text-texto-sec">{registro}</p>

      {ciencia !== undefined && (
        <div className="flex items-start gap-2">
          <input
            id={`${ids}-ciencia`}
            type="checkbox"
            checked={ciente}
            disabled={ocupado}
            onChange={(e) => {
              setCiente(e.target.checked);
            }}
            className="mt-1 size-5 accent-marinho"
          />
          <label htmlFor={`${ids}-ciencia`} className="font-semibold text-texto">
            {ciencia}
          </label>
        </div>
      )}

      {children}

      <div className="flex flex-wrap gap-3">
        <Botao disabled={ocupado || falta} onClick={executar}>
          {rotuloConfirmar}
        </Botao>
        <Botao variante="secundario" disabled={ocupado} onClick={voltar}>
          Voltar
        </Botao>
      </div>
    </div>
  );
}

function ItemDl({ termo, children }: { termo: string; children: ReactNode }) {
  return (
    <>
      <dt className="font-semibold">{termo}</dt>
      <dd>{children}</dd>
    </>
  );
}
