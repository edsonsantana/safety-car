import { lerConfigCentral } from './config.ts';
import { criarServicoOidcCentral, type ServicoAutenticacaoCentral } from './oidc.ts';

// Um único gerenciador OIDC da Central por página, criado só quando a área da Central abre
// (as outras áreas do app nem instanciam o client da Central).
let servico: ServicoAutenticacaoCentral | undefined;

export function obterServicoCentralPadrao(): ServicoAutenticacaoCentral {
  servico ??= criarServicoOidcCentral(lerConfigCentral());
  return servico;
}
