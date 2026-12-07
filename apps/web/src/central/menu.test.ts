import { describe, expect, test } from 'vitest';
import { type PerfilPermissao, PERFIS_PERMISSAO } from '../testes/central.ts';
import { ITENS_MENU, itemMenu, itensVisiveis, podeVer } from './menu.ts';

const ids = (perfil: PerfilPermissao) =>
  itensVisiveis([...PERFIS_PERMISSAO[perfil]]).map((item) => item.id);

describe('menu por permissão', () => {
  test.each([
    ['nenhuma', ['painel', 'minhas-permissoes']],
    ['analisarCadastros', ['painel', 'minhas-permissoes']],
    ['conceder', ['painel', 'minhas-permissoes', 'operadores']],
    ['solicitarReajuste', ['painel', 'minhas-permissoes', 'reajustes', 'definicoes']],
    ['aprovarReajuste', ['painel', 'minhas-permissoes', 'reajustes', 'definicoes']],
    ['administrarParametros', ['painel', 'minhas-permissoes', 'parametros']],
    ['aprovarParametro', ['painel', 'minhas-permissoes', 'parametros']],
    [
      'todas',
      ['painel', 'minhas-permissoes', 'operadores', 'reajustes', 'definicoes', 'parametros'],
    ],
  ] as [PerfilPermissao, string[]][])('%s → %j', (perfil, esperados) => {
    expect(ids(perfil)).toEqual(esperados);
  });

  test('a ordem é a de ITENS_MENU, qualquer que seja a ordem das permissões', () => {
    const invertidas = [...PERFIS_PERMISSAO.todas].reverse();
    expect(itensVisiveis(invertidas).map((i) => i.id)).toEqual(ITENS_MENU.map((i) => i.id));
  });

  test('quem só pede ou aprova reajuste não vê "Parâmetros" (decidido)', () => {
    expect(ids('solicitarReajuste')).not.toContain('parametros');
    expect(ids('aprovarReajuste')).not.toContain('parametros');
  });

  test('analisar_cadastros não tem item (sem rota na API)', () => {
    const exigidas = ITENS_MENU.flatMap((i) =>
      i.exige.tipo === 'alguma' ? i.exige.permissoes : [],
    );
    expect(exigidas).not.toContain('analisar_cadastros');
  });

  test('permissão desconhecida não abre nada', () => {
    expect(
      itensVisiveis([{ codigo: 'administrar_tudo', sensivel: true }]).map((i) => i.id),
    ).toEqual(['painel', 'minhas-permissoes']);
  });

  test('itens prontos e "em breve" (Operadores na etapa 4; Parâmetros na 8a)', () => {
    expect(ITENS_MENU.filter((i) => i.pronto).map((i) => i.id)).toEqual([
      'painel',
      'minhas-permissoes',
      'operadores',
      'parametros',
    ]);
  });

  test('caminhos internos da Central, únicos, sem dado de pessoa', () => {
    const caminhos = ITENS_MENU.map((i) => i.caminho);
    expect(new Set(caminhos).size).toBe(caminhos.length);
    for (const caminho of caminhos) {
      expect(caminho).toMatch(/^\/central(\/[a-z-]+)?$/);
    }
  });

  test('itemMenu e podeVer', () => {
    expect(podeVer(itemMenu('painel'), [])).toBe(true);
    expect(podeVer(itemMenu('operadores'), [])).toBe(false);
    expect(() => itemMenu('nao-existe')).toThrow();
  });
});
