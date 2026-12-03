import { useCallback, useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { CartaoAviso } from '../../componentes/CartaoAviso.tsx';
import { Titulo } from '../../paginas/Titulo.tsx';
import { mensagemDoErro } from '../api/erros.ts';
import { ehUuid } from '../api/guardas.ts';
import type { ConcessaoOperador } from '../api/tipos.ts';
import { useSessaoCentral } from '../autenticacao/contexto.ts';
import { ErroCarga } from '../componentes/ErroCarga.tsx';
import { useCarga } from '../componentes/useCarga.ts';
import { Selo, SeloOperador, SeloStatusUsuario } from '../componentes/Selo.tsx';
import { formatarDataHora, paginaDaUrl } from '../formatacao.ts';
import { itemMenu } from '../menu.ts';
import { ConcederPermissao } from './ConcederPermissao.tsx';

const CAMINHO_OPERADORES = itemMenu('operadores').caminho;

/**
 * Detalhe de um operador (etapa 4, SÓ LEITURA): GET /central/usuarios/:id e o catálogo de
 * permissões (para os nomes).
 * - :id que não é UUID: "Não encontrado." sem nenhuma chamada; o 404 da API dá o mesmo texto;
 * - e-mail completo só aqui (nunca no título da aba);
 * - "Voltar para operadores" usa a página de origem que veio na URL (?pagina=N), validada;
 *   sem ela, ou inválida, a primeira;
 * - "quem concedeu/revogou" é um link para o detalhe dessa pessoa, sem mostrar o e-mail nem o
 *   UUID dela. Sem pessoa, os rótulos vêm de CHECKs do banco (0014, nunca alterados):
 *   concedidaPor nulo ⇔ origem 'inicial' (ck_concessao_origem: conceder_permissao_inicial, do
 *   migrator) → "Concessão inicial."; revogadaPor nulo ⇔ origem 'manual' (ck_revogacao_origem:
 *   revogar_permissao_manual, do migrator) → "Revogação manual.". O rótulo de revogação só
 *   aparece com revogadaEm preenchido (a linha de revogação existe);
 * - "Conceder permissão" (etapa 6, a primeira escrita, com o step-up). As outras escritas chegam
 *   depois. ?conceder=<codigo> (volta do redirect do step-up) é lido UMA vez, removido da URL com
 *   replace e só vale se o código estiver entre as permissões oferecidas; o motivo nunca vai na
 *   URL.
 */
export function OperadorDetalhe() {
  const { id = '' } = useParams();
  const [parametros, setParametros] = useSearchParams();
  const paginaOrigem = paginaDaUrl(parametros.get('pagina')) ?? 1;
  const voltar = `${CAMINHO_OPERADORES}?pagina=${String(paginaOrigem)}`;
  // Lido uma vez, para o operador da abertura (não passa para outro pelo "Ver quem concedeu").
  const [retorno] = useState(() => ({ id, codigo: parametros.get('conceder') }));
  useEffect(() => {
    if (!parametros.has('conceder')) return;
    setParametros(
      (atuais) => {
        const novos = new URLSearchParams(atuais);
        novos.delete('conceder');
        return novos;
      },
      { replace: true },
    );
  }, [parametros, setParametros]);

  return (
    <>
      <Titulo>Operador</Titulo>
      <Link to={voltar} className="self-start text-link underline underline-offset-2">
        Voltar para operadores
      </Link>
      {ehUuid(id) ? (
        // A chave reinicia o estado ao abrir outro operador (link "Ver quem concedeu").
        <Conteudo
          key={id}
          id={id}
          paginaOrigem={paginaOrigem}
          codigoRetorno={retorno.id === id ? retorno.codigo : null}
        />
      ) : (
        <p className="text-texto">{mensagemDoErro({ status: 404, codigo: 'nao_encontrado' })}</p>
      )}
    </>
  );
}

function Conteudo({
  id,
  paginaOrigem,
  codigoRetorno,
}: {
  id: string;
  paginaOrigem: number;
  codigoRetorno: string | null;
}) {
  const { cliente, acesso } = useSessaoCentral();
  const carregarOperador = useCallback(
    (sinal: AbortSignal) => cliente.operador(id, sinal),
    [cliente, id],
  );
  const carregarCatalogo = useCallback((sinal: AbortSignal) => cliente.catalogo(sinal), [cliente]);
  const { estado: operador, tentarDeNovo: tentarOperador } = useCarga(id, carregarOperador);
  const { estado: catalogo, tentarDeNovo: tentarCatalogo } = useCarga('catalogo', carregarCatalogo);
  // Sucesso da concessão: o aviso fica aqui (o formulário é remontado no recarregamento) e o
  // código da volta do redirect é consumido.
  const [concedida, setConcedida] = useState(false);
  const [codigoPendente, setCodigoPendente] = useState(codigoRetorno);
  const aoConceder = useCallback(() => {
    setConcedida(true);
    setCodigoPendente(null);
    tentarOperador();
  }, [tentarOperador]);
  const avisoConcedida = concedida && (
    <p role="status" className="font-semibold text-texto">
      Permissão concedida.
    </p>
  );
  const podeConceder =
    acesso.tipo === 'liberado' &&
    acesso.eu.permissoes.some((p) => p.codigo === 'conceder_permissao');

  if (operador.tipo === 'carregando') {
    return (
      <>
        {avisoConcedida}
        <p role="status">Carregando operador…</p>
      </>
    );
  }
  if (operador.tipo === 'erro') {
    const naoEncontrado = operador.erro.status === 404 || operador.erro.codigo === 'nao_encontrado';
    return naoEncontrado ? (
      <p className="text-texto">{mensagemDoErro(operador.erro)}</p>
    ) : (
      <ErroCarga erro={operador.erro} tentarDeNovo={tentarOperador} />
    );
  }

  const dados = operador.valor;
  const nomes = new Map(
    catalogo.tipo === 'pronto' ? catalogo.valor.map((c) => [c.codigo, c.nome]) : [],
  );
  const nomeDe = (codigo: string) => nomes.get(codigo) ?? codigo;
  const vigentes = dados.permissoes.filter((p) => p.vigente);
  const revogadas = dados.permissoes.filter((p) => !p.vigente);
  const codigosVigentes = new Set(vigentes.map((p) => p.codigo));
  const oferecidas =
    catalogo.tipo === 'pronto'
      ? catalogo.valor.filter((c) => c.ativo && !codigosVigentes.has(c.codigo))
      : [];
  // ?conceder só vale se o código estiver entre as oferecidas; senão, é ignorado.
  const codigoInicial = oferecidas.some((c) => c.codigo === codigoPendente)
    ? (codigoPendente ?? undefined)
    : undefined;

  return (
    <>
      {avisoConcedida}
      <CartaoAviso titulo="Próximas entregas">
        <p>Revogar, ativar, desativar e cadastrar chegam nas próximas entregas.</p>
      </CartaoAviso>

      <section aria-labelledby="dados-operador" className="flex flex-col gap-2">
        <h2 id="dados-operador" className="text-lg font-bold text-marinho">
          Dados
        </h2>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-texto sm:grid-cols-[max-content_1fr]">
          <dt className="font-semibold">E-mail</dt>
          <dd className="break-all">{dados.email}</dd>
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
          />
        )}
      </section>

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

      {podeConceder &&
        (catalogo.tipo === 'pronto' ? (
          <ConcederPermissao
            operadorId={id}
            oferecidas={oferecidas}
            codigoInicial={codigoInicial}
            paginaOrigem={paginaOrigem}
            aoConceder={aoConceder}
          />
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
}: {
  concessoes: ConcessaoOperador[];
  nomeDe: (codigo: string) => string;
  paginaOrigem: number;
  rotulo: string;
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
