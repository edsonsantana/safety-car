import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet } from 'react-router';
import { Botao } from '../../componentes/Botao.tsx';
import { classes } from '../../componentes/classes.ts';
import { LinkPularConteudo } from '../../layouts/LinkPularConteudo.tsx';
import { Marca } from '../../layouts/Marca.tsx';
import { useSessaoCentral } from '../autenticacao/contexto.ts';
import { itensVisiveis } from '../menu.ts';

/**
 * Layout da Central: cabeçalho (marca, "Central" e Sair), menu lateral montado pelas permissões
 * do GET /central/eu (menu.ts) e o conteúdo. Em tela estreita o menu vira gaveta:
 * - ao abrir, o foco vai ao primeiro item;
 * - Esc ou um clique fora fecham, e o foco volta ao botão do menu;
 * - escolher um item também fecha.
 * Itens sem tela: "em breve", sem link e fora da ordem de tabulação.
 */
export function LayoutCentral() {
  const { acesso, sair } = useSessaoCentral();
  const [menuAberto, setMenuAberto] = useState(false);
  const botaoMenu = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLElement>(null);
  const permissoes = acesso.tipo === 'liberado' ? acesso.eu.permissoes : [];
  const itens = itensVisiveis(permissoes);

  useEffect(() => {
    if (!menuAberto) return;
    menu.current?.querySelector<HTMLElement>('a[href]')?.focus();

    function fechar() {
      setMenuAberto(false);
      botaoMenu.current?.focus();
    }
    function aoTeclar(evento: KeyboardEvent) {
      if (evento.key === 'Escape') fechar();
    }
    function aoTocar(evento: PointerEvent) {
      const alvo = evento.target;
      if (!(alvo instanceof Node)) return;
      if (menu.current?.contains(alvo) || botaoMenu.current?.contains(alvo)) return;
      fechar();
    }
    document.addEventListener('keydown', aoTeclar);
    document.addEventListener('pointerdown', aoTocar);
    return () => {
      document.removeEventListener('keydown', aoTeclar);
      document.removeEventListener('pointerdown', aoTocar);
    };
  }, [menuAberto]);

  return (
    <div className="min-h-dvh font-sans">
      <LinkPularConteudo />
      <header className="fundo-escuro flex items-center gap-2 bg-marinho px-4 py-2">
        <button
          ref={botaoMenu}
          type="button"
          aria-expanded={menuAberto}
          aria-controls="menu-central"
          onClick={() => {
            setMenuAberto((aberto) => !aberto);
          }}
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-2xl text-branco md:hidden"
        >
          <span aria-hidden="true">{menuAberto ? '✕' : '☰'}</span>
          <span className="sr-only">{menuAberto ? 'Fechar menu' : 'Abrir menu'}</span>
        </button>
        <Marca />
        <span className="text-xs font-bold tracking-[0.2em] text-limao uppercase">Central</span>
        <Botao
          variante="secundario"
          className="ml-auto"
          onClick={() => {
            void sair();
          }}
        >
          Sair
        </Botao>
      </header>
      <div className="md:flex">
        <nav
          ref={menu}
          id="menu-central"
          aria-label="Menu da Central"
          className={classes(
            'fundo-escuro w-64 shrink-0 bg-marinho p-3 md:block md:min-h-[calc(100dvh-60px)]',
            menuAberto ? 'fixed inset-y-0 left-0 z-40 block pt-16' : 'hidden',
          )}
        >
          <ul className="flex flex-col gap-1">
            {itens.map((item) => (
              <li key={item.id}>
                {item.pronto ? (
                  <NavLink
                    to={item.caminho}
                    end
                    onClick={() => {
                      setMenuAberto(false);
                    }}
                    className={({ isActive }) =>
                      classes(
                        'flex min-h-11 items-center rounded-lg px-3 font-semibold',
                        isActive ? 'bg-branco/10 text-limao' : 'text-branco',
                      )
                    }
                  >
                    {item.rotulo}
                  </NavLink>
                ) : (
                  <span
                    aria-disabled="true"
                    data-testid={`menu-em-breve-${item.id}`}
                    className="flex min-h-11 items-center justify-between gap-2 px-3 text-texto-claro"
                  >
                    {item.rotulo}
                    <span className="text-xs">em breve</span>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </nav>
        <main id="conteudo" tabIndex={-1} className="flex min-w-0 flex-1 flex-col gap-4 p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
