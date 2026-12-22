import { useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import type { ServicoAutenticacaoCentral } from '../autenticacao/oidc.ts';
import { obterServicoCentralPadrao } from '../autenticacao/padrao.ts';
import { ProvedorSessaoCentral } from '../autenticacao/ProvedorSessaoCentral.tsx';
import { LayoutCentral } from '../layout/LayoutCentral.tsx';
import { itemMenu, ITENS_MENU, NOVO_REAJUSTE } from '../menu.ts';
import { CadastrarOperador } from './CadastrarOperador.tsx';
import { EmBreve } from './EmBreve.tsx';
import { EntrandoCentral } from './EntrandoCentral.tsx';
import { ExigePermissao } from './ExigePermissao.tsx';
import { MinhasPermissoes } from './MinhasPermissoes.tsx';
import { NovoReajuste } from './NovoReajuste.tsx';
import { OperadorDetalhe } from './OperadorDetalhe.tsx';
import { Operadores } from './Operadores.tsx';
import { PainelCentral } from './PainelCentral.tsx';
import { ParametroDetalhe } from './ParametroDetalhe.tsx';
import { Parametros } from './Parametros.tsx';
import { PedidoParametroDetalhe } from './PedidoParametroDetalhe.tsx';
import { PedidosParametro } from './PedidosParametro.tsx';
import { ReajusteDetalhe } from './ReajusteDetalhe.tsx';
import { Reajustes } from './Reajustes.tsx';
import { RotaCentralProtegida } from './RotaCentralProtegida.tsx';

interface Props {
  /** Os testes trocam o Keycloak por um falso. */
  servico?: ServicoAutenticacaoCentral;
}

/** Itens do menu ainda sem tela: a rota existe, com a guarda, e mostra "Em breve". */
const ITENS_EM_BREVE = ITENS_MENU.filter((item) => !item.pronto);
/**
 * Operadores (etapa 4) e o cadastro a partir dos usuários sem operador (etapa 7b): atrás da
 * MESMA exigência do item do menu.
 */
const OPERADORES = itemMenu('operadores');
/** Parâmetros (etapa 8a): a lista, atrás da MESMA exigência do item do menu. */
const PARAMETROS = itemMenu('parametros');
/**
 * Pedidos de alteração de parâmetro (etapa 8d-1) e o detalhe de um pedido (8d-2), com a
 * exigência do próprio item do menu.
 */
const PEDIDOS_PARAMETRO = itemMenu('pedidos-parametro');
/** Lotes de reajuste: a lista (9-1) e o detalhe (9-2a), com a exigência do próprio item do menu. */
const REAJUSTES = itemMenu('reajustes');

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
          <Route element={<LayoutCentral />}>
            <Route index element={<PainelCentral />} />
            <Route path="minhas-permissoes" element={<MinhasPermissoes />} />
            <Route
              path="operadores"
              element={
                <ExigePermissao item={OPERADORES}>
                  <Operadores />
                </ExigePermissao>
              }
            />
            <Route
              path="operadores/sem-operador"
              element={
                <ExigePermissao item={OPERADORES}>
                  <CadastrarOperador />
                </ExigePermissao>
              }
            />
            <Route
              path="operadores/:id"
              element={
                <ExigePermissao item={OPERADORES}>
                  <OperadorDetalhe />
                </ExigePermissao>
              }
            />
            <Route
              path="parametros"
              element={
                <ExigePermissao item={PARAMETROS}>
                  <Parametros />
                </ExigePermissao>
              }
            />
            <Route
              path="parametros/:chave"
              element={
                <ExigePermissao item={PARAMETROS}>
                  <ParametroDetalhe />
                </ExigePermissao>
              }
            />
            <Route
              path="pedidos-parametro"
              element={
                <ExigePermissao item={PEDIDOS_PARAMETRO}>
                  <PedidosParametro />
                </ExigePermissao>
              }
            />
            <Route
              path="pedidos-parametro/:id"
              element={
                <ExigePermissao item={PEDIDOS_PARAMETRO}>
                  <PedidoParametroDetalhe />
                </ExigePermissao>
              }
            />
            <Route
              path="reajustes"
              element={
                <ExigePermissao item={REAJUSTES}>
                  <Reajustes />
                </ExigePermissao>
              }
            />
            <Route
              path="reajustes/novo"
              element={
                <ExigePermissao item={NOVO_REAJUSTE}>
                  <NovoReajuste />
                </ExigePermissao>
              }
            />
            <Route
              path="reajustes/:id"
              element={
                <ExigePermissao item={REAJUSTES}>
                  <ReajusteDetalhe />
                </ExigePermissao>
              }
            />
            {ITENS_EM_BREVE.map((item) => (
              <Route
                key={item.id}
                path={item.caminho.replace(/^\/central\//, '')}
                element={
                  <ExigePermissao item={item}>
                    <EmBreve item={item} />
                  </ExigePermissao>
                }
              />
            ))}
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/central" replace />} />
      </Routes>
    </ProvedorSessaoCentral>
  );
}
