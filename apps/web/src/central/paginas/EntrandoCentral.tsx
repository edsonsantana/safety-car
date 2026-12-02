import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { TelaEntrando } from '../../paginas/TelaEntrando.tsx';
import { useSessaoCentral } from '../autenticacao/contexto.ts';
import { CAMINHO_CENTRAL } from '../autenticacao/oidc.ts';

/**
 * Retorno do Keycloak (/central/entrando): troca o código pelo token (PKCE), consulta o
 * GET /central/eu e segue para o destino guardado na ida (só /central…), trocando a entrada
 * do histórico (o ?code= não fica na URL nem no histórico). O que o /eu disser (liberado,
 * restrito, código exigido) é mostrado no destino, pela rota protegida.
 */
export function EntrandoCentral() {
  const { concluirEntrada, acesso, entrar } = useSessaoCentral();
  const navegar = useNavigate();
  const [destino, setDestino] = useState<string>();
  const [falhou, setFalhou] = useState(false);
  const iniciado = useRef(false);

  useEffect(() => {
    if (iniciado.current) return;
    iniciado.current = true;
    concluirEntrada().then(setDestino, () => {
      setFalhou(true);
    });
  }, [concluirEntrada]);

  const pronto = destino !== undefined && acesso.tipo !== 'verificando';
  useEffect(() => {
    if (pronto) void navegar(destino, { replace: true });
  }, [pronto, destino, navegar]);

  return (
    <TelaEntrando
      erro={falhou}
      aoTentarDeNovo={() => {
        void entrar(CAMINHO_CENTRAL);
      }}
    />
  );
}
