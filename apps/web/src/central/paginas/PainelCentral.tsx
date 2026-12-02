import { useState } from 'react';
import { Botao } from '../../componentes/Botao.tsx';
import { CartaoAviso } from '../../componentes/CartaoAviso.tsx';
import { Titulo } from '../../paginas/Titulo.tsx';
import { useSessaoCentral } from '../autenticacao/contexto.ts';

const hora = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });
const horaComSegundos = new Intl.DateTimeFormat('pt-BR', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/**
 * Painel da Central (etapa 2): o estado da sessão, vindo do GET /central/eu. "Verificar
 * sessão" consulta o /eu de novo com o token atual (inclusive o renovado), sem sair da tela.
 * As permissões e o menu por permissão entram na etapa 3.
 */
export function PainelCentral() {
  const { acesso, recarregar, sair } = useSessaoCentral();
  const [verificando, setVerificando] = useState(false);
  if (acesso.tipo !== 'liberado') return null;
  const { eu, verificadoEm } = acesso;

  return (
    <>
      <Titulo>Painel da Central</Titulo>
      <CartaoAviso titulo="Sessão da Central ativa">
        <p>
          {eu.otp.recente && eu.otp.validoAte !== null
            ? `Código do autenticador confirmado; as ações sensíveis não pedem o código até ${hora.format(new Date(eu.otp.validoAte))}.`
            : 'A confirmação recente do código venceu: as ações sensíveis vão pedir o código de novo.'}
        </p>
        <p role="status">{`Sessão verificada às ${horaComSegundos.format(verificadoEm)}.`}</p>
      </CartaoAviso>
      <div className="flex flex-wrap gap-3">
        <Botao
          disabled={verificando}
          onClick={() => {
            setVerificando(true);
            void recarregar().finally(() => {
              setVerificando(false);
            });
          }}
        >
          Verificar sessão
        </Botao>
        <Botao
          variante="secundario"
          onClick={() => {
            void sair();
          }}
        >
          Sair
        </Botao>
      </div>
    </>
  );
}
