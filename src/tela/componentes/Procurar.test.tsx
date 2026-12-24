// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { telas } from '../../modulos/telas';
import { ProvedorAvisos } from './Avisos';
import { Dialogo } from './Dialogo';
import { Procurar } from './Procurar';

const chamar = vi.fn((nome: string, entrada: { texto?: string; codigo?: string }): Promise<unknown> => {
  const valor =
    nome === 'comum.pecas.porCodigo' ? (entrada.codigo === '2000000000459' ? { produtoId: 6 } : null)
    : nome === 'estoque.produtos.listar' ? (entrada.texto?.startsWith('ca') ? Array.from({ length: 9 }, (_, i) => ({ id: i + 1, nome: `Calça ${i + 1}`, referencia: 'R', precoMinCentavos: 100, disponivel: 2 })) : [])
    : entrada.texto?.startsWith('ca') ? [{ id: 3, nome: 'Carla', telefone: null, dividaCentavos: 0 }] : [];
  return Promise.resolve({ ok: true, valor });
});
const naTela = vi.fn();

function Prova({ comDialogo = false }: { comDialogo?: boolean }) {
  const [aberta, setAberta] = useState(false);
  return (
    <>
      <p data-testid="lugar">{useLocation().pathname}</p>
      <input aria-label="Peça" />
      {comDialogo && <Dialogo titulo="Receber" aoFechar={() => undefined}><button>Voltar</button></Dialogo>}
      <Procurar telas={telas} aberta={aberta} aoMudar={setAberta} />
    </>
  );
}
const abrir = (comDialogo = false) => {
  render(<ProvedorAvisos><MemoryRouter><Prova comDialogo={comDialogo} /></MemoryRouter></ProvedorAvisos>);
  screen.getByLabelText('Peça').focus();
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'k', ctrlKey: true });
};
const campo = () => screen.getByRole('combobox', { name: 'Tela, produto ou cliente' });
const lugar = () => screen.getByTestId('lugar').textContent;

beforeEach(() => {
  chamar.mockClear();
  naTela.mockClear();
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
  Object.defineProperty(window, 'loja', { configurable: true, value: { chamar, ouvir: () => () => undefined } });
});

describe('busca com Ctrl+K', () => {
  it('junta telas, produtos e clientes, no máximo 5 de cada, e as setas com Enter abrem', async () => {
    abrir();
    await userEvent.type(campo(), 'ca');
    const produtos = await screen.findByRole('group', { name: 'Produtos' });
    expect(within(produtos).getAllByRole('option')).toHaveLength(5);
    expect(within(screen.getByRole('group', { name: 'Clientes' })).getAllByRole('option')).toHaveLength(1);
    const nasTelas = within(screen.getByRole('group', { name: 'Telas' })).getAllByRole('option').map((o) => o.textContent);
    expect(nasTelas).toContain('Caixa do dia');
    await userEvent.keyboard('{ArrowUp}{Enter}'); // para cima, do primeiro, vai ao último
    expect(lugar()).toBe('/vendas/clientes/3');
    expect(screen.queryByRole('combobox', { name: 'Tela, produto ou cliente' })).toBeNull();
  });

  it('o leitor leva à peça sem esperar a lista; código desconhecido avisa e a leitura seguinte entra no lugar', async () => {
    abrir();
    await userEvent.type(campo(), '9999999999999{Enter}');
    expect((await screen.findByRole('alert')).textContent).toContain('não está cadastrado');
    await userEvent.keyboard('2000000000459{Enter}');
    await waitFor(() => { expect(lugar()).toBe('/estoque/consulta/6'); });
  });

  it('não abre por cima de outro diálogo', () => {
    abrir(true);
    expect(screen.queryByRole('combobox', { name: 'Tela, produto ou cliente' })).toBeNull();
  });

  it('Esc fecha e devolve o foco; as teclas não chegam à tela de trás', async () => {
    window.addEventListener('keydown', naTela);
    abrir();
    naTela.mockClear();
    await userEvent.keyboard('{F9}');
    expect(naTela).not.toHaveBeenCalled();
    window.removeEventListener('keydown', naTela);
    act(() => { screen.getByRole('dialog').dispatchEvent(new Event('cancel', { cancelable: true })); });
    await waitFor(() => { expect(document.activeElement).toBe(screen.getByLabelText('Peça')); });
  });
});
