import { describe, expect, test } from 'vitest';
import { type EscopoReajuste, PROBLEMAS_SIMULACAO } from './api/tipos.ts';
import {
  abrangenciaDaRegra,
  loteNaFrase,
  percentualDoLote,
  descreverEscopo,
  formatarCentavos,
  formatarPontosBase,
  formatarValorParametro,
  formatarValorRegra,
  NOMES_COMPONENTE,
  nomeDaRegiao,
  nomeDoComponente,
  nomeDoParametro,
  nomeDoServico,
  nomeDoTipoParceiro,
  ROTULO_PROBLEMA_SIMULACAO,
  ROTULO_SITUACAO_REAJUSTE,
} from './formatacao.ts';

describe('problemas da simulação (etapa 9-2b)', () => {
  test('um texto por problema, nos termos decididos, sem código', () => {
    expect(Object.keys(ROTULO_PROBLEMA_SIMULACAO)).toEqual([...PROBLEMAS_SIMULACAO]);
    expect(ROTULO_PROBLEMA_SIMULACAO).toEqual({
      a_definir: 'Valor ainda a definir',
      regra_futura: 'Há uma versão futura agendada',
      termina_antes_do_inicio: 'A regra deixa de valer antes de o reajuste começar',
      negativo: 'O valor ficaria negativo',
      zeraria: 'O valor ficaria zero',
      acima_10000_pb: 'O valor passaria de 100%',
      sem_alteracao: 'O valor não muda (arredondamento)',
    });
    for (const texto of Object.values(ROTULO_PROBLEMA_SIMULACAO)) expect(texto).not.toMatch(/_/);
  });
});

describe('formatarValorParametro (texto decimal → tela, sem number)', () => {
  test.each([
    ['20', 'percentual', '20%'],
    ['20.5', 'percentual', '20,5%'],
    ['20.50', 'percentual', '20,5%'],
    ['20.00', 'percentual', '20%'],
    ['0.25', 'percentual', '0,25%'],
    ['-1.5', 'percentual', '-1,5%'],
    ['30', 'dias', '30 dias'],
    ['1', 'dias', '1 dia'],
    ['1.000', 'dias', '1 dia'],
    // Além da precisão de um double: o texto fica exato.
    ['123456789.123456', 'percentual', '123456789,123456%'],
    ['9007199254740993', 'dias', '9007199254740993 dias'],
  ] as const)('%s (%s) → %s', (valor, tipo, esperado) => {
    expect(formatarValorParametro(valor, tipo)).toBe(esperado);
  });

  test('texto fora do formato fica como veio (a guarda já o recusaria)', () => {
    expect(formatarValorParametro('1e2', 'dias')).toBe('1e2');
  });
});

describe('nomeDoParametro', () => {
  test('nomes curtos dos conhecidos; chave nova aparece pela chave', () => {
    expect(nomeDoParametro('limite_variacao_reajuste')).toBe('Limite de variação do reajuste');
    expect(nomeDoParametro('alerta_documento_dias')).toBe('Alerta de vencimento de documento');
    expect(nomeDoParametro('parametro_novo')).toBe('parametro_novo');
    expect(nomeDoParametro('constructor')).toBe('constructor');
  });
});

describe('formatarPontosBase (inteiro → percentual, sem float)', () => {
  test.each([
    [1000, false, '10%'],
    [1050, false, '10,5%'],
    [1025, false, '10,25%'],
    [25, false, '0,25%'],
    [1, false, '0,01%'],
    [0, false, '0%'],
    [5000, false, '50%'],
    [-300, false, '-3%'],
    [-5000, false, '-50%'],
    [-1, false, '-0,01%'],
    [10000, false, '100%'],
    [1000, true, '+10%'],
    [-250, true, '-2,5%'],
    [0, true, '0%'],
    // Um inteiro seguro grande sai exato.
    [9007199254740991, false, '90071992547409,91%'],
  ])('%i (com sinal: %s) → %s', (bp, comSinal, esperado) => {
    expect(formatarPontosBase(bp, comSinal)).toBe(esperado);
  });

  test.each([10.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])(
    'não inteiro seguro (%s): "—"',
    (bp) => {
      expect(formatarPontosBase(bp)).toBe('—');
    },
  );
});

describe('formatarCentavos e formatarValorRegra', () => {
  test.each([
    [0, 'R$ 0,00'],
    [5, 'R$ 0,05'],
    [99, 'R$ 0,99'],
    [100, 'R$ 1,00'],
    [15000, 'R$ 150,00'],
    [150000, 'R$ 1.500,00'],
    [100000000, 'R$ 1.000.000,00'],
    [-100, '-R$ 1,00'],
    [9007199254740991, 'R$ 90.071.992.547.409,91'],
  ])('%i centavos → %s', (centavos, esperado) => {
    expect(formatarCentavos(centavos)).toBe(esperado);
  });

  test('fração não vira dinheiro: "—"', () => {
    expect(formatarCentavos(1.5)).toBe('—');
    expect(formatarValorRegra(1.5, 'centavos_por_km')).toBe('—');
  });

  test('por unidade da regra', () => {
    expect(formatarValorRegra(15000, 'centavos')).toBe('R$ 150,00');
    expect(formatarValorRegra(450, 'centavos_por_km')).toBe('R$ 4,50/km');
    expect(formatarValorRegra(1500, 'pontos_base')).toBe('15%');
  });
});

describe('nomes do reajuste', () => {
  test('situações: os mesmos textos dos pedidos', () => {
    expect(ROTULO_SITUACAO_REAJUSTE).toEqual({
      solicitado: 'Em aberto',
      aprovado: 'Aprovado',
      rejeitado: 'Rejeitado',
      cancelado: 'Cancelado',
    });
  });

  test('componentes: os nomes aprovados, numa constante única', () => {
    expect(Object.values(NOMES_COMPONENTE)).toEqual([
      'Base',
      'Por km',
      'Mínimo',
      'Cancelamento',
      'Não comparecimento',
      'Comissão da plataforma',
    ]);
    expect(nomeDoComponente('comissao_plataforma')).toBe('Comissão da plataforma');
  });

  test('tipos, serviços e regiões pelos catálogos; código novo aparece como veio', () => {
    expect(nomeDoTipoParceiro('mecanica')).toBe('Mecânica');
    expect(nomeDoServico('bateria')).toBe('Carga e troca de bateria');
    expect(nomeDaRegiao('centro_oeste')).toBe('Centro-Oeste');
    for (const nome of [nomeDoTipoParceiro, nomeDoServico, nomeDaRegiao, nomeDoComponente]) {
      expect(nome('codigo_novo')).toBe('codigo_novo');
      expect(nome('constructor')).toBe('constructor');
    }
  });
});

describe('descreverEscopo', () => {
  const BASE: EscopoReajuste = {
    tiposParceiro: null,
    servicos: null,
    ufs: null,
    regioes: null,
    incluiNacional: false,
    componentes: ['base', 'por_km'],
    incluiPontosBase: false,
  };
  const texto = (escopo: EscopoReajuste) =>
    Object.fromEntries(descreverEscopo(escopo).map(({ rotulo, texto }) => [rotulo, texto]));

  test('listas nulas: "Todos"; UFs nulas: todas as com regra própria', () => {
    expect(texto(BASE)).toEqual({
      'Tipos de parceiro': 'Todos',
      Serviços: 'Todos',
      Abrangência: 'Todas as UFs com regra própria',
      Componentes: 'Base, Por km',
    });
  });

  test('nacional com todas as UFs, nomes dos catálogos e pontos-base', () => {
    expect(
      texto({
        ...BASE,
        tiposParceiro: ['guincho'],
        servicos: ['guincho_leve', 'servico_novo'],
        incluiNacional: true,
        componentes: ['base', 'comissao_plataforma'],
        incluiPontosBase: true,
      }),
    ).toEqual({
      'Tipos de parceiro': 'Guincho',
      Serviços: 'Guincho leve, servico_novo',
      Abrangência: 'Regra nacional + todas as UFs com regra própria',
      Componentes: 'Base, Comissão da plataforma; inclui valores em pontos-base',
    });
  });

  test('UFs escolhidas e regiões (que o banco já expandiu em UFs)', () => {
    expect(texto({ ...BASE, ufs: ['SP', 'MG'] })['Abrangência']).toBe('UFs: SP, MG');
    expect(
      texto({ ...BASE, incluiNacional: true, ufs: ['ES', 'MG', 'RJ', 'SP'], regioes: ['sudeste'] })[
        'Abrangência'
      ],
    ).toBe('Regra nacional + UFs: ES, MG, RJ, SP (regiões: Sudeste)');
  });

  test('listas vazias: "Nenhum"/"Nenhuma", nunca "Todos"', () => {
    expect(texto({ ...BASE, tiposParceiro: [], ufs: [] })).toMatchObject({
      'Tipos de parceiro': 'Nenhum',
      Abrangência: 'Nenhuma',
    });
  });
});

describe('abrangenciaDaRegra', () => {
  test('UF nula é a regra nacional; UF aparece como veio', () => {
    expect(abrangenciaDaRegra(null)).toBe('Nacional');
    expect(abrangenciaDaRegra('SP')).toBe('SP');
  });
});

describe('percentualDoLote e loteNaFrase', () => {
  test('com percentual: sempre com sinal; lote antigo: por extenso', () => {
    expect(percentualDoLote(1000)).toBe('+10%');
    expect(percentualDoLote(-300)).toBe('-3%');
    expect(percentualDoLote(null)).toBe('Lote antigo, sem percentual');
    expect(loteNaFrase(525)).toBe('o reajuste de +5,25%');
    expect(loteNaFrase(null)).toBe('o lote antigo, sem percentual,');
  });
});
