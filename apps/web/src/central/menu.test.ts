import { describe, expect, test } from 'vitest';
import { type PerfilPermissao, PERFIS_PERMISSAO } from '../testes/central.ts';
import { ITENS_MENU, itemMenu, itensVisiveis, NOVO_REAJUSTE, podeVer } from './menu.ts';

const ids = (perfil: PerfilPermissao) =>
  itensVisiveis([...PERFIS_PERMISSAO[perfil]]).map((item) => item.id);

describe('menu por permissão', () => {
  test.each([
    ['nenhuma', ['painel', 'minhas-permissoes']],
    ['analisarCadastros', ['painel', 'minhas-permissoes']],
    ['conceder', ['painel', 'minhas-permissoes', 'operadores']],
    ['solicitarReajuste', ['painel', 'minhas-permissoes', 'reajustes', 'definicoes']],
    ['aprovarReajuste', ['painel', 'minhas-permissoes', 'reajustes', 'definicoes']],
    ['administrarParametros', ['painel', 'minhas-permissoes', 'parametros', 'pedidos-parametro']],
    ['aprovarParametro', ['painel', 'minhas-permissoes', 'parametros', 'pedidos-parametro']],
    [
      'todas',
      [
        'painel',
        'minhas-permissoes',
        'operadores',
        'reajustes',
        'definicoes',
        'parametros',
        'pedidos-parametro',
      ],
    ],
  ] as [PerfilPermissao, string[]][])('%s → %j', (perfil, esperados) => {
    expect(ids(perfil)).toEqual(esperados);
  });

  test('a ordem é a de ITENS_MENU, qualquer que seja a ordem das permissões', () => {
    const invertidas = [...PERFIS_PERMISSAO.todas].reverse();
    expect(itensVisiveis(invertidas).map((i) => i.id)).toEqual(ITENS_MENU.map((i) => i.id));
  });

  test('quem só pede ou aprova reajuste não vê "Parâmetros" nem os pedidos (decidido)', () => {
    for (const perfil of ['solicitarReajuste', 'aprovarReajuste'] as const) {
      expect(ids(perfil)).not.toContain('parametros');
      expect(ids(perfil)).not.toContain('pedidos-parametro');
    }
  });

  test('"Pedidos de parâmetro" exige o mesmo que "Parâmetros" (8d-1)', () => {
    expect(itemMenu('pedidos-parametro').exige).toEqual(itemMenu('parametros').exige);
    expect(itemMenu('pedidos-parametro').caminho).toBe('/central/pedidos-parametro');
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

  test('itens prontos e "em breve" (Operadores na 4; Parâmetros na 8a; pedidos na 8d-1; Reajustes na 9-1)', () => {
    expect(ITENS_MENU.filter((i) => i.pronto).map((i) => i.id)).toEqual([
      'painel',
      'minhas-permissoes',
      'operadores',
      'reajustes',
      'parametros',
      'pedidos-parametro',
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

describe('novo pedido de reajuste (etapa 9-3a)', () => {
  test('fora do menu, em /central/reajustes/novo, só com solicitar_reajuste_taxa', () => {
    expect(ITENS_MENU.map((i) => i.id)).not.toContain(NOVO_REAJUSTE.id);
    expect(NOVO_REAJUSTE.caminho).toBe('/central/reajustes/novo');
    const pode = (perfil: PerfilPermissao) => podeVer(NOVO_REAJUSTE, [...PERFIS_PERMISSAO[perfil]]);
    expect(pode('solicitarReajuste')).toBe(true);
    expect(pode('todas')).toBe(true);
    for (const perfil of [
      'nenhuma',
      'aprovarReajuste',
      'conceder',
      'administrarParametros',
    ] as const) {
      expect(pode(perfil)).toBe(false);
    }
  });
});
