import { chmodSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { criarPeca, plataformaFalsa } from '../../../testes/apoio';
import { criarAplicacao, type Aplicacao } from '../aplicacao';
import { abrirBanco } from '../banco/driver';
import { obterSaldo } from '../nucleo/estoque';
import { copiasParaApagar, emOutrasLetras, nomeDaCopia } from './arquivos';

let raiz: string;
let momento: string;
let app: Aplicacao;
const avisos = vi.fn();
const abrir = (opcoes: Partial<Parameters<typeof criarAplicacao>[0]> = {}) =>
  criarAplicacao({
    pastaDados: join(raiz, 'dados'),
    pastaBackup: join(raiz, 'copias'),
    versao: '0.0.0',
    plataforma: plataformaFalsa({ escolherPasta: async () => join(raiz, 'pendrive') }),
    agora: () => momento,
    aoMudarBackup: avisos,
    ...opcoes,
  });
const copias = (pasta = 'copias') => readdirSync(join(raiz, pasta)).filter((n) => n !== 'estoque-da-loja.txt').sort();
/** Nem Documentos nem a pasta de dentro dos dados aceitam gravação. */
const semLugarParaCopia = () => {
  writeFileSync(join(raiz, 'copias'), 'arquivo no lugar da pasta');
  writeFileSync(join(raiz, 'dados', 'copias'), 'arquivo no lugar da pasta');
};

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
    expect(readdirSync(join(raiz, 'dados')).filter((n) => /^loja.*(anterior|restaurar)/.test(n))).toEqual([]);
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

    renameSync(join(raiz, 'pendrive'), join(raiz, 'na-gaveta'));
    momento = '2026-12-24 09:00:00';
    await app.backup.verificarDiaria();
    expect(app.backup.situacao()).toMatchObject({ nivel: 'erro', ultimoSucessoEm: momento });
    expect(app.backup.situacao().mensagem).toMatch(/pendrive/);
    expect(existsSync(join(raiz, 'pendrive'))).toBe(false);

    renameSync(join(raiz, 'na-gaveta'), join(raiz, 'pendrive'));
    momento = '2026-12-24 09:30:00';
    await app.backup.verificarDiaria();
    expect(app.backup.situacao().nivel).toBe('ok');
    expect(copias('pendrive')).toEqual(['estoque-2026-12-23_100000-manual.db', 'estoque-2026-12-24_090000-diario.db']);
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
    semLugarParaCopia();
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

/** Estraga páginas do meio do arquivo: o banco ainda abre, mas a conferência acusa. Devolve uma cópia boa, de antes. */
const estragarPorDentro = async () => {
  criarPeca(app.ctx, { nome: 'Saia', saldo: 5 });
  await app.backup.copiar('manual');
  const boa = (await app.backup.listar())[0]?.caminho ?? '';
  app.ctx.banco.transacao(() => {
    for (let i = 0; i < 1500; i++) app.ctx.banco.executar("INSERT INTO clientes (nome, criado_em) VALUES (?, 'x')", [`Cliente ${i} ${'x'.repeat(150)}`]);
  });
  app.gerente.fechar();
  const caminho = join(raiz, 'dados', 'loja.db');
  const arquivo = openSync(caminho, 'r+');
  writeSync(arquivo, Buffer.alloc(8192, 0x5a), 0, 8192, Math.floor(statSync(caminho).size / 4096 - 6) * 4096);
  closeSync(arquivo);
  momento = '2026-12-23 12:00:00';
  app = await abrir();
  expect(app.gerente.problema()).toBeNull(); // abriu sem perceber
  return boa;
};
const saldoDaSaia = () => app.ctx.banco.valor("SELECT disponivel FROM v_variacoes WHERE produto_nome = 'Saia'");

describe('dados danificados que ainda abrem', () => {
  it('a cópia boa é restaurada e o arquivo ruim fica guardado', async () => {
    const boa = await estragarPorDentro();
    expect(await app.executar('configuracoes.backup.restaurar', { caminho: boa })).toEqual({ ok: true, valor: null });
    expect(saldoDaSaia()).toBe(5);
    expect(app.ctx.banco.pragma('integrity_check')).toBe('ok');
    expect(copias().some((n) => n.startsWith('danificado-'))).toBe(true);
  });

  it('a cópia diária diz que o problema são os dados em uso; restaurar tira o aviso', async () => {
    const boa = await estragarPorDentro();
    momento = '2026-12-24 08:00:00';
    await app.backup.verificarDiaria();
    expect(app.backup.situacao()).toMatchObject({
      nivel: 'erro',
      mensagem: 'Os dados deste computador estão danificados. Restaure a última cópia de segurança.',
    });
    expect(copias()).toHaveLength(1); // nenhuma cópia ruim com cara de boa
    await app.backup.restaurar(boa);
    expect(app.backup.situacao().mensagem).not.toMatch(/danificados/);
    await app.backup.verificarDiaria();
    expect(app.backup.situacao().ultimoSucessoEm).toBe(momento);
  });

  it('cópia ruim continua recusada, com a frase de escolher outra', async () => {
    const boa = await estragarPorDentro();
    await expect(app.backup.restaurar(join(raiz, 'dados', 'loja.db'))).rejects.toThrow(/Escolha outra/);
    await app.backup.restaurar(boa);
    expect(saldoDaSaia()).toBe(5);
  });
});

describe('dados sumidos', () => {
  const sumir = async (vazio: boolean) => {
    app.gerente.fechar();
    for (const s of ['', '-wal', '-shm']) rmSync(join(raiz, 'dados', `loja.db${s}`), { force: true });
    if (vazio) writeFileSync(join(raiz, 'dados', 'loja.db'), '');
    app = await abrir();
  };

  it.each([['ausente', false], ['com 0 byte', true]])('loja.db %s, havendo cópia: não abre como loja nova, e restaura', async (_n, vazio) => {
    criarPeca(app.ctx, { nome: 'Saia', saldo: 5 });
    await app.backup.copiar('manual');
    await sumir(vazio);
    expect(app.gerente.problema()).toMatch(/sumiu ou ficou vazio/);
    expect(existsSync(join(raiz, 'dados', 'loja.db'))).toBe(vazio); // não criou nada no lugar
    // Uma escolha ruim não muda a situação.
    writeFileSync(join(raiz, 'ruim.db'), 'x'.repeat(5000));
    await expect(app.backup.restaurar(join(raiz, 'ruim.db'))).rejects.toThrow();
    expect(await app.executar('configuracoes.backup.situacao', undefined)).toMatchObject({ valor: { podeComecarDoZero: true } });
    await app.backup.restaurar(join(raiz, 'copias', copias()[0] ?? ''));
    expect(app.gerente.problema()).toBeNull();
    expect(app.backup.podeComecarDoZero()).toBe(false);
    expect(saldoDaSaia()).toBe(5);
  });

  it('só sobrou o registro das cópias (pendrive fora): também não abre como loja nova', async () => {
    await app.backup.copiar('manual');
    rmSync(join(raiz, 'copias'), { recursive: true });
    await sumir(false);
    expect(app.gerente.problema()).not.toBeNull();
  });

  it('a pessoa pode começar uma loja nova, e as cópias ficam', async () => {
    criarPeca(app.ctx, { nome: 'Saia', saldo: 5 });
    await app.backup.copiar('manual');
    expect(await app.executar('configuracoes.backup.comecarDoZero', undefined)).toMatchObject({ ok: false });
    expect(saldoDaSaia()).toBe(5);
    await sumir(true);
    expect(await app.executar('configuracoes.backup.comecarDoZero', undefined)).toEqual({ ok: true, valor: null });
    expect(app.gerente.problema()).toBeNull();
    expect(app.ctx.banco.valor('SELECT COUNT(*) FROM produtos')).toBe(0);
    expect(copias().some((n) => n.endsWith('-manual.db'))).toBe(true);
    app.gerente.fechar();
    app = await abrir();
    expect(app.gerente.problema()).toBeNull();
  });

  it('primeira instalação, sem nada no computador, abre como loja nova', async () => {
    app.gerente.fechar();
    rmSync(raiz, { recursive: true });
    app = await abrir();
    expect(app.gerente.problema()).toBeNull();
    expect(app.relogio.conferir().problema).toBeNull();
    expect(app.ctx.banco.valor('SELECT COUNT(*) FROM produtos')).toBe(0);
  });
});

describe('relógio errado e cópias', () => {
  it('um dia em 2036 não apaga o histórico; com a data certa a limpeza volta', async () => {
    mkdirSync(join(raiz, 'copias'), { recursive: true });
    for (let d = 1; d <= 30; d++) writeFileSync(join(raiz, 'copias', nomeDaCopia(`2026-11-${String(d).padStart(2, '0')} 18:00:00`, 'diario')), 'x');
    const deNovembro = () => copias().filter((n) => n.includes('2026-11')).length;
    momento = '2036-12-23 10:00:00';
    await app.backup.copiar('diario');
    expect(deNovembro()).toBe(30);
    momento = '2026-12-23 10:30:00';
    await app.backup.copiar('manual');
    expect(deNovembro()).toBeLessThan(30);
  });

  it('a cópia recém-feita nunca é apagada, mesmo parecendo a mais velha', () => {
    const nomes = Array.from({ length: 6 }, (_, i) => nomeDaCopia(`2027-01-0${i + 1} 09:00:00`, 'antes-atualizar'));
    const nova = nomeDaCopia('2026-12-23 09:00:00', 'antes-atualizar');
    expect(copiasParaApagar([...nomes, nova], '2026-12-23', nova)).not.toContain(nova);
  });
});

it('sem conseguir gravar nem o registro das cópias, o aviso de falha chega à tela', async () => {
  semLugarParaCopia();
  mkdirSync(join(raiz, 'dados', 'backup.json.tmp'));
  avisos.mockClear();
  await app.backup.verificarDiaria();
  expect(avisos).toHaveBeenCalledWith(expect.objectContaining({ nivel: 'erro' }));
  // Já a escolha de uma pasta não pode parecer que valeu.
  mkdirSync(join(raiz, 'pendrive'));
  await expect(app.backup.adicionarPasta(join(raiz, 'pendrive'))).rejects.toThrow();
  expect(app.backup.situacao().pastasExtras).toEqual([]);
});

describe('cópia durante o dia', () => {
  const vender = () => criarPeca(app.ctx, { saldo: 1 });

  it('a cada 3 horas com gravação nova, quando a tela fica parada', async () => {
    await app.backup.verificarDiaria();
    vender();
    momento = '2026-12-23 12:59:00';
    await app.conferirCopia();
    expect(copias()).toHaveLength(1); // ainda cedo
    momento = '2026-12-23 13:10:00';
    await app.executar('cadastros.itens.listar', { lista: 'marcas' });
    await app.conferirCopia();
    expect(copias()).toHaveLength(1); // estão usando a tela
    momento = '2026-12-23 13:13:00';
    await app.conferirCopia();
    expect(copias()).toHaveLength(2);
    momento = '2026-12-23 17:00:00';
    await app.conferirCopia();
    expect(copias()).toHaveLength(2); // nada novo
    vender();
    momento = '2026-12-23 18:20:00';
    await app.executar('cadastros.itens.listar', { lista: 'marcas' });
    await app.conferirCopia();
    expect(copias()).toHaveLength(3); // balcão que não para: depois de 5 horas sai mesmo assim
  });

  it('ao fechar o caixa, sem segurar a resposta', async () => {
    await app.backup.verificarDiaria();
    const caixa = await app.executar('vendas.caixa.abrir', { trocoInicialCentavos: 1000 });
    expect(caixa).toMatchObject({ ok: true });
    momento = '2026-12-23 18:00:00';
    const caixaId = app.ctx.banco.valor<number>('SELECT id FROM caixas');
    expect(await app.executar('vendas.caixa.fechar', { caixaId, contado: { dinheiro: 1000 } })).toMatchObject({ ok: true });
    await vi.waitFor(() => { expect(copias()).toContain('estoque-2026-12-23_180000-diario.db'); });
    await vi.waitFor(() => { expect(app.backup.copiaPendente()).toBe(false); });
    vender();
    expect(app.backup.copiaPendente()).toBe(true);
  });
});

describe('Documentos não aceita gravação', () => {
  const pendrive = () => join(raiz, 'pendrive');
  const bloquear = async () => {
    mkdirSync(join(raiz, 'copias'));
    chmodSync(join(raiz, 'copias'), 0o555);
    mkdirSync(pendrive());
  };
  afterEach(() => { if (existsSync(join(raiz, 'copias'))) chmodSync(join(raiz, 'copias'), 0o755); });

  it('copia para dentro dos dados, segue com o pendrive, avisa sem alarme e anota o erro', async () => {
    await bloquear();
    criarPeca(app.ctx, { saldo: 1 });
    await app.backup.adicionarPasta(pendrive());
    expect(copias('dados/copias')).toHaveLength(1);
    expect(copias('pendrive')).toEqual(copias('dados/copias'));
    expect(app.backup.situacao()).toMatchObject({ nivel: 'atencao', pastaReserva: join(raiz, 'dados', 'copias') });
    expect(app.backup.situacao().mensagem).toContain(join(raiz, 'dados', 'copias'));
    expect(readFileSync(join(raiz, 'dados', 'erros.log'), 'utf8')).toContain(`[cópia em ${join(raiz, 'copias')}]`);
    momento = '2026-12-23 10:30:00';
    await app.backup.verificarDiaria();
    expect(copias('dados/copias')).toHaveLength(1); // não repete a cópia a cada meia hora

    chmodSync(join(raiz, 'copias'), 0o755);
    await app.backup.copiar('manual');
    expect(app.backup.situacao()).toMatchObject({ nivel: 'ok', mensagem: null });
    expect(app.backup.situacao().pastaReserva).toBeUndefined();
  });

  it('restaura, guardando o estado de antes na outra pasta', async () => {
    const p = criarPeca(app.ctx, { saldo: 5 });
    await app.backup.copiar('manual');
    mkdirSync(pendrive());
    const boa = join(pendrive(), copias()[0] ?? '');
    renameSync(join(raiz, 'copias', copias()[0] ?? ''), boa);
    chmodSync(join(raiz, 'copias'), 0o555);
    criarPeca(app.ctx, { nome: 'Depois' });
    await app.backup.restaurar(boa);
    expect(obterSaldo(app.ctx, p).disponivel).toBe(5);
    expect(app.ctx.banco.valor("SELECT COUNT(*) FROM produtos WHERE nome = 'Depois'")).toBe(0);
    expect(copias('dados/copias').some((n) => n.includes('antes-restaurar'))).toBe(true);
  });

  it('Documentos num disco que sumiu: abre, copia para dentro dos dados e avisa', async () => {
    app.gerente.fechar();
    app = await abrir({ pastaBackup: null });
    expect(app.gerente.problema()).toBeNull();
    await app.backup.verificarDiaria();
    expect(copias('dados/copias')).toHaveLength(1);
    expect(app.backup.situacao()).toMatchObject({ nivel: 'atencao', pastaLocal: join(raiz, 'dados', 'copias') });
    expect(app.backup.situacao().mensagem).toMatch(/não encontrou a pasta Documentos/);
  });
});

describe('pendrive que muda de letra', () => {
  const e = () => join(raiz, 'E');
  const f = () => join(raiz, 'F');
  beforeEach(async () => {
    app.gerente.fechar();
    app = await abrir({ outrosLugares: (p) => [e(), f(), join(raiz, 'G')].filter((x) => x !== p) });
    mkdirSync(e());
    await app.backup.adicionarPasta(e());
    expect(app.backup.situacao().nivel).toBe('ok');
    momento = '2026-12-24 09:00:00';
  });

  it.each([['vaga', false], ['ocupada por outro pendrive', true]])('acha o pendrive com a letra antiga %s', async (_n, ocupada) => {
    renameSync(e(), f());
    if (ocupada) mkdirSync(e());
    await app.backup.verificarDiaria();
    expect(app.backup.situacao()).toMatchObject({ nivel: 'ok', pastasExtras: [f()] });
    expect(copias('F')).toHaveLength(2);
    if (ocupada) expect(copias('E')).toEqual([]);
  });

  it('não achou: diz o que fazer, não grava no pendrive alheio, e escolher de novo resolve', async () => {
    renameSync(e(), join(raiz, 'guardado'));
    mkdirSync(e());
    await app.backup.verificarDiaria();
    expect(app.backup.situacao().mensagem).toMatch(/não é o que você escolheu.*Adicionar pendrive ou pasta/);
    expect(copias('E')).toEqual([]);
    rmSync(e(), { recursive: true });
    await app.backup.verificarDiaria();
    expect(app.backup.situacao().mensagem).toMatch(/confira se está conectado.*Adicionar pendrive ou pasta.*Parar de copiar/);
    mkdirSync(e());
    await app.backup.adicionarPasta(e());
    expect(app.backup.situacao()).toMatchObject({ nivel: 'ok', pastasExtras: [e()] });
    expect(copias('E')).toHaveLength(1);
  });

  it('apagaram só o arquivo de identificação: continua copiando e grava outro', async () => {
    rmSync(join(e(), 'estoque-da-loja.txt'));
    await app.backup.verificarDiaria();
    expect(app.backup.situacao().nivel).toBe('ok');
    expect(existsSync(join(e(), 'estoque-da-loja.txt'))).toBe(true);
  });

  it('troca a letra e mantém o resto do caminho', () => {
    expect(emOutrasLetras('E:\\Loja')).toContain('F:\\Loja');
    expect(emOutrasLetras('E:\\Loja')).not.toContain('E:\\Loja');
    expect(emOutrasLetras('\\\\servidor\\pasta')).toEqual([]);
  });
});

it('sobra de cópia interrompida sai das duas pastas; arquivo alheio fica', async () => {
  mkdirSync(join(raiz, 'pendrive'));
  mkdirSync(join(raiz, 'copias'));
  const sobra = 'estoque-2026-12-20_180000-fechamento.db.parcial';
  for (const p of ['pendrive', 'copias']) for (const n of [sobra, `${sobra}-journal`, 'video.parcial']) writeFileSync(join(raiz, p, n), 'x');
  await app.backup.adicionarPasta(join(raiz, 'pendrive'));
  for (const p of ['pendrive', 'copias']) expect(copias(p)).toEqual(['estoque-2026-12-23_100000-manual.db', 'video.parcial']);
});

it('um arquivo ilegível não esconde as outras cópias', async () => {
  await app.backup.copiar('manual');
  const ruim = join(raiz, 'copias', 'estoque-2026-12-20_180000-diario.db');
  symlinkSync(join(raiz, 'nao-existe'), ruim);
  expect(await app.executar('configuracoes.backup.listar', undefined)).toMatchObject({
    ok: true,
    valor: { copias: [{ criadaEm: '2026-12-23 10:00:00' }], ilegiveis: [ruim] },
  });
});

describe('computador novo', () => {
  /** O pendrive traz uma cópia com dados e, mais nova, uma vazia. */
  const pendriveComCopias = async () => {
    mkdirSync(join(raiz, 'pendrive'));
    criarPeca(app.ctx, { nome: 'Saia', saldo: 5 });
    await app.backup.adicionarPasta(join(raiz, 'pendrive'));
    app.gerente.fechar();
    for (const p of ['dados', 'copias']) rmSync(join(raiz, p), { recursive: true });
    app = await abrir();
    momento = '2026-12-23 11:00:00';
    await app.backup.copiar('manual');
    renameSync(join(raiz, 'copias', copias()[0] ?? ''), join(raiz, 'pendrive', copias()[0] ?? ''));
    momento = '2026-12-23 12:00:00';
  };

  it('pasta que já tem cópias: oferece a mais nova com dados e não grava a cópia vazia', async () => {
    await pendriveComCopias();
    const antes = copias('pendrive');
    expect(await app.executar('configuracoes.backup.adicionarPasta', undefined)).toMatchObject({
      ok: true,
      valor: { pastasExtras: [], outraLoja: { copia: { criadaEm: '2026-12-23 10:00:00' }, dadosAte: null, podeRestaurar: true } },
    });
    expect(copias('pendrive')).toEqual(antes);
  });

  it('quem quer começar do zero usa a pasta assim mesmo', async () => {
    await pendriveComCopias();
    const pasta = join(raiz, 'pendrive');
    const r = await app.executar('configuracoes.backup.adicionarPasta', { pasta, assimMesmo: true });
    expect(r).toMatchObject({ ok: true, valor: { nivel: 'ok', pastasExtras: [pasta] } });
    expect(copias('pendrive')).toHaveLength(3);
  });
});
