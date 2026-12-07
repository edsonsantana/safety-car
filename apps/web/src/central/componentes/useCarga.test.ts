import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import type { Resultado } from '../api/cliente.ts';
import { useCarga } from './useCarga.ts';

// Recarga silenciosa (etapa 8b): "tentar de novo" na mesma chave mantém os dados anteriores.
function controlado() {
  const pendentes: ((r: Resultado<string>) => void)[] = [];
  const carregar = vi.fn<(sinal: AbortSignal) => Promise<Resultado<string>>>(
    () =>
      new Promise((r) => {
        pendentes.push(r);
      }),
  );
  const responder = (valor: string) => {
    act(() => {
      pendentes.shift()?.({ ok: true, valor });
    });
  };
  return { carregar, responder };
}

describe('useCarga', () => {
  test('sem a opção: "tentar de novo" volta a "carregando"', async () => {
    const { carregar, responder } = controlado();
    const { result } = renderHook(() => useCarga('a', carregar));
    responder('primeiro');
    await waitFor(() => {
      expect(result.current.estado).toEqual({ tipo: 'pronto', valor: 'primeiro' });
    });
    act(() => {
      result.current.tentarDeNovo();
    });
    expect(result.current.estado).toEqual({ tipo: 'carregando' });
  });

  test('manterNaRecarga: os dados anteriores ficam até a resposta nova', async () => {
    const { carregar, responder } = controlado();
    const { result } = renderHook(() => useCarga('a', carregar, { manterNaRecarga: true }));
    expect(result.current.estado).toEqual({ tipo: 'carregando' });
    responder('primeiro');
    await waitFor(() => {
      expect(result.current.estado).toEqual({ tipo: 'pronto', valor: 'primeiro' });
    });
    act(() => {
      result.current.tentarDeNovo();
    });
    expect(result.current.estado).toEqual({ tipo: 'pronto', valor: 'primeiro' });
    await waitFor(() => {
      expect(carregar).toHaveBeenCalledTimes(2);
    });
    responder('segundo');
    await waitFor(() => {
      expect(result.current.estado).toEqual({ tipo: 'pronto', valor: 'segundo' });
    });
  });

  test('manterNaRecarga: trocar de chave mostra "carregando"', async () => {
    const { carregar, responder } = controlado();
    const { result, rerender } = renderHook(
      ({ chave }) => useCarga(chave, carregar, { manterNaRecarga: true }),
      { initialProps: { chave: 'a' } },
    );
    responder('de a');
    await waitFor(() => {
      expect(result.current.estado.tipo).toBe('pronto');
    });
    rerender({ chave: 'b' });
    expect(result.current.estado).toEqual({ tipo: 'carregando' });
  });

  test('manterNaRecarga: depois de um erro, repetir mostra "carregando"', async () => {
    const carregar = vi
      .fn<(sinal: AbortSignal) => Promise<Resultado<string>>>()
      .mockResolvedValueOnce({ ok: false, erro: { status: 503, codigo: 'servico_indisponivel' } })
      .mockReturnValue(new Promise(() => undefined));
    const { result } = renderHook(() => useCarga('a', carregar, { manterNaRecarga: true }));
    await waitFor(() => {
      expect(result.current.estado.tipo).toBe('erro');
    });
    act(() => {
      result.current.tentarDeNovo();
    });
    expect(result.current.estado).toEqual({ tipo: 'carregando' });
  });
});
