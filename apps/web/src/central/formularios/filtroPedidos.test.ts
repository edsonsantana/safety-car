import { describe, expect, test } from 'vitest';
import {
  consultaParaUrl,
  ehDataDoCalendario,
  filtroParaApi,
  lerConsultaPedidos,
  temFiltro,
} from './filtroPedidos.ts';

const ler = (consulta: string) => lerConsultaPedidos(new URLSearchParams(consulta));

describe('filtros da lista de pedidos (8d-1)', () => {
  test('consulta completa e válida', () => {
    expect(
      ler(
        'pagina=3&situacao=rejeitado&chave=limite_variacao_reajuste&de=2026-12-01&ate=2026-12-09',
      ),
    ).toEqual({
      pagina: 3,
      filtro: {
        situacao: 'rejeitado',
        chave: 'limite_variacao_reajuste',
        de: '2026-12-01',
        ate: '2026-12-09',
      },
    });
  });

  test('vazia: página 1, "Todas", sem filtro', () => {
    expect(ler('')).toEqual({ pagina: 1, filtro: {} });
  });

  test.each([
    ['situação desconhecida', 'situacao=pendente'],
    ['situação em maiúsculas', 'situacao=SOLICITADO'],
    ['situação vazia', 'situacao='],
    ['situação repetida', 'situacao=aprovado&situacao=rejeitado'],
    ['chave fora do formato', 'chave=Limite%20Ruim'],
    ['chave com caminho', 'chave=..%2Feu'],
    ['data inexistente', 'de=2026-02-30'],
    ['data com hora', 'de=2026-12-01T00:00'],
    ['data em outro formato', 'ate=01/12/2026'],
    ['mês 13', 'ate=2026-13-01'],
    ['ano muito antigo', 'de=0099-01-01'],
    ['parâmetro desconhecido', 'email=alguem%40exemplo.invalid'],
  ])('%s: ignorado', (_nome, consulta) => {
    expect(ler(consulta)).toEqual({ pagina: 1, filtro: {} });
  });

  test('período invertido descarta as duas datas; o resto fica', () => {
    expect(ler('situacao=aprovado&de=2026-12-09&ate=2026-12-01')).toEqual({
      pagina: 1,
      filtro: { situacao: 'aprovado' },
    });
  });

  test('de = ate vale (um dia só)', () => {
    expect(ler('de=2026-12-09&ate=2026-12-09').filtro).toEqual({
      de: '2026-12-09',
      ate: '2026-12-09',
    });
  });

  test.each([['0'], ['abc'], ['10001'], ['1.5']])('?pagina=%s vira 1', (pagina) => {
    expect(ler(`pagina=${pagina}&situacao=cancelado`)).toEqual({
      pagina: 1,
      filtro: { situacao: 'cancelado' },
    });
  });

  test('URL canônica: ordem fixa, só o que vale', () => {
    expect(
      consultaParaUrl({
        pagina: 2,
        filtro: { ate: '2026-12-09', chave: 'alerta_documento_dias', situacao: 'solicitado' },
      }),
    ).toBe('pagina=2&situacao=solicitado&chave=alerta_documento_dias&ate=2026-12-09');
    expect(consultaParaUrl({ pagina: 1, filtro: {} })).toBe('pagina=1');
  });

  test('para a API: "de" no início do dia local; "ate" no início do dia SEGUINTE', () => {
    expect(
      filtroParaApi({
        situacao: 'aprovado',
        chave: 'limite_variacao_reajuste',
        de: '2026-12-01',
        ate: '2026-12-31',
      }),
    ).toEqual({
      situacao: 'aprovado',
      chave: 'limite_variacao_reajuste',
      de: new Date(2026, 11, 1).toISOString(),
      ate: new Date(2027, 0, 1).toISOString(),
    });
    expect(filtroParaApi({})).toEqual({});
  });

  test('ehDataDoCalendario e temFiltro', () => {
    expect(ehDataDoCalendario('2028-02-29')).toBe(true);
    expect(ehDataDoCalendario('2026-02-29')).toBe(false);
    expect(temFiltro({})).toBe(false);
    expect(temFiltro({ chave: 'alerta_documento_dias' })).toBe(true);
  });
});
