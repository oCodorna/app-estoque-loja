// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import type { Ponte } from '../../compartilhado/ponte';
import { ProvedorAvisos } from './Avisos';
import { BuscaPeca } from './Buscas';

const recusada = vi.fn();
function Tela() {
  const [aberta, setAberta] = useState<string | null>(null);
  return (
    <>
      <BuscaPeca
        aoEscolher={(p) => {
          if (aberta) recusada(p.descricao);
          else setAberta(p.descricao);
        }}
      />
      {aberta && <p>Aberta: {aberta}</p>}
    </>
  );
}

it('computador lento: a segunda leitura já encontra a tela que a primeira abriu, e não toma o lugar dela', async () => {
  /** A resposta da segunda chega assim que a tela muda, antes de qualquer outra coisa. */
  const telaMudou = () =>
    new Promise<void>((ok) => {
      const olho = new MutationObserver(() => { conferir(); });
      const conferir = () => {
        if (!screen.queryByText(/^Aberta/)) return;
        olho.disconnect();
        ok();
      };
      olho.observe(document.body, { childList: true, subtree: true });
      conferir();
    });
  window.loja = {
    ouvir: () => () => undefined,
    chamar: vi.fn<Ponte['chamar']>(async (_nome, entrada) => {
      const { codigo } = entrada as { codigo: string };
      if (codigo === '2222222222222') await telaMudou();
      return { ok: true, valor: { descricao: codigo === '2222222222222' ? 'Blusa' : 'Calça' } } as never;
    }),
  };
  render(<ProvedorAvisos><Tela /></ProvedorAvisos>);
  const campo = screen.getByLabelText('Peça');
  for (const codigo of ['1111111111111', '2222222222222']) {
    fireEvent.change(campo, { target: { value: codigo } });
    fireEvent.keyDown(campo, { key: 'Enter' });
  }
  await vi.waitFor(() => { expect(recusada).toHaveBeenCalledExactlyOnceWith('Blusa'); });
  expect(screen.getByText('Aberta: Calça')).toBeTruthy();
});
