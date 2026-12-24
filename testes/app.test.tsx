// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { plataformaFalsa } from './apoio';
import type { Eventos, NomeEvento } from '../src/compartilhado/ponte';
import { criarAplicacao, type Aplicacao } from '../src/principal/aplicacao';
import { App } from '../src/tela/App';

vi.setConfig({ testTimeout: 40_000 });
let raiz: string;
let momento: string;
let app: Aplicacao;
const ouvintes = new Map<string, Set<(dados: never) => void>>();
const emitir = <E extends NomeEvento>(evento: E, dados: Eventos[E]) => {
  act(() => {
    ouvintes.get(evento)?.forEach((f) => {
      f(dados as never);
    });
  });
};

beforeEach(async () => {
  raiz = mkdtempSync(join(tmpdir(), 'app-teste-'));
  momento = '2026-12-23 10:00:00';
  ouvintes.clear();
  app = await criarAplicacao({
    pastaDados: join(raiz, 'dados'), pastaBackup: join(raiz, 'copias'), versao: '0', plataforma: plataformaFalsa(), agora: () => momento,
    aoMudarRelogio: (s) => {
      emitir('relogio:situacao', s);
    },
  });
  window.loja = {
    chamar: (nome, entrada) => app.executar(nome, entrada),
    ouvir: (evento, fn) => {
      const lista = ouvintes.get(evento) ?? new Set();
      ouvintes.set(evento, lista.add(fn as (dados: never) => void));
      return () => lista.delete(fn as (dados: never) => void);
    },
  };
  window.location.hash = '#/configuracoes/loja';
});
afterEach(() => {
  app.gerente.fechar();
  rmSync(raiz, { recursive: true, force: true });
});
const nome = () => screen.findByLabelText<HTMLInputElement>('Nome da loja');

describe('programa aberto', () => {
  it('desistir de fechar não perde o que estava digitado', async () => {
    render(<App />);
    await userEvent.type(await nome(), ' da Ana');
    emitir('programa:fechando', true);
    expect(screen.getByText(/Guardando a cópia de segurança/)).toBeTruthy();
    emitir('programa:fechando', false);
    expect(screen.queryByText(/Guardando a cópia de segurança/)).toBeNull();
    expect((await nome()).value).toBe('Minha loja da Ana');
  });

  it('o relógio mudou com o programa em uso: avisa por cima, sem perder o digitado', async () => {
    render(<App />);
    await userEvent.type(await nome(), ' da Ana');
    momento = '2015-01-01 00:10:00';
    act(() => {
      app.relogio.conferir();
    });
    expect((await screen.findByRole('dialog')).textContent).toMatch(/01\/01\/2015 00:10.*23\/12\/2026 10:00/);
    await userEvent.click(screen.getByRole('button', { name: 'Já acertei o relógio' }));
    expect(await screen.findByText(/ainda não combina/)).toBeTruthy();
    momento = '2026-12-23 10:01:00';
    await userEvent.click(screen.getByRole('button', { name: 'Já acertei o relógio' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect((await nome()).value).toBe('Minha loja da Ana');
  });

  it('abriu com data suspeita: as telas esperam a resposta, e confirmar libera', async () => {
    momento = '2027-06-01 08:00:00';
    render(<App />);
    const certa = await screen.findByRole('button', { name: 'A data 01/06/2027 está certa' });
    expect(screen.queryByRole('navigation')).toBeNull();
    await userEvent.click(certa);
    expect(await nome()).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

it('o limite do desconto alto muda em Dados da loja', async () => {
  render(<App />);
  const campo = await screen.findByLabelText<HTMLInputElement>('Desconto alto: acima de (%)');
  expect(campo.value).toBe('10');
  await userEvent.clear(campo);
  await userEvent.type(campo, '15');
  await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
  await waitFor(() => {
    expect(app.ctx.banco.valor("SELECT valor FROM configuracoes WHERE chave = 'vendas.desconto_maximo_pontos'")).toBe('1500');
  });
});

it.each([
  ['Prazo para troca (dias)', '30'],
  ['Prazo da condicional (dias)', '3'],
  ['Máximo de parcelas no fiado', '6'],
  ['Peça parada depois de (dias)', '90'],
  ['Desconto alto: acima de (%)', '10'],
])('leitor em "%s", em Dados da loja: o campo volta ao que era, nada é gravado e a tela avisa', async (rotulo, antes) => {
  render(<App />);
  const campo = await screen.findByLabelText<HTMLInputElement>(rotulo);
  await userEvent.type(campo, '2000000000015{Enter}');
  expect(await screen.findByText(/O código lido não entrou/)).toBeTruthy();
  expect(campo.value).toBe(antes);
  expect(screen.queryByText('Dados da loja salvos.')).toBeNull();
  expect(app.ctx.banco.valor("SELECT COUNT(*) FROM configuracoes WHERE chave LIKE '%prazo%' OR chave LIKE 'crediario%'")).toBe(0);
});

it('valor grande demais em Dados da loja: a frase aparece no campo e nada é gravado', async () => {
  render(<App />);
  const campo = await screen.findByLabelText<HTMLInputElement>('Prazo para troca (dias)');
  await userEvent.clear(campo);
  await userEvent.type(campo, '366{Enter}');
  expect(await screen.findByText('Informe até 365 dias.')).toBeTruthy();
  expect(campo.getAttribute('aria-invalid')).toBe('true');
  expect(screen.queryByText('Dados da loja salvos.')).toBeNull();
});
