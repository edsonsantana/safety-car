import { describe, expect, test } from 'vitest';
import {
  formatarDataHora,
  paginaDaUrl,
  ROTULO_STATUS_USUARIO,
  rotuloOperador,
} from './formatacao.ts';
import { mascararEmail } from './privacidade.ts';

describe('mascararEmail', () => {
  test.each([
    ['operador-01@exemplo.invalid', 'op•••@exemplo.invalid'],
    ['abcd@exemplo.invalid', 'ab•••@exemplo.invalid'],
    ['abc@exemplo.invalid', 'a•••@exemplo.invalid'],
    ['ab@exemplo.invalid', 'a•••@exemplo.invalid'],
    ['a@exemplo.invalid', '•••'],
    ['sem-arroba.exemplo.invalid', '•••'],
    ['@exemplo.invalid', '•••'],
    ['operador@', '•••'],
    ['', '•••'],
    ['josé.ficticio@exemplo.invalid', 'jo•••@exemplo.invalid'],
    ['👩‍💻👩‍💻👩‍💻👩‍💻@exemplo.invalid', '👩‍💻👩‍💻•••@exemplo.invalid'],
    ['a@b@exemplo.invalid', 'a•••@exemplo.invalid'],
  ])('%j → %j', (email, esperado) => {
    expect(mascararEmail(email)).toBe(esperado);
  });

  test('nunca devolve a parte local inteira', () => {
    for (const local of ['a', 'ab', 'abc', 'abcd', 'operador-01', 'x'.repeat(64)]) {
      const mascarado = mascararEmail(`${local}@exemplo.invalid`);
      expect(mascarado).not.toContain(`${local}@`);
      expect(mascarado).toContain('•••');
    }
  });
});

describe('formatação', () => {
  test('rótulos de status do usuário e da situação do operador', () => {
    expect(ROTULO_STATUS_USUARIO).toEqual({
      pendente: 'Pendente',
      ativo: 'Ativo',
      suspenso: 'Suspenso',
      bloqueado: 'Bloqueado',
      excluido: 'Excluído',
    });
    expect(rotuloOperador(true)).toBe('Ativo');
    expect(rotuloOperador(false)).toBe('Inativo');
  });

  test('data e hora em pt-BR; nulo ou inválido viram o texto dado', () => {
    const local = new Date(2026, 10, 20, 9, 5).toISOString();
    expect(formatarDataHora(local)).toBe('20/11/2026 09:05');
    expect(formatarDataHora(null)).toBe('—');
    expect(formatarDataHora(null, 'Nunca')).toBe('Nunca');
    expect(formatarDataHora('nao-e-data')).toBe('—');
  });

  test.each([
    ['1', 1],
    ['2', 2],
    ['10000', 10_000],
    [null, undefined],
    ['', undefined],
    ['0', undefined],
    ['10001', undefined],
    ['-1', undefined],
    ['1.5', undefined],
    ['abc', undefined],
    [' 2', undefined],
    ['2 ', undefined],
    ['0x2', undefined],
    ['1e2', undefined],
    ['123456', undefined],
  ])('paginaDaUrl(%j) → %j', (valor, esperado) => {
    expect(paginaDaUrl(valor)).toBe(esperado);
  });
});
