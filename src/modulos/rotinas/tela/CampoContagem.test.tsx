// @vitest-environment jsdom
import { cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CampoContagem } from './CampoContagem';

const aoMudar = vi.fn();
const aoLerCodigo = vi.fn();
let relogio = 1000;
const campo = () => screen.getByLabelText<HTMLInputElement>('Quantas');
/** O intervalo entre as teclas é dado aqui, para a máquina lenta não mudar o resultado. */
const enviar = (evento: Event) => {
  Object.defineProperty(evento, 'timeStamp', { value: relogio });
  return fireEvent(campo(), evento);
};
const digitar = (texto: string, intervalo: number) => {
  for (const c of texto) {
    relogio += intervalo;
    enviar(createEvent.change(campo(), { target: { value: campo().value + c } }));
  }
};
/** Devolve se o Enter seguiu adiante e grava o formulário. */
const enter = (intervalo: number) => {
  relogio += intervalo;
  return enviar(createEvent.keyDown(campo(), { key: 'Enter' }));
};

beforeEach(() => {
  vi.clearAllMocks();
  relogio += 10_000;
  render(<CampoContagem rotulo="Quantas" nome="quantidade" ajuda="" valor={null} aoMudar={aoMudar} aoLerCodigo={aoLerCodigo} />);
});
afterEach(cleanup);

it('quantidade digitada por gente passa', () => {
  digitar('120', 120);
  expect(enter(200)).toBe(true);
  expect(aoMudar).toHaveBeenLastCalledWith(120);
  expect(aoLerCodigo).not.toHaveBeenCalled();
});

it.each([['código inteiro', '2000000000015', 5], ['pedaço do código', '015', 5], ['código em leitor lento', '2000000000015', 80]])(
  '%s nunca vira quantidade',
  (_nome, codigo, intervalo) => {
    digitar(codigo, intervalo);
    expect(enter(intervalo)).toBe(false);
    expect(aoMudar).toHaveBeenLastCalledWith(null);
    expect(aoLerCodigo).toHaveBeenCalledTimes(1);
  },
);

it('leitura depois de digitar mantém o que foi digitado', () => {
  digitar('12', 150);
  relogio += 1000;
  digitar('2000000000015', 5);
  expect(enter(5)).toBe(false);
  expect(aoMudar).toHaveBeenLastCalledWith(12);
  expect(campo().value).toBe('12');
});

it('leitor que não manda Enter: ao sair do campo o código também é desfeito', () => {
  digitar('2000000000015', 5);
  fireEvent.blur(campo());
  expect(aoMudar).toHaveBeenLastCalledWith(null);
  expect(aoLerCodigo).toHaveBeenCalledTimes(1);
});
