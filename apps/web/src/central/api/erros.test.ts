import { describe, expect, test } from 'vitest';
import { CODIGOS_LOCAIS, MENSAGEM_ACESSO_NEGADO, mensagemDoErro } from './erros.ts';

describe('mensagemDoErro', () => {
  test('todo 403 de acesso tem o mesmo texto, qualquer que seja o código', () => {
    for (const codigo of ['acesso_negado', 'desconhecido', 'sem_permissao', 'operador_inativo']) {
      expect(mensagemDoErro({ status: 403, codigo })).toBe(MENSAGEM_ACESSO_NEGADO);
    }
  });

  test('acao_sobre_si_mesmo tem texto próprio (não revela nada de terceiros)', () => {
    const texto = mensagemDoErro({ status: 403, codigo: 'acao_sobre_si_mesmo' });
    expect(texto).not.toBe(MENSAGEM_ACESSO_NEGADO);
    expect(texto).toMatch(/você mesmo/);
  });

  test('429 diz quanto esperar quando o retry-after veio', () => {
    expect(mensagemDoErro({ status: 429, codigo: 'limite_excedido', esperaSegundos: 42 })).toBe(
      'Muitas tentativas. Tente de novo em 42 s.',
    );
    expect(mensagemDoErro({ status: 429, codigo: 'limite_excedido' })).toMatch(/Aguarde/);
  });

  test.each([
    [401, 'otp_recente_exigido', /código do aplicativo autenticador/],
    [401, 'token_invalido', /sessão terminou/],
    [409, 'ja_decidido', /já foi decidido/],
    [409, 'ultimo_titular', /último titular/],
    [422, 'valor_fora_da_faixa', /fora da faixa/],
    [404, 'nao_encontrado', /Não encontrado/],
    [null, CODIGOS_LOCAIS.rede, /indisponível/],
    [null, CODIGOS_LOCAIS.tempoEsgotado, /indisponível/],
    [200, CODIGOS_LOCAIS.respostaInvalida, /indisponível/],
    [null, CODIGOS_LOCAIS.semSessao, /sessão terminou/],
  ])('%s %s', (status, codigo, esperado) => {
    expect(mensagemDoErro({ status, codigo })).toMatch(esperado);
  });

  test.each([
    [401, /sessão terminou/],
    [404, /Não encontrado/],
    [409, /Conflito/],
    [422, /Dados inválidos/],
    [400, /Dados inválidos/],
    [500, /indisponível/],
    [503, /indisponível/],
    [418, /Não foi possível/],
  ])(
    'código desconhecido com status %i: texto pela família, nunca o código',
    (status, esperado) => {
      const texto = mensagemDoErro({ status, codigo: 'codigo_que_nao_existe' });
      expect(texto).toMatch(esperado);
      expect(texto).not.toContain('codigo_que_nao_existe');
    },
  );

  test('não usa propriedades herdadas como mensagem', () => {
    expect(mensagemDoErro({ status: 400, codigo: 'constructor' })).toMatch(/Dados inválidos/);
    expect(mensagemDoErro({ status: 400, codigo: 'toString' })).toMatch(/Dados inválidos/);
  });
});
