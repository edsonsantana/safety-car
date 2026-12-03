import { type ReactNode, useState } from 'react';
import { Botao } from '../../componentes/Botao.tsx';
import { LayoutEscuro, LOGO, NomeMarca } from '../../layouts/LayoutEscuro.tsx';
import { CODIGOS_LOCAIS, type ErroCentral, mensagemDoErro } from '../api/erros.ts';

/**
 * Telas da Central fora do painel (fundo escuro, como a entrada do app): entrada, acesso
 * restrito, código exigido e indisponível. Nenhuma mostra dado da API além do texto do
 * catálogo; nenhuma diz POR QUE o acesso foi negado.
 */

interface Acao {
  texto: string;
  /** Se der certo, a página sai (para o Keycloak); só volta aqui se falhar. */
  executar: () => Promise<void>;
  variante?: 'principal' | 'secundario';
}

interface PropsTela {
  /** <h1> e título da aba. */
  titulo: string;
  children: ReactNode;
  acoes: Acao[];
}

function TelaCentral({ titulo, children, acoes }: PropsTela) {
  const [indo, setIndo] = useState(false);
  const [falhou, setFalhou] = useState(false);
  return (
    <LayoutEscuro comCabecalho>
      <title>{`${titulo} · Central · Safety Car`}</title>
      <p className="text-xs font-bold tracking-[0.2em] text-limao uppercase">Central</p>
      <NomeMarca />
      <img src={LOGO} alt="" width={96} height={96} className="size-24" />
      <h1 className="text-2xl font-bold text-branco">{titulo}</h1>
      <div className="flex flex-col gap-2 text-texto-claro">{children}</div>
      <div className="flex w-full flex-col items-center gap-3">
        {acoes.map((acao) => (
          <Botao
            key={acao.texto}
            className="w-full"
            variante={acao.variante ?? 'principal'}
            disabled={indo}
            onClick={() => {
              setIndo(true);
              setFalhou(false);
              acao.executar().then(
                () => {
                  setIndo(false);
                },
                () => {
                  setIndo(false);
                  setFalhou(true);
                },
              );
            }}
          >
            {acao.texto}
          </Botao>
        ))}
        {falhou && (
          <p role="alert" className="font-semibold text-limao">
            Não foi possível continuar. Tente novamente.
          </p>
        )}
      </div>
    </LayoutEscuro>
  );
}

export function EntradaCentral({ entrar }: { entrar: () => Promise<void> }) {
  return (
    <TelaCentral
      titulo="Entrar na Central"
      acoes={[{ texto: 'Entrar na Central', executar: entrar }]}
    >
      <p>Área da operação do Safety Car.</p>
      <p>Tenha à mão o código do aplicativo autenticador: ele é pedido em todo login.</p>
    </TelaCentral>
  );
}

/** 403 uniforme: não diz se falta permissão, cadastro de operador ou se a conta está suspensa. */
export function RestritoCentral({ sair }: { sair: () => Promise<void> }) {
  return (
    <TelaCentral titulo="Acesso restrito" acoes={[{ texto: 'Sair', executar: sair }]}>
      <p>Esta conta não tem acesso à Central.</p>
      <p>Se acredita que deveria ter, procure quem administra as permissões da Central.</p>
    </TelaCentral>
  );
}

/** 401 segundo_fator_exigido: o token não tem o nível com o código do autenticador. */
export function SegundoFatorCentral({
  entrar,
  sair,
}: {
  entrar: () => Promise<void>;
  sair: () => Promise<void>;
}) {
  return (
    <TelaCentral
      titulo="Confirme o código do autenticador"
      acoes={[
        { texto: 'Entrar de novo', executar: entrar },
        { texto: 'Sair', executar: sair, variante: 'secundario' },
      ]}
    >
      <p>A Central exige o código do aplicativo autenticador. Entre de novo para confirmá-lo.</p>
    </TelaCentral>
  );
}

export function IndisponivelCentral({
  erro,
  tentarDeNovo,
}: {
  erro: ErroCentral;
  tentarDeNovo: () => Promise<void>;
}) {
  return (
    <TelaCentral
      titulo="Central indisponível"
      acoes={[{ texto: 'Tentar de novo', executar: tentarDeNovo }]}
    >
      <p>{mensagemDoErro(erro)}</p>
    </TelaCentral>
  );
}

/**
 * O popup do step-up voltou com OUTRA conta: a sessão local foi descartada e nada foi enviado.
 * Só "Sair" (encerra o SSO); "Entrar" levaria de volta à conta do popup sem pedir nada.
 */
export function SessaoTrocadaCentral({ sair }: { sair: () => Promise<void> }) {
  return (
    <TelaCentral titulo="Sessão encerrada" acoes={[{ texto: 'Sair', executar: sair }]}>
      <p>{mensagemDoErro({ status: null, codigo: CODIGOS_LOCAIS.sessaoTrocada })}</p>
    </TelaCentral>
  );
}
