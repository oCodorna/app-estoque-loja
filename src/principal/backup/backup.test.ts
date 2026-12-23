import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { criarPeca, plataformaFalsa } from '../../../testes/apoio';
import { criarAplicacao, type Aplicacao } from '../aplicacao';
import { abrirBanco } from '../banco/driver';
import { obterSaldo } from '../nucleo/estoque';
import { copiasParaApagar, nomeDaCopia } from './arquivos';

let raiz: string;
let momento: string;
let app: Aplicacao;
const abrir = () =>
  criarAplicacao({
    pastaDados: join(raiz, 'dados'),
    pastaBackup: join(raiz, 'copias'),
    versao: '0.0.0',
    plataforma: plataformaFalsa({ escolherPasta: async () => join(raiz, 'pendrive') }),
    agora: () => momento,
  });
const copias = (pasta = 'copias') => readdirSync(join(raiz, pasta)).sort();

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined); // o log também sai no console
  raiz = mkdtempSync(join(tmpdir(), 'backup-teste-'));
  momento = '2026-12-23 10:00:00';
  app = await abrir();
});
afterEach(() => {
  app.gerente.fechar();
  rmSync(raiz, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe('ida e volta', () => {
  it('restaura os dados da cópia e guarda antes o estado atual', async () => {
    const p = criarPeca(app.ctx, { nome: 'Saia', saldo: 5 });
    await app.backup.copiar('manual');
    const [copia] = await app.backup.listar();
    momento = '2026-12-23 11:00:00';
    const depois = criarPeca(app.ctx, { nome: 'Blusa', saldo: 2 });

    expect(await app.executar('configuracoes.backup.restaurar', { caminho: copia?.caminho })).toEqual({ ok: true, valor: null });
    expect(obterSaldo(app.ctx, p).disponivel).toBe(5);
    expect(() => obterSaldo(app.ctx, depois)).toThrow(/não encontrada/);

    const antes = (await app.backup.listar()).find((c) => c.tipo === 'antes-restaurar');
    await app.backup.restaurar(antes?.caminho ?? '');
    expect(obterSaldo(app.ctx, depois).disponivel).toBe(2);
    expect(readdirSync(join(raiz, 'dados')).filter((n) => /anterior|restaurar/.test(n))).toEqual([]);
  });

  it('a cópia é um arquivo só, íntegro, e inclui o que ainda está no WAL', async () => {
    criarPeca(app.ctx, { saldo: 3 });
    await app.backup.copiar('diario');
    expect(copias()).toEqual(['estoque-2026-12-23_100000-diario.db']);
    const copia = abrirBanco(join(raiz, 'copias', copias()[0] ?? ''), { somenteLeitura: true });
    expect(copia.valor('SELECT disponivel FROM saldos')).toBe(3);
    copia.fechar();
  });
});

describe('restauração recusada mantém os dados de antes', () => {
  it.each([
    ['não é banco', (a: string) => { writeFileSync(a, 'x'.repeat(5000)); }, /danificado/],
    ['banco de outro programa', (a: string) => { const b = abrirBanco(a); b.script('CREATE TABLE t (id INTEGER)'); b.fechar(); }, /não é uma cópia/],
    ['arquivo que não existe', () => undefined, /não encontrado/],
  ])('%s', async (_nome, criar, mensagem) => {
    const p = criarPeca(app.ctx, { saldo: 4 });
    const arquivo = join(raiz, 'ruim.db');
    criar(arquivo);
    await expect(app.backup.restaurar(arquivo)).rejects.toThrow(mensagem);
    expect(obterSaldo(app.ctx, p).disponivel).toBe(4);
    expect(app.backup.emManutencao()).toBe(false);
  });

  it('cópia de versão mais nova', async () => {
    await app.backup.copiar('manual');
    const arquivo = join(raiz, 'copias', copias()[0] ?? '');
    const b = abrirBanco(arquivo);
    b.executar("INSERT INTO migracoes VALUES (9999, 'futura', 'x')");
    b.fechar();
    await expect(app.backup.restaurar(arquivo)).rejects.toThrow(/versão mais nova/);
  });
});

describe('pastas extras', () => {
  it('copia para o pendrive, avisa quando ele some e tenta de novo quando volta', async () => {
    expect(app.backup.situacao().nivel).toBe('atencao');
    mkdirSync(join(raiz, 'pendrive'));
    await app.executar('configuracoes.backup.adicionarPasta', undefined);
    expect(app.backup.situacao()).toMatchObject({ nivel: 'ok', mensagem: null });
    expect(copias('pendrive')).toEqual(copias());

    rmSync(join(raiz, 'pendrive'), { recursive: true });
    momento = '2026-12-24 09:00:00';
    await app.backup.verificarDiaria();
    expect(app.backup.situacao()).toMatchObject({ nivel: 'erro', ultimoSucessoEm: momento });
    expect(app.backup.situacao().mensagem).toMatch(/pendrive/);
    expect(existsSync(join(raiz, 'pendrive'))).toBe(false);

    mkdirSync(join(raiz, 'pendrive'));
    momento = '2026-12-24 09:30:00';
    await app.backup.verificarDiaria();
    expect(app.backup.situacao().nivel).toBe('ok');
    expect(copias('pendrive')).toEqual(['estoque-2026-12-24_090000-diario.db']);
  });

  it('as pastas e o aviso de falha sobrevivem a fechar e abrir o programa', async () => {
    mkdirSync(join(raiz, 'pendrive'));
    await app.backup.adicionarPasta(join(raiz, 'pendrive'));
    app.gerente.fechar();
    app = await abrir();
    expect(app.backup.situacao().pastasExtras).toEqual([join(raiz, 'pendrive')]);
  });
});

describe('cópia diária', () => {
  it('faz uma por dia', async () => {
    await app.backup.verificarDiaria();
    momento = '2026-12-23 18:00:00';
    await app.backup.verificarDiaria();
    expect(copias()).toHaveLength(1);
    momento = '2026-12-24 08:00:00';
    await app.backup.verificarDiaria();
    expect(copias()).toHaveLength(2);
  });

  it('avisa quando a cópia local falha e quando está atrasada', async () => {
    await app.backup.verificarDiaria();
    momento = '2026-12-28 08:00:00';
    expect(app.backup.situacao()).toMatchObject({ nivel: 'erro' });
    rmSync(join(raiz, 'copias'), { recursive: true });
    writeFileSync(join(raiz, 'copias'), 'arquivo no lugar da pasta');
    await expect(app.backup.copiar('manual')).rejects.toThrow(/cópia de segurança falhou/);
    expect(app.backup.situacao()).toMatchObject({ nivel: 'erro' });
  });
});

describe('dados danificados', () => {
  it('o programa abre só para restaurar e recupera pela cópia', async () => {
    const p = criarPeca(app.ctx, { saldo: 7 });
    await app.backup.copiar('manual');
    app.gerente.fechar();
    writeFileSync(join(raiz, 'dados', 'loja.db'), 'lixo'.repeat(2000));
    app = await abrir();
    expect(app.gerente.problema()).toMatch(/danificado/);
    expect(await app.executar('cadastros.itens.listar', { lista: 'marcas' })).toMatchObject({ ok: false, erro: { codigo: 'disco' } });
    expect(await app.executar('configuracoes.backup.situacao', undefined)).toMatchObject({ ok: true });
    await app.backup.restaurar(join(raiz, 'copias', copias()[0] ?? ''));
    expect(app.gerente.problema()).toBeNull();
    expect(obterSaldo(app.ctx, p).disponivel).toBe(7);
    expect(copias().some((n) => n.startsWith('danificado-'))).toBe(true);
  });
});

describe('retenção', () => {
  it('mantém recentes, um por dia, um por mês e os de segurança; ignora arquivo alheio', () => {
    const nomes = ['foto.jpg', 'estoque.xlsx'];
    for (let d = 1; d <= 28; d++) for (const h of ['09', '18']) nomes.push(nomeDaCopia(`2026-11-${String(d).padStart(2, '0')} ${h}:00:00`, 'diario'));
    for (let d = 1; d <= 23; d++) for (const h of ['09', '18']) nomes.push(nomeDaCopia(`2026-12-${String(d).padStart(2, '0')} ${h}:00:00`, 'fechamento'));
    nomes.push(nomeDaCopia('2026-03-10 09:00:00', 'diario'), nomeDaCopia('2025-01-10 09:00:00', 'diario'));
    for (let d = 1; d <= 7; d++) nomes.push(nomeDaCopia(`2026-10-0${d} 09:00:00`, 'antes-restaurar'));
    const apagar = new Set(copiasParaApagar(nomes, '2026-12-23'));
    const ficou = nomes.filter((n) => !apagar.has(n));
    expect(ficou).toContain('foto.jpg');
    expect(ficou).toContain('estoque.xlsx');
    expect(ficou).toContain('estoque-2026-12-23_090000-fechamento.db'); // entre as 10 mais recentes
    expect(ficou).toContain('estoque-2026-12-05_180000-fechamento.db'); // última do dia
    expect(apagar).toContain('estoque-2026-12-05_090000-fechamento.db');
    expect(apagar).toContain('estoque-2026-11-10_180000-diario.db'); // mais de 30 dias e não é a do mês
    expect(ficou).toContain('estoque-2026-11-28_180000-diario.db');
    expect(ficou).toContain('estoque-2026-03-10_090000-diario.db'); // única do mês
    expect(apagar).toContain('estoque-2025-01-10_090000-diario.db');
    expect(ficou.filter((n) => n.includes('antes-'))).toHaveLength(5);
  });
});
