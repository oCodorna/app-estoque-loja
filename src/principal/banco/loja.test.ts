import { afterEach, expect, it } from 'vitest';
import { modulos } from '../../modulos/principal';
import { abrirBanco, type Banco } from './driver';
import { codigoDaLoja, ultimoLancamento } from './loja';
import { migracoesDoPrograma } from './migracoes';
import { migrar } from './migrador';

const todas = migracoesDoPrograma(modulos);
const antigas = todas.filter((m) => m.numero < 501);
const abertos: Banco[] = [];
const loja = (migracoes = todas, nasceu = '2026-12-01 08:00:00') => {
  const b = abrirBanco(':memory:');
  abertos.push(b);
  migrar(b, migracoes, () => nasceu);
  return b;
};
const cliente = (b: Banco, criadoEm: string) => b.executar("INSERT INTO clientes (nome, criado_em) VALUES ('Ana', ?)", [criadoEm]);
afterEach(() => { abertos.splice(0).forEach((b) => { b.fechar(); }); });

it('banco com dados ganha o mesmo código das cópias feitas antes da migração, e não perde nada', () => {
  const copiaVelha = loja(antigas);
  const emUso = loja(antigas);
  for (const b of [copiaVelha, emUso]) cliente(b, '2026-12-02 09:00:00');
  expect(migrar(emUso, todas, () => '2026-12-24 08:00:00')).toEqual([501]);
  expect(codigoDaLoja(emUso)).toBe(codigoDaLoja(copiaVelha));
  expect(codigoDaLoja(emUso)).toMatch(/^\S+$/);
  expect(emUso.valor('SELECT nome FROM clientes')).toBe('Ana');
  expect(emUso.valor('SELECT COUNT(*) FROM loja')).toBe(1);
});

it('lojas diferentes têm códigos diferentes, mesmo nascidas no mesmo segundo', () => {
  expect(codigoDaLoja(loja())).not.toBe(codigoDaLoja(loja()));
});

it('último lançamento: data no futuro não conta', () => {
  const b = loja();
  expect(ultimoLancamento(b, '2026-12-24 08:00:00')).toBe('2026-12-01 08:00:00');
  cliente(b, '2026-12-02 09:00:00');
  cliente(b, '2036-01-01 09:00:00');
  expect(ultimoLancamento(b, '2026-12-24 08:00:00')).toBe('2026-12-02 09:00:00');
});
