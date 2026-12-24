import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { comCaixaAberto, criarPeca, plataformaFalsa } from '../../testes/apoio';
import { somarDias } from '../compartilhado/datas';
import { criarAplicacao, type Aplicacao } from './aplicacao';
import { nomeDaCopia } from './backup/arquivos';

let raiz: string;
let momento: string;
let app: Aplicacao;
const aviso = vi.fn();
const abrir = (pasta = 'dados') =>
  criarAplicacao({
    pastaDados: join(raiz, pasta), pastaBackup: join(raiz, 'copias'), versao: '0',
    plataforma: plataformaFalsa(), agora: () => momento, aoMudarRelogio: aviso,
  });
const reabrir = async (quando: string) => {
  app.relogio.gravar();
  app.gerente.fechar();
  momento = quando;
  aviso.mockClear();
  app = await abrir();
};
const gravarMarca = (nome: string) => app.executar('cadastros.itens.salvar', { lista: 'marcas', nome });
const tipo = () => app.relogio.conferir().problema?.tipo ?? null;

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  raiz = mkdtempSync(join(tmpdir(), 'relogio-teste-'));
  momento = '2026-12-23 10:00:00';
  aviso.mockClear();
  app = await abrir();
});
afterEach(() => {
  app.gerente.fechar();
  rmSync(raiz, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe('data do computador', () => {
  it('voltou para 2015 com o programa aberto: avisa e recusa a venda até acertar', async () => {
    const variacaoId = criarPeca(app.ctx, { saldo: 2, preco: 5000 });
    comCaixaAberto(app.ctx);
    const vender = (chave: string) =>
      app.executar('vendas.venda.registrar', { chave, itens: [{ variacaoId, quantidade: 1, precoUnitarioCentavos: 5000, descontoCentavos: 0 }], descontoCentavos: 0,
        pagamentos: [{ forma: 'pix', valorCentavos: 5000 }],
      });
    momento = '2015-01-01 00:10:00';
    expect(await vender('venda-prova-1')).toMatchObject({ ok: false, erro: { mensagem: expect.stringMatching(/data do computador/) } });
    expect(app.ctx.banco.valor('SELECT COUNT(*) FROM vendas')).toBe(0);
    expect(aviso).toHaveBeenCalledWith({ problema: { tipo: 'voltou', agora: momento, ultimoUso: '2026-12-23 10:00:00' } });
    // Consultar continua valendo, e acertar o relógio resolve sozinho.
    expect(await app.executar('comum.pecas.buscar', { texto: '' })).toMatchObject({ ok: true });
    momento = '2026-12-23 10:05:00';
    expect(await vender('venda-prova-1')).toMatchObject({ ok: true });
    expect(aviso).toHaveBeenLastCalledWith({ problema: null });
  });

  it('confere também ao abrir, contra o último uso da vez anterior', async () => {
    await reabrir('2026-12-22 10:00:00'); // um dia a menos
    expect(tipo()).toBe('voltou');
    await reabrir('2036-12-23 10:00:00');
    expect(tipo()).toBe('pulou');
  });

  it('ano errado e confirmado na pressa: a limpeza também espera dois dias', async () => {
    const pasta = join(raiz, 'copias');
    mkdirSync(pasta, { recursive: true });
    for (let i = 1; i <= 30; i++) writeFileSync(join(pasta, nomeDaCopia(`${somarDias('2026-12-23', -i)} 18:00:00`, 'diario')), 'x');
    const antes = readdirSync(pasta);
    await reabrir('2028-02-02 10:00:00');
    expect(tipo()).toBe('pulou');
    app.relogio.confirmar();
    await app.backup.copiar('diario');
    expect(readdirSync(pasta)).toEqual(expect.arrayContaining(antes));
    await reabrir('2028-02-04 10:00:00');
    await app.backup.copiar('diario');
    expect(readdirSync(pasta).length).toBeLessThan(antes.length);
  });

  it('mês adiantado por um dia: copia, mas não apaga cópia nenhuma; usado uns dias com a data nova, volta a limpar', async () => {
    const pasta = join(raiz, 'copias');
    mkdirSync(pasta, { recursive: true });
    for (let i = 1; i <= 30; i++) writeFileSync(join(pasta, nomeDaCopia(`${somarDias('2026-12-23', -i)} 18:00:00`, 'diario')), 'x');
    const antes = readdirSync(pasta);
    await reabrir('2027-01-23 10:00:00');
    expect(tipo()).toBeNull();
    await app.backup.copiar('diario');
    expect(readdirSync(pasta)).toEqual(expect.arrayContaining(antes));
    await reabrir('2027-01-24 10:00:00');
    await app.backup.copiar('diario');
    expect(readdirSync(pasta)).toEqual(expect.arrayContaining(antes));
    await reabrir('2027-01-25 10:00:00');
    await app.backup.copiar('diario');
    expect(readdirSync(pasta).length).toBeLessThan(antes.length);
  });

  it.each([1, 15, 30, 45])('loja fechada %i dias abre sem perguntar nada', async (dias) => {
    await reabrir(`${somarDias('2026-12-23', dias)} 10:00:00`);
    expect(tipo()).toBeNull();
    expect(await gravarMarca('A')).toMatchObject({ ok: true });
  });

  it('programa aberto por meses, usado todo dia, nunca avisa; acerto pequeno da hora também não', () => {
    for (let d = 1; d <= 200; d++) {
      momento = `${somarDias('2026-12-23', d)} 10:00:00`;
      expect(tipo()).toBeNull();
    }
    momento = `${momento.slice(0, 10)} 09:00:00`;
    expect(tipo()).toBeNull();
  });

  it.each([['2015-01-01 08:00:00'], ['2027-06-01 08:00:00']])('a pessoa confirma que %s está certo: segue, e não pergunta de novo ao reabrir', async (data) => {
    criarPeca(app.ctx, { saldo: 1 });
    await reabrir(data);
    expect(await gravarMarca('A')).toMatchObject({ ok: false });
    expect(await app.executar('configuracoes.relogio.confirmar', undefined)).toEqual({ ok: true, valor: { problema: null } });
    expect(await gravarMarca('A')).toMatchObject({ ok: true });
    await reabrir(`${data.slice(0, 10)} 18:00:00`);
    expect(tipo()).toBeNull();
  });

  it('computador novo com data errada: percebe pela cópia restaurada', async () => {
    criarPeca(app.ctx, { saldo: 1 });
    await app.backup.copiar('manual');
    const copia = (await app.backup.listar())[0]?.caminho ?? '';
    app.gerente.fechar();
    momento = '2015-01-01 08:00:00';
    app = await abrir('computador-novo');
    await app.backup.restaurar(copia);
    expect(tipo()).toBe('voltou');
  });

  it('não grava o arquivo a cada operação', async () => {
    const lido = () => readFileSync(join(raiz, 'dados', 'relogio.json'), 'utf8');
    const antes = lido();
    momento = '2026-12-23 10:09:00';
    tipo();
    expect(lido()).toBe(antes);
    momento = '2026-12-23 10:10:00';
    tipo();
    expect(lido()).not.toBe(antes);
  });
});
