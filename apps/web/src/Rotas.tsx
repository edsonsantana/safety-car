import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { RotaProtegida } from './autenticacao/RotaProtegida.tsx';
import type { ServicoAutenticacaoCentral } from './central/autenticacao/oidc.ts';
import { LayoutMovel } from './layouts/LayoutMovel.tsx';
import { AcessoRestrito } from './paginas/AcessoRestrito.tsx';
import { Entrada } from './paginas/Entrada.tsx';
import { Entrando } from './paginas/Entrando.tsx';
import {
  Cadastro,
  InicioParceiro,
  InicioTomador,
  NaoEncontrada,
  Verificacao,
} from './paginas/Paginas.tsx';
import { TelaEntrando } from './paginas/TelaEntrando.tsx';

// Só em desenvolvimento: em produção, import.meta.env.DEV é false e o Vite
// elimina o import, então a página nem chega ao dist/ (conferido no build).
const Componentes = import.meta.env.DEV ? lazy(() => import('./paginas/Componentes.tsx')) : null;

// A Central é carregada sob demanda: o código dela (e o client safetycar-central) não entra
// no pacote das outras áreas.
const AreaCentral = lazy(() =>
  import('./central/paginas/AreaCentral.tsx').then((m) => ({ default: m.AreaCentral })),
);

interface Props {
  /** Os testes trocam o Keycloak da Central por um falso. */
  servicoCentral?: ServicoAutenticacaoCentral;
}

export function Rotas({ servicoCentral }: Props = {}) {
  return (
    <Routes>
      {/* Telas de entrada (fundo escuro, layout próprio). */}
      <Route index element={<Entrada />} />
      <Route path="entrando" element={<Entrando />} />
      <Route path="acesso-restrito" element={<AcessoRestrito />} />
      {/* O login agora é no Keycloak: o antigo /entrar leva à entrada. */}
      <Route path="entrar" element={<Navigate to="/" replace />} />

      <Route element={<RotaProtegida perfis={['tomador']} />}>
        <Route element={<LayoutMovel />}>
          <Route path="tomador" element={<InicioTomador />} />
        </Route>
      </Route>
      <Route element={<RotaProtegida perfis={['parceiro']} />}>
        <Route element={<LayoutMovel />}>
          <Route path="parceiro" element={<InicioParceiro />} />
        </Route>
      </Route>
      {/* Central: sessão própria (client safetycar-central, código do autenticador), sem
          depender do login do app nem do GET /me. */}
      <Route
        path="central/*"
        element={
          <Suspense fallback={<TelaEntrando />}>
            <AreaCentral {...(servicoCentral ? { servico: servicoCentral } : {})} />
          </Suspense>
        }
      />

      <Route element={<LayoutMovel />}>
        <Route path="cadastro" element={<Cadastro />} />
        <Route path="verificacao" element={<Verificacao />} />
        {Componentes && (
          <Route
            path="componentes"
            element={
              <Suspense fallback={null}>
                <Componentes />
              </Suspense>
            }
          />
        )}
        <Route path="*" element={<NaoEncontrada />} />
      </Route>
    </Routes>
  );
}
