// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useLeitorNaQuantidade } from './leitor-na-quantidade';

const naTela = vi.fn();
const naJanela = vi.fn();
const gravar = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
});

function Campo({ rotulo, modo, inicial }: { rotulo: string; modo: 'numeric' | 'decimal' | 'text'; inicial: string }) {
  const [valor, setValor] = useState(inicial);
  return (
    <input
      aria-label={rotulo}
      inputMode={modo}
      value={valor}
      onChange={(e) => {
        setValor(e.target.value);
      }}
    />
  );
}
function Tela() {
  useLeitorNaQuantidade(naTela);
  useLeitorNaQuantidade(naJanela, 'janela');
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        gravar();
      }}
    >
      <Campo rotulo="Quantidade" modo="numeric" inicial="3" />
      <Campo rotulo="Custo" modo="decimal" inicial="10" />
      <Campo rotulo="Observação" modo="text" inicial="" />
      <dialog open>
        <Campo rotulo="Entregou" modo="decimal" inicial="50" />
      </dialog>
      <button type="submit">Gravar</button>
    </form>
  );
}
const campo = (rotulo: string) => screen.getByLabelText<HTMLInputElement>(rotulo);
const digitar = async (rotulo: string, teclas: string) => {
  render(<Tela />);
  campo(rotulo).focus();
  await userEvent.keyboard(teclas);
};

it.each([
  ['Quantidade', '3', naTela, naJanela],
  ['Custo', '10', naTela, naJanela],
  ['Entregou', '50', naJanela, naTela],
])('código lido em %s volta o campo ao que era, não grava e vai só para quem cuida dele', async (rotulo, antes, certo, outro) => {
  await digitar(rotulo, '2000000000015{Enter}');
  expect(campo(rotulo).value).toBe(antes);
  expect(certo).toHaveBeenCalledExactlyOnceWith('2000000000015');
  expect(outro).not.toHaveBeenCalled();
  expect(gravar).not.toHaveBeenCalled();
});

it.each([
  ['Quantidade', '12', '312'],
  ['Custo', '123456', '10123456'],
  ['Observação', '2000000000015', '2000000000015'],
])('número digitado em %s continua sendo o que a pessoa escreveu, e o Enter grava', async (rotulo, digitado, fica) => {
  await digitar(rotulo, `${digitado}{Enter}`);
  expect(campo(rotulo).value).toBe(fica);
  expect(naTela).not.toHaveBeenCalled();
  expect(gravar).toHaveBeenCalledOnce();
});
