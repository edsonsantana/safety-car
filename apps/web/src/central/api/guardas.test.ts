import { describe, expect, test } from 'vitest';
import {
  CATALOGO_FICTICIO,
  EU_FICTICIO,
  OPERADOR_FICTICIO,
  OPERADOR_RESUMO_FICTICIO,
  PAGINA_OPERADORES_FICTICIA,
  PARAMETROS_FICTICIOS,
  PEDIDO_PARAMETRO_FICTICIO,
  REAJUSTE_APROVADO_FICTICIO,
  REAJUSTE_FICTICIO,
  itemSimulacaoFicticio,
  paginaSemOperadorFicticia,
  REGIOES_FICTICIAS,
  SIMULACAO_FICTICIA,
  usuarioSemOperadorFicticio,
  uuidFicticio,
  VERSAO_PARAMETRO_FICTICIA,
} from '../../testes/central.ts';
import * as guardas from './guardas.ts';

/** Cópia com um campo trocado (ou removido, com undefined). */
function com(base: object, campo: string, valor: unknown): Record<string, unknown> {
  const copia: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  if (valor === undefined) Reflect.deleteProperty(copia, campo);
  else copia[campo] = valor;
  return copia;
}

describe('eu', () => {
  test('aceita o formato da API e devolve objeto novo, sem campos extras', () => {
    const resposta = { ...EU_FICTICIO, email: 'nao-deveria@exemplo.invalid', sub: uuidFicticio(1) };
    const conferido = guardas.eu(resposta);
    expect(conferido).toEqual(EU_FICTICIO);
    expect(conferido).not.toHaveProperty('email');
    expect(conferido).not.toHaveProperty('sub');
  });

  test('operadorId em maiúsculas é guardado em minúsculas', () => {
    const maiusculas = { ...EU_FICTICIO, operadorId: EU_FICTICIO.operadorId.toUpperCase() };
    expect(guardas.eu(maiusculas)?.operadorId).toBe(EU_FICTICIO.operadorId);
  });

  test('OTP vencido: recente false com validoAte null', () => {
    const vencido = { ...EU_FICTICIO, otp: { recente: false, validoAte: null } };
    expect(guardas.eu(vencido)).toEqual(vencido);
  });

  test.each([
    ['sem otp', com(EU_FICTICIO, 'otp', undefined)],
    ['sem operadorId (API antiga)', com(EU_FICTICIO, 'operadorId', undefined)],
    ['operadorId nulo', com(EU_FICTICIO, 'operadorId', null)],
    ['operadorId fora do formato UUID', com(EU_FICTICIO, 'operadorId', 'operador-1')],
    ['operadorId número', com(EU_FICTICIO, 'operadorId', 1)],
    ['permissões não lista', com(EU_FICTICIO, 'permissoes', {})],
    ['código fora do formato', com(EU_FICTICIO, 'permissoes', [{ codigo: 'X Y', sensivel: true }])],
    ['sensível não booleano', com(EU_FICTICIO, 'permissoes', [{ codigo: 'a', sensivel: 'sim' }])],
    ['recente sem prazo', { ...EU_FICTICIO, otp: { recente: true, validoAte: null } }],
    [
      'vencido com prazo',
      { ...EU_FICTICIO, otp: { recente: false, validoAte: '2026-12-02T12:10:00.000Z' } },
    ],
    [
      'prazo sem fuso',
      { ...EU_FICTICIO, otp: { recente: true, validoAte: '2026-12-02T12:10:00' } },
    ],
    [
      'prazo inválido',
      { ...EU_FICTICIO, otp: { recente: true, validoAte: '2026-13-45T99:99:99Z' } },
    ],
    ['lista', []],
    ['nulo', null],
  ])('recusa: %s', (_nome, valor) => {
    expect(guardas.eu(valor)).toBeUndefined();
  });
});

describe('permissões e catálogo', () => {
  test('permissões: { itens }', () => {
    expect(guardas.permissoes({ itens: EU_FICTICIO.permissoes })).toEqual(EU_FICTICIO.permissoes);
    expect(guardas.permissoes({ itens: [] })).toEqual([]);
    expect(guardas.permissoes(EU_FICTICIO.permissoes)).toBeUndefined();
  });

  test('catálogo: descrição nula ou texto; um item inválido invalida a lista', () => {
    expect(guardas.catalogo(CATALOGO_FICTICIO)).toEqual(CATALOGO_FICTICIO.itens);
    const [primeiro] = CATALOGO_FICTICIO.itens;
    expect(
      guardas.catalogo({ itens: [primeiro, com(primeiro ?? {}, 'ativo', 'sim')] }),
    ).toBeUndefined();
    expect(guardas.catalogo({ itens: [com(primeiro ?? {}, 'nome', undefined)] })).toBeUndefined();
  });
});

describe('operadores', () => {
  test('página de operadores com e-mail e status', () => {
    expect(guardas.pagina(PAGINA_OPERADORES_FICTICIA, guardas.operadorResumo)).toEqual(
      PAGINA_OPERADORES_FICTICIA,
    );
  });

  test.each([
    ['id não UUID', com(OPERADOR_RESUMO_FICTICIO, 'id', 'operador-a')],
    ['status desconhecido', com(OPERADOR_RESUMO_FICTICIO, 'status', 'administrador')],
    ['e-mail ausente', com(OPERADOR_RESUMO_FICTICIO, 'email', undefined)],
    ['criadoEm nulo', com(OPERADOR_RESUMO_FICTICIO, 'criadoEm', null)],
    ['ativo como texto', com(OPERADOR_RESUMO_FICTICIO, 'ativo', 'true')],
  ])('operador recusado: %s', (_nome, valor) => {
    expect(guardas.operadorResumo(valor)).toBeUndefined();
    expect(
      guardas.pagina({ ...PAGINA_OPERADORES_FICTICIA, itens: [valor] }, guardas.operadorResumo),
    ).toBeUndefined();
  });

  test.each([
    ['página 0', { pagina: 0 }],
    ['limite fracionário', { limite: 1.5 }],
    ['total negativo', { total: -1 }],
    ['mais itens que o limite', { limite: 1 }],
    ['itens não lista', { itens: null }],
  ])('página recusada: %s', (_nome, troca) => {
    expect(
      guardas.pagina({ ...PAGINA_OPERADORES_FICTICIA, ...troca }, guardas.operadorResumo),
    ).toBeUndefined();
  });

  test('além do fim: itens vazios com o total verdadeiro', () => {
    const alem = { pagina: 9, limite: 20, total: 2, itens: [] };
    expect(guardas.pagina(alem, guardas.operadorResumo)).toEqual(alem);
  });

  test('detalhe com histórico de concessões', () => {
    expect(guardas.operadorDetalhe(OPERADOR_FICTICIO)).toEqual(OPERADOR_FICTICIO);
    expect(guardas.operadorDetalhe(OPERADOR_RESUMO_FICTICIO)).toBeUndefined();
  });

  const [vigente, revogada] = OPERADOR_FICTICIO.permissoes;
  test.each([
    ['efetiva sem estar vigente', { ...revogada, efetiva: true }],
    ['vigente com revogação', { ...vigente, revogadaEm: '2026-11-22T10:00:00.000Z' }],
    ['revogada sem estar marcada', { ...revogada, vigente: true }],
    ['concedidaPor não UUID', { ...vigente, concedidaPor: 'alguém' }],
  ])('concessão recusada: %s', (_nome, valor) => {
    expect(guardas.concessao(valor)).toBeUndefined();
  });

  test('ehUuid', () => {
    expect(guardas.ehUuid(uuidFicticio(1))).toBe(true);
    expect(guardas.ehUuid(uuidFicticio(1).toUpperCase())).toBe(true);
    for (const valor of ['', '../eu', `${uuidFicticio(1)}/x`, 'operador@exemplo.invalid', 1]) {
      expect(guardas.ehUuid(valor)).toBe(false);
    }
  });
});

describe('revogacaoCriada (201 da revogação)', () => {
  const ID = uuidFicticio(0xd1);
  test('UUID e o código enviado: objeto novo, sem campos extras', () => {
    expect(
      guardas.revogacaoCriada(
        { revogacaoId: ID, codigo: 'analisar_cadastros', extra: 1 },
        'analisar_cadastros',
      ),
    ).toEqual({ revogacaoId: ID, codigo: 'analisar_cadastros' });
  });
  test.each([
    ['id fora do formato', { revogacaoId: 'x', codigo: 'analisar_cadastros' }],
    ['outro código', { revogacaoId: ID, codigo: 'conceder_permissao' }],
    ['nulo', null],
  ])('recusa: %s', (_nome, valor) => {
    expect(guardas.revogacaoCriada(valor, 'analisar_cadastros')).toBeUndefined();
  });
});

describe('usuários sem operador e cadastro (etapa 7b)', () => {
  const USUARIO = usuarioSemOperadorFicticio(1);

  test('página de usuários sem operador: objeto novo, sem campos extras', () => {
    const conferida = guardas.pagina(
      { ...paginaSemOperadorFicticia(1, 2), itens: [{ ...USUARIO, extra: 1 }] },
      guardas.usuarioSemOperador,
    );
    expect(conferida?.itens).toEqual([USUARIO]);
  });

  test.each([
    ['id fora do formato', { ...USUARIO, id: 'x' }],
    ['status desconhecido', { ...USUARIO, status: 'outro' }],
    ['sem e-mail', { ...USUARIO, email: null }],
    ['data sem fuso', { ...USUARIO, criadoEm: '2026-11-20 10:01' }],
  ])('usuário recusado: %s', (_nome, valor) => {
    expect(guardas.usuarioSemOperador(valor)).toBeUndefined();
  });

  test('operadorCadastrado: o id enviado (sem diferença de caixa), em minúsculas', () => {
    expect(
      guardas.operadorCadastrado({ id: USUARIO.id.toUpperCase(), extra: 1 }, USUARIO.id),
    ).toEqual({ id: USUARIO.id });
  });

  test.each([
    ['outro id', { id: uuidFicticio(0xe299) }],
    ['id fora do formato', { id: 'x' }],
    ['nulo', null],
  ])('operadorCadastrado recusa: %s', (_nome, valor) => {
    expect(guardas.operadorCadastrado(valor, USUARIO.id)).toBeUndefined();
  });
});

describe('parâmetros (etapa 8a)', () => {
  const [COMUM, SENSIVEL] = PARAMETROS_FICTICIOS.itens;

  test('lista: objeto novo, valor como TEXTO, sem campos extras', () => {
    const lista = guardas.parametros({
      itens: [{ ...COMUM, extra: 1 }, SENSIVEL],
    });
    expect(lista).toEqual(PARAMETROS_FICTICIOS.itens);
    expect(typeof lista?.[1]?.valor).toBe('string');
  });

  test('sem valor vigente: valor e vigenteDesde nulos juntos', () => {
    expect(guardas.parametroVigente({ ...COMUM, valor: null, vigenteDesde: null })?.valor).toBe(
      null,
    );
  });

  test.each([
    ['valor como number (mesmo inteiro)', { ...COMUM, valor: 30 }],
    ['mínimo como number', { ...COMUM, minimo: 1 }],
    ['valor com expoente', { ...COMUM, valor: '1e2' }],
    ['valor com vírgula', { ...COMUM, valor: '20,5' }],
    ['tipo desconhecido', { ...COMUM, tipo: 'moeda' }],
    ['caminho desconhecido', { ...COMUM, caminho: 'outro' }],
    ['comum por pedido', { ...COMUM, caminho: 'pedido' }],
    ['sensível direto', { ...SENSIVEL, caminho: 'direto' }],
    ['valor sem "desde"', { ...COMUM, vigenteDesde: null }],
    ['"desde" sem valor', { ...COMUM, valor: null }],
    ['chave fora do formato', { ...COMUM, chave: '../x' }],
    ['pedidoEmAberto não booleano', { ...COMUM, pedidoEmAberto: 'sim' }],
  ])('parâmetro recusado: %s', (_nome, valor) => {
    expect(guardas.parametroVigente(valor)).toBeUndefined();
  });

  test('chave repetida invalida a lista', () => {
    expect(guardas.parametros({ itens: [COMUM, COMUM] })).toBeUndefined();
  });

  test('versão do histórico', () => {
    expect(guardas.versaoParametro({ ...VERSAO_PARAMETRO_FICTICIA, extra: 1 })).toEqual(
      VERSAO_PARAMETRO_FICTICIA,
    );
    for (const ruim of [
      { ...VERSAO_PARAMETRO_FICTICIA, valor: 30 },
      { ...VERSAO_PARAMETRO_FICTICIA, origem: 'app' },
      { ...VERSAO_PARAMETRO_FICTICIA, motivo: null },
      { ...VERSAO_PARAMETRO_FICTICIA, alteradoPor: 'x' },
    ]) {
      expect(guardas.versaoParametro(ruim)).toBeUndefined();
    }
  });

  test('pedido: resumo e detalhe, com as coerências de situação', () => {
    expect(guardas.alteracaoParametroResumo(PEDIDO_PARAMETRO_FICTICIO)).toEqual(
      PEDIDO_PARAMETRO_FICTICIO,
    );
    const decidido = {
      ...PEDIDO_PARAMETRO_FICTICIO,
      situacao: 'aprovado',
      decididoPor: uuidFicticio(0xb013),
      decididoEm: '2026-12-01T11:00:00.000Z',
      inicioEfetivo: '2026-12-01T11:00:00.000Z',
    };
    expect(guardas.alteracaoParametroResumo(decidido)?.situacao).toBe('aprovado');
    const detalhe = {
      ...decidido,
      motivo: 'Motivo fictício do pedido',
      referenciaAlinhamento: null,
      motivoDecisao: 'Motivo fictício da decisão',
    };
    expect(guardas.alteracaoParametroDetalhe(detalhe)).toEqual(detalhe);
    for (const ruim of [
      { ...PEDIDO_PARAMETRO_FICTICIO, decididoEm: '2026-12-01T11:00:00.000Z' },
      { ...decidido, decididoEm: null },
      { ...decidido, situacao: 'rejeitado' },
      { ...PEDIDO_PARAMETRO_FICTICIO, situacao: 'pendente' },
      { ...PEDIDO_PARAMETRO_FICTICIO, valorNovo: 25 },
    ]) {
      expect(guardas.alteracaoParametroResumo(ruim)).toBeUndefined();
    }
    expect(guardas.alteracaoParametroDetalhe({ ...detalhe, motivo: undefined })).toBeUndefined();
  });

  const TROCA = {
    chave: 'alerta_documento_dias',
    valor: '45',
    valorAnterior: '30',
    inicioVigencia: '2026-12-01T12:00:00.000Z',
    valorId: uuidFicticio(0x9a02),
  };

  test('troca de valor (200 da alteração direta): chave exatamente a enviada', () => {
    expect(guardas.trocaDeValorParametro({ ...TROCA, extra: 1 }, 'alerta_documento_dias')).toEqual(
      TROCA,
    );
    expect(guardas.trocaDeValorParametro(TROCA, 'limite_variacao_reajuste')).toBeUndefined();
    expect(
      guardas.trocaDeValorParametro({ ...TROCA, valor: 45 }, 'alerta_documento_dias'),
    ).toBeUndefined();
  });

  test('pedido criado (201): chave enviada e situação "solicitado"', () => {
    const criado = {
      id: uuidFicticio(0x9b02),
      chave: 'limite_variacao_reajuste',
      valorNovo: '25',
      valorNaCriacao: '20',
      situacao: 'solicitado',
    };
    expect(guardas.pedidoParametroCriado(criado, 'limite_variacao_reajuste')).toEqual(criado);
    expect(
      guardas.pedidoParametroCriado(
        { ...criado, situacao: 'aprovado' },
        'limite_variacao_reajuste',
      ),
    ).toBeUndefined();
    expect(guardas.pedidoParametroCriado(criado, 'alerta_documento_dias')).toBeUndefined();
  });

  test('aprovação (200 com corpo): o id é o do pedido enviado, com o valor gravado', () => {
    const ID = uuidFicticio(0x9b01);
    const aprovado = { ...TROCA, chave: 'limite_variacao_reajuste', id: ID.toUpperCase() };
    expect(guardas.aprovacaoParametro(aprovado, ID)).toEqual({ ...aprovado, id: ID });
    expect(
      guardas.aprovacaoParametro({ ...aprovado, id: uuidFicticio(0x9b09) }, ID),
    ).toBeUndefined();
    expect(guardas.aprovacaoParametro({ ...aprovado, valorId: undefined }, ID)).toBeUndefined();
    expect(guardas.aprovacaoParametro({ ...aprovado, chave: 'X' }, ID)).toBeUndefined();
  });
});

describe('reajustes (etapa 9-1)', () => {
  test('lote em aberto e aprovado: objeto novo, sem campo extra', () => {
    expect(guardas.reajusteResumo({ ...REAJUSTE_FICTICIO, extra: 1 })).toEqual(REAJUSTE_FICTICIO);
    expect(guardas.reajusteResumo(REAJUSTE_APROVADO_FICTICIO)).toEqual(REAJUSTE_APROVADO_FICTICIO);
    const escopo = guardas.escopoReajuste({ ...REAJUSTE_FICTICIO.escopo, extra: 1 });
    expect(escopo).toEqual(REAJUSTE_FICTICIO.escopo);
    expect(escopo).not.toBe(REAJUSTE_FICTICIO.escopo);
  });

  test('lote antigo "por valor" (percentual nulo) e rejeitado ou cancelado: aceitos', () => {
    expect(guardas.reajusteResumo({ ...REAJUSTE_FICTICIO, percentualBp: null })?.percentualBp).toBe(
      null,
    );
    for (const situacao of ['rejeitado', 'cancelado']) {
      const encerrado = {
        ...REAJUSTE_FICTICIO,
        situacao,
        decididoPor: uuidFicticio(0xe0),
        decididoEm: '2026-12-01T11:00:00.000Z',
      };
      expect(guardas.reajusteResumo(encerrado)?.situacao).toBe(situacao);
    }
  });

  test.each([-5000, -1, 1, 5000])('percentual de %i pontos-base: aceito', (bp) => {
    expect(guardas.reajusteResumo({ ...REAJUSTE_FICTICIO, percentualBp: bp })?.percentualBp).toBe(
      bp,
    );
  });

  test.each([
    ['percentual com fração', 'percentualBp', 1000.5],
    ['percentual 0', 'percentualBp', 0],
    ['percentual acima de 5000', 'percentualBp', 5001],
    ['percentual abaixo de -5000', 'percentualBp', -5001],
    ['percentual em texto', 'percentualBp', '1000'],
    ['situação desconhecida', 'situacao', 'aguardando'],
    ['id fora do formato', 'id', 'x'],
    ['quem pediu ausente', 'solicitadoPor', undefined],
    ['data sem fuso', 'solicitadoEm', '2026-12-01T10:00:00'],
    ['regras afetadas com fração', 'regrasAfetadas', 1.5],
    ['escopo ausente', 'escopo', undefined],
  ])('%s: inválido', (_nome, campo, valor) => {
    expect(guardas.reajusteResumo(com(REAJUSTE_FICTICIO, campo, valor))).toBeUndefined();
  });

  test('coerência da situação com a decisão, o início e as regras afetadas', () => {
    for (const ruim of [
      // em aberto com decisão
      { ...REAJUSTE_FICTICIO, decididoEm: '2026-12-01T11:00:00.000Z' },
      { ...REAJUSTE_FICTICIO, decididoPor: uuidFicticio(0xe0) },
      // decidido sem decisão
      { ...REAJUSTE_APROVADO_FICTICIO, decididoEm: null },
      { ...REAJUSTE_APROVADO_FICTICIO, decididoPor: null },
      // aprovado sem início ou sem regras
      { ...REAJUSTE_APROVADO_FICTICIO, inicioEfetivo: null },
      { ...REAJUSTE_APROVADO_FICTICIO, regrasAfetadas: null },
      // rejeitado com início ou regras
      { ...REAJUSTE_APROVADO_FICTICIO, situacao: 'rejeitado' },
      { ...REAJUSTE_APROVADO_FICTICIO, situacao: 'cancelado', inicioEfetivo: null },
    ]) {
      expect(guardas.reajusteResumo(ruim)).toBeUndefined();
    }
  });

  test.each([
    ['tipo fora do formato', 'tiposParceiro', ['Mecanica']],
    ['serviço fora do formato', 'servicos', ['../x']],
    ['UF minúscula', 'ufs', ['sp']],
    ['UF com três letras', 'ufs', ['SPX']],
    ['região fora do formato', 'regioes', ['Sul']],
    ['lista que não é lista', 'tiposParceiro', 'guincho'],
    ['componente desconhecido', 'componentes', ['base', 'taxa']],
    ['sem componentes', 'componentes', []],
    ['componentes nulos', 'componentes', null],
    ['nacional ausente', 'incluiNacional', undefined],
    ['pontos-base em texto', 'incluiPontosBase', 'false'],
  ])('escopo com %s: inválido', (_nome, campo, valor) => {
    const escopo = com(REAJUSTE_FICTICIO.escopo, campo, valor);
    expect(guardas.escopoReajuste(escopo)).toBeUndefined();
    expect(guardas.reajusteResumo({ ...REAJUSTE_FICTICIO, escopo })).toBeUndefined();
  });

  test('escopo com UFs e regiões: as listas chegam como vieram', () => {
    const escopo = { ...REAJUSTE_FICTICIO.escopo, ufs: ['SP', 'MG'], regioes: ['sudeste'] };
    expect(guardas.escopoReajuste(escopo)).toEqual(escopo);
  });

  test('página de reajustes: um item inválido invalida a página', () => {
    const pagina = {
      pagina: 1,
      limite: 20,
      total: 2,
      itens: [REAJUSTE_FICTICIO, REAJUSTE_APROVADO_FICTICIO],
    };
    expect(guardas.pagina(pagina, guardas.reajusteResumo)).toEqual(pagina);
    const ruim = {
      ...pagina,
      itens: [REAJUSTE_FICTICIO, { ...REAJUSTE_FICTICIO, percentualBp: 10.5 }],
    };
    expect(guardas.pagina(ruim, guardas.reajusteResumo)).toBeUndefined();
  });
});

describe('detalhe do reajuste (etapa 9-2a)', () => {
  const REGRA = {
    regraId: uuidFicticio(0x9d01),
    regraOrigemId: uuidFicticio(0x9d00),
    tipoParceiro: 'guincho',
    servico: 'guincho_leve',
    uf: null,
    componente: 'base',
    unidade: 'centavos',
    valorBase: 15000,
    valorNovo: 16500,
    inicioVigencia: '2026-12-01T11:00:00.000Z',
  };
  const ABERTO = {
    ...REAJUSTE_FICTICIO,
    motivo: 'Motivo fictício do pedido',
    motivoExcecao: 'Exceção fictícia',
    indiceReferencia: null,
    limiteBpNaCriacao: 2000,
    motivoDecisao: null,
    regras: [],
  };
  const APROVADO = {
    ...REAJUSTE_APROVADO_FICTICIO,
    motivo: 'Motivo fictício do pedido',
    motivoExcecao: null,
    indiceReferencia: 'Índice fictício',
    limiteBpNaCriacao: 2000,
    motivoDecisao: 'Motivo fictício da decisão',
    regras: [
      REGRA,
      {
        ...REGRA,
        regraId: uuidFicticio(0x9d02),
        uf: 'SP',
        unidade: 'pontos_base',
        componente: 'comissao_plataforma',
        valorBase: 1500,
        valorNovo: 10000,
      },
    ],
  };

  test('em aberto e aprovado: objeto novo, sem campo extra (nem nas regras)', () => {
    expect(guardas.reajusteDetalhe({ ...ABERTO, extra: 1 })).toEqual(ABERTO);
    const conferido = guardas.reajusteDetalhe({
      ...APROVADO,
      regras: APROVADO.regras.map((r) => ({ ...r, extra: 1 })),
    });
    expect(conferido).toEqual(APROVADO);
  });

  test('lote antigo: percentual e limite nulos', () => {
    const antigo = { ...ABERTO, percentualBp: null, limiteBpNaCriacao: null, motivoExcecao: null };
    expect(guardas.reajusteDetalhe(antigo)?.limiteBpNaCriacao).toBe(null);
  });

  test('coerência: só o aprovado tem regras; o aprovado pode vir sem conferir a contagem', () => {
    expect(guardas.reajusteDetalhe({ ...ABERTO, regras: [REGRA] })).toBeUndefined();
    for (const situacao of ['rejeitado', 'cancelado']) {
      const encerrado = {
        ...ABERTO,
        situacao,
        decididoPor: uuidFicticio(0xe0),
        decididoEm: '2026-12-01T11:00:00.000Z',
      };
      expect(guardas.reajusteDetalhe(encerrado)?.situacao).toBe(situacao);
      expect(guardas.reajusteDetalhe({ ...encerrado, regras: [REGRA] })).toBeUndefined();
    }
    // regrasAfetadas (12) diferente do tamanho da lista (2): aceito (não conferido com dado real).
    expect(guardas.reajusteDetalhe(APROVADO)?.regras).toHaveLength(2);
  });

  test.each([
    ['motivo ausente', 'motivo', undefined],
    ['motivo nulo', 'motivo', null],
    ['exceção em número', 'motivoExcecao', 1],
    ['índice em número', 'indiceReferencia', 1],
    ['decisão em número', 'motivoDecisao', 1],
    ['limite abaixo de 100', 'limiteBpNaCriacao', 99],
    ['limite acima de 5000', 'limiteBpNaCriacao', 5001],
    ['limite com fração', 'limiteBpNaCriacao', 2000.5],
    ['limite em texto', 'limiteBpNaCriacao', '2000'],
    ['regras ausentes', 'regras', undefined],
    ['regras nulas', 'regras', null],
  ])('%s: inválido', (_nome, campo, valor) => {
    expect(guardas.reajusteDetalhe(com(ABERTO, campo, valor))).toBeUndefined();
  });

  test('o resumo inválido invalida o detalhe', () => {
    expect(guardas.reajusteDetalhe({ ...ABERTO, percentualBp: 10.5 })).toBeUndefined();
  });

  test.each([
    ['valor base negativo', 'valorBase', -1],
    ['valor novo negativo', 'valorNovo', -1],
    ['valor com fração', 'valorNovo', 16500.5],
    ['valor em texto', 'valorNovo', '16500'],
    ['unidade desconhecida', 'unidade', 'reais'],
    ['componente desconhecido', 'componente', 'taxa'],
    ['UF minúscula', 'uf', 'sp'],
    ['origem ausente', 'regraOrigemId', undefined],
    ['origem nula', 'regraOrigemId', null],
    ['tipo fora do formato', 'tipoParceiro', 'Guincho'],
    ['início sem fuso', 'inicioVigencia', '2026-12-01T11:00:00'],
  ])('regra com %s: inválida (e invalida o detalhe)', (_nome, campo, valor) => {
    const regra = com(REGRA, campo, valor);
    expect(guardas.regraReajustada(regra)).toBeUndefined();
    expect(guardas.reajusteDetalhe({ ...APROVADO, regras: [regra] })).toBeUndefined();
  });

  test('pontos-base gravados: até 10000; acima é inválido (só a simulação passa disso)', () => {
    const pb = { ...REGRA, unidade: 'pontos_base', componente: 'comissao_plataforma' };
    expect(guardas.regraReajustada({ ...pb, valorNovo: 10000 })?.valorNovo).toBe(10000);
    expect(guardas.regraReajustada({ ...pb, valorNovo: 10001 })).toBeUndefined();
    // Em centavos não há teto de 10000.
    expect(guardas.regraReajustada({ ...REGRA, valorNovo: 10001 })?.valorNovo).toBe(10001);
  });
});

describe('reajusteCriado (201 do pedido, etapa 9-3b)', () => {
  const CRIADO = {
    id: uuidFicticio(0x9c09),
    percentualBp: 550,
    limiteBpNaCriacao: 2000,
    acimaDoLimite: false,
  };

  test('válido: objeto novo, sem campo extra; id em minúsculas', () => {
    expect(guardas.reajusteCriado({ ...CRIADO, extra: 1 }, 550)).toEqual(CRIADO);
    const maiusculo = { ...CRIADO, id: CRIADO.id.toUpperCase() };
    expect(guardas.reajusteCriado(maiusculo, 550)?.id).toBe(CRIADO.id);
    expect(
      guardas.reajusteCriado({ ...CRIADO, percentualBp: -2500, acimaDoLimite: true }, -2500),
    ).toEqual({ ...CRIADO, percentualBp: -2500, acimaDoLimite: true });
  });

  test.each([
    ['id que não é UUID', { id: 'lote-1' }],
    ['percentual diferente do enviado', { percentualBp: 551 }],
    ['limite abaixo de 100', { limiteBpNaCriacao: 99 }],
    ['limite acima de 5000', { limiteBpNaCriacao: 5001 }],
    ['limite com fração', { limiteBpNaCriacao: 2000.5 }],
    ['limite nulo', { limiteBpNaCriacao: null }],
    ['acimaDoLimite incoerente (dentro do limite)', { acimaDoLimite: true }],
    ['acimaDoLimite incoerente (igual ao limite)', { limiteBpNaCriacao: 550, acimaDoLimite: true }],
    ['acimaDoLimite como texto', { acimaDoLimite: 'false' }],
  ])('%s: inválido', (_nome, troca) => {
    expect(guardas.reajusteCriado({ ...CRIADO, ...troca }, 550)).toBeUndefined();
  });

  test('acima do limite com acimaDoLimite false: inválido', () => {
    expect(guardas.reajusteCriado({ ...CRIADO, limiteBpNaCriacao: 500 }, 550)).toBeUndefined();
  });
});

describe('aprovacaoReajuste (200 da aprovação, etapa 9-4a)', () => {
  const ID = REAJUSTE_FICTICIO.id;
  const REGRA = {
    regraId: uuidFicticio(0x9d01),
    regraOrigemId: uuidFicticio(0x9d00),
    tipoParceiro: 'mecanica',
    servico: 'bateria',
    uf: null,
    componente: 'base',
    unidade: 'centavos',
    valorBase: 8000,
    valorNovo: 10400,
    inicioVigencia: '2026-12-01T11:00:00.000Z',
  };
  const APROVADO = {
    id: ID,
    regrasAfetadas: 4,
    inicioEfetivo: '2026-12-01T11:00:00.000Z',
    regras: [REGRA],
  };

  test('válido: objeto novo, sem campo extra; id em minúsculas; não exige regras.length = regrasAfetadas (D18)', () => {
    expect(guardas.aprovacaoReajuste({ ...APROVADO, extra: 1 }, ID)).toEqual(APROVADO);
    expect(
      guardas.aprovacaoReajuste({ ...APROVADO, id: ID.toUpperCase() }, ID.toUpperCase())?.id,
    ).toBe(ID);
    // Sem regras na resposta também passa (a contagem vale pela regrasAfetadas).
    expect(guardas.aprovacaoReajuste({ ...APROVADO, regras: [] }, ID)?.regras).toEqual([]);
  });

  test.each([
    ['id de outro lote', { id: uuidFicticio(2) }],
    ['id que não é UUID', { id: 'lote-1' }],
    ['nenhuma regra afetada (o banco recusa escopo vazio)', { regrasAfetadas: 0 }],
    ['regrasAfetadas com fração', { regrasAfetadas: 1.5 }],
    ['regrasAfetadas como texto', { regrasAfetadas: '4' }],
    ['início ausente', { inicioEfetivo: null }],
    ['início fora do formato', { inicioEfetivo: '01/12/2026' }],
    ['regras nulas', { regras: null }],
    ['uma regra inválida (valor negativo)', { regras: [{ ...REGRA, valorNovo: -1 }] }],
  ])('%s: inválido', (_nome, troca) => {
    expect(guardas.aprovacaoReajuste({ ...APROVADO, ...troca }, ID)).toBeUndefined();
  });
});

describe('regiões (etapa 9-3a)', () => {
  test('as 5 regiões: objeto novo, sem campo extra', () => {
    const resposta = { itens: REGIOES_FICTICIAS.map((r) => ({ ...r, extra: 1 })) };
    expect(guardas.regioes(resposta)).toEqual(REGIOES_FICTICIAS);
    expect(guardas.regioes({ itens: [] })).toEqual([]);
  });

  test.each([
    ['código fora do formato', { codigo: 'Sul' }],
    ['nome vazio', { nome: '' }],
    ['nome nulo', { nome: null }],
    ['sem UFs', { ufs: [] }],
    ['UF minúscula', { ufs: ['pr'] }],
    ['UF repetida', { ufs: ['PR', 'PR'] }],
    ['UFs nulas', { ufs: null }],
  ])('região com %s: inválida (e invalida a lista)', (_nome, troca) => {
    const ruim = { ...REGIOES_FICTICIAS[0], ...troca };
    expect(guardas.regiao(ruim)).toBeUndefined();
    expect(guardas.regioes({ itens: [...REGIOES_FICTICIAS, ruim] })).toBeUndefined();
  });

  test('sem o envelope { itens }: inválido', () => {
    expect(guardas.regioes(REGIOES_FICTICIAS)).toBeUndefined();
  });
});

describe('simulação do reajuste (etapa 9-2b)', () => {
  const ITEM = itemSimulacaoFicticio(1);
  /** Regra "a definir" como o banco devolve: valor 0 (CHECK da 0010), novo 0. */
  const A_DEFINIR = itemSimulacaoFicticio(2, {
    situacao: 'a_definir',
    valorAtual: 0,
    valorNovo: 0,
    problema: 'a_definir',
  });
  const PB = { unidade: 'pontos_base', componente: 'comissao_plataforma' } as const;

  test('formato da API: objeto novo, sem campo extra (nem nos itens)', () => {
    const resposta = {
      ...SIMULACAO_FICTICIA,
      extra: 1,
      itens: SIMULACAO_FICTICIA.itens.map((i) => ({ ...i, abrangencia: 'x', extra: 1 })),
    };
    expect(guardas.simulacaoReajuste(resposta)).toEqual(SIMULACAO_FICTICIA);
  });

  test('itens vazios (escopo vazio) e limite nulo ou >= 1', () => {
    expect(guardas.simulacaoReajuste({ limiteVariacaoBp: null, itens: [] })).toEqual({
      limiteVariacaoBp: null,
      itens: [],
    });
    expect(guardas.simulacaoReajuste({ limiteVariacaoBp: 1, itens: [] })?.limiteVariacaoBp).toBe(1);
    for (const limite of [0, -1, 20.5, '2000', undefined]) {
      expect(guardas.simulacaoReajuste(com({ itens: [] }, 'limiteVariacaoBp', limite))).toBe(
        undefined,
      );
    }
    expect(guardas.simulacaoReajuste({ limiteVariacaoBp: 2000 })).toBeUndefined();
    expect(guardas.simulacaoReajuste({ limiteVariacaoBp: 2000, itens: null })).toBeUndefined();
    expect(guardas.simulacaoReajuste([])).toBeUndefined();
  });

  test('regra "a definir" com valores 0, como no banco real (todas a definir)', () => {
    const muitas = Array.from({ length: 1180 }, (_, i) =>
      itemSimulacaoFicticio(i, { ...A_DEFINIR, regraId: uuidFicticio(0x9a000 + i) }),
    );
    expect(
      guardas.simulacaoReajuste({ limiteVariacaoBp: 2000, itens: muitas })?.itens,
    ).toHaveLength(1180);
  });

  test.each([
    ['regra_futura', {}],
    ['termina_antes_do_inicio', { fimVigencia: '2026-12-02T00:00:00.000Z' }],
    ['negativo', { valorNovo: -1 }],
    ['zeraria', { valorNovo: 0 }],
    ['acima_10000_pb', { ...PB, valorAtual: 8000, valorNovo: 10400 }],
    ['sem_alteracao', { valorAtual: 1, valorNovo: 1 }],
  ] as const)('problema %s aceito', (problema, campos) => {
    const item = { ...ITEM, ...campos, problema };
    expect(guardas.itemSimulacao(item)?.problema).toBe(problema);
  });

  test('valor novo: qualquer inteiro seguro (negativo, acima de 10000 pb)', () => {
    expect(guardas.itemSimulacao({ ...ITEM, valorNovo: -500 })?.valorNovo).toBe(-500);
    expect(
      guardas.itemSimulacao({ ...ITEM, ...PB, valorAtual: 9000, valorNovo: 11700 }),
    ).toBeDefined();
    expect(guardas.itemSimulacao({ ...ITEM, valorNovo: Number.MIN_SAFE_INTEGER })).toBeDefined();
  });

  test('coerência a_definir: situação e problema andam juntos', () => {
    expect(guardas.itemSimulacao(A_DEFINIR)?.situacao).toBe('a_definir');
    expect(guardas.itemSimulacao({ ...A_DEFINIR, problema: null })).toBeUndefined();
    expect(guardas.itemSimulacao({ ...A_DEFINIR, problema: 'sem_alteracao' })).toBeUndefined();
    expect(guardas.itemSimulacao({ ...ITEM, problema: 'a_definir' })).toBeUndefined();
  });

  test('coerência acima_10000_pb: só em pontos-base', () => {
    expect(
      guardas.itemSimulacao({ ...ITEM, valorNovo: 10400, problema: 'acima_10000_pb' }),
    ).toBeUndefined();
    const cancelamentoPb = { ...ITEM, componente: 'cancelamento', unidade: 'pontos_base' };
    expect(
      guardas.itemSimulacao({ ...cancelamentoPb, valorNovo: 10400, problema: 'acima_10000_pb' }),
    ).toBeDefined();
  });

  test('coerência sem_alteracao: valor novo igual ao atual (0015:277)', () => {
    expect(guardas.itemSimulacao({ ...ITEM, problema: 'sem_alteracao' })).toBeUndefined();
    // Valor 0 definido com qualquer percentual: 0 → 0.
    expect(
      guardas.itemSimulacao({ ...ITEM, valorAtual: 0, valorNovo: 0, problema: 'sem_alteracao' }),
    ).toBeDefined();
  });

  test.each([
    ['problema desconhecido', 'problema', 'outro'],
    ['problema ausente', 'problema', undefined],
    ['situação desconhecida', 'situacao', 'vigente'],
    ['valor atual negativo', 'valorAtual', -1],
    ['valor atual nulo', 'valorAtual', null],
    ['valor novo nulo', 'valorNovo', null],
    ['valor com fração', 'valorNovo', 10400.5],
    ['valor em texto', 'valorAtual', '8000'],
    ['valor fora do inteiro seguro', 'valorNovo', Number.MAX_SAFE_INTEGER + 1],
    ['unidade desconhecida', 'unidade', 'reais'],
    ['componente desconhecido', 'componente', 'taxa'],
    ['UF minúscula', 'uf', 'sp'],
    ['id fora do formato', 'regraId', 'regra-1'],
    ['tipo fora do formato', 'tipoParceiro', 'Mecânica'],
    ['início sem fuso', 'inicioVigencia', '2026-12-01T09:00:00'],
    ['fim inválido', 'fimVigencia', 'amanhã'],
    ['fim ausente', 'fimVigencia', undefined],
  ])('item com %s: inválido (e invalida a simulação)', (_nome, campo, valor) => {
    const item = com(ITEM, campo, valor);
    expect(guardas.itemSimulacao(item)).toBeUndefined();
    expect(
      guardas.simulacaoReajuste({ limiteVariacaoBp: 2000, itens: [ITEM, item] }),
    ).toBeUndefined();
  });
});
