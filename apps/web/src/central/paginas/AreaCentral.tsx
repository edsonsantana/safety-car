import { useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { LayoutPainel } from '../../layouts/LayoutPainel.tsx';
import type { ServicoAutenticacaoCentral } from '../autenticacao/oidc.ts';
import { obterServicoCentralPadrao } from '../autenticacao/padrao.ts';
import { ProvedorSessaoCentral } from '../autenticacao/ProvedorSessaoCentral.tsx';
import { EntrandoCentral } from './EntrandoCentral.tsx';
import { PainelCentral } from './PainelCentral.tsx';
import { RotaCentralProtegida } from './RotaCentralProtegida.tsx';

interface Props {
  /** Os testes trocam o Keycloak por um falso. */
  servico?: ServicoAutenticacaoCentral;
}

/**
 * Área da Central (/central/*), carregada sob demanda. Sessão própria, pelo client
 * safetycar-central: não depende do login do app nem do GET /me.
 */
export function AreaCentral({ servico }: Props) {
  // Caminho na abertura: em /central/entrando quem conclui o login é a tela de retorno.
  const [caminhoInicial] = useState(useLocation().pathname);
  return (
    <ProvedorSessaoCentral
      servico={servico ?? obterServicoCentralPadrao()}
      caminhoInicial={caminhoInicial}
    >
      <Routes>
        <Route path="entrando" element={<EntrandoCentral />} />
        <Route element={<RotaCentralProtegida />}>
          <Route element={<LayoutPainel />}>
            <Route index element={<PainelCentral />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/central" replace />} />
      </Routes>
    </ProvedorSessaoCentral>
  );
}
