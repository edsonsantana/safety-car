import { describe, expect, test } from 'vitest';
import { REAJUSTE_FICTICIO, uuidFicticio } from '../../testes/central.ts';
import type { ReajusteResumo } from '../api/tipos.ts';
import { lerRetomada } from '../componentes/acao/useRetomada.ts';
import {
  avisoDaAprovacao,
  CIENCIA_APROVACAO,
  DECISOES_REAJUSTE,
  decisoesDoLote,
  ehDecisaoReajuste,
  ehDesatualizadoNaDecisao,
  sucessoDaAprovacao,
  TEXTOS_DECISAO_REAJUSTE,
} from './decisaoReajuste.ts';

const EU = uuidFicticio(0xe0);
const OUTRO = REAJUSTE_FICTICIO.solicitadoPor;
const APROVAR = 'aprovar_reajuste_taxa';
const SOLICITAR = 'solicitar_reajuste_taxa';
/** Lote em aberto de OUTRA pessoa, pedido depois da 0019 (percentual e limite). */
const LOTE: ReajusteResumo & { limiteBpNaCriacao: number | null } = {
  ...REAJUSTE_FICTICIO,
  limiteBpNaCriacao: 2000,
};

const ver = (
  permissoes: string[],
  parcial: Partial<typeof LOTE> = {},
  eu: string | undefined = EU,
) => decisoesDoLote({ ...LOTE, ...parcial }, { operadorId: eu, permissoes });

describe('decisões do lote: quem vê qual botão (D12, D17)', () => {
  test('com aprovar_reajuste_taxa, no lote de outra pessoa: as três', () => {
    expect(ver([APROVAR])).toEqual({
      visiveis: ['aprovar_reajuste', 'rejeitar_reajuste', 'cancelar_reajuste'],
      ehSolicitante: false,
      loteAntigo: false,
    });
  });

  test('só com solicitar_reajuste_taxa, no lote de outra pessoa: nada (o banco daria SC016)', () => {
    expect(ver([SOLICITAR]).visiveis).toEqual([]);
  });

  test('o próprio pedido (UUID em outra caixa): só cancelar, com qualquer das duas (SC017)', () => {
    for (const permissoes of [[SOLICITAR], [APROVAR], [SOLICITAR, APROVAR]]) {
      expect(ver(permissoes, { solicitadoPor: EU.toUpperCase() })).toEqual({
        visiveis: ['cancelar_reajuste'],
        ehSolicitante: true,
        loteAntigo: false,
      });
    }
    // Sem nenhuma das duas: nada, nem no próprio pedido.
    expect(ver(['administrar_parametros'], { solicitadoPor: EU }).visiveis).toEqual([]);
  });

  test('lote antigo (sem percentual ou sem limite): sem aprovar; rejeitar e cancelar ficam (D17)', () => {
    for (const parcial of [{ percentualBp: null }, { limiteBpNaCriacao: null }]) {
      expect(ver([APROVAR], parcial)).toEqual({
        visiveis: ['rejeitar_reajuste', 'cancelar_reajuste'],
        ehSolicitante: false,
        loteAntigo: true,
      });
    }
  });

  test('lote decidido: nada, para ninguém; sem operadorId (sessão sem /eu): não é o solicitante', () => {
    for (const situacao of ['aprovado', 'rejeitado', 'cancelado'] as const) {
      expect(ver([APROVAR, SOLICITAR], { situacao }).visiveis).toEqual([]);
    }
    expect(ver([APROVAR], { solicitadoPor: OUTRO }, undefined).ehSolicitante).toBe(false);
  });
});

describe('textos e retomada', () => {
  test('as três decisões são ações retomáveis sem valor e conhecidas pelo guarda', () => {
    for (const d of DECISOES_REAJUSTE) {
      expect(ehDecisaoReajuste(d)).toBe(true);
      expect(lerRetomada(d)).toEqual({ acao: d, valor: null });
      expect(TEXTOS_DECISAO_REAJUSTE[d].titulo).not.toMatch(/_/);
    }
    expect(ehDecisaoReajuste('aprovar_parametro')).toBe(false);
    expect(ehDecisaoReajuste('pedir_reajuste')).toBe(false);
  });

  test('rejeitar e cancelar dizem que as tarifas não mudaram', () => {
    expect(TEXTOS_DECISAO_REAJUSTE.rejeitar_reajuste.sucesso).toMatch(/As tarifas não mudaram\.$/);
    expect(TEXTOS_DECISAO_REAJUSTE.cancelar_reajuste.sucesso).toMatch(/As tarifas não mudaram\.$/);
  });
});

describe('tela desatualizada na decisão (D15)', () => {
  test('ja_decidido e o resultado ambíguo recarregam; as recusas e o 403 ficam no painel', () => {
    for (const codigo of ['ja_decidido', 'rede', 'tempo_esgotado', 'resposta_invalida']) {
      expect(ehDesatualizadoNaDecisao({ status: null, codigo })).toBe(true);
    }
    for (const codigo of [
      'acao_sobre_si_mesmo',
      'acesso_negado',
      'valor_a_definir',
      'escopo_vazio',
      'regra_futura',
      'nada_a_alterar',
      'dados_invalidos',
      'tente_novamente',
      'otp_recente_exigido',
    ]) {
      expect(ehDesatualizadoNaDecisao({ status: 409, codigo })).toBe(false);
    }
  });
});

describe('aviso e sucesso da aprovação (texto da 9-4c)', () => {
  test('N regras recebem nova versão; M mudam de valor (nunca "todas as tarifas mudam")', () => {
    const [primeiro, ...resto] = avisoDaAprovacao(4, 3);
    expect(primeiro).toBe('4 regras do escopo recebem nova versão agora; 3 mudam de valor.');
    expect(resto.join(' ')).toMatch(/Não há aprovação parcial\./);
    expect(avisoDaAprovacao(4, 3).join(' ')).not.toMatch(/tarifas mudam|todas as/);
  });

  test('aviso e "Entendo": a tela não desfaz; a correção é um novo reajuste', () => {
    const correcao = 'Esta tela não desfaz a aprovação; a correção é um novo reajuste.';
    expect(avisoDaAprovacao(4, 3).at(-1)).toMatch(new RegExp(`${correcao}$`));
    expect(CIENCIA_APROVACAO).toMatch(new RegExp(`${correcao}$`));
    for (const texto of [...avisoDaAprovacao(4, 3), CIENCIA_APROVACAO]) {
      expect(texto).not.toMatch(/só se corrige|só outro reajuste desfaz/);
    }
  });

  test('singular e nenhuma', () => {
    expect(avisoDaAprovacao(1, 1)[0]).toBe(
      '1 regra do escopo recebe nova versão agora; 1 muda de valor.',
    );
    expect(avisoDaAprovacao(2, 0)[0]).toBe(
      '2 regras do escopo recebem nova versão agora; nenhuma muda de valor.',
    );
  });

  test('sucesso com o que a API devolveu, sem motivo', () => {
    const aprovacao = {
      id: LOTE.id,
      regrasAfetadas: 4,
      inicioEfetivo: '2026-12-01T11:00:00.000Z',
      regras: [],
    };
    expect(sucessoDaAprovacao(aprovacao)).toMatch(
      /^Reajuste aprovado: 4 regras receberam nova versão, valendo desde \d{2}\/12\/2026 \d{2}:\d{2}\.$/,
    );
    expect(sucessoDaAprovacao({ ...aprovacao, regrasAfetadas: 1 })).toMatch(
      /^Reajuste aprovado: 1 regra recebeu nova versão,/,
    );
  });
});
