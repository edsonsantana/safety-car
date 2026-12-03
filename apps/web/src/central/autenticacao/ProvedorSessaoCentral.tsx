import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { type ClienteCentral, criarClienteCentral } from '../api/cliente.ts';
import { acessoDoEu } from './acesso.ts';
import { ContextoSessaoCentral } from './contexto.ts';
import {
  CAMINHO_CENTRAL,
  CAMINHO_RETORNO_CENTRAL,
  type ServicoAutenticacaoCentral,
} from './oidc.ts';
import type { AcessoCentral, SessaoCentral } from './tipos.ts';

interface Props {
  servico: ServicoAutenticacaoCentral;
  children: ReactNode;
  /** Caminho atual na abertura (padrão: window.location.pathname). */
  caminhoInicial?: string;
  /** Os testes passam um cliente pronto; o padrão usa o token desta sessão. */
  criarCliente?: (opcoes: Parameters<typeof criarClienteCentral>[0]) => ClienteCentral;
}

/**
 * Guarda do token de acesso, só em memória. É um fechamento comum, e não um ref do React: o
 * cliente lê o token na hora de cada chamada, fora da renderização.
 */
function criarCofreToken() {
  let token: string | undefined;
  return {
    ler: () => token,
    guardar: (novo: string | undefined) => {
      token = novo;
    },
  };
}

/**
 * Sessão da Central, separada da do app (outro client, outro token, outro provedor). O acesso
 * vem do GET /central/eu; o GET /me não é usado. Token só em memória.
 * - Na abertura (inclusive depois de um F5), tenta a renovação silenciosa pelo iframe; em
 *   /central/entrando, quem conclui é a tela de retorno.
 * - Depois de um login (não de um F5), registra a sessão (POST /central/sessao) uma vez.
 */
export function ProvedorSessaoCentral({
  servico,
  children,
  caminhoInicial = window.location.pathname,
  criarCliente = criarClienteCentral,
}: Props) {
  const [acesso, setAcesso] = useState<AcessoCentral>({ tipo: 'verificando' });
  // Cliente e token nascem juntos (um cofre por serviço).
  const { cliente, token } = useMemo(() => {
    const cofre = criarCofreToken();
    return {
      token: cofre,
      cliente: criarCliente({
        obterToken: cofre.ler,
        renovarToken: async () => {
          const novo = await servico.renovar();
          if (novo !== undefined) cofre.guardar(novo);
          return novo;
        },
      }),
    };
  }, [criarCliente, servico]);

  // Na abertura e no login, "verificando" (tela de carregamento); no "Verificar sessão", a
  // tela continua e só o resultado muda.
  const consultarEu = useCallback(
    async (mostrarCarregando = true): Promise<AcessoCentral> => {
      if (mostrarCarregando) setAcesso({ tipo: 'verificando' });
      const novo = acessoDoEu(await cliente.eu());
      setAcesso(novo);
      return novo;
    },
    [cliente],
  );

  useEffect(() => {
    const cancelar = servico.aoMudarToken((novo) => {
      token.guardar(novo);
      if (novo === undefined) {
        setAcesso((atual) => (atual.tipo === 'sessao_trocada' ? atual : { tipo: 'anonimo' }));
      }
    });
    if (caminhoInicial !== CAMINHO_RETORNO_CENTRAL) {
      void servico.restaurar().then((recuperado) => {
        if (recuperado === undefined) {
          setAcesso({ tipo: 'anonimo' });
          return;
        }
        token.guardar(recuperado);
        return consultarEu();
      });
    }
    return cancelar;
  }, [servico, token, caminhoInicial, consultarEu]);

  // Ações estáveis (não mudam com o acesso): as telas podem usá-las em efeitos.
  const acoes = useMemo<Omit<SessaoCentral, 'acesso'>>(
    () => ({
      cliente,
      entrar: (destino = CAMINHO_CENTRAL) => servico.entrar(destino),
      async concluirEntrada() {
        const resultado = await servico.concluirEntrada();
        token.guardar(resultado.token);
        const novo = await consultarEu();
        // Último acesso: uma vez por login. Falha não impede a entrada (a próxima grava).
        if (novo.tipo === 'liberado') void cliente.registrarSessao().catch(() => undefined);
        return resultado.destino;
      },
      async recarregar() {
        if (token.ler() === undefined) {
          setAcesso({ tipo: 'anonimo' });
          return;
        }
        await consultarEu(false);
      },
      sair: () => servico.sair(),
      confirmarCodigo(sinal) {
        // Nada de await antes: o serviço abre o popup de forma síncrona, dentro do clique.
        return servico.confirmarCodigo(sinal).then(async (r) => {
          if (r.resultado === 'confirmado') {
            token.guardar(r.token);
            // O /eu de novo (otp.recente e validoAte), sem passar por "verificando".
            await consultarEu(false);
            return 'confirmado';
          }
          if (r.resultado === 'outra_conta') {
            // O token em memória agora é de OUTRA conta: descarta antes de qualquer chamada.
            token.guardar(undefined);
            await servico.descartarSessaoLocal();
            setAcesso({ tipo: 'sessao_trocada' });
          }
          return r.resultado;
        });
      },
      confirmarCodigoNestaJanela: (destino) => servico.confirmarCodigoNestaJanela(destino),
    }),
    [cliente, token, servico, consultarEu],
  );
  const sessao = useMemo<SessaoCentral>(() => ({ acesso, ...acoes }), [acesso, acoes]);

  return <ContextoSessaoCentral value={sessao}>{children}</ContextoSessaoCentral>;
}
