import { Titulo } from '../../paginas/Titulo.tsx';
import type { ItemMenu } from '../menu.ts';

/** Tela ainda não feita (item "em breve" do menu). Nenhuma chamada à API. */
export function EmBreve({ item }: { item: ItemMenu }) {
  return (
    <>
      <Titulo>{item.rotulo}</Titulo>
      <p className="text-texto">Esta tela ainda não está disponível. Em breve.</p>
    </>
  );
}
