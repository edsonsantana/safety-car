import { Outlet, useLocation } from 'react-router';
import { TelaEntrando } from '../../paginas/TelaEntrando.tsx';
import { useSessaoCentral } from '../autenticacao/contexto.ts';
import {
  EntradaCentral,
  IndisponivelCentral,
  RestritoCentral,
  SegundoFatorCentral,
  SessaoTrocadaCentral,
} from './TelasAcesso.tsx';

/**
 * Área protegida da Central. É só experiência de uso: quem protege os dados é a API, rota a
 * rota (e o banco, nas funções ler_*). Sem sessão, mostra a entrada no próprio endereço e,
 * depois do login, volta a ele.
 */
export function RotaCentralProtegida() {
  const { acesso, entrar, sair, recarregar } = useSessaoCentral();
  const local = useLocation();
  const destino = `${local.pathname}${local.search}`;

  switch (acesso.tipo) {
    case 'liberado':
      return <Outlet />;
    case 'verificando':
      return <TelaEntrando />;
    case 'anonimo':
      return <EntradaCentral entrar={() => entrar(destino)} />;
    case 'restrito':
      return <RestritoCentral sair={sair} />;
    case 'segundo_fator':
      return <SegundoFatorCentral entrar={() => entrar(destino)} sair={sair} />;
    case 'indisponivel':
      return <IndisponivelCentral erro={acesso.erro} tentarDeNovo={recarregar} />;
    case 'sessao_trocada':
      return <SessaoTrocadaCentral sair={sair} />;
  }
}
