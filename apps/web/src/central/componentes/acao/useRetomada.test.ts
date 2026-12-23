import { describe, expect, test } from 'vitest';
import { destinoComRetomada, lerRetomada } from './useRetomada.ts';

describe('?retomar=<acao>[:<valor>]', () => {
  test.each([
    ['conceder:analisar_cadastros', { acao: 'conceder', valor: 'analisar_cadastros' }],
    ['revogar:conceder_permissao', { acao: 'revogar', valor: 'conceder_permissao' }],
    ['desativar', { acao: 'desativar', valor: null }],
    ['ativar', { acao: 'ativar', valor: null }],
    ['status:suspenso', { acao: 'status', valor: 'suspenso' }],
    ['status:ativo', { acao: 'status', valor: 'ativo' }],
    [
      'cadastrar:00000000-0000-4000-8000-0000000e2e10',
      { acao: 'cadastrar', valor: '00000000-0000-4000-8000-0000000e2e10' },
    ],
    ['alterar_parametro:45', { acao: 'alterar_parametro', valor: '45' }],
    ['alterar_parametro:25.5', { acao: 'alterar_parametro', valor: '25.5' }],
    ['alterar_parametro:-1.25', { acao: 'alterar_parametro', valor: '-1.25' }],
    ['pedir_parametro:25', { acao: 'pedir_parametro', valor: '25' }],
    ['pedir_parametro:25.75', { acao: 'pedir_parametro', valor: '25.75' }],
    ['aprovar_parametro', { acao: 'aprovar_parametro', valor: null }],
    ['rejeitar_parametro', { acao: 'rejeitar_parametro', valor: null }],
    ['cancelar_parametro', { acao: 'cancelar_parametro', valor: null }],
    ['pedir_reajuste', { acao: 'pedir_reajuste', valor: null }],
    ['aprovar_reajuste', { acao: 'aprovar_reajuste', valor: null }],
    ['rejeitar_reajuste', { acao: 'rejeitar_reajuste', valor: null }],
    ['cancelar_reajuste', { acao: 'cancelar_reajuste', valor: null }],
  ])('aceita %s', (texto, esperado) => {
    expect(lerRetomada(texto)).toEqual(esperado);
  });

  test.each([
    ['ausente', null],
    ['vazio', ''],
    ['ação desconhecida', 'excluir'],
    ['ação desconhecida com valor', 'excluir:00000000-0000-4000-8000-0000000e2e10'],
    ['cadastrar sem valor', 'cadastrar'],
    ['cadastrar com valor que não é UUID', 'cadastrar:analisar_cadastros'],
    ['cadastrar com UUID em maiúsculas', 'cadastrar:00000000-0000-4000-8000-0000000E2E10'],
    ['status sem valor', 'status'],
    ['status fora dos três', 'status:excluido'],
    ['status com valor de código', 'status:analisar_cadastros'],
    ['conceder sem valor', 'conceder'],
    ['revogar sem valor', 'revogar:'],
    ['desativar com valor', 'desativar:analisar_cadastros'],
    ['valor fora do formato', 'conceder:Fora Do Formato'],
    ['caminho no valor', 'revogar:../eu'],
    ['texto livre (motivo nunca vai na URL)', 'conceder:analisar_cadastros:motivo'],
    ['alterar_parametro sem valor', 'alterar_parametro'],
    ['alterar_parametro com vírgula', 'alterar_parametro:4,5'],
    ['alterar_parametro com expoente', 'alterar_parametro:1e2'],
    ['alterar_parametro com 10 dígitos', 'alterar_parametro:1234567890'],
    ['alterar_parametro com 7 casas', 'alterar_parametro:1.1234567'],
    ['alterar_parametro com texto', 'alterar_parametro:motivo'],
    ['alterar_parametro com ponto solto', 'alterar_parametro:45.'],
    ['pedir_parametro sem valor', 'pedir_parametro'],
    ['pedir_parametro com vírgula', 'pedir_parametro:4,5'],
    ['pedir_parametro com expoente', 'pedir_parametro:1e2'],
    ['pedir_parametro com texto (motivo nunca vai na URL)', 'pedir_parametro:motivo'],
    ['ação com sublinhado desconhecida', 'alterar_status:ativo'],
    // Decisão do pedido (8d-3): sem valor, nunca o motivo.
    ['aprovar_parametro com valor', 'aprovar_parametro:25'],
    ['rejeitar_parametro com texto (motivo nunca vai na URL)', 'rejeitar_parametro:motivo'],
    ['cancelar_parametro com valor vazio', 'cancelar_parametro:'],
    ['aprovar sem o sufixo', 'aprovar'],
    // Pedido de reajuste (9-3b): sem valor; o escopo vai na query, nunca o motivo.
    ['pedir_reajuste com valor', 'pedir_reajuste:550'],
    ['pedir_reajuste com texto (motivo nunca vai na URL)', 'pedir_reajuste:motivo'],
    ['pedir_reajuste com valor vazio', 'pedir_reajuste:'],
    // Decisão do lote (9-4a): sem valor, nunca o motivo nem o id.
    ['aprovar_reajuste com valor', 'aprovar_reajuste:3000'],
    ['rejeitar_reajuste com texto (motivo nunca vai na URL)', 'rejeitar_reajuste:motivo'],
    [
      'cancelar_reajuste com UUID (o lote é o da URL)',
      'cancelar_reajuste:00000000-0000-4000-8000-0000000e2e10',
    ],
    ['decisão de reajuste sem o sufixo', 'rejeitar'],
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
    expect(destinoComRetomada('/central/operadores/x', 2, 'status', 'bloqueado')).toBe(
      '/central/operadores/x?pagina=2&retomar=status:bloqueado',
    );
    expect(destinoComRetomada('/central/parametros/x', 1, 'alterar_parametro', '45.5')).toBe(
      '/central/parametros/x?pagina=1&retomar=alterar_parametro:45.5',
    );
    expect(destinoComRetomada('/central/parametros/x', 2, 'pedir_parametro', '25.75')).toBe(
      '/central/parametros/x?pagina=2&retomar=pedir_parametro:25.75',
    );
  });
});
