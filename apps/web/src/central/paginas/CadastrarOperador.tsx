import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { Botao } from '../../componentes/Botao.tsx';
import { CartaoAviso } from '../../componentes/CartaoAviso.tsx';
import { Titulo } from '../../paginas/Titulo.tsx';
import { type ErroCentral, mensagemDaAcao } from '../api/erros.ts';
import type { Pagina, UsuarioSemOperador } from '../api/tipos.ts';
import { useSessaoCentral } from '../autenticacao/contexto.ts';
import { ConfirmarTroca } from '../componentes/acao/ConfirmarTroca.tsx';
import { PainelAcao, type SituacaoPainel } from '../componentes/acao/PainelAcao.tsx';
import { destinoComRetomada, useRetomada } from '../componentes/acao/useRetomada.ts';
import { ErroCarga } from '../componentes/ErroCarga.tsx';
import { Paginacao } from '../componentes/Paginacao.tsx';
import { SeloStatusUsuario } from '../componentes/Selo.tsx';
import { useCarga } from '../componentes/useCarga.ts';
import { formatarDataHora, paginaDaUrl, ROTULO_STATUS_USUARIO } from '../formatacao.ts';
import { CAMINHO_SEM_OPERADOR, ESTADO_OPERADOR_CADASTRADO, itemMenu } from '../menu.ts';
import { mascararEmail } from '../privacidade.ts';

const TAMANHO_PAGINA = 20;
const CAMINHO_OPERADORES = itemMenu('operadores').caminho;
const SITUACAO_LIVRE: SituacaoPainel = { sujo: false, ocupado: false };

/** Rótulo da caixa obrigatória antes de "Confirmar e cadastrar". */
export const CIENCIA_CADASTRO =
  'Entendo que o cadastro não pode ser desfeito: depois, só é possível desativar o operador.';

/** Só ?pagina (obrigatório) e ?retomar (volta do step-up, lido e removido pelo useRetomada). */
function paginaDaConsulta(parametros: URLSearchParams): number | undefined {
  for (const chave of parametros.keys()) {
    if (chave !== 'pagina' && chave !== 'retomar') return undefined;
  }
  return paginaDaUrl(parametros.get('pagina'));
}

const linkDaPagina = (pagina: number) => `${CAMINHO_SEM_OPERADOR}?pagina=${String(pagina)}`;

/**
 * "Cadastrar operador" (etapa 7b): GET /central/usuarios/sem-operador, 20 por página, e o
 * cadastro (★ POST /central/usuarios/:id/operador) de UM usuário por vez, dentro da página.
 * - e-mail ABREVIADO na lista e no painel; o completo só na revisão (para conferir quem é);
 * - o cadastro é IRREVERSÍVEL (só se desfaz desativando): a caixa "Entendo" é obrigatória antes
 *   de "Confirmar e cadastrar";
 * - sucesso: vai para o detalhe do novo operador, que avisa o cadastro;
 * - 409 ja_e_operador (outra pessoa cadastrou antes): texto da ação e a lista recarregada;
 * - ?retomar=cadastrar:<id> (volta do redirect do step-up) só vale se o id estiver na página.
 * A guarda (conceder_permissao) fica na rota; a API e o banco conferem de novo.
 */
export function CadastrarOperador() {
  const [parametros] = useSearchParams();
  const pagina = paginaDaConsulta(parametros);
  if (pagina === undefined) return <Navigate to={linkDaPagina(1)} replace />;
  return <ListaSemOperador pagina={pagina} />;
}

interface Aviso {
  texto: string;
}

function ListaSemOperador({ pagina }: { pagina: number }) {
  const { cliente } = useSessaoCentral();
  const navegar = useNavigate();
  const retomada = useRetomada(CAMINHO_SEM_OPERADOR);
  const carregar = useCallback(
    (sinal: AbortSignal) => cliente.usuariosSemOperador({ pagina, limite: TAMANHO_PAGINA }, sinal),
    [cliente, pagina],
  );
  const { estado, tentarDeNovo } = useCarga(String(pagina), carregar);
  const titulo = useRef<HTMLHeadingElement>(null);
  const paginaAnterior = useRef<number | undefined>(undefined);

  const [escolhido, setEscolhido] = useState<string | null>(null);
  const [retomadaAtiva, setRetomadaAtiva] = useState(retomada);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [situacao, setSituacao] = useState<SituacaoPainel>(SITUACAO_LIVRE);
  const [trocaPendente, setTrocaPendente] = useState<string | null>(null);

  // Depois de TROCAR de página (não na primeira carga), o foco vai ao título da lista.
  useEffect(() => {
    if (estado.tipo !== 'pronto') return;
    if (paginaAnterior.current !== undefined && paginaAnterior.current !== pagina) {
      titulo.current?.focus();
    }
    paginaAnterior.current = pagina;
  }, [estado, pagina]);

  const itens = estado.tipo === 'pronto' ? estado.valor.itens : [];
  const naPagina = (id: string | null | undefined) =>
    id === null || id === undefined
      ? undefined
      : itens.find((u) => u.id.toLowerCase() === id.toLowerCase());
  const daRetomada =
    retomadaAtiva?.acao === 'cadastrar' ? naPagina(retomadaAtiva.valor) : undefined;
  const aberto = naPagina(escolhido) ?? (escolhido === null ? daRetomada : undefined);
  const retomado = aberto !== undefined && aberto === daRetomada && escolhido === null;

  const abrir = (id: string) => {
    setTrocaPendente(null);
    setAviso(null);
    setEscolhido(id);
    setRetomadaAtiva(null);
  };
  const pedir = (id: string) => {
    if (situacao.ocupado) return;
    if (situacao.sujo && aberto !== undefined && aberto.id !== id) {
      setTrocaPendente(id);
      return;
    }
    abrir(id);
  };
  const fechar = () => {
    setTrocaPendente(null);
    setEscolhido(null);
    setRetomadaAtiva(null);
  };
  const desatualizado = useCallback(
    (erro: ErroCentral) => {
      setAviso({ texto: mensagemDaAcao('cadastrar', erro) });
      setEscolhido(null);
      setRetomadaAtiva(null);
      setTrocaPendente(null);
      tentarDeNovo();
    },
    [tentarDeNovo],
  );
  const cadastrado = useCallback(
    ({ id }: { id: string }) => {
      void navegar(`${CAMINHO_OPERADORES}/${id}?pagina=1`, { state: ESTADO_OPERADOR_CADASTRADO });
    },
    [navegar],
  );

  const totalPaginas =
    estado.tipo === 'pronto' ? Math.max(1, Math.ceil(estado.valor.total / TAMANHO_PAGINA)) : 1;
  const pendente = naPagina(trocaPendente);

  return (
    <>
      <Titulo>Cadastrar operador</Titulo>
      <Link
        to={`${CAMINHO_OPERADORES}?pagina=1`}
        className="self-start text-link underline underline-offset-2"
      >
        Voltar para operadores
      </Link>
      <p className="text-texto-sec">
        Usuários da Central que ainda não são operadores. O e-mail aparece abreviado; o completo só
        na revisão do cadastro. O operador começa ativo e sem permissões, e o cadastro não se
        desfaz: depois, só é possível desativá-lo.
      </p>

      {aviso && (
        <CartaoAviso variante="erro" reacaoAAcao>
          <p>{aviso.texto}</p>
          <p>A lista foi atualizada.</p>
        </CartaoAviso>
      )}

      <section aria-labelledby="titulo-lista-sem-operador" className="flex flex-col gap-3">
        <h2
          id="titulo-lista-sem-operador"
          ref={titulo}
          tabIndex={-1}
          className="text-lg font-bold text-marinho"
        >
          Usuários sem operador
        </h2>

        <p role="status" className="text-sm text-texto-sec">
          {estado.tipo === 'carregando'
            ? 'Carregando usuários…'
            : estado.tipo === 'pronto'
              ? `Página ${String(pagina)} de ${String(totalPaginas)}. ${String(estado.valor.total)} ${estado.valor.total === 1 ? 'usuário' : 'usuários'}.`
              : ''}
        </p>

        {estado.tipo === 'erro' && <ErroCarga erro={estado.erro} tentarDeNovo={tentarDeNovo} />}

        {estado.tipo === 'pronto' && (
          <Tabela
            pagina={pagina}
            dados={estado.valor}
            totalPaginas={totalPaginas}
            bloqueado={situacao.ocupado}
            cadastrar={pedir}
          />
        )}
      </section>

      {trocaPendente !== null && pendente && aberto && (
        <ConfirmarTroca
          rotuloNovo={`Cadastrar ${mascararEmail(pendente.email)}`}
          rotuloAtual={`Cadastrar ${mascararEmail(aberto.email)}`}
          descartar={() => {
            abrir(pendente.id);
          }}
          continuar={() => {
            setTrocaPendente(null);
          }}
        />
      )}

      {aberto && (
        <PainelCadastro
          key={aberto.id}
          usuario={aberto}
          pagina={pagina}
          retomado={retomado}
          aoCadastrar={cadastrado}
          aoDesatualizado={desatualizado}
          aoFechar={fechar}
          aoMudarSituacao={setSituacao}
        />
      )}
    </>
  );
}

function Tabela({
  pagina,
  dados,
  totalPaginas,
  bloqueado,
  cadastrar,
}: {
  pagina: number;
  dados: Pagina<UsuarioSemOperador>;
  totalPaginas: number;
  bloqueado: boolean;
  cadastrar: (id: string) => void;
}) {
  if (dados.total === 0) {
    return <p className="text-texto">Nenhum usuário da Central sem operador.</p>;
  }
  if (dados.itens.length === 0) {
    return (
      <p className="text-texto">
        Esta página não existe.{' '}
        <Link to={linkDaPagina(totalPaginas)} className="text-link underline underline-offset-2">
          Ir para a última página
        </Link>
      </p>
    );
  }
  const primeiraLinha = (pagina - 1) * dados.limite;
  return (
    <>
      <div className="overflow-x-auto rounded-xl border border-borda bg-branco">
        <table className="w-full min-w-[640px] border-collapse text-left text-sm text-texto">
          <caption className="sr-only">
            {`Usuários da Central sem operador, página ${String(pagina)} de ${String(totalPaginas)}`}
          </caption>
          <thead className="bg-fundo text-marinho">
            <tr>
              <th scope="col" className="px-3 py-2 font-bold">
                E-mail
              </th>
              <th scope="col" className="px-3 py-2 font-bold">
                Conta
              </th>
              <th scope="col" className="px-3 py-2 font-bold">
                Criado em
              </th>
              <th scope="col" className="px-3 py-2 font-bold">
                Ação
              </th>
            </tr>
          </thead>
          <tbody>
            {dados.itens.map((usuario, i) => {
              const abreviado = mascararEmail(usuario.email);
              return (
                <tr key={usuario.id} className="border-t border-borda">
                  <td className="px-3 py-2">{abreviado}</td>
                  <td className="px-3 py-2">
                    <SeloStatusUsuario status={usuario.status} />
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {formatarDataHora(usuario.criadoEm)}
                  </td>
                  <td className="px-3 py-2">
                    {/* O nome acessível começa pelo texto visível e é único (a linha). */}
                    <Botao
                      variante="secundario"
                      aria-label={`Cadastrar ${abreviado} como operador (linha ${String(primeiraLinha + i + 1)})`}
                      disabled={bloqueado}
                      onClick={() => {
                        cadastrar(usuario.id);
                      }}
                    >
                      Cadastrar
                    </Botao>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Paginacao
        rotulo="Paginação de usuários sem operador"
        pagina={pagina}
        totalPaginas={totalPaginas}
        linkDaPagina={linkDaPagina}
      />
    </>
  );
}

function PainelCadastro({
  usuario,
  pagina,
  retomado,
  aoCadastrar,
  aoDesatualizado,
  aoFechar,
  aoMudarSituacao,
}: {
  usuario: UsuarioSemOperador;
  pagina: number;
  retomado: boolean;
  aoCadastrar: (cadastrado: { id: string }) => void;
  aoDesatualizado: (erro: ErroCentral) => void;
  aoFechar: () => void;
  aoMudarSituacao: (situacao: SituacaoPainel) => void;
}) {
  const { cliente } = useSessaoCentral();
  const ids = useId();
  const titulo = useRef<HTMLHeadingElement>(null);

  // Aberto por um clique (ou pela volta do redirect): o foco vai para o título do painel.
  useEffect(() => {
    titulo.current?.focus();
  }, []);

  return (
    <section aria-labelledby={`${ids}-titulo`} className="flex flex-col gap-3">
      <h2
        id={`${ids}-titulo`}
        ref={titulo}
        tabIndex={-1}
        className="text-lg font-bold text-marinho"
      >
        Cadastrar como operador
      </h2>
      <p className="text-texto">
        <span className="font-semibold">Usuário: </span>
        {mascararEmail(usuario.email)}
      </p>
      <PainelAcao<Record<string, never>, { id: string }>
        acao="cadastrar"
        tituloRevisao="Revisar o cadastro"
        resumo={() => [
          { termo: 'E-mail', valor: <span className="break-all">{usuario.email}</span> },
          { termo: 'Conta', valor: ROTULO_STATUS_USUARIO[usuario.status] },
          { termo: 'Começa', valor: 'Operador ativo, sem permissões' },
        ]}
        avisos={() => (
          <>
            <CartaoAviso variante="atencao" titulo="Atenção: o cadastro é irreversível">
              <p>
                Depois de cadastrado, o operador não pode ser removido: só desativado. Confira o
                e-mail acima. As permissões se concedem depois, no detalhe dele.
              </p>
            </CartaoAviso>
            {usuario.status !== 'ativo' && (
              <p className="text-sm text-texto">
                A conta deste usuário não está ativa: ele só acessa a Central quando ela estiver
                ativa.
              </p>
            )}
          </>
        )}
        registro="O cadastro e o motivo ficam registrados na auditoria."
        ciencia={() => CIENCIA_CADASTRO}
        rotuloConfirmar="Confirmar e cadastrar"
        enviar={({ motivo }) => cliente.cadastrarOperador(usuario.id, { motivo })}
        destinoDoRedirect={() =>
          destinoComRetomada(CAMINHO_SEM_OPERADOR, pagina, 'cadastrar', usuario.id.toLowerCase())
        }
        mantidoNoRedirect="o usuário escolhido é mantido"
        aoSucesso={aoCadastrar}
        aoDesatualizado={aoDesatualizado}
        retomado={retomado}
        textoRetomado="Digite o motivo de novo para concluir o cadastro."
        aoFechar={aoFechar}
        aoMudarSituacao={aoMudarSituacao}
      />
    </section>
  );
}
