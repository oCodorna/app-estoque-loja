// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Ponte } from '../../../compartilhado/ponte';
import { ProvedorAvisos } from '../../../tela/componentes';
import type { ItemCadastro } from '../contrato';
import { TelaCores } from './TelaCores';
import { TelaTamanhos } from './TelaTamanhos';

vi.setConfig({ testTimeout: 30_000 }); // a VPS é compartilhada e o jsdom é lento
let tamanhos: ItemCadastro[];
beforeEach(() => {
  tamanhos = ['Único', 'P', 'M', 'G'].map((nome, i) => ({ id: i + 1, nome, ativo: true, produtos: i }));
  window.loja = {
    ouvir: () => () => undefined,
    chamar: vi.fn<Ponte['chamar']>(async (nome, entrada) => {
      if (nome === 'cadastros.tamanhos.ordenar') {
        tamanhos = (entrada as { ids: number[] }).ids.flatMap((id) => tamanhos.filter((t) => t.id === id));
      }
      const valor = nome === 'cadastros.cores.listar' ? [{ id: 1, nome: 'Única', ativo: true, produtos: 1, hex: null }, { id: 2, nome: 'Azul', ativo: true, produtos: 3, hex: '#0000ff' }] : tamanhos;
      return { ok: true, valor } as never;
    }),
  };
});
const abrir = (tela: React.ReactNode) => render(<ProvedorAvisos><MemoryRouter>{tela}</MemoryRouter></ProvedorAvisos>);
const fita = () => within(screen.getByRole('list', { name: 'Como fica na grade' })).getAllByRole('listitem').map((i) => i.textContent);

it('mudar a ordem: a fita acompanha e o foco segue o tamanho até a ponta', async () => {
  abrir(<TelaTamanhos />);
  (await screen.findByRole('button', { name: 'Descer P' })).focus();
  expect(fita()).toEqual(['P', 'M', 'G']);
  await userEvent.keyboard('{Enter}');
  await waitFor(() => { expect(fita()).toEqual(['M', 'P', 'G']); });
  await waitFor(() => { expect(document.activeElement?.getAttribute('aria-label')).toBe('Descer P'); });
  await userEvent.keyboard('{Enter}');
  await waitFor(() => { expect(fita()).toEqual(['M', 'G', 'P']); });
  // Não desce mais: o foco passa para o outro botão, em vez de se perder.
  await waitFor(() => { expect(document.activeElement?.getAttribute('aria-label')).toBe('Subir P'); });
});

it('Editar abre o cadastro da linha; o item do programa não tem esse botão', async () => {
  abrir(<TelaCores />);
  await userEvent.click(await screen.findByRole('button', { name: 'Editar Azul' }));
  expect(screen.getByLabelText<HTMLInputElement>('Nome').value).toBe('Azul');
  expect(screen.queryByRole('button', { name: 'Editar Única' })).toBeNull();
});
