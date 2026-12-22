import { useId } from 'react';
import {
  AVISO_MOTIVO,
  type ErroMotivo,
  MOTIVO_MAXIMO,
  MOTIVO_MINIMO,
  tamanhoMotivo,
  TEXTO_ERRO_MOTIVO,
} from '../../formularios/motivo.ts';

/**
 * O campo "Motivo" de toda escrita da Central: aviso fixo de dado pessoal, contador (code
 * points, como a API conta) e o erro do formulário. O valor fica só no estado de quem usa o
 * campo: nunca no storage, na URL, no título nem em aviso ao leitor de tela (o contador e o
 * erro não repetem o texto).
 *
 * `rotulo`, `aviso` e `textosErro` são opcionais (9-3b: o "Motivo da exceção" do reajuste usa o
 * mesmo campo); sem eles, o campo é exatamente o de sempre.
 */
export function CampoMotivo({
  valor,
  aoMudar,
  erro,
  rotulo = 'Motivo',
  aviso = AVISO_MOTIVO,
  textosErro = TEXTO_ERRO_MOTIVO,
}: {
  valor: string;
  aoMudar: (valor: string) => void;
  erro: ErroMotivo | undefined;
  rotulo?: string;
  aviso?: string;
  textosErro?: Readonly<Record<ErroMotivo, string>>;
}) {
  const ids = useId();
  const idCampo = `${ids}-motivo`;
  const idAviso = `${ids}-aviso`;
  const idContador = `${ids}-contador`;
  const idErro = `${ids}-erro`;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={idCampo} className="font-semibold text-texto">
        {rotulo}
      </label>
      <p id={idAviso} className="text-sm text-texto-sec">
        {aviso}
      </p>
      <textarea
        id={idCampo}
        value={valor}
        onChange={(e) => {
          aoMudar(e.target.value);
        }}
        rows={4}
        autoComplete="off"
        spellCheck
        aria-invalid={erro !== undefined}
        aria-describedby={[idAviso, idContador, erro ? idErro : ''].filter(Boolean).join(' ')}
        className="rounded-lg border-2 border-borda-campo bg-branco p-3 text-texto"
      />
      <p id={idContador} className="text-sm text-texto-sec">
        {`${String(tamanhoMotivo(valor))} de ${String(MOTIVO_MAXIMO)} caracteres (mínimo ${String(MOTIVO_MINIMO)}).`}
      </p>
      {erro && (
        <p id={idErro} className="text-sm font-semibold text-erro">
          {textosErro[erro]}
        </p>
      )}
    </div>
  );
}
