import { describe, expect, test } from 'vitest';
import { TEXTO_ERRO_INDICE, validarIndice } from './indiceReferencia.ts';

describe('validarIndice (D7: as regras da API, esquemas.ts:117-126)', () => {
  test('vazio ou só espaços: sem índice (a chave sai do corpo)', () => {
    expect(validarIndice('')).toEqual({ ok: true, indice: undefined });
    expect(validarIndice('   \t ')).toEqual({ ok: true, indice: undefined });
  });

  test('válido: sai aparado', () => {
    expect(validarIndice('  IPCA de 12 meses  ')).toEqual({ ok: true, indice: 'IPCA de 12 meses' });
  });

  test('100 code points valem; 101 não (emoji conta 1)', () => {
    expect(validarIndice('😀'.repeat(100))).toEqual({ ok: true, indice: '😀'.repeat(100) });
    expect(validarIndice('x'.repeat(101))).toEqual({ ok: false, erro: 'indice_longo' });
  });

  test.each([
    ['quebra de linha', 'IPCA\n12 meses'],
    ['CR', 'IPCA\r12 meses'],
    ['tabulação no meio', 'IPCA\t12 meses'],
    ['controle C1', 'IPCA\u008512 meses'],
    ['substituto solto', 'IPCA \uD800'],
  ])('%s: recusado', (_nome, texto) => {
    expect(validarIndice(texto)).toEqual({ ok: false, erro: 'indice_invalido' });
  });

  test('textos de erro sem código', () => {
    for (const t of Object.values(TEXTO_ERRO_INDICE)) expect(t).not.toMatch(/_/);
  });
});
