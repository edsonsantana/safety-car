// Componentes de apoio dos testes do detalhe do operador (só componentes, para o fast refresh).
import { Route, Routes, useLocation } from 'react-router';
import { itemMenu } from '../central/menu.ts';
import { ExigePermissao } from '../central/paginas/ExigePermissao.tsx';
import { OperadorDetalhe } from '../central/paginas/OperadorDetalhe.tsx';

/** Mostra a URL atual (para conferir que nada do motivo vai nela). */
export function Local() {
  const local = useLocation();
  return <p data-testid="local">{`${local.pathname}${local.search}`}</p>;
}

/** A rota do detalhe com a mesma guarda do app (conceder_permissao). */
export function RotasDetalhe() {
  return (
    <>
      <Routes>
        <Route
          path="central/operadores/:id"
          element={
            <ExigePermissao item={itemMenu('operadores')}>
              <OperadorDetalhe />
            </ExigePermissao>
          }
        />
      </Routes>
      <Local />
    </>
  );
}
