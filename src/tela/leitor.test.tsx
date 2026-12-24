// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { passarTempo } from '../../testes/relogio-dos-eventos';
import { useLeitorNaTela } from './leitor';

const lidos: string[] = [];
const gravar = vi.fn();
beforeEach(() => {
  lidos.length = 0;
  gravar.mockClear();
});

function Tela({ janela = false }: { janela?: boolean }) {
  const leitor = useLeitorNaTela<HTMLDivElement>();
  const [observacao, setObservacao] = useState('');
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        gravar();
      }}
    >
      <input
        type="text"
        aria-label="Observação"
        value={observacao}
        onChange={(e) => {
          setObservacao(e.target.value);
        }}
      />
      <select aria-label="Vendedor">
        <option value="v">Vera</option>
        <option value="2">2x</option>
      </select>
      <input type="checkbox" aria-label="Marcar" />
      <button type="button">Botão</button>
      <div ref={leitor}>
        <input
          type="text"
          aria-label="Peça"
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            lidos.push(e.currentTarget.value);
          }}
        />
      </div>
      <dialog open={janela}>
        <button type="button">Sim</button>
      </dialog>
      <button type="submit">Gravar</button>
    </form>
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

it('numa lista de escolha, a leitura vai inteira para o campo da peça e a escolha volta a ser a de antes', async () => {
  render(<Tela />);
  const vendedor = screen.getByLabelText<HTMLSelectElement>('Vendedor');
  vendedor.focus();
  await userEvent.keyboard('2');
  fireEvent.change(vendedor, { target: { value: '2' } }); // o navegador procura a opção pelo que se digita
  await userEvent.keyboard('000000000015');
  expect([peca().value, vendedor.value]).toEqual(['2000000000015', 'v']);
  expect(document.activeElement).toBe(peca());
});

it('numa lista de escolha, número digitado pela pessoa continua escolhendo a opção', async () => {
  render(<Tela />);
  const vendedor = screen.getByLabelText('Vendedor');
  vendedor.focus();
  for (const tecla of '12121212') {
    passarTempo(1500);
    await userEvent.keyboard(tecla);
  }
  expect(document.activeElement).toBe(vendedor);
  expect(peca().value).toBe('');
});

it('leitura com o cursor num texto: o texto volta ao que era, a peça é lida e nada é gravado', async () => {
  render(<Tela />);
  const observacao = screen.getByLabelText<HTMLInputElement>('Observação');
  await userEvent.type(observacao, 'para a filha ');
  await userEvent.keyboard('2000000000022{Enter}');
  expect(observacao.value).toBe('para a filha ');
  expect(lidos).toEqual(['2000000000022']);
  expect(document.activeElement).toBe(peca());
  expect(gravar).not.toHaveBeenCalled();
});

it.each([
  ['telefone digitado', '11987654321', 150],
  ['chave da nota, passada no leitor', '35261212345678000199550010000012341000012345', 0],
  ['número curto', '1234567', 0],
])('%s fica no texto, e o Enter continua valendo', async (_, numeros, pausa) => {
  render(<Tela />);
  const observacao = screen.getByLabelText<HTMLInputElement>('Observação');
  observacao.focus();
  for (const tecla of numeros) {
    passarTempo(pausa);
    await userEvent.keyboard(tecla);
  }
  await userEvent.keyboard('{Enter}');
  expect(observacao.value).toBe(numeros);
  expect(lidos).toEqual([]);
  expect(gravar).toHaveBeenCalledTimes(1);
});
