import { describe, expect, test } from 'vitest';
import { meiaNoiteLocal } from './filtroPedidos.ts';
import {
  consultaReajustesParaUrl,
  filtroReajustesParaApi,
  lerConsultaReajustes,
  temFiltroReajustes,
} from './filtroReajustes.ts';

const ler = (consulta: string) => lerConsultaReajustes(new URLSearchParams(consulta));

describe('filtros da lista de reajustes (9-1)', () => {
  test('consulta completa e válida', () => {
    expect(ler('pagina=3&situacao=aprovado&de=2026-12-01&ate=2026-12-09')).toEqual({
      pagina: 3,
      filtro: { situacao: 'aprovado', de: '2026-12-01', ate: '2026-12-09' },
    });
  });

  test('vazia: página 1, "Todas", sem filtro', () => {
    expect(ler('')).toEqual({ pagina: 1, filtro: {} });
  });

  test.each([
    ['situação desconhecida', 'situacao=aguardando'],
    ['situação em maiúsculas', 'situacao=APROVADO'],
    ['situação vazia', 'situacao='],
    ['situação repetida', 'situacao=aprovado&situacao=rejeitado'],
    ['data inexistente', 'de=2026-02-30'],
    ['data com hora', 'de=2026-12-01T00:00'],
    ['data em outro formato', 'ate=01/12/2026'],
    ['data repetida', 'de=2026-12-01&de=2026-12-02'],
    ['limite (página fixa)', 'limite=100'],
    ['chave (só dos pedidos)', 'chave=limite_variacao_reajuste'],
    ['parâmetro desconhecido', 'email=alguem%40exemplo.invalid'],
  ])('%s: ignorado', (_nome, consulta) => {
    expect(ler(consulta)).toEqual({ pagina: 1, filtro: {} });
  });

  test('período invertido descarta as duas datas; o resto fica', () => {
    expect(ler('situacao=cancelado&de=2026-12-09&ate=2026-12-01')).toEqual({
      pagina: 1,
      filtro: { situacao: 'cancelado' },
    });
  });

  test('de = ate vale (um dia só)', () => {
    expect(ler('de=2026-12-09&ate=2026-12-09').filtro).toEqual({
      de: '2026-12-09',
      ate: '2026-12-09',
    });
  });

  test.each([['0'], ['abc'], ['10001'], ['1.5'], ['-1']])('?pagina=%s vira 1', (pagina) => {
    expect(ler(`pagina=${pagina}&situacao=solicitado`)).toEqual({
      pagina: 1,
      filtro: { situacao: 'solicitado' },
    });
  });

  test('URL canônica: ordem fixa, só o que vale, sem limite', () => {
    expect(
      consultaReajustesParaUrl({
        pagina: 2,
        filtro: { ate: '2026-12-09', situacao: 'rejeitado', de: '2026-12-01' },
      }),
    ).toBe('pagina=2&situacao=rejeitado&de=2026-12-01&ate=2026-12-09');
    expect(consultaReajustesParaUrl({ pagina: 1, filtro: {} })).toBe('pagina=1');
  });

  test('para a API: "de" no início do dia local; "ate" no início do dia SEGUINTE', () => {
    expect(
      filtroReajustesParaApi({ situacao: 'aprovado', de: '2026-12-01', ate: '2026-12-31' }),
    ).toEqual({
      situacao: 'aprovado',
      de: new Date(2026, 11, 1).toISOString(),
      ate: new Date(2027, 0, 1).toISOString(),
    });
    expect(filtroReajustesParaApi({})).toEqual({});
  });

  test('temFiltroReajustes e meiaNoiteLocal (agora exportada)', () => {
    expect(temFiltroReajustes({})).toBe(false);
    expect(temFiltroReajustes({ situacao: 'solicitado' })).toBe(true);
    expect(meiaNoiteLocal('2026-12-31', 1)?.getTime()).toBe(new Date(2027, 0, 1).getTime());
    expect(meiaNoiteLocal('2026-02-30', 0)).toBeUndefined();
  });
});
