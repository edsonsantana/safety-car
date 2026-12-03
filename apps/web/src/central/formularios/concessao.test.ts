import { describe, expect, test } from 'vitest';
import { tamanhoMotivo, TEXTO_ERRO_FORMULARIO, validarConcessao } from './concessao.ts';

const MOTIVO_OK = 'Motivo fictício de teste';

describe('validarConcessao (as mesmas regras da API)', () => {
  test('válido: o motivo sai aparado', () => {
    expect(validarConcessao({ codigo: 'analisar_cadastros', motivo: `  ${MOTIVO_OK}  ` })).toEqual({
      ok: true,
      valor: { codigo: 'analisar_cadastros', motivo: MOTIVO_OK },
    });
  });

  test.each([
    ['', 'codigo_ausente'],
    ['Maiuscula', 'codigo_ausente'],
    ['1comeca_com_numero', 'codigo_ausente'],
    [`a${'b'.repeat(63)}`, 'codigo_ausente'],
  ])('código %j: %s', (codigo, erro) => {
    const r = validarConcessao({ codigo, motivo: MOTIVO_OK });
    expect(r).toEqual({ ok: false, erros: { codigo: erro } });
  });

  test.each([
    ['9 caracteres', '123456789', 'motivo_curto'],
    ['10 só com espaços em volta', '   123456789   ', 'motivo_curto'],
    ['501 caracteres', 'a'.repeat(501), 'motivo_longo'],
    ['tab', 'Motivo com\ttab no meio', 'motivo_invalido'],
    ['NUL', 'Motivo com\u0000nulo', 'motivo_invalido'],
    ['C1', 'Motivo com \u0085 C1', 'motivo_invalido'],
    ['substituto solto', 'Motivo com \uD800 solto', 'motivo_invalido'],
  ])('motivo com %s: %s', (_nome, motivo, erro) => {
    const r = validarConcessao({ codigo: 'analisar_cadastros', motivo });
    expect(r).toEqual({ ok: false, erros: { motivo: erro } });
  });

  test.each([
    ['10 caracteres', '1234567890'],
    ['500 caracteres', 'a'.repeat(500)],
    ['quebra de linha', 'Primeira linha\nSegunda linha'],
    ['emoji conta 1 por code point', '😀😀😀😀😀😀😀😀😀😀'],
  ])('motivo com %s: aceito', (_nome, motivo) => {
    expect(validarConcessao({ codigo: 'analisar_cadastros', motivo }).ok).toBe(true);
  });

  test('os dois erros juntos, com textos do front', () => {
    const r = validarConcessao({ codigo: '', motivo: 'curto' });
    expect(r).toEqual({ ok: false, erros: { codigo: 'codigo_ausente', motivo: 'motivo_curto' } });
    expect(TEXTO_ERRO_FORMULARIO.motivo_curto).toBe(
      'O motivo precisa ter pelo menos 10 caracteres.',
    );
  });

  test('tamanho como a API conta: code points, depois do trim', () => {
    expect(tamanhoMotivo('  abc  ')).toBe(3);
    expect(tamanhoMotivo('😀')).toBe(1);
    expect(tamanhoMotivo('👩‍💻')).toBe(3);
  });
});
