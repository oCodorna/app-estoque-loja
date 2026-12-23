import { afterEach, describe, expect, it } from 'vitest';
import { criarContextoTeste } from '../../../testes/apoio';
import { modulos } from '../../modulos/principal';
import { abrirBanco, type Banco } from './driver';
import { migracoesAplicadas, migrar, type Migracao } from './migrador';
import { migracoesDoPrograma } from './migracoes';

const agora = () => '2026-12-23 10:00:00';
const abertos: Banco[] = [];
const novo = () => {
  const b = abrirBanco(':memory:');
  abertos.push(b);
  return b;
};
afterEach(() => abertos.splice(0).forEach((b) => b.fechar()));

const v1: Migracao = {
  numero: 1,
  nome: 'cria',
  aplicar: `CREATE TABLE pai (id INTEGER PRIMARY KEY, nome TEXT) STRICT;
    CREATE TABLE filho (id INTEGER PRIMARY KEY, pai_id INTEGER NOT NULL REFERENCES pai (id)) STRICT;`,
};

describe('migrador', () => {
  it('preserva os dados quando uma tabela é recriada', () => {
    const b = novo();
    migrar(b, [v1], agora);
    b.script("INSERT INTO pai VALUES (7, 'Ana'); INSERT INTO filho VALUES (1, 7)");
    const v2: Migracao = {
      numero: 2,
      nome: 'recria pai',
      aplicar: `CREATE TABLE pai_novo (id INTEGER PRIMARY KEY, nome TEXT NOT NULL, fone TEXT) STRICT;
        INSERT INTO pai_novo SELECT id, nome, NULL FROM pai; DROP TABLE pai; ALTER TABLE pai_novo RENAME TO pai;`,
    };
    expect(migrar(b, [v1, v2], agora)).toEqual([2]);
    expect(b.todos('SELECT * FROM pai')).toEqual([{ id: 7, nome: 'Ana', fone: null }]);
    expect(b.valor('SELECT COUNT(*) FROM filho')).toBe(1);
    expect(b.pragma('foreign_keys')).toBe(1);
    expect(migrar(b, [v1, v2], agora)).toEqual([]);
  });

  it('desfaz a migração que falha e mantém as anteriores', () => {
    const b = novo();
    const ruim: Migracao = { numero: 2, nome: 'ruim', aplicar: 'CREATE TABLE x (id INTEGER); SELECT * FROM nao_existe;' };
    expect(() => migrar(b, [v1, ruim], agora)).toThrow();
    expect(migracoesAplicadas(b)).toEqual([1]);
    expect(b.valor("SELECT COUNT(*) FROM sqlite_master WHERE name = 'x'")).toBe(0);
  });

  it('recusa migração que quebra referência', () => {
    const b = novo();
    migrar(b, [v1], agora);
    b.script("INSERT INTO pai VALUES (7, 'Ana'); INSERT INTO filho VALUES (1, 7)");
    expect(() => migrar(b, [v1, { numero: 2, nome: 'apaga', aplicar: 'DELETE FROM pai' }], agora)).toThrow(/quebrada/);
    expect(b.valor('SELECT COUNT(*) FROM pai')).toBe(1);
  });

  it('aplica migração de número menor que chegou depois (módulos em paralelo)', () => {
    const b = novo();
    const m = (numero: number): Migracao => ({ numero, nome: `m${numero}`, aplicar: `CREATE TABLE t${numero} (id INTEGER)` });
    migrar(b, [v1, m(200)], agora);
    expect(migrar(b, [v1, m(100), m(200)], agora)).toEqual([100]);
  });

  it('recusa banco de versão mais nova e número repetido', () => {
    const b = novo();
    migrar(b, [v1, { numero: 9, nome: 'futura', aplicar: 'CREATE TABLE f (id INTEGER)' }], agora);
    expect(() => migrar(b, [v1], agora)).toThrow(/versão mais nova/);
    expect(() => migrar(novo(), [v1, { ...v1, nome: 'outra' }], agora)).toThrow(/repetida/);
  });

  it('as migrações do programa montam um banco íntegro, com todas as views consultáveis', () => {
    const { banco } = criarContextoTeste();
    expect(migracoesAplicadas(banco)).toEqual(migracoesDoPrograma(modulos).map((m) => m.numero).sort((a, b) => a - b));
    expect(banco.pragma('integrity_check')).toBe('ok');
    for (const { name } of banco.todos<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'view'")) {
      expect(() => banco.todos(`SELECT * FROM ${name}`)).not.toThrow();
    }
  });
});
