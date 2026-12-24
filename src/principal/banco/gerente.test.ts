import { existsSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { modulos } from '../../modulos/principal';
import { abrirBanco } from './driver';
import { criarGerenteBanco, guardarDanificado, type GerenteBanco } from './gerente';
import { migracoesDoPrograma } from './migracoes';
import { migrar } from './migrador';

/** Imita o Windows segurando um arquivo: devolve true para falhar com EPERM. */
const preso = vi.hoisted(() => ({ em: (_acao: 'renomear' | 'apagar', _caminho: string): boolean => false }));
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>();
  const falhar = (acao: 'renomear' | 'apagar', caminho: string) => {
    if (preso.em(acao, caminho)) throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
  };
  return {
    ...fs,
    renameSync: (de: string, para: string) => { falhar('renomear', de); fs.renameSync(de, para); },
    rmSync: (caminho: string, opcoes?: object) => { falhar('apagar', caminho); fs.rmSync(caminho, opcoes); },
  };
});

let raiz: string;
let gerente: GerenteBanco;
let novo: string;
const agora = () => '2026-12-23 10:00:00';
const migracoes = migracoesDoPrograma(modulos);
const erros = vi.fn();
const marca = () => gerente.atual().valor("SELECT nome FROM clientes WHERE nome LIKE 'loja %'");
const criarGerente = () => criarGerenteBanco({ caminho: join(raiz, 'loja.db'), migracoes, agora, antesDeAtualizar: async () => undefined, jaFoiUsado: async () => false, registrarErro: erros });

beforeEach(async () => {
  preso.em = () => false;
  erros.mockClear();
  raiz = mkdtempSync(join(tmpdir(), 'gerente-teste-'));
  novo = join(raiz, 'novo.db');
  const b = abrirBanco(novo);
  migrar(b, migracoes, agora);
  b.executar("INSERT INTO clientes (nome, criado_em) VALUES ('loja nova', 'x')");
  b.fechar();
  gerente = criarGerente();
  await gerente.abrir();
  gerente.atual().executar("INSERT INTO clientes (nome, criado_em) VALUES ('loja antiga', 'x')");
});
afterEach(() => {
  preso.em = () => false;
  gerente.fechar();
  rmSync(raiz, { recursive: true, force: true });
});

it('arquivo preso por um instante não atrapalha a troca', () => {
  let vezes = 0;
  preso.em = (acao) => acao === 'renomear' && ++vezes <= 2;
  gerente.trocarPor(novo);
  expect(marca()).toBe('loja nova');
});

it('banco anterior que não se deixa apagar não desfaz a troca, e sai quando o programa abre de novo', async () => {
  let depois = false;
  preso.em = (acao, caminho) => {
    if (acao === 'renomear' && caminho === novo) depois = true;
    return depois && acao === 'apagar' && caminho.endsWith('.anterior');
  };
  gerente.trocarPor(novo);
  expect(gerente.problema()).toBeNull();
  expect(marca()).toBe('loja nova');
  expect(erros).toHaveBeenCalled();
  preso.em = () => false;
  gerente.fechar();
  gerente = criarGerente();
  await gerente.abrir();
  expect(marca()).toBe('loja nova');
  expect(existsSync(join(raiz, 'loja.db.anterior'))).toBe(false);
});

it('troca que falha e também não consegue voltar: avisa para reabrir, e reabrir recupera', async () => {
  let guardado = false;
  preso.em = (acao, caminho) => {
    if (acao === 'renomear' && caminho.endsWith('loja.db')) { guardado = true; return false; }
    return guardado && acao === 'renomear';
  };
  expect(() => { gerente.trocarPor(novo); }).toThrow(/Feche o programa e abra de novo/);
  expect(gerente.problema()).toMatch(/Feche o programa e abra de novo/);
  preso.em = () => false;
  gerente = criarGerente();
  await gerente.abrir();
  expect(marca()).toBe('loja antiga');
});

it('duas tentativas com o arquivo preso: reabrir ainda recupera, e a cópia guardada é a dos dados de verdade', async () => {
  let colocado = false;
  preso.em = (acao, caminho) => {
    if (acao === 'renomear' && caminho === novo) { colocado = true; return false; }
    return colocado && caminho.endsWith('loja.db');
  };
  const ruim = abrirBanco(novo);
  ruim.script('DROP TABLE migracoes; CREATE TABLE migracoes (x INTEGER)'); // migrar falha
  ruim.fechar();
  expect(() => { gerente.trocarPor(novo); }).toThrow(/abra de novo/);
  guardarDanificado(join(raiz, 'loja.db'), join(raiz, 'copias'), 'x');
  const guardada = abrirBanco(join(raiz, 'copias', 'danificado-x.db'), { somenteLeitura: true });
  expect(guardada.valor('SELECT nome FROM clientes')).toBe('loja antiga');
  guardada.fechar();
  writeFileSync(novo, 'outra cópia');
  expect(() => { gerente.trocarPor(novo); }).toThrow(/abra de novo/);
  preso.em = () => false;
  gerente = criarGerente();
  await gerente.abrir();
  expect(marca()).toBe('loja antiga');
});

it('um ".anterior" velho e preso não toma o lugar dos dados em uso', () => {
  writeFileSync(join(raiz, 'loja.db.anterior'), 'sobra');
  preso.em = (acao, caminho) => acao === 'apagar' && caminho.endsWith('.anterior');
  expect(() => { gerente.trocarPor(novo); }).toThrow();
  expect(marca()).toBe('loja antiga');
});

it('ao abrir, ".anterior" preso: diz para tentar daqui a um minuto, anota o erro e não abre loja vazia', async () => {
  gerente.fechar();
  renameSync(join(raiz, 'loja.db'), join(raiz, 'loja.db.anterior'));
  preso.em = (acao, caminho) => acao === 'renomear' && caminho.endsWith('.anterior');
  gerente = criarGerente();
  await gerente.abrir();
  expect(gerente.problema()).toMatch(/abra de novo daqui a um minuto/);
  expect(gerente.dadosAusentes()).toBe(false);
  expect(erros).toHaveBeenCalled();
  expect(existsSync(join(raiz, 'loja.db'))).toBe(false);
  // Restaurar daqui guarda antes os dados que estão no ".anterior".
  guardarDanificado(join(raiz, 'loja.db'), join(raiz, 'copias'), 'x');
  expect(existsSync(join(raiz, 'copias', 'danificado-x.db'))).toBe(true);
  preso.em = () => false;
  gerente = criarGerente();
  await gerente.abrir();
  expect(marca()).toBe('loja antiga');
});

it('cópia que não abre nem se deixa apagar: ao reabrir valem os dados de antes, como a mensagem disse', async () => {
  const ruim = join(raiz, 'ruim.db');
  const b = abrirBanco(ruim);
  b.script("CREATE TABLE migracoes (x INTEGER)"); // migrar falha
  b.fechar();
  let colocado = false;
  preso.em = (acao, caminho) => {
    if (acao === 'renomear' && caminho === ruim) colocado = true;
    return colocado && acao === 'apagar' && caminho.endsWith('loja.db');
  };
  expect(() => { gerente.trocarPor(ruim); }).toThrow(/abra de novo/);
  preso.em = () => false;
  expect(existsSync(join(raiz, 'loja.db'))).toBe(true);
  gerente = criarGerente();
  await gerente.abrir();
  expect(marca()).toBe('loja antiga');
  expect(readdirSync(raiz).filter((n) => /anterior|desfazer/.test(n))).toEqual([]);
});
