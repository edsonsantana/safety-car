import { describe, expect, test } from 'vitest';
import { destinoComRetomada, lerRetomada } from './useRetomada.ts';

describe('?retomar=<acao>[:<valor>]', () => {
  test.each([
    ['conceder:analisar_cadastros', { acao: 'conceder', valor: 'analisar_cadastros' }],
    ['revogar:conceder_permissao', { acao: 'revogar', valor: 'conceder_permissao' }],
    ['desativar', { acao: 'desativar', valor: null }],
    ['ativar', { acao: 'ativar', valor: null }],
  ])('aceita %s', (texto, esperado) => {
    expect(lerRetomada(texto)).toEqual(esperado);
  });

  test.each([
    ['ausente', null],
    ['vazio', ''],
    ['ação desconhecida', 'cadastrar'],
    ['conceder sem valor', 'conceder'],
    ['revogar sem valor', 'revogar:'],
    ['desativar com valor', 'desativar:analisar_cadastros'],
    ['valor fora do formato', 'conceder:Fora Do Formato'],
    ['caminho no valor', 'revogar:../eu'],
    ['texto livre (motivo nunca vai na URL)', 'conceder:analisar_cadastros:motivo'],
  ])('recusa: %s', (_nome, texto) => {
    expect(lerRetomada(texto)).toBeNull();
  });

  test('destino do redirect: página de origem e a ação, nunca o motivo', () => {
    expect(destinoComRetomada('/central/operadores/x', 3, 'revogar', 'analisar_cadastros')).toBe(
      '/central/operadores/x?pagina=3&retomar=revogar:analisar_cadastros',
    );
    expect(destinoComRetomada('/central/operadores/x', 1, 'desativar')).toBe(
      '/central/operadores/x?pagina=1&retomar=desativar',
    );
  });
});
