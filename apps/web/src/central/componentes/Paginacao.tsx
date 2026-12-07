import { Link } from 'react-router';

/**
 * "Anterior · Página N de M · Próxima" das listas da Central. Sem destino, o rótulo é texto
 * desabilitado, fora da tabulação (não é link).
 */
export function Paginacao({
  rotulo,
  pagina,
  totalPaginas,
  linkDaPagina,
}: {
  /** Nome acessível do nav (ex.: "Paginação de operadores"). */
  rotulo: string;
  pagina: number;
  totalPaginas: number;
  linkDaPagina: (pagina: number) => string;
}) {
  return (
    <nav aria-label={rotulo} className="flex items-center gap-4 text-sm">
      <LinkPagina rotulo="Anterior" destino={pagina > 1 ? linkDaPagina(pagina - 1) : undefined} />
      <span className="text-texto-sec">{`Página ${String(pagina)} de ${String(totalPaginas)}`}</span>
      <LinkPagina
        rotulo="Próxima"
        destino={pagina < totalPaginas ? linkDaPagina(pagina + 1) : undefined}
      />
    </nav>
  );
}

function LinkPagina({ rotulo, destino }: { rotulo: string; destino: string | undefined }) {
  if (destino === undefined) {
    return (
      <span aria-disabled="true" className="text-texto-sec">
        {rotulo}
      </span>
    );
  }
  return (
    <Link
      to={destino}
      className="inline-flex min-h-11 items-center font-semibold text-link underline underline-offset-2"
    >
      {rotulo}
    </Link>
  );
}
