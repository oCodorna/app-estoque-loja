import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { popular } from '../dev/dados-ficticios';
import { modulos } from '../src/modulos/principal';
import { criarAplicacao } from '../src/principal/aplicacao';
import { abrirBanco, type Banco } from '../src/principal/banco/driver';
import { migracoesDoPrograma } from '../src/principal/banco/migracoes';
import { migrar } from '../src/principal/banco/migrador';
import { plataformaFalsa } from './apoio';

/** As da versão 1.0.0, a primeira entregue. As de 500 em diante vieram depois. */
const DA_PRIMEIRA = [1, 100, 200, 300, 301];
const todas = migracoesDoPrograma(modulos);
const raiz = mkdtempSync(join(tmpdir(), 'atualizacao-teste-'));
afterEach(() => { rmSync(raiz, { recursive: true, force: true }); });

/** Tudo que há em cada tabela, menos o controle das migrações. */
const conteudo = (banco: Banco) =>
  Object.fromEntries(
    banco
      .todos<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'migracoes' ORDER BY name")
      .map(({ name }) => [name, banco.todos(`SELECT * FROM "${name}"`)]),
  );

/** BANCO_ANTIGO=caminho usa uma cópia de um loja.db de verdade da versão 1.0.0, em vez do criado aqui. */
it('loja da versão 1.0.0 com dados: as migrações novas rodam em ordem, com cópia antes, e nada muda no que já havia', async () => {
  mkdirSync(join(raiz, 'dados'));
  const caminho = join(raiz, 'dados', 'loja.db');
  if (process.env.BANCO_ANTIGO) copyFileSync(process.env.BANCO_ANTIGO, caminho);
  const antigo = abrirBanco(caminho);
  if (!process.env.BANCO_ANTIGO) {
    migrar(antigo, todas.filter((m) => m.numero < 500), () => '2026-12-01 08:00:00');
    popular(antigo, { hoje: '2026-12-23' });
  }
  expect(antigo.todos<{ numero: number }>('SELECT numero FROM migracoes ORDER BY numero').map((m) => m.numero)).toEqual(DA_PRIMEIRA);
  const antes = conteudo(antigo);
  expect(antes.vendas?.length).toBeGreaterThan(10);
  antigo.fechar();

  let vezes = 0; // cada consulta à hora é mais tarde que a anterior: aplicada_em diz a ordem em que rodaram
  const agora = () => {
    vezes += 1;
    return `2026-12-24 09:${String(Math.floor(vezes / 60)).padStart(2, '0')}:${String(vezes % 60).padStart(2, '0')}`;
  };
  const app = await criarAplicacao({
    pastaDados: join(raiz, 'dados'), pastaBackup: join(raiz, 'copias'), versao: 'nova', plataforma: plataformaFalsa(), agora,
  });
  try {
    const { banco } = app.ctx;
    const novas = todas.map((m) => m.numero).filter((n) => n >= 500).sort((a, b) => a - b);
    expect(novas.slice(0, 4)).toEqual([500, 501, 502, 503]);
    expect(banco.todos<{ numero: number }>('SELECT numero FROM migracoes ORDER BY aplicada_em, numero').map((m) => m.numero)).toEqual([...DA_PRIMEIRA, ...novas]);
    expect(banco.valor('PRAGMA integrity_check')).toBe('ok');
    expect(banco.todos('PRAGMA foreign_key_check')).toEqual([]);
    const { tamanhos, ...resto } = conteudo(banco);
    const { tamanhos: eram = [], ...restoAntes } = antes;
    expect(resto).toMatchObject(restoAntes);
    // A 503 só acrescenta os que faltam: os da loja ficam com o mesmo nome, ordem e situação.
    expect(tamanhos?.slice(0, eram.length)).toEqual(eram);
    if (!process.env.BANCO_ANTIGO) {
      expect(banco.todos<{ nome: string }>('SELECT nome FROM tamanhos ORDER BY ordem, id').map((t) => t.nome).slice(5, 11)).toEqual(['GG', 'XG', 'G1', 'G2', 'G3', '34']);
    }
    expect(antes.entradas?.length).toBeGreaterThan(0);
    expect(banco.valor('SELECT COUNT(*) FROM entradas WHERE contas_guardadas IS NOT NULL')).toBe(0); // coluna da 502: nasce vazia
    expect(banco.valor<string>('SELECT codigo FROM loja')).toMatch(/^loja-\d{14}$/); // o mesmo que as cópias antigas dela dão
    expect(readdirSync(join(raiz, 'copias')).filter((n) => n.includes('antes-atualizar'))).toHaveLength(1);
  } finally {
    app.gerente.fechar();
  }
});
