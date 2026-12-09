import { Link } from 'react-router';
import { itemMenu } from '../menu.ts';

const CAMINHO_OPERADORES = itemMenu('operadores').caminho;

/**
 * Quem fez algo (alterou, pediu, aprovou) num registro da Central, sem e-mail nem UUID na tela:
 * - "Você" para o próprio operador (operadorId do /eu);
 * - link "Ver operador" só com conceder_permissao (quem pode abrir o detalhe do operador), com
 *   o nome acessível completado por `detalhe`, que precisa ser único na página;
 * - "Outra pessoa" nos demais casos; id nulo (ex.: a carga inicial) mostra "—".
 */
export function Pessoa({
  id,
  eu,
  veOperadores,
  detalhe,
}: {
  id: string | null;
  eu: string | undefined;
  veOperadores: boolean;
  /** Completa o nome acessível ("Ver operador que pediu…"). */
  detalhe: string;
}) {
  if (id === null) return <>—</>;
  if (eu !== undefined && id.toLowerCase() === eu) return <>Você</>;
  if (!veOperadores) return <>Outra pessoa</>;
  return (
    <Link
      to={`${CAMINHO_OPERADORES}/${id.toLowerCase()}`}
      // O nome acessível começa pelo texto visível (WCAG 2.5.3) e o completa.
      aria-label={`Ver operador ${detalhe}`}
      className="text-link underline underline-offset-2"
    >
      Ver operador
    </Link>
  );
}
