import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { conferirQueOMotivoNaoVazou } from '../../../testes/detalheOperador.tsx';
import { liberado, renderizarCentral, sessaoCentralFalsa } from '../../../testes/sessaoCentral.tsx';
import type { Resultado } from '../../api/cliente.ts';
import { TEXTO_ERRO_MOTIVO } from '../../formularios/motivo.ts';
import { PainelAcao } from './PainelAcao.tsx';

// O erro do motivo no painel comum de toda escrita da Central: nasce só no "Revisar" e some
// assim que o motivo fica válido (10 a 500 caracteres depois do trim). Tudo fictício.
const CURTO = TEXTO_ERRO_MOTIVO.motivo_curto;
const LONGO = TEXTO_ERRO_MOTIVO.motivo_longo;

function abrir() {
  const enviar = vi.fn(() => Promise.resolve<Resultado<undefined>>({ ok: true, valor: undefined }));
  renderizarCentral(
    <PainelAcao<object, undefined>
      acao="desativar"
      tituloRevisao="Revisar a ação fictícia"
      resumo={() => []}
      registro="Registro fictício."
      rotuloConfirmar="Confirmar"
      enviar={enviar}
      destinoDoRedirect={() => '/central'}
      mantidoNoRedirect="a ação"
      aoSucesso={vi.fn()}
      aoDesatualizado={vi.fn()}
      retomado={false}
      textoRetomado="Digite o motivo de novo."
    />,
    { sessao: sessaoCentralFalsa({ acesso: liberado() }) },
  );
  return { enviar, campo: screen.getByLabelText('Motivo') };
}

const revisar = () => userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
/** Troca o texto inteiro do campo (controle exato dos espaços e do tamanho). */
const definir = (campo: HTMLElement, texto: string) => {
  fireEvent.change(campo, { target: { value: texto } });
};
/** O campo sem erro, exatamente como o CampoMotivo o renderiza. */
function semErro(campo: HTMLElement) {
  expect(screen.queryByText(CURTO)).not.toBeInTheDocument();
  expect(screen.queryByText(LONGO)).not.toBeInTheDocument();
  expect(campo).toHaveAttribute('aria-invalid', 'false');
  expect(campo.getAttribute('aria-describedby')?.split(' ')).toHaveLength(2);
}
function comErro(campo: HTMLElement, texto: string) {
  expect(screen.getByText(texto)).toBeInTheDocument();
  expect(campo).toHaveAttribute('aria-invalid', 'true');
  expect(campo).toHaveAccessibleDescription(new RegExp(texto.replace('.', '\\.')));
}

let gravacoes: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  gravacoes = vi.spyOn(Storage.prototype, 'setItem');
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('erro do motivo no PainelAcao', () => {
  test('1. digitar antes do primeiro "Revisar" nunca cria erro', async () => {
    const { campo } = abrir();
    await userEvent.type(campo, 'abc');
    semErro(campo);
    conferirQueOMotivoNaoVazou('abc', gravacoes);
  });

  test('2. curto: o erro fica até 9 caracteres e some no 10º, sem outro "Revisar"', async () => {
    const { campo, enviar } = abrir();
    await userEvent.type(campo, 'abc');
    await revisar();
    comErro(campo, CURTO);
    await userEvent.type(campo, 'defghi'); // 9
    comErro(campo, CURTO);
    await userEvent.type(campo, 'j'); // 10
    semErro(campo);
    expect(
      screen.queryByRole('heading', { name: 'Revisar a ação fictícia' }),
    ).not.toBeInTheDocument();
    expect(enviar).not.toHaveBeenCalled();
    conferirQueOMotivoNaoVazou('abcdefghij', gravacoes);
  });

  test('3. longo: 501 dá erro; voltar a 500 o tira', async () => {
    const { campo } = abrir();
    definir(campo, 'a'.repeat(501));
    await revisar();
    comErro(campo, LONGO);
    definir(campo, 'a'.repeat(500));
    semErro(campo);
    conferirQueOMotivoNaoVazou('a'.repeat(500), gravacoes);
  });

  test('4. depois de sumir, o erro não volta ao apagar; só no próximo "Revisar"', async () => {
    const { campo } = abrir();
    await userEvent.type(campo, 'abc');
    await revisar();
    await userEvent.type(campo, 'defghij'); // 10: o erro some
    semErro(campo);
    await userEvent.type(campo, '{Backspace}'); // 9
    semErro(campo);
    await revisar();
    comErro(campo, CURTO);
    conferirQueOMotivoNaoVazou('abcdefghi', gravacoes);
  });

  test('5. espaços nas pontas não contam: o erro só some quando o texto aparado chega a 10', async () => {
    const { campo } = abrir();
    definir(campo, '   123456789   '); // 15 com espaços, 9 aparado
    await revisar();
    comErro(campo, CURTO);
    definir(campo, '   123456789          '); // mais espaços: ainda 9 aparado
    comErro(campo, CURTO);
    definir(campo, '   1234567890   '); // 10 aparado
    semErro(campo);
    conferirQueOMotivoNaoVazou('1234567890', gravacoes);
  });

  test('6. motivo válido no "Revisar": vai à revisão, nada no storage', async () => {
    const { campo } = abrir();
    await userEvent.type(campo, 'abc');
    await revisar();
    await userEvent.type(campo, 'defghij');
    await revisar();
    expect(
      await screen.findByRole('heading', { name: 'Revisar a ação fictícia' }),
    ).toBeInTheDocument();
    conferirQueOMotivoNaoVazou('abcdefghij', gravacoes);
  });
});

// Opcionais da 9-3b: sem eles, o painel é o de sempre (os testes acima não os passam).
describe('PainelAcao: padrão e opcionais da 9-3b', () => {
  const MOTIVO = 'Motivo fictício da ação';
  const PEDIDO_EM_ABERTO = { status: 409, codigo: 'pedido_em_aberto' } as const;

  function abrirCom(extras: Partial<Parameters<typeof PainelAcao<object, undefined>>[0]> = {}) {
    const enviar = vi.fn(() =>
      Promise.resolve<Resultado<undefined>>({ ok: false, erro: PEDIDO_EM_ABERTO }),
    );
    const aoDesatualizado = vi.fn();
    renderizarCentral(
      <PainelAcao<object, undefined>
        acao="pedir_reajuste"
        tituloRevisao="Revisar a ação fictícia"
        resumo={() => []}
        registro="Registro fictício."
        rotuloConfirmar="Confirmar"
        enviar={enviar}
        destinoDoRedirect={() => '/central'}
        mantidoNoRedirect="a ação"
        aoSucesso={vi.fn()}
        aoDesatualizado={aoDesatualizado}
        retomado={false}
        textoRetomado="Digite o motivo de novo."
        {...extras}
      />,
      { sessao: sessaoCentralFalsa({ acesso: liberado() }) },
    );
    return { enviar, aoDesatualizado };
  }

  async function revisarEConfirmar() {
    definir(screen.getByLabelText('Motivo'), MOTIVO);
    await revisar();
    await userEvent.click(await screen.findByRole('button', { name: 'Confirmar' }));
  }

  test('padrão: pedido_em_aberto conta como tela desatualizada (o painel não mostra; avisa a página)', async () => {
    const { enviar, aoDesatualizado } = abrirCom();
    await revisarEConfirmar();
    await vi.waitFor(() => {
      expect(aoDesatualizado).toHaveBeenCalledWith(PEDIDO_EM_ABERTO);
    });
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('desatualizado próprio: o erro fica no painel, com o texto da ação; aoErro é avisado', async () => {
    const aoErro = vi.fn();
    const { aoDesatualizado } = abrirCom({ desatualizado: () => false, aoErro });
    await revisarEConfirmar();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /^Já existe um pedido de reajuste em aberto com regra em comum com este escopo\./,
    );
    expect(aoErro).toHaveBeenCalledWith(PEDIDO_EM_ABERTO);
    expect(aoDesatualizado).not.toHaveBeenCalled();
  });

  test('camposDepoisDoMotivo: depois do campo Motivo, antes de "Revisar"', () => {
    abrirCom({
      campos: <p>Campo antes</p>,
      camposDepoisDoMotivo: <p>Campo depois</p>,
    });
    const antes = screen.getByText('Campo antes');
    const motivo = screen.getByLabelText('Motivo');
    const depois = screen.getByText('Campo depois');
    const revisarBotao = screen.getByRole('button', { name: 'Revisar' });
    const ordem = (a: Node, b: Node) =>
      a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;
    expect(ordem(antes, motivo)).toBeTruthy();
    expect(ordem(motivo, depois)).toBeTruthy();
    expect(ordem(depois, revisarBotao)).toBeTruthy();
  });
});
