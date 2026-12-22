import { render, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { AVISO_MOTIVO, TEXTO_ERRO_MOTIVO } from '../../formularios/motivo.ts';
import { CampoMotivo } from './CampoMotivo.tsx';

// O campo Motivo comum; rótulo, aviso e textos de erro opcionais desde a 9-3b. Tudo fictício.
describe('CampoMotivo', () => {
  test('padrão: "Motivo", o aviso de dado pessoal, o contador e o erro do catálogo', () => {
    render(<CampoMotivo valor="  abc  " aoMudar={vi.fn()} erro="motivo_curto" />);
    const campo = screen.getByRole('textbox', { name: 'Motivo' });
    expect(screen.getByText(AVISO_MOTIVO)).toBeVisible();
    expect(AVISO_MOTIVO).toBe(
      'O motivo vai para o histórico e para a auditoria. Não escreva dado pessoal: nome, e-mail, CPF ou telefone.',
    );
    expect(campo).toHaveAccessibleDescription(
      `${AVISO_MOTIVO} 3 de 500 caracteres (mínimo 10). ${TEXTO_ERRO_MOTIVO.motivo_curto}`,
    );
    expect(campo).toHaveAttribute('aria-invalid', 'true');
  });

  test('rótulo, aviso e textos de erro próprios', () => {
    render(
      <CampoMotivo
        valor="😀abc"
        aoMudar={vi.fn()}
        erro="motivo_curto"
        rotulo="Motivo da exceção"
        aviso="Aviso fictício da exceção."
        textosErro={{
          motivo_curto: 'Exceção curta (fictício).',
          motivo_longo: 'Exceção longa (fictício).',
          motivo_invalido: 'Exceção inválida (fictício).',
        }}
      />,
    );
    const campo = screen.getByRole('textbox', { name: 'Motivo da exceção' });
    // Code points: o emoji conta 1.
    expect(campo).toHaveAccessibleDescription(
      'Aviso fictício da exceção. 4 de 500 caracteres (mínimo 10). Exceção curta (fictício).',
    );
    expect(screen.queryByText(AVISO_MOTIVO)).not.toBeInTheDocument();
  });
});
