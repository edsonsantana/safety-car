import { useCallback, useEffect, useRef, useState } from 'react';
import { Botao } from '../../componentes/Botao.tsx';
import { CartaoAviso } from '../../componentes/CartaoAviso.tsx';
import { Titulo } from '../../paginas/Titulo.tsx';
import { type ErroCentral, mensagemDoErro } from '../api/erros.ts';
import type { PermissaoCatalogo } from '../api/tipos.ts';
import { useSessaoCentral } from '../autenticacao/contexto.ts';

type EstadoCatalogo =
  | { tipo: 'carregando' }
  | { tipo: 'pronto'; itens: PermissaoCatalogo[] }
  | { tipo: 'erro'; erro: ErroCentral };

/**
 * "Minhas permissões": as permissões EFETIVAS do operador (GET /central/eu) com o nome e a
 * descrição do catálogo (GET /central/permissoes/catalogo). Ao abrir, uma consulta de cada:
 * o /eu de novo (para a lista e o menu refletirem o estado atual) e o catálogo.
 * - O recarregar() é silencioso: o acesso não passa por "verificando" e a tela não desmonta.
 * - Nome e descrição vêm do banco e entram só como texto do React (nunca como HTML).
 * - Nada é concedido por aqui; as permissões ficam só em memória.
 */
export function MinhasPermissoes() {
  const { acesso, cliente, recarregar } = useSessaoCentral();
  const [catalogo, setCatalogo] = useState<EstadoCatalogo>({ tipo: 'carregando' });

  const carregarCatalogo = useCallback(async () => {
    setCatalogo({ tipo: 'carregando' });
    const resultado = await cliente.catalogo();
    setCatalogo(
      resultado.ok
        ? { tipo: 'pronto', itens: resultado.valor }
        : { tipo: 'erro', erro: resultado.erro },
    );
  }, [cliente]);

  // Uma única consulta de cada por abertura (também no StrictMode, que roda o efeito duas vezes).
  const iniciado = useRef(false);
  useEffect(() => {
    if (iniciado.current) return;
    iniciado.current = true;
    void carregarCatalogo();
    void recarregar();
  }, [carregarCatalogo, recarregar]);

  if (acesso.tipo !== 'liberado') return null;
  const permissoes = acesso.eu.permissoes;

  return (
    <>
      <Titulo>Minhas permissões</Titulo>

      <section aria-labelledby="lista-permissoes" className="flex flex-col gap-3">
        <h2 id="lista-permissoes" className="text-lg font-bold text-marinho">
          Suas permissões na Central
        </h2>
        {catalogo.tipo === 'carregando' && <p role="status">Carregando o catálogo…</p>}
        {catalogo.tipo === 'erro' && (
          <CartaoAviso variante="erro" reacaoAAcao>
            <p>{mensagemDoErro(catalogo.erro)}</p>
            <Botao
              variante="secundario"
              className="mt-2"
              onClick={() => {
                void carregarCatalogo();
              }}
            >
              Tentar de novo
            </Botao>
          </CartaoAviso>
        )}
        {catalogo.tipo === 'pronto' &&
          (permissoes.length === 0 ? (
            <p className="text-texto">Você ainda não tem permissões na Central.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {permissoes.map((permissao) => {
                const doCatalogo = catalogo.itens.find((c) => c.codigo === permissao.codigo);
                return (
                  <li
                    key={permissao.codigo}
                    className="rounded-xl border border-borda bg-branco p-4 text-texto"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-bold text-marinho">
                        {doCatalogo?.nome ?? permissao.codigo}
                      </p>
                      {permissao.sensivel && (
                        <span className="inline-flex items-center rounded-full bg-selo-em-analise-fundo px-3 py-1 text-xs font-bold text-selo-em-analise-texto">
                          Sensível
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-texto-sec">
                      {doCatalogo === undefined
                        ? 'Sem descrição no catálogo.'
                        : (doCatalogo.descricao ?? 'Sem descrição.')}
                    </p>
                    {permissao.sensivel && (
                      <p className="text-sm text-texto-sec">
                        As ações desta permissão pedem o código do autenticador confirmado há pouco.
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          ))}
      </section>

      <CartaoAviso variante="atencao" titulo="Parâmetro sensível: duas pessoas">
        <p>
          A alteração de um parâmetro sensível exige dois portadores: um com “Administrar
          parâmetros”, que pede, e outro com “Aprovar alteração de parâmetro”, que decide.
        </p>
      </CartaoAviso>
      <CartaoAviso titulo="Quem pede não decide">
        <p>
          Em nenhuma permissão quem fez um pedido pode aprová-lo ou rejeitá-lo. A decisão é sempre
          de outra pessoa.
        </p>
      </CartaoAviso>
      <CartaoAviso titulo="Nenhuma permissão é concedida aqui">
        <p>Esta tela só mostra. Quem concede ou revoga é quem tem “Administrar permissões”.</p>
      </CartaoAviso>
    </>
  );
}
