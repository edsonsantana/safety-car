import type { ReactNode } from 'react';
import { Titulo } from '../../paginas/Titulo.tsx';
import { MENSAGEM_ACESSO_NEGADO } from '../api/erros.ts';
import { useSessaoCentral } from '../autenticacao/contexto.ts';
import { type ItemMenu, podeVer } from '../menu.ts';

/**
 * Guarda de rota da Central, com a MESMA exigência do item de menu (menu.ts). Só experiência
 * de uso: quem protege os dados é a API e o banco. Fica dentro do layout (o menu continua
 * visível) e abaixo da RotaCentralProtegida, que já tratou sessão, código e indisponível.
 */
export function ExigePermissao({ item, children }: { item: ItemMenu; children: ReactNode }) {
  const { acesso } = useSessaoCentral();
  const permissoes = acesso.tipo === 'liberado' ? acesso.eu.permissoes : [];
  return podeVer(item, permissoes) ? children : <AcessoRestritoNoPainel />;
}

/** O mesmo texto para toda tela sem permissão: não diz qual permissão falta. */
export function AcessoRestritoNoPainel() {
  return (
    <>
      <Titulo>Acesso restrito</Titulo>
      <p className="text-texto">{MENSAGEM_ACESSO_NEGADO}</p>
    </>
  );
}
