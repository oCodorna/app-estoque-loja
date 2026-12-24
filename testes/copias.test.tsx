// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, symlinkSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { criarPeca, plataformaFalsa } from './apoio';
import { criarAplicacao, type Aplicacao } from '../src/principal/aplicacao';
import { App } from '../src/tela/App';

vi.setConfig({ testTimeout: 40_000 });
let raiz: string;
let app: Aplicacao;
let momento: string;
let escolhe: string;
const abrir = () =>
  criarAplicacao({
    pastaDados: join(raiz, 'dados'), pastaBackup: join(raiz, 'copias'), versao: '0', agora: () => momento,
    plataforma: plataformaFalsa({ escolherPasta: async () => join(raiz, escolhe) }),
    outrosLugares: (p) => ['E', 'F'].map((l) => join(raiz, l)).filter((x) => x !== p),
  });

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  raiz = mkdtempSync(join(tmpdir(), 'copias-teste-'));
  momento = '2026-12-23 10:00:00';
  escolhe = 'pendrive';
  app = await abrir();
  window.loja = { chamar: (nome, entrada) => app.executar(nome, entrada), ouvir: () => () => true };
  window.location.hash = '#/configuracoes/backup';
});
afterEach(async () => {
  app.gerente.fechar();
  // Uma cópia ainda pode estar terminando de gravar no pendrive: sem travar o programa, apaga quando ela acabar.
  await rm(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  vi.restoreAllMocks();
});
const clicar = async (nome: string) => userEvent.click(await screen.findByRole('button', { name: nome }));

it('mostra o arquivo que não deu para ler, junto das cópias boas', async () => {
  await app.backup.copiar('manual');
  symlinkSync(join(raiz, 'nao-existe'), join(raiz, 'copias', 'estoque-2026-12-20_180000-diario.db'));
  render(<App />);
  expect(await screen.findByText(/Não deu para ler este arquivo.*estoque-2026-12-20/)).toBeTruthy();
  expect(screen.getByRole('button', { name: /Restaurar cópia de 23\/12\/2026/ })).toBeTruthy();
});

it('a lista inteira falhou: a tela diz o erro', async () => {
  window.loja = {
    ouvir: () => () => true,
    chamar: async (nome, entrada) =>
      nome === 'configuracoes.backup.listar'
        ? { ok: false, erro: { codigo: 'disco', mensagem: 'O pendrive falhou.' } }
        : app.executar(nome, entrada),
  };
  render(<App />);
  expect(await screen.findByText(/Não deu para ler a lista de cópias\. O pendrive falhou\./)).toBeTruthy();
});

it('computador novo: escolher o pendrive com cópias oferece restaurar; cancelar não grava nada nele', async () => {
  mkdirSync(join(raiz, 'pendrive'));
  criarPeca(app.ctx, { nome: 'Saia', saldo: 5 });
  await app.backup.adicionarPasta(join(raiz, 'pendrive'));
  app.gerente.fechar();
  for (const p of ['dados', 'copias']) rmSync(join(raiz, p), { recursive: true });
  momento = '2026-12-23 12:00:00';
  app = await abrir();
  const antes = readdirSync(join(raiz, 'pendrive'));

  render(<App />);
  await clicar('Adicionar pendrive ou pasta');
  expect((await screen.findByRole('button', { name: 'Restaurar esta cópia' })).className).toContain('botao-principal');
  await clicar('Cancelar');
  await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
  expect(readdirSync(join(raiz, 'pendrive'))).toEqual(antes);
  expect(app.backup.situacao().pastasExtras).toEqual([]);

  await clicar('Adicionar pendrive ou pasta');
  await clicar('Restaurar esta cópia');
  await waitFor(() => { expect(app.backup.situacao().pastasExtras).toEqual([join(raiz, 'pendrive')]); }, { timeout: 10_000 });
  expect(app.ctx.banco.valor('SELECT nome FROM produtos')).toBe('Saia');
});

it('computador novo com a data atrasada: avisa da data junto da oferta', async () => {
  mkdirSync(join(raiz, 'pendrive'));
  criarPeca(app.ctx, { nome: 'Saia', saldo: 5 });
  await app.backup.adicionarPasta(join(raiz, 'pendrive'));
  app.gerente.fechar();
  for (const p of ['dados', 'copias']) rmSync(join(raiz, p), { recursive: true });
  momento = '2026-11-23 12:00:00';
  app = await abrir();
  render(<App />);
  await clicar('Adicionar pendrive ou pasta');
  await screen.findByRole('button', { name: 'Restaurar esta cópia' });
  expect(screen.getByRole('dialog').textContent).toMatch(/data depois de hoje\. Confira a data do computador: ele está marcando 23\/11\/2026/);
});

it('cópias mais velhas de outra loja: mostra as duas datas e não oferece restaurar', async () => {
  mkdirSync(join(raiz, 'pendrive'));
  criarPeca(app.ctx, { nome: 'Saia', saldo: 5 });
  await app.backup.adicionarPasta(join(raiz, 'pendrive'));
  app.gerente.fechar();
  for (const p of ['dados', 'copias']) rmSync(join(raiz, p), { recursive: true });
  momento = '2026-12-26 12:00:00';
  app = await abrir();
  criarPeca(app.ctx, { nome: 'Calça', saldo: 5 });

  render(<App />);
  await clicar('Adicionar pendrive ou pasta');
  const usar = await screen.findByRole('button', { name: 'Usar assim mesmo' });
  expect(usar.className).toContain('botao-principal');
  const texto = screen.getByRole('dialog').textContent;
  expect(texto).toMatch(/23\/12\/2026.*26\/12\/2026/);
  expect(screen.queryByRole('button', { name: 'Restaurar esta cópia' })).toBeNull();
  await userEvent.click(usar);
  await waitFor(() => { expect(app.backup.situacao().pastasExtras).toEqual([join(raiz, 'pendrive')]); });
  expect(app.ctx.banco.valor('SELECT nome FROM produtos')).toBe('Calça');
});

it('cópia mais nova de outra loja: restaurar não é o principal e pede confirmação', async () => {
  criarPeca(app.ctx, { nome: 'Teste' });
  const dados = window.loja;
  const copia = { caminho: join(raiz, 'x.db'), pasta: join(raiz, 'pendrive'), criadaEm: '2026-12-22 18:00:00', tipo: 'diario', tamanhoBytes: 1 };
  const chamadas: string[] = [];
  window.loja = {
    ouvir: () => () => true,
    chamar: async (nome, entrada) => {
      chamadas.push(nome);
      if (nome !== 'configuracoes.backup.adicionarPasta') return dados.chamar(nome, entrada);
      const outraLoja = { copia, copiaAte: '2026-12-22 17:00:00', dadosAte: '2026-12-01 09:00:00', podeRestaurar: true };
      return { ok: true, valor: { ...app.backup.situacao(), outraLoja } };
    },
  };
  render(<App />);
  await clicar('Adicionar pendrive ou pasta');
  const botao = await screen.findByRole('button', { name: 'Restaurar esta cópia' });
  expect(botao.className).not.toContain('botao-principal');
  await userEvent.click(botao);
  await screen.findByRole('button', { name: 'Restaurar cópia' });
  await clicar('Voltar');
  expect(chamadas).not.toContain('configuracoes.backup.restaurar');
});

it('cópia com data no futuro aparece marcada', async () => {
  momento = '2027-01-24 09:00:00';
  await app.backup.copiar('manual');
  momento = '2026-12-23 10:00:00';
  render(<App />);
  expect(await screen.findByText(/24\/01\/2027.*\(data errada\)/)).toBeTruthy();
});

it('muitas cópias: mostra as mais novas e o resto num clique', async () => {
  for (let i = 0; i < 7; i += 1) {
    momento = `2026-12-23 1${i}:00:00`;
    await app.backup.copiar('manual');
  }
  render(<App />);
  await screen.findByRole('button', { name: /Restaurar cópia de 23\/12\/2026 16:00/ });
  expect(screen.queryByRole('button', { name: /Restaurar cópia de 23\/12\/2026 10:00/ })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: /^Mostrar mais/ }));
  expect(screen.getByRole('button', { name: /Restaurar cópia de 23\/12\/2026 10:00/ })).toBeTruthy();
});

describe('pendrives que mudam de letra', () => {
  const pendrive = async (letra: string) => {
    mkdirSync(join(raiz, letra));
    await app.backup.adicionarPasta(join(raiz, letra));
  };
  const mudar = (de: string, para: string) => { renameSync(join(raiz, de), join(raiz, para)); };
  const vender = (dia: string) => {
    momento = `2026-12-${dia} 18:00:00`;
    criarPeca(app.ctx, { nome: `Dia ${dia}`, saldo: 1 });
    return app.backup.copiar('fechamento');
  };
  const recebeu = (letra: string, dia: string) => readdirSync(join(raiz, letra)).includes(`estoque-2026-12-${dia}_180000-fechamento.db`);
  /** As linhas dos pendrives, como a pessoa vê. */
  const linhas = async () => {
    const tabela = await screen.findByRole('table', { name: 'Pastas das cópias' });
    return within(tabela).getAllByRole('row').filter((l) => within(l).queryByRole('button', { name: /^Parar de copiar/ }));
  };
  const parar = async (linha: HTMLElement | undefined) => {
    if (!linha) throw new Error('sem a linha');
    const antes = (await linhas()).length;
    await userEvent.click(within(linha).getByRole('button', { name: /^Parar de copiar/ }));
    await waitFor(async () => { expect(await linhas()).toHaveLength(antes - 1); });
  };

  it.each(['na hora', 'depois de outra cópia falhar'])('volta em outra letra e a pessoa segue o aviso (%s): uma linha só, "Certo"', async (quando) => {
    await pendrive('E');
    mudar('E', 'casa');
    await vender('24');
    if (quando !== 'na hora') await vender('25');
    mudar('casa', 'F');
    escolhe = 'F';
    render(<App />);
    expect((await screen.findAllByText(/clique em "Adicionar pendrive ou pasta" e escolha-o de novo\./)).length).toBeGreaterThan(0);
    await clicar('Adicionar pendrive ou pasta');
    await screen.findByText('Pasta adicionada e cópia feita.');
    await waitFor(async () => { expect((await linhas()).map((l) => l.textContent)).toEqual([expect.stringMatching(/F.*Certo/)]); });
    await vender('26');
    expect(recebeu('F', '26')).toBe(true);
  });

  it('um em casa e o outro na letra dele: cada linha diz o seu, e parar a que falhou deixa a outra', async () => {
    await pendrive('E');
    await pendrive('F');
    mudar('E', 'casa');
    mudar('F', 'E');
    await vender('24');
    render(<App />);
    const [falta, ligado] = await linhas();
    expect(falta?.textContent).toMatch(/Falhou: O pendrive ou a pasta que está aí não é o que você escolheu/);
    expect(ligado?.textContent).toMatch(/Certo.*antes era .*F/);
    await parar(falta);
    expect((await linhas())[0]?.textContent).toMatch(/Certo/);
    await vender('25');
    expect(recebeu('E', '25')).toBe(true);
  });

  it('os dois trocaram de letra: parar um deixa o outro recebendo', async () => {
    await pendrive('E');
    await pendrive('F');
    mudar('E', 'x');
    mudar('F', 'E');
    mudar('x', 'F');
    await vender('24');
    render(<App />);
    const [primeiro] = await linhas();
    expect(primeiro?.textContent).toMatch(/Certo.*antes era .*E/);
    await parar(primeiro);
    await vender('25');
    expect([recebeu('E', '25'), recebeu('F', '25')]).toEqual([true, false]);
  });
});
