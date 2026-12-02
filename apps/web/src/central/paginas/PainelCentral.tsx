import { useState } from 'react';
import { Link } from 'react-router';
import { Botao } from '../../componentes/Botao.tsx';
import { CartaoAviso } from '../../componentes/CartaoAviso.tsx';
import { Titulo } from '../../paginas/Titulo.tsx';
import { useSessaoCentral } from '../autenticacao/contexto.ts';
import { itensVisiveis } from '../menu.ts';

const hora = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });
const horaComSegundos = new Intl.DateTimeFormat('pt-BR', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/**
 * Painel da Central: o estado da sessão e atalhos, tudo do GET /central/eu já em memória
 * (nenhuma chamada nova ao abrir). "Verificar sessão" consulta o /eu de novo com o token atual.
 * "Sair" fica no cabeçalho do layout.
 */
export function PainelCentral() {
  const { acesso, recarregar } = useSessaoCentral();
  const [verificando, setVerificando] = useState(false);
  if (acesso.tipo !== 'liberado') return null;
  const { eu, verificadoEm } = acesso;
  const quantidade = eu.permissoes.length;
  const atalhos = itensVisiveis(eu.permissoes).filter((item) => item.id !== 'painel');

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
      </div>

      <section aria-labelledby="painel-permissoes" className="flex flex-col gap-2">
        <h2 id="painel-permissoes" className="text-lg font-bold text-marinho">
          Permissões
        </h2>
        <p className="text-texto">
          {quantidade === 0
            ? 'Você ainda não tem permissões na Central.'
            : quantidade === 1
              ? 'Você tem 1 permissão.'
              : `Você tem ${String(quantidade)} permissões.`}{' '}
          <Link to="/central/minhas-permissoes" className="text-link underline underline-offset-2">
            Ver minhas permissões
          </Link>
        </p>
      </section>

      <section aria-labelledby="painel-atalhos" className="flex flex-col gap-2">
        <h2 id="painel-atalhos" className="text-lg font-bold text-marinho">
          Atalhos
        </h2>
        <ul className="flex flex-col gap-1">
          {atalhos.map((item) => (
            <li key={item.id}>
              {item.pronto ? (
                <Link to={item.caminho} className="text-link underline underline-offset-2">
                  {item.rotulo}
                </Link>
              ) : (
                <span aria-disabled="true" className="text-texto-sec">
                  {`${item.rotulo} (em breve)`}
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
