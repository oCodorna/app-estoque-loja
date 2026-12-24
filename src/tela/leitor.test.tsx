// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it } from 'vitest';
import { useLeitorNaTela } from './leitor';

function Tela({ janela = false }: { janela?: boolean }) {
  const leitor = useLeitorNaTela<HTMLDivElement>();
  return (
    <>
      <input aria-label="Observação" />
      <select aria-label="Vendedor" />
      <input type="checkbox" aria-label="Marcar" />
      <button type="button">Botão</button>
      <div ref={leitor}>
        <input aria-label="Peça" />
      </div>
      <dialog open={janela}>
        <button type="button">Sim</button>
      </dialog>
    </>
  );
}
const peca = () => screen.getByLabelText<HTMLInputElement>('Peça');
beforeEach(() => {
  document.body.focus();
});

it.each(['Botão', 'Marcar', null])('leitura com o cursor em %s vai inteira para o campo da peça', async (onde) => {
  render(<Tela />);
  if (onde) (screen.queryByText(onde) ?? screen.getByLabelText(onde)).focus();
  await userEvent.keyboard('2000000000015');
  expect(peca().value).toBe('2000000000015');
});

it('não tira o cursor de quem está num campo, nem atende atalho', async () => {
  render(<Tela />);
  const observacao = screen.getByLabelText<HTMLInputElement>('Observação');
  observacao.focus();
  await userEvent.keyboard('123');
  expect([observacao.value, peca().value]).toEqual(['123', '']);
  screen.getByLabelText('Vendedor').focus();
  await userEvent.keyboard('1');
  expect(document.activeElement).toBe(screen.getByLabelText('Vendedor'));
  screen.getByText('Botão').focus();
  await userEvent.keyboard('{Control>}c{/Control}{Enter}');
  expect(document.activeElement).toBe(screen.getByText('Botão'));
});

it('com janela aberta não faz nada; depois de fechada, volta a valer', async () => {
  const { rerender } = render(<Tela janela />);
  screen.getByText('Sim').focus();
  await userEvent.keyboard('123');
  expect(peca().value).toBe('');
  rerender(<Tela />);
  await userEvent.keyboard('456');
  expect(peca().value).toBe('456');
});
