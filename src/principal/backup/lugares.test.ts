import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { criarPeca, plataformaFalsa } from '../../../testes/apoio';
import { criarAplicacao, type Aplicacao } from '../aplicacao';
import { criarEncerramento } from '../encerramento';
import { copiasDispensaveis, copiasPorFalta, nomeDaCopia } from './arquivos';

/** Imita disco cheio, arquivo com defeito e pendrive lento. codigo = erro a dar; esperar = segura a cópia. */
const disco = vi.hoisted(() => ({
  codigo: (_acao: string, _caminho: string): string | null => null,
  esperar: async (_destino: string): Promise<void> => undefined,
}));
vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof import('node:fs/promises')>();
  const conferir = (acao: string, caminho: string) => {
    const code = disco.codigo(acao, caminho);
    if (code !== null) throw Object.assign(new Error(code), { code });
  };
  return {
    ...fs,
    mkdir: async (c: string, o?: object) => { conferir('criar', c); return fs.mkdir(c, o); },
    rm: async (c: string, o?: object) => { conferir('apagar', c); return fs.rm(c, o); },
    copyFile: async (de: string, para: string) => { await disco.esperar(para); conferir('copiar', para); return fs.copyFile(de, para); },
  };
});

let raiz: string;
let momento: string;
let app: Aplicacao;
const em = (...partes: string[]) => join(raiz, ...partes);
const abrir = (opcoes: Partial<Parameters<typeof criarAplicacao>[0]> = {}) =>
  criarAplicacao({
    pastaDados: em('dados'), pastaBackup: em('copias'), versao: '0', plataforma: plataformaFalsa(), agora: () => momento,
    outrosLugares: (p) => ['D', 'E', 'F'].map((l) => em(l)).filter((x) => x !== p), ...opcoes,
  });
const reabrir = async (opcoes?: Parameters<typeof abrir>[0]) => {
  app.gerente.fechar();
  app = await abrir(opcoes);
};
const copias = (pasta: string) => (existsSync(em(pasta)) ? readdirSync(em(pasta)).filter((n) => n.startsWith('estoque-2')).sort() : []);
const situacao = () => app.backup.situacao();
const linhas = () => situacao().lugares.filter((l) => l.extra).map((l) => [l.pasta.slice(-1), l.ok]);
/** Como a tela: o botão da linha, que tem o id dela. */
const parar = (pasta: string, ok?: boolean) => {
  const linha = situacao().lugares.find((l) => l.extra && l.pasta === em(pasta) && (ok === undefined || l.ok === ok));
  return app.backup.removerPasta(linha?.id ?? 'nenhuma');
};
const vender = (nome = 'Venda') => criarPeca(app.ctx, { nome, saldo: 1 });
const produtos = () => app.ctx.banco.todos<{ nome: string }>('SELECT nome FROM produtos ORDER BY id').map((p) => p.nome);

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  disco.codigo = () => null;
  disco.esperar = async () => undefined;
  raiz = mkdtempSync(join(tmpdir(), 'lugares-teste-'));
  momento = '2026-12-23 09:00:00';
  app = await abrir();
  mkdirSync(em('E'));
  vender('Saia');
  await app.backup.adicionarPasta(em('E'));
});
afterEach(() => {
  vi.useRealTimers();
  app.gerente.fechar();
  rmSync(raiz, { recursive: true, force: true });
  vi.restoreAllMocks();
});

/** Segura o envio para a pasta até soltar() e avisa quando ele começou. */
const segurar = (pasta: string) => {
  let soltar: () => void = () => undefined;
  let comecou: () => void = () => undefined;
  const inicio = new Promise<void>((ok) => { comecou = ok; });
  const fim = new Promise<void>((ok) => { soltar = ok; });
  disco.esperar = async (destino) => { if (dirname(destino) === em(pasta)) { comecou(); await fim; } };
  return { inicio, soltar: () => { soltar(); } };
};
const encerrar = () => {
  let avisar: () => void = () => undefined;
  const saiu = new Promise<void>((ok) => { avisar = ok; });
  const sair = vi.fn(() => { avisar(); });
  const perguntar = vi.fn(async () => true);
  const e = criarEncerramento({
    dadosAbertos: () => true, esperarFila: () => app.backup.esperarFila(), copiar: () => app.backup.concluir(),
    copiaPendente: () => app.backup.copiaPendente(), anotarInacabada: () => { app.backup.anotarInacabada(); },
    avisarTela: () => undefined, perguntar, sair,
  });
  return { ...e, sair, saiu, perguntar };
};
const fecharCaixa = async () => {
  await app.executar('vendas.caixa.abrir', { trocoInicialCentavos: 1000 });
  momento = '2026-12-23 18:00:00';
  const caixaId = app.ctx.banco.valor<number>('SELECT id FROM caixas');
  expect(await app.executar('vendas.caixa.fechar', { caixaId, contado: { dinheiro: 1000 } })).toMatchObject({ ok: true });
};

describe('desligar e fechar', () => {
  it('caixa fechado e Windows desligando no meio do envio: espera, e o pendrive recebe o dia', async () => {
    const envio = segurar('E');
    await fecharCaixa();
    await envio.inicio;
    const e = encerrar();
    expect(e.desligar(['shutdown'])).toBe(true);
    envio.soltar();
    await e.saiu;
    // Uma cópia só: o X ou o desligamento logo depois do caixa não faz outra igual.
    expect(copias('E')).toEqual(['estoque-2026-12-23_090000-manual.db', 'estoque-2026-12-23_180000-diario.db']);
    expect(copias('copias')).toHaveLength(2);
  });

  it('pendrive recolocado antes de desligar: segura e manda a cópia que ele deve', async () => {
    renameSync(em('E'), em('gaveta'));
    await fecharCaixa();
    await app.backup.esperarFila();
    expect(situacao().nivel).toBe('erro');
    renameSync(em('gaveta'), em('E'));
    const e = encerrar();
    expect(e.desligar(['shutdown'])).toBe(true);
    await e.saiu;
    expect(copias('E')).toContain('estoque-2026-12-23_180000-diario.db');
    expect(app.backup.copiaPendente()).toBe(false);
  });

  it('passou do limite ao desligar: fecha, e o aviso fica para a próxima abertura', async () => {
    const envio = segurar('E');
    vender();
    momento = '2026-12-23 18:00:00';
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const e = encerrar();
    e.desligar(['shutdown']);
    await envio.inicio;
    await vi.advanceTimersByTimeAsync(91_000);
    vi.useRealTimers();
    expect(e.sair).toHaveBeenCalled();
    expect(e.perguntar).not.toHaveBeenCalled();
    const gravado = readFileSync(em('dados', 'backup.json'), 'utf8');
    expect(gravado).toMatch(/não terminou/);
    expect(situacao()).toMatchObject({ nivel: 'erro' });
    expect(readFileSync(em('dados', 'erros.log'), 'utf8')).toMatch(/não terminou/);
    envio.soltar();
    await app.backup.esperarFila();
  });

  it('computador desligado à força no meio do envio: ao abrir, o pendrive recebe o que faltou', async () => {
    const envio = segurar('E');
    vender();
    momento = '2026-12-23 18:00:00';
    const copia = app.backup.copiar('manual');
    await envio.inicio;
    const noDisco = readFileSync(em('dados', 'backup.json'));
    envio.soltar();
    await copia;
    rmSync(em('E', 'estoque-2026-12-23_180000-manual.db'));
    writeFileSync(em('dados', 'backup.json'), noDisco); // como ficou na hora em que a energia acabou
    momento = '2026-12-23 18:05:00';
    await reabrir();
    await app.backup.verificarDiaria();
    expect(copias('E')).toHaveLength(2);
  });

  it('caixa e X em seguida, pendrive lento: os 90 segundos não contam as duas cópias', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    // Um minuto por cópia no pendrive. O relógio de mentira só anda enquanto ele segura uma: o resto é disco de verdade, sem hora
    // para acabar, e num computador ocupado o limite venceria antes dele.
    let noPendrive = false;
    let segundos = 0;
    disco.esperar = async (destino) => {
      if (dirname(destino) !== em('E')) return;
      noPendrive = true;
      await new Promise((ok) => setTimeout(ok, 60_000));
      noPendrive = false;
    };
    await fecharCaixa();
    vender();
    const e = encerrar();
    const fechar = e.fechar();
    while (!e.sair.mock.calls.length) {
      if (noPendrive) {
        await vi.advanceTimersByTimeAsync(5_000);
        segundos += 5;
      }
      await new Promise((ok) => setImmediate(ok));
    }
    await fechar;
    expect(segundos).toBe(120); // as duas cópias foram mesmo feitas, e juntas passam dos 90
    expect(e.perguntar).not.toHaveBeenCalled();
    expect(e.sair).toHaveBeenCalled();
  });
});

describe('disco cheio', () => {
  const cheio = (...pastas: string[]) => {
    disco.codigo = (acao, c) => (acao !== 'apagar' && pastas.some((p) => c.startsWith(em(p))) ? 'ENOSPC' : null);
  };

  it('C: cheio: o pendrive recebe assim mesmo, e o aviso diz qual lugar falhou', async () => {
    cheio('copias', 'dados');
    vender();
    momento = '2026-12-24 09:00:00';
    await app.backup.verificarDiaria();
    expect(copias('E')).toContain('estoque-2026-12-24_090000-diario.db');
    expect(situacao()).toMatchObject({ nivel: 'erro', ultimoSucessoEm: momento });
    expect(situacao().mensagem).toContain(`neste computador, em "${em('copias')}": Não há espaço livre`);
    expect(situacao().mensagem).toMatch(/pendrive ou na outra pasta escolhida foi feita/);
    momento = '2026-12-24 09:30:00';
    await app.backup.verificarDiaria();
    expect(copias('E')).toHaveLength(2); // não repete no pendrive a cada meia hora

    disco.codigo = () => null;
    momento = '2026-12-24 10:00:00';
    await app.backup.verificarDiaria();
    expect(situacao()).toMatchObject({ nivel: 'ok', mensagem: null });
  });

  it('dois pendrives com o C: cheio: os dois recebem a mesma cópia', async () => {
    mkdirSync(em('F'));
    await app.backup.adicionarPasta(em('F'));
    cheio('copias', 'dados');
    momento = '2026-12-24 09:00:00';
    await app.backup.copiar('manual');
    for (const p of ['E', 'F']) expect(copias(p)).toContain('estoque-2026-12-24_090000-manual.db');
  });

  it('nenhum lugar aceitou: lança, dizendo onde', async () => {
    cheio('copias', 'dados', 'E');
    rmSync(em('E'), { recursive: true });
    await expect(app.backup.copiar('manual')).rejects.toThrow(em('copias'));
    expect(situacao().mensagem).not.toMatch(/foi feita/);
  });

  it('sem Documentos e com a reserva cheia: vermelho com o motivo, não "estão indo para"', async () => {
    await reabrir({ pastaBackup: null });
    await parar('E');
    cheio('dados');
    momento = '2026-12-24 09:00:00';
    await app.backup.verificarDiaria();
    expect(situacao().nivel).toBe('erro');
    expect(situacao().mensagem).toMatch(/Não há espaço livre/);
  });

  it('a sobra que enche o pendrive sai antes da cópia', async () => {
    const sobra = em('E', 'estoque-2026-12-20_180000-fechamento.db.parcial');
    writeFileSync(sobra, 'x');
    disco.codigo = (acao, c) => (acao === 'copiar' && dirname(c) === em('E') && existsSync(sobra) ? 'ENOSPC' : null);
    momento = '2026-12-24 09:00:00';
    await app.backup.verificarDiaria();
    expect(situacao().nivel).toBe('ok');
    expect(existsSync(sobra)).toBe(false);
  });

  it('sem espaço para a nova: tira as dispensáveis e tenta de novo', async () => {
    for (const h of ['10', '11', '12']) writeFileSync(em('E', nomeDaCopia(`2026-12-22 ${h}:00:00`, 'diario')), 'x');
    disco.codigo = (acao, c) => (acao === 'copiar' && dirname(c) === em('E') && copias('E').length > 2 ? 'ENOSPC' : null);
    momento = '2026-12-24 09:00:00';
    await app.backup.verificarDiaria();
    expect(situacao().nivel).toBe('ok');
    expect(copias('E')).toEqual(['estoque-2026-12-22_120000-diario.db', 'estoque-2026-12-23_090000-manual.db', 'estoque-2026-12-24_090000-diario.db']);
  });

  it('pendrive onde cabem 8 cópias, 65 dias seguidos: a do dia entra sempre', async () => {
    disco.codigo = (acao, c) => (acao === 'copiar' && dirname(c) === em('E') && copias('E').length >= 8 ? 'ENOSPC' : null);
    for (let i = 1; i <= 65; i++) {
      momento = `${new Date(Date.UTC(2026, 11, 23 + i)).toISOString().slice(0, 10)} 09:00:00`;
      app.relogio.conferir(); // o programa faz isso sozinho; sem uso por 45 dias, a data é suspeita e nada é apagado
      await app.backup.copiar('diario');
      expect([momento, situacao().mensagem]).toEqual([momento, null]);
      expect(copias('E').at(-1)).toBe(nomeDaCopia(momento, 'diario'));
      expect(copias('E').length).toBeLessThanOrEqual(8);
    }
  }, 90_000);

  it('nem tirando tudo cabe: pede um pendrive maior e deixa a mais nova', async () => {
    for (const d of ['20', '21', '22']) writeFileSync(em('E', nomeDaCopia(`2026-12-${d} 10:00:00`, 'diario')), 'x');
    disco.codigo = (acao, c) => (acao === 'copiar' && dirname(c) === em('E') ? 'ENOSPC' : null);
    momento = '2026-12-24 09:00:00';
    await app.backup.verificarDiaria();
    expect(situacao().mensagem).toContain('Este pendrive ficou pequeno para os dados da loja. Use um maior.');
    expect(copias('E')).toEqual(['estoque-2026-12-23_090000-manual.db']);
  });

  it('enquanto o Windows diz que não cabe, tira mais uma sem gravar tudo de novo', async () => {
    for (const d of ['19', '20', '21', '22']) writeFileSync(em('E', nomeDaCopia(`2026-12-${d} 10:00:00`, 'diario')), 'x');
    let tentativas = 0;
    // Cabe com duas cópias lá: até então o espaço cresce, mas não chega.
    await reabrir({ espaco: async (p) => ({ livre: p !== em('E') || copias('E').length <= 2 ? 50e9 : 1000 - copias('E').length, total: 100e9 }) });
    disco.codigo = (acao, c) => {
      if (acao !== 'copiar' || dirname(c) !== em('E')) return null;
      tentativas += 1;
      return copias('E').length > 2 ? 'ENOSPC' : null;
    };
    momento = '2026-12-24 09:00:00';
    await app.backup.verificarDiaria();
    expect(situacao().nivel).toBe('ok');
    expect(tentativas).toBe(2);
    expect(copias('E')).toHaveLength(3);
  });

  it('ordem de saída com cópia do futuro: só a idade conta, e ficam a mais nova de todas e a mais nova até agora', () => {
    const nomes = ['2026-10-31 09', '2026-11-22 08', '2026-11-22 09', '2026-12-22 18', '2026-12-23 18'].map((d) => nomeDaCopia(`${d}:00:00`, 'diario'));
    expect(copiasPorFalta(nomes, '2026-11-23 09:00:00')).toEqual([nomes[0], nomes[1], nomes[3]]);
    expect(copiasDispensaveis(nomes, '2026-11-23 09:00:00')).toEqual([nomes[1]]);
  });

  it('ordem de saída: depois das dispensáveis, da mais velha para a mais nova, que não entra', () => {
    const nomes = ['2026-10-31', '2026-12-21', '2026-12-22'].map((d) => nomeDaCopia(`${d} 09:00:00`, 'diario'));
    const repetida = nomeDaCopia('2026-12-21 08:00:00', 'diario');
    expect(copiasPorFalta([...nomes, repetida, 'foto.jpg'], '2026-12-23 09:00:00')).toEqual([repetida, nomes[0], nomes[1]]);
  });

  it('disco ficando sem folga: guarda só a mais nova e as de datas espaçadas', async () => {
    const encher = () => { for (const h of ['10', '11', '12']) writeFileSync(em('copias', nomeDaCopia(`2026-12-22 ${h}:00:00`, 'diario')), 'x'); };
    encher();
    momento = '2026-12-24 09:00:00';
    await reabrir({ espaco: async () => ({ livre: 50e9, total: 100e9 }) });
    await app.backup.copiar('manual');
    expect(copias('copias')).toHaveLength(5);
    await reabrir({ espaco: async () => ({ livre: 1e9, total: 100e9 }) });
    momento = '2026-12-24 10:00:00';
    await app.backup.copiar('manual');
    expect(copias('copias')).toEqual([
      'estoque-2026-12-22_120000-diario.db', 'estoque-2026-12-23_090000-manual.db', 'estoque-2026-12-24_100000-manual.db',
    ]);
  });

  it('dispensáveis: nunca a mais nova, a de cada dia da semana, a de cada semana e a de cada mês', () => {
    const nomes = Array.from({ length: 200 }, (_, i) => {
      const d = new Date(Date.UTC(2026, 11, 23) - i * 86_400_000).toISOString().slice(0, 10);
      return [nomeDaCopia(`${d} 09:00:00`, 'diario'), nomeDaCopia(`${d} 18:00:00`, 'fechamento')];
    }).flat();
    const futura = nomeDaCopia('2036-01-01 09:00:00', 'diario');
    const sai = copiasDispensaveis([...nomes, futura], '2026-12-23 19:00:00');
    const ficam = nomes.filter((n) => !sai.includes(n));
    expect(sai).not.toContain(futura); // o relógio errado pode ser o daqui
    expect(ficam[0]).toBe('estoque-2026-12-23_180000-fechamento.db');
    expect(ficam.every((n) => n.includes('fechamento'))).toBe(true);
    expect(ficam.filter((n) => n > 'estoque-2026-12-17')).toHaveLength(7);
    expect(new Set(ficam.map((n) => n.slice(8, 15))).size).toBe(7); // todos os meses
    expect(ficam.length).toBeLessThan(18);
    expect(sai[0]).toMatch(/090000/); // a repetida do dia sai antes da única do dia
  });

  it('uma sobra que não se deixa apagar não para a limpeza das antigas', async () => {
    const sobra = em('E', 'estoque-2026-12-20_180000-fechamento.db.parcial');
    writeFileSync(sobra, 'x');
    for (let i = 10; i < 40; i++) writeFileSync(em('E', nomeDaCopia(`2026-10-01 10:${i}:00`, 'diario')), 'x');
    disco.codigo = (acao, c) => (acao === 'apagar' && c === sobra ? 'UNKNOWN' : null);
    await app.backup.copiar('manual');
    expect(copias('E').length).toBeLessThan(15);
  });
});

describe('meio do dia com um lugar falhando', () => {
  /** Uma venda por hora, das 08:30 às 18:30, com os dois relógios do programa. */
  const diaInteiro = async (antesDe: (hora: string) => void = () => undefined) => {
    for (let h = 8; h <= 18; h++) {
      for (const m of ['30', '59']) {
        momento = `2026-12-24 ${String(h).padStart(2, '0')}:${m}:00`;
        antesDe(momento.slice(11, 16));
        if (m === '30') vender();
        await app.backup.verificarDuranteODia(true);
        await app.backup.verificarDiaria();
      }
    }
  };
  const horas = (pasta: string) => copias(pasta).filter((n) => n.includes('2026-12-24')).map((n) => n.slice(19, 23));

  it('um pendrive fora: os outros lugares recebem a cada 3 horas', async () => {
    mkdirSync(em('F'));
    await app.backup.adicionarPasta(em('F'));
    renameSync(em('E'), em('gaveta'));
    await diaInteiro();
    expect(horas('F')).toEqual(['0830', '1130', '1430', '1730']);
    expect(horas('copias')).toEqual(['0830', '1130', '1430', '1730']);
  });

  it('computador que não aceita cópia: o pendrive recebe a cada 3 horas', async () => {
    disco.codigo = (acao, c) => (acao === 'criar' && !c.startsWith(em('E')) ? 'EIO' : null);
    await diaInteiro();
    expect(horas('E')).toEqual(['0830', '1130', '1430', '1730']);
  });

  it.each([['13:30', '09:00'], ['20:00', '08:00']])('hora acertada com o programa aberto, de %s para %s: a próxima venda já é copiada', async (errada, certa) => {
    momento = `2026-12-24 ${errada}:00`;
    await app.backup.verificarDiaria();
    momento = `2026-12-24 ${certa}:00`;
    await app.backup.verificarDuranteODia(true);
    expect(horas('E')).toHaveLength(1); // nada novo
    vender();
    await app.backup.verificarDuranteODia(true);
    expect(horas('E')[0]).toBe(certa.replace(':', ''));
    momento = `2026-12-24 ${certa.slice(0, 3)}30:00`;
    vender();
    await app.backup.verificarDuranteODia(true);
    expect(horas('E')).toHaveLength(2); // e volta a contar as 3 horas
  });

  it('o computador volta a aceitar à tarde: o pendrive também recebe a cópia nova', async () => {
    disco.codigo = (acao, c) => (acao === 'criar' && !c.startsWith(em('E')) ? 'EIO' : null);
    await diaInteiro((hora) => {
      if (hora === '12:59') disco.codigo = () => null;
      if (hora === '13:30') expect(horas('E')).toEqual(['0830', '1130', '1259']); // na mesma hora, sem esperar a próxima vez
    });
    expect(horas('copias')).toEqual(['1259', '1559', '1859']);
    expect(horas('E')).toEqual(['0830', '1130', '1259', '1559', '1859']);
  });
});

describe('estado de cada pasta', () => {
  it('clone em outra letra: quando o pendrive escolhido volta, é ele que recebe', async () => {
    cpSync(em('E'), em('D'), { recursive: true });
    renameSync(em('E'), em('gaveta'));
    momento = '2026-12-24 09:00:00';
    await app.backup.verificarDiaria();
    expect(situacao().pastasExtras).toEqual([em('D')]);
    expect(situacao().lugares).toContainEqual({ id: expect.any(String), extra: true, pasta: em('D'), ok: true, mensagem: null, antes: em('E') });
    renameSync(em('gaveta'), em('E'));
    momento = '2026-12-25 09:00:00';
    await app.backup.verificarDiaria();
    expect(situacao()).toMatchObject({ nivel: 'ok', pastasExtras: [em('E')] });
    expect(copias('E')).toContain('estoque-2026-12-25_090000-diario.db');
  });

  it.each([true, false])('pendrive em "Parar de copiar" (ligado na hora: %s) não recebe no lugar do novo quando as letras mudam', async (ligado) => {
    mkdirSync(em('F'));
    await app.backup.adicionarPasta(em('F'));
    if (!ligado) renameSync(em('E'), em('gaveta'));
    parar('E');
    renameSync(em(ligado ? 'E' : 'gaveta'), em('D')); // o velho
    renameSync(em('F'), em('E')); // o novo
    const antes = copias('D');
    momento = '2026-12-24 18:00:00';
    vender();
    await app.backup.copiar('fechamento');
    expect(copias('E')).toContain('estoque-2026-12-24_180000-fechamento.db');
    expect(copias('D')).toEqual(antes);
    expect(situacao()).toMatchObject({ nivel: 'ok', pastasExtras: [em('E')] });
  });

  const diaDe = async (dia: string, hora = '18') => {
    momento = `2026-12-${dia} ${hora}:00:00`;
    vender();
    await app.backup.copiar('fechamento');
    return `estoque-2026-12-${dia}_${hora}0000-fechamento.db`;
  };

  it('pendrive volta em outra letra e a pessoa o adiciona de novo: a linha é a mesma, e ele continua recebendo', async () => {
    const [{ id } = { id: '' }] = situacao().lugares.filter((l) => l.extra);
    renameSync(em('E'), em('gaveta'));
    momento = '2026-12-24 08:30:00';
    await app.backup.verificarDiaria();
    expect(situacao().mensagem).toContain('Não achei o lugar escolhido');
    renameSync(em('gaveta'), em('F'));
    expect(await app.backup.adicionarPasta(em('F'))).toMatchObject({ nivel: 'ok', pastasExtras: [em('F')] });
    expect(situacao().lugares.filter((l) => l.extra)).toEqual([{ id, extra: true, pasta: em('F'), ok: true, mensagem: null }]);
    expect(copias('F')).toContain('estoque-2026-12-24_083000-manual.db');
    expect(await diaDe('24')).toSatisfy((n: string) => copias('F').includes(n));
    expect(linhas()).toEqual([['F', true]]);
    await reabrir();
    expect(await diaDe('25')).toSatisfy((n: string) => copias('F').includes(n));
  });

  it('dois pendrives, um em casa e o outro na letra dele: parar o que falta não tira o que está ligado', async () => {
    mkdirSync(em('F'));
    await app.backup.adicionarPasta(em('F'));
    renameSync(em('E'), em('casa'));
    renameSync(em('F'), em('E'));
    await diaDe('24');
    expect(linhas()).toEqual([['E', false], ['E', true]]);
    parar('E', false);
    expect(linhas()).toEqual([['E', true]]);
    expect(existsSync(em('E', 'estoque-da-loja.txt'))).toBe(true); // a marca é do que ficou
    expect(await diaDe('25')).toSatisfy((n: string) => copias('E').includes(n));
    expect(situacao().nivel).toBe('ok');
  });

  it('os dois trocaram de letra: parar um tira só ele, e a marca só dele', async () => {
    mkdirSync(em('F'));
    await app.backup.adicionarPasta(em('F'));
    renameSync(em('E'), em('x'));
    renameSync(em('F'), em('E'));
    renameSync(em('x'), em('F'));
    await diaDe('24');
    expect(linhas()).toEqual([['F', true], ['E', true]]);
    parar('F');
    expect(linhas()).toEqual([['E', true]]);
    expect(['E', 'F'].map((p) => existsSync(em(p, 'estoque-da-loja.txt')))).toEqual([true, false]);
    const nova = await diaDe('25');
    expect(copias('E')).toContain(nova);
    expect(copias('F')).not.toContain(nova);
  });

  it('pasta copiada do pendrive, com ele ainda ligado: entra como outra linha', async () => {
    cpSync(em('E'), em('D'), { recursive: true });
    await app.backup.adicionarPasta(em('D'));
    const nova = await diaDe('24');
    expect(linhas()).toEqual([['E', true], ['D', true]]);
    for (const l of ['E', 'D']) expect(copias(l)).toContain(nova);
  });

  it('dois pendrives da lista trocam de letra: cada um continua sendo o seu', async () => {
    mkdirSync(em('F'));
    await app.backup.adicionarPasta(em('F'));
    renameSync(em('E'), em('x'));
    renameSync(em('F'), em('E'));
    momento = '2026-12-24 18:00:00';
    await app.backup.copiar('manual');
    expect(situacao().pastasExtras).toContain(em('E'));
    expect(situacao().lugares).toContainEqual({ id: expect.any(String), extra: true, pasta: em('E'), ok: true, mensagem: null, antes: em('F') });
    expect(situacao().mensagem).toContain('não é o que você escolheu');
    renameSync(em('x'), em('F'));
    await app.backup.verificarDiaria();
    for (const p of ['E', 'F']) expect(copias(p)).toContain('estoque-2026-12-24_180000-manual.db');
    expect(situacao().nivel).toBe('ok');
  });

  it('"Parar de copiar" no meio da cópia: a pasta não volta com aviso nem recebe mais nada', async () => {
    const envio = segurar('E');
    disco.codigo = (acao, c) => (acao === 'copiar' && dirname(c) === em('E') ? 'EIO' : null);
    const copia = app.backup.copiar('manual');
    await envio.inicio;
    parar('E');
    envio.soltar();
    await copia;
    expect(situacao()).toMatchObject({ nivel: 'atencao', pastasExtras: [] });
    expect(situacao().lugares.filter((l) => l.ok !== null).map((l) => l.pasta)).toEqual([em('copias')]);
    disco.codigo = () => null;
    const antes = copias('E');
    momento = '2026-12-23 09:30:00';
    await app.backup.verificarDiaria();
    expect(copias('E')).toEqual(antes);
  });

  it('Documentos sumiu e voltou no mesmo dia: o aviso fala do que é verdade agora', async () => {
    disco.codigo = (acao, c) => (acao === 'criar' && c === em('copias') ? 'EIO' : null);
    momento = '2026-12-23 10:00:00';
    await app.backup.copiar('manual');
    expect(situacao().mensagem).toMatch(/não aceitou/);
    disco.codigo = () => null;
    await reabrir({ pastaBackup: null });
    await app.backup.verificarDiaria();
    expect(situacao()).toMatchObject({ nivel: 'atencao' });
    expect(situacao().mensagem).toMatch(/não encontrou a pasta Documentos/);

    rmSync(em('copias'), { recursive: true });
    momento = '2026-12-23 11:00:00';
    await reabrir();
    await app.backup.verificarDiaria();
    expect(situacao()).toMatchObject({ nivel: 'ok', mensagem: null });
    expect(copias('copias')).toHaveLength(1);
  });

  it('restaurar não apaga o aviso do pendrive que está fora', async () => {
    const [boa] = await app.backup.listar();
    renameSync(em('E'), em('gaveta'));
    momento = '2026-12-23 10:00:00';
    await app.backup.copiar('manual');
    await app.backup.restaurar(em('copias', basename(boa?.caminho ?? '')));
    expect(situacao().nivel).toBe('erro');
    renameSync(em('gaveta'), em('E'));
    await app.backup.verificarDiaria();
    expect(situacao().nivel).toBe('ok');
  });

  it('dois pendrives que se revezam na mesma letra: fechar sem nada novo manda a cópia para o que está ligado', async () => {
    cpSync(em('E'), em('outro'), { recursive: true });
    momento = '2026-12-23 18:00:00';
    vender();
    await app.backup.copiar('diario');
    expect(app.backup.copiaPendente()).toBe(false);
    renameSync(em('E'), em('gaveta'));
    expect(app.backup.copiaPendente()).toBe(false); // fora do computador, já com a cópia
    renameSync(em('outro'), em('E'));
    expect(app.backup.copiaPendente()).toBe(true);
    await app.backup.concluir();
    expect(copias('E')).toContain('estoque-2026-12-23_180000-diario.db');
    expect(app.backup.copiaPendente()).toBe(false);
  });

  it('a cópia foi para o clone e o pendrive voltou antes de fechar: ele também recebe', async () => {
    cpSync(em('E'), em('D'), { recursive: true });
    renameSync(em('E'), em('gaveta'));
    momento = '2026-12-23 18:00:00';
    vender();
    await app.backup.copiar('diario');
    renameSync(em('gaveta'), em('E'));
    await app.backup.concluir();
    expect(copias('E')).toContain('estoque-2026-12-23_180000-diario.db');
  });

  it.each(['', '\0\0\0\0', '{"lugares":[{"ti', 'null', '{"lugares":[{}]}'])('registro estragado (%j): vale o de antes', async (texto) => {
    app.gerente.fechar();
    writeFileSync(em('dados', 'backup.json'), texto);
    app = await abrir();
    expect(situacao().pastasExtras).toEqual([em('E')]);
    momento = '2026-12-24 09:00:00';
    await app.backup.verificarDiaria();
    expect(copias('E')).toContain('estoque-2026-12-24_090000-diario.db');
    await reabrir();
    expect(situacao()).toMatchObject({ nivel: 'ok', pastasExtras: [em('E')] });
  });

  it('os dois registros estragados: vermelho pedindo o pendrive, que entra sem pergunta', async () => {
    app.gerente.fechar();
    for (const n of ['backup.json', 'backup.json.anterior']) writeFileSync(em('dados', n), '');
    app = await abrir();
    await app.backup.copiar('manual');
    await reabrir();
    expect(situacao()).toMatchObject({ nivel: 'erro', pastasExtras: [] });
    expect(situacao().mensagem).toMatch(/perdeu a lista dos pendrives.*Adicionar pendrive ou pasta/);
    expect(await app.backup.adicionarPasta(em('E'))).toMatchObject({ nivel: 'ok', pastasExtras: [em('E')] });
  });

  it('lê o registro da versão 1.0.0', async () => {
    app.gerente.fechar();
    writeFileSync(em('dados', 'backup.json'), JSON.stringify({
      pastasExtras: [em('E')], ultimoSucessoEm: momento, ultimoArquivo: em('copias', copias('copias')[0] ?? ''), dadosDanificados: false,
      ultimosResultados: [{ pasta: em('copias'), ok: true, mensagem: null }, { pasta: em('E'), ok: false, mensagem: 'Sumiu.' }],
    }));
    app = await abrir();
    expect(situacao()).toMatchObject({ nivel: 'erro', pastasExtras: [em('E')], ultimoSucessoEm: momento });
    await app.backup.verificarDiaria();
    expect(situacao().nivel).toBe('ok');
  });
});

describe('pendrive que vem com cópias', () => {
  /** Outro computador: dados e Documentos vazios, o mesmo pendrive. */
  const computadorNovo = async () => {
    app.gerente.fechar();
    for (const p of ['dados', 'copias']) rmSync(em(p), { recursive: true });
    app = await abrir();
  };

  it.each(['2027-01-24 09:00:00', '2036-01-24 09:00:00'])('cópia feita com o relógio em %s não é a oferecida, e vai marcada para o fim da lista', async (errada) => {
    momento = errada;
    await app.backup.copiar('manual');
    momento = '2026-12-24 09:00:00';
    app.relogio.confirmar();
    vender('Depois');
    await app.backup.copiar('manual');
    await computadorNovo();
    const r = await app.backup.adicionarPasta(em('E'));
    expect(r.outraLoja?.copia.criadaEm).toBe('2026-12-24 09:00:00');
    await app.backup.adicionarPasta(em('E'), true);
    const lista = await app.backup.listar();
    expect(lista.at(-1)).toMatchObject({ criadaEm: errada, dataErrada: true });
    expect(lista[0]?.dataErrada).toBeUndefined();
  });

  it('cópias de outra loja: pergunta mesmo com algo já cadastrado, e não oferece a cópia mais velha', async () => {
    momento = '2026-12-23 12:00:00';
    await computadorNovo();
    vender('Teste');
    const antes = copias('E');
    const r = await app.backup.adicionarPasta(em('E'));
    expect(r).toMatchObject({ pastasExtras: [], outraLoja: {
      copia: { criadaEm: '2026-12-23 09:00:00' }, copiaAte: '2026-12-23 09:00:00', dadosAte: '2026-12-23 12:00:00', podeRestaurar: false,
    } });
    expect(copias('E')).toEqual(antes);
    expect(await app.backup.adicionarPasta(em('E'), true)).toMatchObject({ nivel: 'ok', pastasExtras: [em('E')] });
    expect(produtos()).toEqual(['Teste']);
  });

  it('computador novo um mês atrasado: oferece a última cópia feita e avisa da data', async () => {
    for (let d = 1; d <= 23; d++) {
      momento = `2026-12-${String(d).padStart(2, '0')} 18:00:00`;
      if (d === 1) app.relogio.confirmar();
      vender(`Dia ${d}`);
      await app.backup.copiar('fechamento');
    }
    momento = '2026-12-05 10:00:00';
    await computadorNovo();
    const { outraLoja } = await app.backup.adicionarPasta(em('E'));
    expect(outraLoja).toMatchObject({
      copia: { criadaEm: '2026-12-23 18:00:00' }, copiaAte: '2026-12-23 18:00:00', podeRestaurar: true, dataDoComputador: '2026-12-05 10:00:00',
    });
    await app.backup.restaurar(outraLoja?.copia.caminho ?? '');
    expect(produtos()).toContain('Dia 23');
    expect(app.relogio.conferir().problema?.tipo).toBe('voltou');
  });

  it.each(['2026-12-23 07:00:00', '2026-12-23 10:30:00'])('computador novo no fuso errado (%s): oferece a do meio-dia, não a da manhã', async (agora) => {
    momento = '2026-12-23 12:00:00';
    vender('Da manhã');
    await app.backup.copiar('manual');
    momento = agora;
    await computadorNovo();
    expect((await app.backup.adicionarPasta(em('E'))).outraLoja?.copia.criadaEm).toBe('2026-12-23 12:00:00');
  });

  it.each(['2026-12-23 13:00:00', '2026-11-23 18:00:00'])('computador novo com relógio atrasado (%s) e pendrive quase cheio: a última do antigo continua lá', async (agora) => {
    momento = '2026-12-23 18:00:00';
    vender('Última do dia');
    await app.backup.copiar('fechamento');
    const doAntigo = copias('E');
    momento = agora;
    app.gerente.fechar();
    for (const p of ['dados', 'copias']) rmSync(em(p), { recursive: true });
    app = await abrir({ espaco: async (p) => ({ livre: p === em('E') ? 1e9 : 50e9, total: 100e9 }) });
    await app.backup.adicionarPasta(em('E'), true);
    vender('Aqui');
    momento = agora.replace(':00:00', ':30:00');
    await app.backup.copiar('manual');
    expect(situacao().nivel).toBe('ok');
    expect(copias('E')).toEqual(expect.arrayContaining(doAntigo));
    // Sem lugar para a do dia: saem as mais velhas, e a última do antigo ainda fica.
    const cabem = copias('E').length;
    disco.codigo = (acao, c) => (acao === 'copiar' && dirname(c) === em('E') && copias('E').length >= cabem ? 'ENOSPC' : null);
    for (const m of ['40', '50']) {
      momento = agora.replace(':00:00', `:${m}:00`);
      await app.backup.copiar('manual');
      expect(situacao().nivel).toBe('ok');
      expect(copias('E')).toContain('estoque-2026-12-23_180000-fechamento.db');
      expect(copias('E')).toContain(nomeDaCopia(momento, 'manual'));
    }
  });

  it('computador velho um dia adiantado: oferece a do fechamento, não a da manhã', async () => {
    momento = '2026-12-25 08:30:00';
    await app.backup.copiar('diario');
    vender('Venda do dia');
    momento = '2026-12-25 18:00:00';
    await app.backup.copiar('fechamento');
    momento = '2026-12-25 09:00:00';
    await computadorNovo();
    expect((await app.backup.adicionarPasta(em('E'))).outraLoja).toMatchObject({ copia: { criadaEm: '2026-12-25 18:00:00' }, dataDoComputador: momento });
  });

  it('a pessoa tinha voltado para uma cópia antiga de propósito: a oferecida é a do que ela fez depois', async () => {
    for (const d of ['24', '25']) {
      momento = `2026-12-${d} 18:00:00`;
      vender(`Errada ${d}`);
      await app.backup.copiar('manual');
    }
    momento = '2026-12-26 09:00:00';
    await app.backup.restaurar(em('E', 'estoque-2026-12-23_090000-manual.db'));
    vender('Certa');
    await app.backup.copiar('manual');
    momento = '2026-12-27 09:00:00';
    await computadorNovo();
    const { outraLoja } = await app.backup.adicionarPasta(em('E'));
    expect(outraLoja?.copia.criadaEm).toBe('2026-12-26 09:00:00');
    expect(outraLoja?.dataDoComputador).toBeUndefined();
  });

  it('pasta deste mesmo computador volta sem pergunta', async () => {
    parar('E');
    expect((await app.backup.adicionarPasta(em('E'))).outraLoja).toBeUndefined();
    expect(situacao().pastasExtras).toEqual([em('E')]);
  });

  it.each(['com', 'sem'])('restaurou no computador novo e vendeu: a pasta antiga (%s a marca) entra sem pergunta', async (marca) => {
    const [boa] = copias('E');
    await computadorNovo();
    await app.backup.restaurar(em('E', boa ?? ''));
    for (const dia of ['24', '25', '26']) {
      momento = `2026-12-${dia} 18:00:00`;
      vender(`Dia${dia}`);
    }
    if (marca === 'sem') rmSync(em('E', 'estoque-da-loja.txt'));
    const r = await app.backup.adicionarPasta(em('E'));
    expect(r).toMatchObject({ nivel: 'ok', pastasExtras: [em('E')] });
    expect(r.outraLoja).toBeUndefined();
    expect(produtos()).toEqual(['Saia', 'Dia24', 'Dia25', 'Dia26']);
  });

  it('a cópia é mais nova que o teste feito aqui: pode restaurar, mesmo sem a marca na pasta', async () => {
    momento = '2026-12-24 18:00:00';
    vender('Ultima');
    await app.backup.copiar('manual');
    rmSync(em('E', 'estoque-da-loja.txt'));
    momento = '2026-12-24 08:00:00';
    await computadorNovo();
    vender('Teste');
    momento = '2026-12-25 08:00:00';
    expect((await app.backup.adicionarPasta(em('E'))).outraLoja).toMatchObject({ podeRestaurar: true, copiaAte: '2026-12-24 18:00:00', dadosAte: '2026-12-24 08:00:00' });
  });

  it('restaurar outra loja troca o código da marca, e o pendrive continua recebendo', async () => {
    const codigo = () => /Código: .*/.exec(readFileSync(em('E', 'estoque-da-loja.txt'), 'utf8'))?.[0];
    const antes = codigo();
    momento = '2026-12-23 12:00:00';
    await computadorNovo();
    vender('Teste');
    await app.backup.adicionarPasta(em('E'), true);
    expect(codigo()).not.toBe(antes);
    await app.backup.restaurar(em('E', 'estoque-2026-12-23_090000-manual.db'));
    momento = '2026-12-24 09:00:00';
    await app.backup.copiar('manual');
    expect(situacao().nivel).toBe('ok');
    expect(codigo()).toBe(antes);
  });
});
