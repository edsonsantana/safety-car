import { describe, expect, test } from 'vitest';
import { TEXTO_ERRO_MOTIVO, validarMotivo } from './motivo.ts';

describe('validarMotivo (as mesmas regras da API, comuns às escritas)', () => {
  test('válido: sai aparado', () => {
    expect(validarMotivo('  Motivo fictício de teste  ')).toEqual({
      ok: true,
      motivo: 'Motivo fictício de teste',
    });
  });

  test.each([
    ['curto', 'curto', 'motivo_curto'],
    ['só espaços', '            ', 'motivo_curto'],
    ['longo', 'x'.repeat(501), 'motivo_longo'],
    ['controle', 'Motivo fictício\u0007 de teste', 'motivo_invalido'],
    ['substituto solto', 'Motivo fictício \uD800 de teste', 'motivo_invalido'],
  ])('recusa: %s', (_nome, texto, erro) => {
    expect(validarMotivo(texto)).toEqual({ ok: false, erro });
  });

  test('500 code points (emoji conta 1) vale; quebra de linha é aceita', () => {
    expect(validarMotivo('😀'.repeat(500)).ok).toBe(true);
    expect(validarMotivo('Motivo fictício\nem duas linhas').ok).toBe(true);
  });

  test('como a API: controle e UTF-16 conferidos DEPOIS do trim (9-3b)', () => {
    // Tabulação e CR nas pontas saem no trim da API; no meio, recusados.
    expect(validarMotivo('\tMotivo fictício de teste\t')).toEqual({
      ok: true,
      motivo: 'Motivo fictício de teste',
    });
    expect(validarMotivo('Motivo fictício\tde teste').ok).toBe(false);
    expect(validarMotivo('Motivo fictício\r\nde teste').ok).toBe(false);
    expect(validarMotivo('Motivo fictício\u0085de teste').ok).toBe(false);
    expect(validarMotivo('Motivo fictício \uDC00').ok).toBe(false);
    // 10 code points com par substituto: 10 (não 11 unidades UTF-16).
    expect(validarMotivo('😀abcdefghi').ok).toBe(true);
    expect(validarMotivo('😀abcdefgh').ok).toBe(false);
  });

  test('todo erro tem texto do front', () => {
    expect(Object.keys(TEXTO_ERRO_MOTIVO).sort()).toEqual([
      'motivo_curto',
      'motivo_invalido',
      'motivo_longo',
    ]);
  });
});
