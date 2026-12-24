// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { passarTempo } from '../../testes/relogio-dos-eventos';
import { ProvedorAvisos } from './componentes';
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
  render(<Tela />, { wrapper: ProvedorAvisos });
  campo(rotulo).focus();
  // "|" é a pausa entre a pessoa digitar e passar o leitor.
  for (const [i, parte] of teclas.split('|').entries()) {
    if (i > 0) passarTempo(150);
    await userEvent.keyboard(parte);
  }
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

it.each([
  ['Quantidade', '{Control>}a{/Control}3|2000000000015{Enter}', '3', naTela],
  ['Quantidade', '{Backspace}12|7891234567895{Enter}', '12', naTela],
  ['Quantidade', '{Backspace}0|2000000000015{Enter}', '0', naTela],
  ['Custo', '{Backspace}{Backspace}25,90|2000000000015{Enter}', '25,90', naTela],
  ['Entregou', '{Backspace}{Backspace}100|2000000000015{Enter}', '100', naJanela],
])('digitou em %s e passou o leitor em seguida (%s): fica o digitado e o código vai inteiro', async (rotulo, teclas, fica, ler) => {
  await digitar(rotulo, teclas);
  expect(campo(rotulo).value).toBe(fica);
  expect(ler).toHaveBeenCalledExactlyOnceWith(teclas.replace(/.*\||\{Enter\}/g, ''));
  expect(gravar).not.toHaveBeenCalled();
  expect(screen.queryByRole('alert')).toBeNull();
});

it.each([
  ['código de outro tipo', '{Backspace}5|12345678{Enter}', '512345678'],
  ['código comprido lido de uma vez, com o fim parecido com um código de barras', '32000000000015{Enter}', '32000000000015'],
])('sem certeza (%s): o campo volta ao que era e o aviso conta', async (_caso, teclas, lido) => {
  await digitar('Quantidade', teclas);
  expect(naTela).toHaveBeenCalledExactlyOnceWith(lido);
  const valor = teclas.startsWith('{Backspace}') ? '' : '3';
  expect(campo('Quantidade').value).toBe(valor);
  expect((await screen.findByRole('alert')).textContent).toContain(valor === '' ? 'voltou a ficar em branco' : 'voltou a ser 3');
});
