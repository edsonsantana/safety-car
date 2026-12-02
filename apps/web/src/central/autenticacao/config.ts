import { lerConfigKeycloak } from '../../autenticacao/config.ts';

/**
 * Keycloak da Central no navegador (variáveis VITE_*, públicas: nunca segredo). Mesmo
 * endereço e realm do app; client próprio (safetycar-central: PKCE, acr "otp", aud
 * safetycar-api), sem segredo de cliente.
 */
export interface ConfigCentral {
  /** Endereço do Keycloak, sem o /realms. */
  url: string;
  realm: string;
  clientId: string;
}

type Ambiente = Partial<Record<string, string | boolean | undefined>>;

export const CLIENT_CENTRAL_PADRAO = 'safetycar-central';

export function lerConfigCentral(ambiente: Ambiente = import.meta.env): ConfigCentral {
  const { url, realm } = lerConfigKeycloak(ambiente);
  const valor = ambiente.VITE_KEYCLOAK_CENTRAL_CLIENT_ID;
  const clientId =
    typeof valor === 'string' && valor.trim() !== '' ? valor.trim() : CLIENT_CENTRAL_PADRAO;
  return { url, realm, clientId };
}
