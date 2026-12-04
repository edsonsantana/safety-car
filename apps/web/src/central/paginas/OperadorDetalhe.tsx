import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { Botao } from '../../componentes/Botao.tsx';
import { CartaoAviso } from '../../componentes/CartaoAviso.tsx';
import { Titulo } from '../../paginas/Titulo.tsx';
import {
  type AcaoOperador,
  type ErroCentral,
  mensagemDaAcao,
  mensagemDoErro,
} from '../api/erros.ts';
import { ehUuid } from '../api/guardas.ts';
import type { ConcessaoOperador } from '../api/tipos.ts';
import { useSessaoCentral } from '../autenticacao/contexto.ts';
import type { SituacaoPainel } from '../componentes/acao/PainelAcao.tsx';
import { type Retomada, useRetomada } from '../componentes/acao/useRetomada.ts';
import { ErroCarga } from '../componentes/ErroCarga.tsx';
import { Selo, SeloOperador, SeloStatusUsuario } from '../componentes/Selo.tsx';
import { useCarga } from '../componentes/useCarga.ts';
import { formatarDataHora, paginaDaUrl } from '../formatacao.ts';
import { itemMenu } from '../menu.ts';
import { ConcederPermissao, PERMISSAO_ADMINISTRAR } from './ConcederPermissao.tsx';
import { RevogarPermissao } from './RevogarPermissao.tsx';
import { type PermissaoAfetada, SituacaoOperador } from './SituacaoOperador.tsx';

const CAMINHO_OPERADORES = itemMenu('operadores').caminho;

/** O painel de escrita aberto (um por vez). */
type Painel =
  | { tipo: 'conceder' }
  | { tipo: 'revogar'; codigo: string }
  | { tipo: 'desativar' }
  | { tipo: 'ativar' };

type Aviso = { tipo: 'sucesso'; texto: string } | { tipo: 'desatualizado'; texto: string };

const SITUACAO_LIVRE: SituacaoPainel = { sujo: false, ocupado: false };

/**
 * Detalhe de um operador: GET /central/usuarios/:id e o catálogo de permissões (para os nomes).
 * - :id que não é UUID: "Não encontrado." sem nenhuma chamada; o 404 da API dá o mesmo texto;
 * - e-mail completo só aqui (nunca no título da aba); selo "Você" quando o operador aberto é o
 *   logado (operadorId do /eu, etapa 7-0);
 * - "Voltar para operadores" usa a página de origem que veio na URL (?pagina=N), validada;
 * - "quem concedeu/revogou" é um link para o detalhe dessa pessoa, sem e-mail nem UUID. Sem
 *   pessoa, os rótulos vêm de CHECKs do banco (0014): concedidaPor nulo ⇔ origem 'inicial' →
 *   "Concessão inicial."; revogadaPor nulo ⇔ origem 'manual' → "Revogação manual.";
 * - escritas (só com conceder_permissao), UM painel aberto por vez, dentro da página: conceder
 *   (o padrão), revogar (por permissão vigente) e desativar/ativar (seção "Situação do
 *   operador", que não aparece para o próprio operador). Abrir outro painel com motivo digitado
 *   pede confirmação; nada abre durante um envio;
 * - sucesso e tela desatualizada (409 de situação) são avisados AQUI, porque o detalhe é
 *   recarregado e os painéis remontados; depois de revogar, o /eu também é recarregado em
 *   silêncio (quem revogou a própria permissão pode perder o acesso: a guarda da rota mostra
 *   "Acesso restrito");
 * - ?retomar=<acao>[:<valor>] (volta do redirect do step-up) é lido uma vez, sai da URL e só
 *   vale se a ação estiver disponível e o valor entre os oferecidos; o motivo nunca vai na URL.
 */
export function OperadorDetalhe() {
  const { id = '' } = useParams();
  const [parametros] = useSearchParams();
  const paginaOrigem = paginaDaUrl(parametros.get('pagina')) ?? 1;
  const voltar = `${CAMINHO_OPERADORES}?pagina=${String(paginaOrigem)}`;
  // Lida uma vez, para o operador da abertura (não passa para outro pelo "Ver quem concedeu").
  const retomada = useRetomada(id);

  return (
    <>
      <Titulo>Operador</Titulo>
      <Link to={voltar} className="self-start text-link underline underline-offset-2">
        Voltar para operadores
      </Link>
      {ehUuid(id) ? (
        // A chave reinicia o estado ao abrir outro operador (link "Ver quem concedeu").
        <Conteudo key={id} id={id} paginaOrigem={paginaOrigem} retomada={retomada} />
      ) : (
        <p className="text-texto">{mensagemDoErro({ status: 404, codigo: 'nao_encontrado' })}</p>
      )}
    </>
  );
}

function Conteudo({
  id,
  paginaOrigem,
  retomada,
}: {
  id: string;
  paginaOrigem: number;
  retomada: Retomada | null;
}) {
  const { cliente, acesso, recarregar } = useSessaoCentral();
  const carregarOperador = useCallback(
    (sinal: AbortSignal) => cliente.operador(id, sinal),
    [cliente, id],
  );
  const carregarCatalogo = useCallback((sinal: AbortSignal) => cliente.catalogo(sinal), [cliente]);
  const { estado: operador, tentarDeNovo: tentarOperador } = useCarga(id, carregarOperador);
  const { estado: catalogo, tentarDeNovo: tentarCatalogo } = useCarga('catalogo', carregarCatalogo);

  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [escolhido, setEscolhido] = useState<Painel | null>(null);
  const [retomadaAtiva, setRetomadaAtiva] = useState(retomada);
  const [situacao, setSituacao] = useState<SituacaoPainel>(SITUACAO_LIVRE);
  const [trocaPendente, setTrocaPendente] = useState<{ painel: Painel; rotulo: string } | null>(
    null,
  );
  const descartar = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (trocaPendente) descartar.current?.focus();
  }, [trocaPendente]);

  const concluir = useCallback(
    (texto: string, depois?: () => void) => {
      setAviso({ tipo: 'sucesso', texto });
      setEscolhido(null);
      setRetomadaAtiva(null);
      setTrocaPendente(null);
      tentarOperador();
      depois?.();
    },
    [tentarOperador],
  );
  const desatualizado = useCallback(
    (acao: AcaoOperador, erro: ErroCentral) => {
      setAviso({ tipo: 'desatualizado', texto: mensagemDaAcao(acao, erro) });
      setEscolhido(null);
      setRetomadaAtiva(null);
      setTrocaPendente(null);
      tentarOperador();
    },
    [tentarOperador],
  );
  const aoConceder = useCallback(() => {
    concluir('Permissão concedida.');
  }, [concluir]);
  const aoRevogar = useCallback(() => {
    // O /eu de novo, em silêncio: a pessoa pode ter revogado a própria permissão.
    concluir('Permissão revogada.', () => {
      void recarregar().catch(() => undefined);
    });
  }, [concluir, recarregar]);

  const blocoAviso = aviso && (
    <>
      {aviso.tipo === 'sucesso' ? (
        <p role="status" className="font-semibold text-texto">
          {aviso.texto}
        </p>
      ) : (
        <CartaoAviso variante="erro" reacaoAAcao>
          <p>{aviso.texto}</p>
          <p>Os dados foram atualizados.</p>
        </CartaoAviso>
      )}
    </>
  );
  const podeEscrever =
    acesso.tipo === 'liberado' &&
    acesso.eu.permissoes.some((p) => p.codigo === PERMISSAO_ADMINISTRAR);

  if (operador.tipo === 'carregando') {
    return (
      <>
        {blocoAviso}
        <p role="status">Carregando operador…</p>
      </>
    );
  }
  if (operador.tipo === 'erro') {
    const naoEncontrado = operador.erro.status === 404 || operador.erro.codigo === 'nao_encontrado';
    return naoEncontrado ? (
      <p className="text-texto">{mensagemDoErro(operador.erro)}</p>
    ) : (
      <>
        {blocoAviso}
        <ErroCarga erro={operador.erro} tentarDeNovo={tentarOperador} />
      </>
    );
  }

  const dados = operador.valor;
  const ehVoce = acesso.tipo === 'liberado' && acesso.eu.operadorId === dados.id.toLowerCase();
  const doCatalogo = new Map(
    catalogo.tipo === 'pronto' ? catalogo.valor.map((c) => [c.codigo, c]) : [],
  );
  const nomeDe = (codigo: string) => doCatalogo.get(codigo)?.nome ?? codigo;
  const vigentes = dados.permissoes.filter((p) => p.vigente);
  const revogadas = dados.permissoes.filter((p) => !p.vigente);
  const codigosVigentes = new Set(vigentes.map((p) => p.codigo));
  const oferecidas =
    catalogo.tipo === 'pronto'
      ? catalogo.valor.filter((c) => c.ativo && !codigosVigentes.has(c.codigo))
      : [];
  const afetada = (p: ConcessaoOperador): PermissaoAfetada => ({
    codigo: p.codigo,
    nome: nomeDe(p.codigo),
    sensivel: p.sensivel,
  });
  // Desativar: deixam de valer as efetivas agora. Ativar: voltam as vigentes de permissão
  // ativa no catálogo (efetiva = vigente + operador ativo + conta ativa + permissão ativa).
  const deixamDeValer = vigentes.filter((p) => p.efetiva).map(afetada);
  const voltamAValer = vigentes.filter((p) => doCatalogo.get(p.codigo)?.ativo ?? true).map(afetada);

  /** A ação está disponível agora? (vale para a retomada e para o painel escolhido) */
  const disponivel = (painel: Painel): boolean => {
    if (!podeEscrever) return false;
    switch (painel.tipo) {
      case 'conceder':
        return true;
      case 'revogar':
        return codigosVigentes.has(painel.codigo);
      case 'desativar':
        return !ehVoce && dados.ativo;
      case 'ativar':
        return !ehVoce && !dados.ativo;
    }
  };
  const painelDaRetomada = ((): Painel | null => {
    if (retomadaAtiva === null) return null;
    const { acao, valor } = retomadaAtiva;
    if (acao === 'conceder') {
      return oferecidas.some((c) => c.codigo === valor) ? { tipo: 'conceder' } : null;
    }
    const painel: Painel =
      acao === 'revogar' ? { tipo: 'revogar', codigo: valor ?? '' } : { tipo: acao };
    return disponivel(painel) ? painel : null;
  })();
  const escolhidoValido = escolhido !== null && disponivel(escolhido) ? escolhido : null;
  const painel: Painel | null = !podeEscrever
    ? null
    : (escolhidoValido ?? painelDaRetomada ?? { tipo: 'conceder' });
  const retomado = escolhidoValido === null && painelDaRetomada !== null;
  const codigoRetomado =
    retomado && retomadaAtiva?.acao === 'conceder' ? (retomadaAtiva.valor ?? undefined) : undefined;

  const rotuloPainel = (p: Painel) =>
    p.tipo === 'conceder'
      ? 'Conceder permissão'
      : p.tipo === 'revogar'
        ? `Revogar ${nomeDe(p.codigo)}`
        : p.tipo === 'desativar'
          ? 'Desativar operador'
          : 'Ativar operador';
  const abrir = (p: Painel) => {
    setTrocaPendente(null);
    setAviso(null);
    setEscolhido(p);
    setRetomadaAtiva(null);
  };
  /** Pedido de abrir um painel: nada durante um envio; com motivo digitado, confirma antes. */
  const pedir = (p: Painel) => {
    if (situacao.ocupado) return;
    if (situacao.sujo) {
      setTrocaPendente({ painel: p, rotulo: rotuloPainel(p) });
      return;
    }
    abrir(p);
  };
  const fechar = () => {
    setTrocaPendente(null);
    setEscolhido(null);
    setRetomadaAtiva(null);
  };
  const situacaoNoPainel = { aoMudarSituacao: setSituacao };

  return (
    <>
      {blocoAviso}
      {trocaPendente && painel && (
        <CartaoAviso variante="atencao" titulo="Há um motivo digitado">
          <p>
            {`Abrir "${trocaPendente.rotulo}" descarta o motivo digitado em "${rotuloPainel(painel)}".`}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Botao
              ref={descartar}
              variante="secundario"
              onClick={() => {
                abrir(trocaPendente.painel);
              }}
            >
              Descartar e abrir
            </Botao>
            <Botao
              variante="secundario"
              onClick={() => {
                setTrocaPendente(null);
              }}
            >
              Continuar editando
            </Botao>
          </div>
        </CartaoAviso>
      )}
      <CartaoAviso titulo="Próximas entregas">
        <p>O status da conta e o cadastro de operadores chegam na próxima entrega.</p>
      </CartaoAviso>

      <section aria-labelledby="dados-operador" className="flex flex-col gap-2">
        <h2 id="dados-operador" className="text-lg font-bold text-marinho">
          Dados
        </h2>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-texto sm:grid-cols-[max-content_1fr]">
          <dt className="font-semibold">E-mail</dt>
          <dd className="flex flex-wrap items-center gap-2">
            <span className="break-all">{dados.email}</span>
            {ehVoce && <Selo texto="Você" tom="neutro" />}
          </dd>
          <dt className="font-semibold">Usuário</dt>
          <dd>
            <SeloStatusUsuario status={dados.status} />
          </dd>
          <dt className="font-semibold">Operador</dt>
          <dd>
            <SeloOperador ativo={dados.ativo} />
          </dd>
          <dt className="font-semibold">Cadastrado em</dt>
          <dd>{formatarDataHora(dados.criadoEm)}</dd>
          <dt className="font-semibold">Último acesso</dt>
          <dd>{formatarDataHora(dados.ultimoAcessoEm, 'Nunca')}</dd>
        </dl>
      </section>

      {catalogo.tipo === 'erro' && <ErroCarga erro={catalogo.erro} tentarDeNovo={tentarCatalogo} />}

      <section aria-labelledby="permissoes-vigentes" className="flex flex-col gap-2">
        <h2 id="permissoes-vigentes" className="text-lg font-bold text-marinho">
          Permissões vigentes
        </h2>
        {vigentes.length === 0 ? (
          <p className="text-texto">Nenhuma permissão vigente.</p>
        ) : (
          <ListaConcessoes
            concessoes={vigentes}
            nomeDe={nomeDe}
            paginaOrigem={paginaOrigem}
            rotulo="Permissões vigentes"
            {...(podeEscrever && {
              revogar: (codigo: string) => {
                pedir({ tipo: 'revogar', codigo });
              },
              bloqueado: situacao.ocupado,
            })}
          />
        )}
      </section>

      {painel?.tipo === 'revogar' && (
        <RevogarPermissao
          key={`revogar:${painel.codigo}`}
          operadorId={id}
          codigo={painel.codigo}
          nome={nomeDe(painel.codigo)}
          sensivel={vigentes.find((p) => p.codigo === painel.codigo)?.sensivel === true}
          ehVoce={ehVoce}
          paginaOrigem={paginaOrigem}
          retomado={retomado}
          aoRevogar={aoRevogar}
          aoDesatualizado={(erro) => {
            desatualizado('revogar', erro);
          }}
          aoFechar={fechar}
          {...situacaoNoPainel}
        />
      )}

      <section aria-labelledby="permissoes-revogadas" className="flex flex-col gap-2">
        <h2 id="permissoes-revogadas" className="text-lg font-bold text-marinho">
          Histórico (revogadas)
        </h2>
        {revogadas.length === 0 ? (
          <p className="text-texto">Nenhuma permissão revogada.</p>
        ) : (
          <ListaConcessoes
            concessoes={revogadas}
            nomeDe={nomeDe}
            paginaOrigem={paginaOrigem}
            rotulo="Permissões revogadas"
          />
        )}
      </section>

      {podeEscrever && !ehVoce && (
        <section aria-labelledby="situacao-operador" className="flex flex-col gap-2">
          <h2 id="situacao-operador" className="text-lg font-bold text-marinho">
            Situação do operador
          </h2>
          <p className="text-sm text-texto-sec">
            {dados.ativo
              ? 'Desativar corta o acesso desta pessoa à Central na próxima ação dela; as permissões continuam registradas e voltam a valer se ela for ativada.'
              : 'O operador está inativo: não acessa a Central e as permissões vigentes não valem. Ativar devolve o acesso e essas permissões.'}{' '}
            O corte é na Central: o acesso ao Keycloak não muda. É diferente do status da conta do
            usuário (suspenso ou bloqueado), que chega na próxima entrega.
          </p>
          {painel?.tipo === 'desativar' || painel?.tipo === 'ativar' ? (
            <SituacaoOperador
              key={painel.tipo}
              operadorId={id}
              ativar={painel.tipo === 'ativar'}
              afetadas={painel.tipo === 'ativar' ? voltamAValer : deixamDeValer}
              contaAtiva={dados.status === 'ativo'}
              paginaOrigem={paginaOrigem}
              retomado={retomado}
              aoConcluir={() => {
                concluir(painel.tipo === 'ativar' ? 'Operador ativado.' : 'Operador desativado.');
              }}
              aoDesatualizado={(erro) => {
                desatualizado(painel.tipo, erro);
              }}
              aoFechar={fechar}
              {...situacaoNoPainel}
            />
          ) : (
            <Botao
              variante="secundario"
              className="self-start"
              disabled={situacao.ocupado}
              onClick={() => {
                pedir({ tipo: dados.ativo ? 'desativar' : 'ativar' });
              }}
            >
              {dados.ativo ? 'Desativar operador' : 'Ativar operador'}
            </Botao>
          )}
        </section>
      )}

      {podeEscrever &&
        (catalogo.tipo === 'pronto' ? (
          painel?.tipo === 'conceder' ? (
            <ConcederPermissao
              key={`conceder:${codigoRetomado ?? ''}`}
              operadorId={id}
              oferecidas={oferecidas}
              codigoInicial={codigoRetomado}
              paginaOrigem={paginaOrigem}
              aoConceder={aoConceder}
              aoDesatualizado={(erro) => {
                desatualizado('conceder', erro);
              }}
              {...situacaoNoPainel}
            />
          ) : (
            <Botao
              variante="secundario"
              className="self-start"
              disabled={situacao.ocupado}
              onClick={() => {
                pedir({ tipo: 'conceder' });
              }}
            >
              Conceder permissão
            </Botao>
          )
        ) : catalogo.tipo === 'erro' ? (
          <p className="text-texto">
            A concessão precisa do catálogo de permissões. Tente carregá-lo de novo acima.
          </p>
        ) : null)}
    </>
  );
}

function ListaConcessoes({
  concessoes,
  nomeDe,
  paginaOrigem,
  rotulo,
  revogar,
  bloqueado = false,
}: {
  concessoes: ConcessaoOperador[];
  nomeDe: (codigo: string) => string;
  paginaOrigem: number;
  rotulo: string;
  /** Só nas vigentes, com conceder_permissao: o botão "Revogar" de cada uma. */
  revogar?: (codigo: string) => void;
  bloqueado?: boolean;
}) {
  return (
    <ul aria-label={rotulo} className="flex flex-col gap-3">
      {concessoes.map((c) => {
        const nome = nomeDe(c.codigo);
        const concedida = formatarDataHora(c.concedidaEm);
        return (
          <li
            key={`${c.codigo}-${c.concedidaEm}`}
            className="rounded-xl border border-borda bg-branco p-4 text-texto"
          >
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-bold text-marinho">{nome}</p>
              {c.sensivel && <Selo texto="Sensível" tom="atencao" />}
              {c.vigente && !c.efetiva && <Selo texto="Não efetiva" tom="negativo" />}
            </div>
            {c.vigente && !c.efetiva && (
              <p className="text-sm text-texto-sec">
                Não vale agora: o operador está inativo ou o usuário não está ativo.
              </p>
            )}
            <p className="text-sm">
              {`Concedida em ${concedida}. `}
              {c.concedidaPor === null ? (
                'Concessão inicial.'
              ) : (
                <LinkPessoa
                  id={c.concedidaPor}
                  paginaOrigem={paginaOrigem}
                  texto="Ver quem concedeu"
                  contexto={`${nome}, concedida em ${concedida}`}
                />
              )}
            </p>
            {c.revogadaEm !== null && (
              <p className="text-sm">
                {`Revogada em ${formatarDataHora(c.revogadaEm)}. `}
                {c.revogadaPor === null ? (
                  'Revogação manual.'
                ) : (
                  <LinkPessoa
                    id={c.revogadaPor}
                    paginaOrigem={paginaOrigem}
                    texto="Ver quem revogou"
                    contexto={`${nome}, revogada em ${formatarDataHora(c.revogadaEm)}`}
                  />
                )}
              </p>
            )}
            {revogar && c.vigente && (
              // O nome acessível começa pelo texto visível e leva a permissão (único na lista).
              <Botao
                variante="secundario"
                className="mt-2"
                aria-label={`Revogar ${nome}`}
                disabled={bloqueado}
                onClick={() => {
                  revogar(c.codigo);
                }}
              >
                Revogar
              </Botao>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Link para outro operador: o texto visível é genérico e o complemento (só para leitor de tela)
 * leva a permissão e a data, para o nome acessível ser único. Nem e-mail nem UUID na tela.
 */
function LinkPessoa({
  id,
  paginaOrigem,
  texto,
  contexto,
}: {
  id: string;
  paginaOrigem: number;
  texto: string;
  contexto: string;
}) {
  return (
    <Link
      to={`${CAMINHO_OPERADORES}/${id}?pagina=${String(paginaOrigem)}`}
      className="text-link underline underline-offset-2"
    >
      {texto}
      <span className="sr-only">{` (${contexto})`}</span>
    </Link>
  );
}
