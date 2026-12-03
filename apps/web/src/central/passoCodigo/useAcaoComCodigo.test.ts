import { describe, expect, test } from 'vitest';
import { EU_FICTICIO } from '../../testes/central.ts';
import { liberado } from '../../testes/sessaoCentral.tsx';
import { MARGEM_CODIGO_MS, precisaConfirmarCodigo } from './useAcaoComCodigo.ts';

describe('precisaConfirmarCodigo (preventivo, pelo /central/eu)', () => {
  const agora = Date.parse('2026-12-03T12:00:00.000Z');
  const com = (otp: { recente: boolean; validoAte: string | null }) =>
    liberado({ ...EU_FICTICIO, otp });

  test.each([
    ['recente com folga', { recente: true, validoAte: '2026-12-03T12:05:00.000Z' }, false],
    [
      'recente, mas vence em menos de 60 s',
      { recente: true, validoAte: '2026-12-03T12:00:59.000Z' },
      true,
    ],
    [
      'recente, vence em exatos 60 s',
      { recente: true, validoAte: '2026-12-03T12:01:00.000Z' },
      false,
    ],
    ['vencido', { recente: false, validoAte: null }, true],
    ['recente sem prazo (incoerente)', { recente: true, validoAte: null }, true],
  ])('%s → %s', (_nome, otp, esperado) => {
    expect(precisaConfirmarCodigo(com(otp), agora)).toBe(esperado);
  });

  test('fora de uma sessão liberada, nunca pede (a tela nem aparece)', () => {
    expect(precisaConfirmarCodigo({ tipo: 'anonimo' }, agora)).toBe(false);
    expect(MARGEM_CODIGO_MS).toBe(60_000);
  });
});
