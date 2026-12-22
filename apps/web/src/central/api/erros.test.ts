import { describe, expect, test } from 'vitest';
import {
  CODIGOS_DESATUALIZADO,
  CODIGOS_LOCAIS,
  MENSAGEM_ACESSO_NEGADO,
  mensagemDaAcao,
  mensagemDoErro,
} from './erros.ts';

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

describe('mensagemDaAcao (textos por escrita de operador, etapa 7a)', () => {
  test.each([
    ['revogar', 'ultimo_titular', /Não é possível revogar: .*único com "Administrar permissões"/],
    ['desativar', 'ultimo_titular', /Não é possível desativar: .*único/],
    ['desativar', 'situacao_ja_aplicada', /já estava inativo/],
    ['ativar', 'situacao_ja_aplicada', /já estava ativo/],
    ['revogar', 'permissao_em_conflito', /já não estava vigente/],
  ] as const)('%s + %s: texto próprio', (acao, codigo, esperado) => {
    expect(mensagemDaAcao(acao, { status: 409, codigo })).toMatch(esperado);
  });

  test('sobre si mesmo: texto próprio da ação', () => {
    expect(mensagemDaAcao('desativar', { status: 403, codigo: 'acao_sobre_si_mesmo' })).toBe(
      'Você não pode desativar o próprio cadastro de operador.',
    );
  });

  test('conceder mantém os textos do catálogo', () => {
    const erro = { status: 409, codigo: 'permissao_em_conflito' };
    expect(mensagemDaAcao('conceder', erro)).toBe(mensagemDoErro(erro));
  });

  test('429 e 403 uniforme nunca mudam por ação; código sem texto próprio usa o catálogo', () => {
    const limite = { status: 429, codigo: 'ultimo_titular', esperaSegundos: 5 };
    expect(mensagemDaAcao('revogar', limite)).toBe('Muitas tentativas. Tente de novo em 5 s.');
    expect(mensagemDaAcao('revogar', { status: 403, codigo: 'acesso_negado' })).toBe(
      MENSAGEM_ACESSO_NEGADO,
    );
    expect(mensagemDaAcao('ativar', { status: 404, codigo: 'nao_encontrado' })).toBe(
      'Não encontrado.',
    );
    // Nome herdado de Object (não vale como texto próprio).
    expect(mensagemDaAcao('revogar', { status: 409, codigo: 'constructor' })).toBe(
      mensagemDoErro({ status: 409, codigo: 'constructor' }),
    );
  });
});

describe('mensagemDaAcao: status da conta e cadastro (etapa 7b)', () => {
  test.each([
    ['status', 409, 'ultimo_titular', /Não é possível suspender nem bloquear esta conta: .*única/],
    ['status', 409, 'situacao_ja_aplicada', /já estava nesse status/],
    ['status', 403, 'acao_sobre_si_mesmo', /não pode alterar o status da própria conta/],
    ['cadastrar', 409, 'ja_e_operador', /já é operador: outra pessoa a cadastrou antes/],
    ['cadastrar', 404, 'nao_encontrado', /Usuário não encontrado ou fora da Central/],
  ] as const)('%s + %i %s: texto próprio', (acao, status, codigo, esperado) => {
    expect(mensagemDaAcao(acao, { status, codigo })).toMatch(esperado);
  });

  test('ja_e_operador conta como tela desatualizada (a lista é recarregada)', () => {
    expect(CODIGOS_DESATUALIZADO).toContain('ja_e_operador');
  });
});

describe('mensagemDaAcao: parâmetros (etapa 8a)', () => {
  test.each([
    ['alterar_parametro', 422, 'nada_a_alterar', /igual ao vigente/],
    ['alterar_parametro', 422, 'valor_fora_da_faixa', /fora da faixa/],
    ['alterar_parametro', 409, 'caminho_incorreto', /sensível: a mudança é por pedido/],
    ['pedir_parametro', 409, 'caminho_incorreto', /comum: a mudança é direta/],
    ['pedir_parametro', 409, 'pedido_em_aberto', /pedido em aberto para este parâmetro/],
    ['aprovar_parametro', 409, 'ja_decidido', /já foi decidido/],
    ['aprovar_parametro', 403, 'acao_sobre_si_mesmo', /não pode decidir o próprio pedido/],
    ['aprovar_parametro', 422, 'nada_a_alterar', /já é o vigente: rejeite/],
    ['rejeitar_parametro', 403, 'acao_sobre_si_mesmo', /não pode decidir o próprio pedido/],
    ['cancelar_parametro', 404, 'nao_encontrado', /Pedido não encontrado/],
  ] as const)('%s + %i %s: texto próprio', (acao, status, codigo, esperado) => {
    expect(mensagemDaAcao(acao, { status, codigo })).toMatch(esperado);
  });

  test('o 403 uniforme e o 429 não mudam nas ações de parâmetro', () => {
    expect(mensagemDaAcao('aprovar_parametro', { status: 403, codigo: 'acesso_negado' })).toBe(
      MENSAGEM_ACESSO_NEGADO,
    );
    expect(mensagemDaAcao('pedir_parametro', { status: 429, codigo: 'pedido_em_aberto' })).toMatch(
      /^Muitas tentativas/,
    );
  });

  test('pedido decidido ou em aberto conta como tela desatualizada', () => {
    expect(CODIGOS_DESATUALIZADO).toEqual(
      expect.arrayContaining(['ja_decidido', 'pedido_em_aberto']),
    );
  });
});

describe('mensagemDaAcao: pedido de reajuste (9-3b)', () => {
  const TALVEZ =
    'Não foi possível confirmar se o pedido foi gravado. Confira a lista de reajustes antes de tentar de novo: um pedido igual em aberto seria recusado.';

  test.each([
    [409, 'pedido_em_aberto', /^Já existe um pedido de reajuste em aberto com regra em comum/],
    [409, 'valor_a_definir', /ou o limite de variação está sem valor\. Volte ao escopo/],
    [422, 'escopo_vazio', /^Nenhuma regra vigente está mais no escopo\./],
    [409, 'regra_futura', /^Há regra com vigência futura no escopo\./],
    [422, 'nada_a_alterar', /^Com as regras de agora, alguma regra ficaria inválida/],
    [422, 'motivo_excecao_exigido', /^O limite de variação mudou desde a simulação/],
    [422, 'dados_invalidos', /^A Central não aceitou os dados do pedido\./],
  ])('%i %s: o texto da ação', (status, codigo, esperado) => {
    const texto = mensagemDaAcao('pedir_reajuste', { status, codigo });
    expect(texto).toMatch(esperado);
    expect(texto).not.toMatch(/_|SC0/);
  });

  test('"talvez gravado" só para rede, tempo esgotado e resposta inválida', () => {
    expect(mensagemDaAcao('pedir_reajuste', { status: null, codigo: 'rede' })).toBe(TALVEZ);
    expect(mensagemDaAcao('pedir_reajuste', { status: null, codigo: 'tempo_esgotado' })).toBe(
      TALVEZ,
    );
    expect(mensagemDaAcao('pedir_reajuste', { status: 201, codigo: 'resposta_invalida' })).toBe(
      TALVEZ,
    );
    for (const erro of [
      { status: 500, codigo: 'erro_interno' },
      { status: 503, codigo: 'servico_indisponivel' },
      { status: 409, codigo: 'tente_novamente' },
      { status: 400, codigo: 'requisicao_invalida' },
      { status: null, codigo: 'requisicao_invalida' },
    ]) {
      expect(mensagemDaAcao('pedir_reajuste', erro)).toBe(mensagemDoErro(erro));
    }
  });

  test('403 e 429 nunca trocam o texto', () => {
    for (const codigo of ['acesso_negado', 'pedido_em_aberto', 'rede']) {
      expect(mensagemDaAcao('pedir_reajuste', { status: 403, codigo })).toBe(
        'Você não tem acesso a isto.',
      );
    }
    expect(
      mensagemDaAcao('pedir_reajuste', {
        status: 429,
        codigo: 'pedido_em_aberto',
        esperaSegundos: 7,
      }),
    ).toBe('Muitas tentativas. Tente de novo em 7 s.');
  });
});
