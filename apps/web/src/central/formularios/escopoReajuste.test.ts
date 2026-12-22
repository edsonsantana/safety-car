import { describe, expect, test } from 'vitest';
import { REGIOES_FICTICIAS } from '../../testes/central.ts';
import type { CorpoSimulacaoReajuste, EscopoReajuste } from '../api/tipos.ts';
import { descreverEscopo } from '../formatacao.ts';
import {
  alternarComponente,
  alternarItem,
  alternarPontosBase,
  chaveDoCorpo,
  COMPONENTES_PADRAO,
  destinoDoPedido,
  escopoDoCorpo,
  FORMULARIO_INICIAL,
  type FormularioReajuste,
  formularioParaUrl,
  lerFormularioDaUrl,
  MENSAGEM_FORMULARIO,
  TEXTO_AJUSTE_PONTOS_BASE,
  urlDoFormulario,
  validarFormulario,
} from './escopoReajuste.ts';

const com = (parcial: Partial<FormularioReajuste>): FormularioReajuste => ({
  ...FORMULARIO_INICIAL,
  percentual: '5,5',
  ...parcial,
});

/** O corpo de um formulário válido (falha o teste se não for). */
function corpo(f: FormularioReajuste): CorpoSimulacaoReajuste {
  const v = validarFormulario(f);
  if (!v.ok) throw new Error(`formulário inválido: ${JSON.stringify(v.erros)}`);
  return v.corpo;
}

describe('padrão (D2)', () => {
  test('todos os tipos, serviços e UFs, com a nacional; Base, Por km, Mínimo e Cancelamento', () => {
    expect(FORMULARIO_INICIAL).toEqual({
      percentual: '',
      tipos: { todos: true, escolhidos: [] },
      servicos: { todos: true, escolhidos: [] },
      incluiNacional: true,
      todasUfs: true,
      ufs: [],
      regioes: [],
      componentes: ['base', 'por_km', 'minimo', 'cancelamento'],
      incluiPontosBase: false,
    });
    expect(COMPONENTES_PADRAO).not.toContain('nao_comparecimento');
    expect(COMPONENTES_PADRAO).not.toContain('comissao_plataforma');
  });
});

describe('validarFormulario e o corpo do POST', () => {
  test('padrão: sem chave de "todos" e sem null', () => {
    const c = corpo(com({}));
    expect(c).toEqual({
      percentualBp: 550,
      incluiNacional: true,
      componentes: ['base', 'por_km', 'minimo', 'cancelamento'],
      incluiPontosBase: false,
    });
    for (const chave of ['tiposParceiro', 'servicos', 'ufs', 'regioes'])
      expect(chave in c).toBe(false);
    expect(JSON.stringify(c)).not.toContain('null');
  });

  test('escolhidos: listas sem repetição e ordenadas; regiões enviadas como vieram (D3)', () => {
    const c = corpo(
      com({
        tipos: { todos: false, escolhidos: ['mecanica', 'guincho', 'mecanica'] },
        servicos: { todos: false, escolhidos: ['pneu', 'bateria'] },
        incluiNacional: false,
        todasUfs: false,
        ufs: ['SP', 'BA'],
        regioes: ['sul'],
        componentes: ['minimo', 'base'],
      }),
    );
    expect(c).toEqual({
      percentualBp: 550,
      tiposParceiro: ['guincho', 'mecanica'],
      servicos: ['bateria', 'pneu'],
      ufs: ['BA', 'SP'],
      regioes: ['sul'],
      incluiNacional: false,
      componentes: ['base', 'minimo'],
      incluiPontosBase: false,
    });
  });

  test('só regiões (sem UF) ou só UFs: a outra chave fica ausente', () => {
    const soRegiao = corpo(com({ todasUfs: false, regioes: ['nordeste'] }));
    expect(soRegiao.regioes).toEqual(['nordeste']);
    expect('ufs' in soRegiao).toBe(false);
    const soUf = corpo(com({ todasUfs: false, ufs: ['RJ'] }));
    expect('regioes' in soUf).toBe(false);
  });

  test('"todas as UFs" ignora UFs e regiões marcadas antes', () => {
    const c = corpo(com({ todasUfs: true, ufs: ['SP'], regioes: ['sul'] }));
    expect('ufs' in c).toBe(false);
    expect('regioes' in c).toBe(false);
  });

  test('erros por campo, todos de uma vez', () => {
    const v = validarFormulario(
      com({
        percentual: '0',
        tipos: { todos: false, escolhidos: [] },
        servicos: { todos: false, escolhidos: [] },
        todasUfs: false,
        componentes: [],
      }),
    );
    expect(v).toEqual({
      ok: false,
      erros: {
        percentual: 'zero',
        tipos: 'tipos_vazio',
        servicos: 'servicos_vazio',
        abrangencia: 'abrangencia_vazia',
        componentes: 'componentes_vazio',
      },
    });
  });

  test('só a regra nacional (sem UF nem região) não existe na API (D1): erro', () => {
    const v = validarFormulario(com({ incluiNacional: true, todasUfs: false }));
    expect(v.ok ? undefined : v.erros.abrangencia).toBe('abrangencia_vazia');
  });

  test('comissão sem pontos-base: erro (defesa além das alternâncias)', () => {
    const v = validarFormulario(com({ componentes: ['comissao_plataforma'] }));
    expect(v.ok ? undefined : v.erros.componentes).toBe('comissao_sem_pontos_base');
  });

  test('mensagens: uma por erro, sem código', () => {
    for (const texto of Object.values(MENSAGEM_FORMULARIO)) expect(texto).not.toMatch(/_/);
  });
});

describe('comissão ↔ pontos-base (D2)', () => {
  test('marcar a comissão marca os pontos-base, com o texto do ajuste', () => {
    const r = alternarComponente(FORMULARIO_INICIAL, 'comissao_plataforma', true);
    expect(r.formulario.incluiPontosBase).toBe(true);
    expect(r.formulario.componentes).toEqual([
      'base',
      'por_km',
      'minimo',
      'cancelamento',
      'comissao_plataforma',
    ]);
    expect(r.ajuste).toBe('pontos_base_incluidos');
  });

  test('marcar a comissão com os pontos-base já marcados: sem ajuste', () => {
    const f = { ...FORMULARIO_INICIAL, incluiPontosBase: true };
    expect(alternarComponente(f, 'comissao_plataforma', true).ajuste).toBeUndefined();
  });

  test('desmarcar os pontos-base tira a comissão, com o texto do ajuste', () => {
    const marcada = alternarComponente(FORMULARIO_INICIAL, 'comissao_plataforma', true).formulario;
    const r = alternarPontosBase(marcada, false);
    expect(r.formulario.incluiPontosBase).toBe(false);
    expect(r.formulario.componentes).not.toContain('comissao_plataforma');
    expect(r.ajuste).toBe('comissao_retirada');
  });

  test('desmarcar os pontos-base sem comissão, ou marcá-los: sem ajuste', () => {
    expect(alternarPontosBase(FORMULARIO_INICIAL, false).ajuste).toBeUndefined();
    const r = alternarPontosBase(FORMULARIO_INICIAL, true);
    expect(r.formulario.incluiPontosBase).toBe(true);
    expect(r.ajuste).toBeUndefined();
  });

  test('desmarcar a comissão não mexe nos pontos-base; outros componentes, na ordem fixa', () => {
    const f = { ...FORMULARIO_INICIAL, incluiPontosBase: true, componentes: [] };
    const marcada = alternarComponente(f, 'comissao_plataforma', true).formulario;
    const desmarcada = alternarComponente(marcada, 'comissao_plataforma', false).formulario;
    expect(desmarcada.incluiPontosBase).toBe(true);
    const ordem = alternarComponente(
      alternarComponente(f, 'minimo', true).formulario,
      'base',
      true,
    ).formulario;
    expect(ordem.componentes).toEqual(['base', 'minimo']);
  });

  test('textos visíveis dos ajustes, sem código', () => {
    for (const t of Object.values(TEXTO_AJUSTE_PONTOS_BASE)) expect(t).not.toMatch(/_/);
  });

  test('alternarItem: sem repetir', () => {
    expect(alternarItem(['a'], 'a', true)).toEqual(['a']);
    expect(alternarItem(['a', 'b'], 'a', false)).toEqual(['b']);
  });
});

describe('chaveDoCorpo', () => {
  test('a mesma escolha em outra ordem dá a mesma chave', () => {
    const a: CorpoSimulacaoReajuste = {
      percentualBp: 550,
      tiposParceiro: ['mecanica', 'guincho'],
      ufs: ['SP', 'BA'],
      incluiNacional: true,
      componentes: ['minimo', 'base'],
      incluiPontosBase: false,
    };
    const b: CorpoSimulacaoReajuste = {
      incluiPontosBase: false,
      componentes: ['base', 'minimo'],
      incluiNacional: true,
      ufs: ['BA', 'SP'],
      tiposParceiro: ['guincho', 'mecanica'],
      percentualBp: 550,
    };
    expect(chaveDoCorpo(a)).toBe(chaveDoCorpo(b));
  });

  test.each([
    ['percentual', { percentualBp: 551 }],
    ['tipos', { tiposParceiro: ['guincho'] }],
    ['serviços', { servicos: ['pneu'] }],
    ['UFs', { ufs: ['SP'] }],
    ['regiões', { regioes: ['sul'] }],
    ['nacional', { incluiNacional: false }],
    ['componentes', { componentes: ['base'] as CorpoSimulacaoReajuste['componentes'] }],
    ['pontos-base', { incluiPontosBase: true }],
  ])('mudar %s muda a chave', (_nome, troca) => {
    const base = corpo(com({}));
    expect(chaveDoCorpo({ ...base, ...troca })).not.toBe(chaveDoCorpo(base));
  });

  test('lista ausente ("todos") é diferente de qualquer lista', () => {
    const base = corpo(com({}));
    expect(chaveDoCorpo(base)).not.toBe(
      chaveDoCorpo({ ...base, tiposParceiro: ['guincho', 'mecanica', 'chaveiro', 'seguros'] }),
    );
  });
});

describe('URL (D4: pronta, ainda não ligada)', () => {
  test('padrão: só o que não é "todos"', () => {
    expect(formularioParaUrl(com({}))).toBe(
      'bp=550&nacional=1&componentes=base%2Cpor_km%2Cminimo%2Ccancelamento&pb=0',
    );
  });

  test('ida e volta: o formulário volta igual (listas ordenadas, percentual canônico)', () => {
    const f = com({
      percentual: '-3,50',
      tipos: { todos: false, escolhidos: ['mecanica', 'guincho'] },
      servicos: { todos: false, escolhidos: ['bateria'] },
      incluiNacional: false,
      todasUfs: false,
      ufs: ['SP', 'BA'],
      regioes: ['sul'],
      componentes: ['base', 'comissao_plataforma'],
      incluiPontosBase: true,
    });
    const volta = lerFormularioDaUrl(new URLSearchParams(formularioParaUrl(f)));
    expect(volta).toEqual({
      ...f,
      percentual: '-3,5',
      tipos: { todos: false, escolhidos: ['guincho', 'mecanica'] },
      ufs: ['BA', 'SP'],
    });
    expect(chaveDoCorpo(corpo(volta))).toBe(chaveDoCorpo(corpo(f)));
  });

  test('percentual inválido não vai para a URL; vazio volta ""', () => {
    expect(formularioParaUrl(com({ percentual: 'abc' }))).not.toContain('bp=');
    expect(lerFormularioDaUrl(new URLSearchParams('')).percentual).toBe('');
  });

  test('URL vazia: o padrão', () => {
    expect(lerFormularioDaUrl(new URLSearchParams(''))).toEqual(FORMULARIO_INICIAL);
  });

  test.each([
    ['bp fora da faixa', 'bp=5001', { percentual: '' }],
    ['bp com fração', 'bp=5.5', { percentual: '' }],
    ['bp zero', 'bp=0', { percentual: '' }],
    ['tipo desconhecido', 'tipos=foguete', { tipos: { todos: true, escolhidos: [] } }],
    [
      'serviço desconhecido mantém os válidos',
      'servicos=pneu,xx',
      {
        servicos: { todos: false, escolhidos: ['pneu'] },
      },
    ],
    ['UF minúscula', 'ufs=sp', { todasUfs: true, ufs: [] }],
    ['região fora do formato', 'regioes=Sul', { todasUfs: true, regioes: [] }],
    ['componente desconhecido', 'componentes=taxa', { componentes: [...COMPONENTES_PADRAO] }],
    ['nacional inválido', 'nacional=talvez', { incluiNacional: true }],
    [
      'comissão sem pontos-base sai',
      'componentes=base,comissao_plataforma&pb=0',
      {
        componentes: ['base'],
        incluiPontosBase: false,
      },
    ],
  ])('%s: ignorado (padrão)', (_nome, query, esperado) => {
    expect(lerFormularioDaUrl(new URLSearchParams(query))).toEqual({
      ...FORMULARIO_INICIAL,
      ...esperado,
    });
  });

  test('nunca leva texto livre: só bp, listas de códigos e 0/1', () => {
    const url = formularioParaUrl(
      com({ tipos: { todos: false, escolhidos: ['guincho'] }, todasUfs: false, ufs: ['SP'] }),
    );
    expect([...new URLSearchParams(url).keys()]).toEqual([
      'bp',
      'tipos',
      'nacional',
      'ufs',
      'componentes',
      'pb',
    ]);
  });
});

describe('escopoDoCorpo (9-3b): o escopo como o banco GRAVA (0019:71-80 e 225)', () => {
  const BASE: CorpoSimulacaoReajuste = {
    percentualBp: 550,
    incluiNacional: true,
    componentes: ['base', 'minimo'],
    incluiPontosBase: false,
  };
  /** O que o detalhe do lote gravado mostraria (o banco grava as UFs já expandidas). */
  const gravado = (parcial: Partial<EscopoReajuste>): EscopoReajuste => ({
    tiposParceiro: null,
    servicos: null,
    ufs: null,
    regioes: null,
    incluiNacional: true,
    componentes: ['base', 'minimo'],
    incluiPontosBase: false,
    ...parcial,
  });
  const descrever = (corpo: CorpoSimulacaoReajuste) => {
    const escopo = escopoDoCorpo(corpo, REGIOES_FICTICIAS);
    if (escopo === undefined) throw new Error('escopo sem descrição');
    return descreverEscopo(escopo);
  };

  test('só regiões: só as UFs delas (nunca "todas as UFs"), com as regiões informadas', () => {
    const corpo = { ...BASE, regioes: ['sul'] };
    expect(escopoDoCorpo(corpo, REGIOES_FICTICIAS)).toEqual(
      gravado({ ufs: ['PR', 'RS', 'SC'], regioes: ['sul'] }),
    );
    expect(descrever(corpo)).toEqual(
      descreverEscopo(gravado({ ufs: ['PR', 'RS', 'SC'], regioes: ['sul'] })),
    );
    expect(descrever(corpo).find((l) => l.rotulo === 'Abrangência')?.texto).toBe(
      'Regra nacional + UFs: PR, RS, SC (regiões: Sul)',
    );
  });

  test('UFs mais regiões: união ordenada, sem repetir', () => {
    const corpo = {
      ...BASE,
      incluiNacional: false,
      ufs: ['SP', 'BA', 'RS'],
      regioes: ['sul', 'centro_oeste'],
    };
    const esperado = gravado({
      incluiNacional: false,
      ufs: ['BA', 'DF', 'GO', 'MS', 'MT', 'PR', 'RS', 'SC', 'SP'],
      regioes: ['sul', 'centro_oeste'],
    });
    expect(escopoDoCorpo(corpo, REGIOES_FICTICIAS)).toEqual(esperado);
    expect(descrever(corpo)).toEqual(descreverEscopo(esperado));
  });

  test('UFs e regiões ausentes: "Todas as UFs com regra própria"', () => {
    expect(escopoDoCorpo(BASE, REGIOES_FICTICIAS)).toEqual(gravado({}));
    expect(descrever(BASE).find((l) => l.rotulo === 'Abrangência')?.texto).toBe(
      'Regra nacional + todas as UFs com regra própria',
    );
    expect(
      descrever({ ...BASE, incluiNacional: false }).find((l) => l.rotulo === 'Abrangência')?.texto,
    ).toBe('Todas as UFs com regra própria');
  });

  test('só UFs: como vieram; tipos, serviços e componentes como o detalhe mostra', () => {
    const corpo: CorpoSimulacaoReajuste = {
      ...BASE,
      tiposParceiro: ['guincho'],
      servicos: ['guincho_leve'],
      ufs: ['MG', 'SP'],
      componentes: ['minimo', 'base'],
      incluiPontosBase: true,
    };
    const esperado = gravado({
      tiposParceiro: ['guincho'],
      servicos: ['guincho_leve'],
      ufs: ['MG', 'SP'],
      incluiPontosBase: true,
    });
    expect(escopoDoCorpo(corpo, REGIOES_FICTICIAS)).toEqual(esperado);
    expect(descrever(corpo)).toEqual(descreverEscopo(esperado));
  });

  test('região fora da lista carregada: sem descrição', () => {
    expect(escopoDoCorpo({ ...BASE, regioes: ['atlantida'] }, REGIOES_FICTICIAS)).toBeUndefined();
    expect(escopoDoCorpo({ ...BASE, regioes: ['sul'] }, [])).toBeUndefined();
  });
});

describe('URL espelhada (D10) e destino do redirect (9-3b)', () => {
  test('formulário igual ao inicial: URL limpa', () => {
    expect(urlDoFormulario(FORMULARIO_INICIAL)).toBe('');
    // Percentual que não vale não vai para a URL: continua "inicial".
    expect(urlDoFormulario({ ...FORMULARIO_INICIAL, percentual: 'abc' })).toBe('');
  });

  test('qualquer diferença: a query canônica', () => {
    expect(urlDoFormulario(com({}))).toBe(formularioParaUrl(com({})));
    expect(urlDoFormulario({ ...FORMULARIO_INICIAL, incluiNacional: false })).toContain(
      'nacional=0',
    );
  });

  test('destino: a página com o escopo e retomar=pedir_reajuste, sem texto livre', () => {
    const destino = destinoDoPedido('/central/reajustes/novo', com({}));
    expect(destino).toBe(
      '/central/reajustes/novo?bp=550&nacional=1&componentes=base%2Cpor_km%2Cminimo%2Ccancelamento&pb=0&retomar=pedir_reajuste',
    );
    const p = new URLSearchParams(destino.split('?')[1]);
    expect([...p.keys()]).toEqual(['bp', 'nacional', 'componentes', 'pb', 'retomar']);
    expect(lerFormularioDaUrl(p)).toEqual({ ...com({}), percentual: '5,5' });
  });
});
