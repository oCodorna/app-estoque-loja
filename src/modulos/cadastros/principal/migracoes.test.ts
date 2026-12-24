import { afterEach, expect, it } from 'vitest';
import { abrirBanco, type Banco } from '../../../principal/banco/driver';
import { migracoesDoPrograma } from '../../../principal/banco/migracoes';
import { migrar } from '../../../principal/banco/migrador';
import type { Contexto } from '../../../principal/nucleo/contexto';
import { modulos } from '../../principal';
import { definirGradeAtiva, listarTamanhos, ordenarTamanhos, salvarTamanho } from './grade';

const todas = migracoesDoPrograma(modulos);
const agora = () => '2026-12-24 08:00:00';
let banco: Banco;
afterEach(() => { banco.fechar(); });

/** Loja de antes da 503, mexida pela tela, e depois atualizada. Devolve os nomes na ordem. */
function atualizar(mexer: (ctx: Contexto, id: (nome: string) => number) => void = () => undefined): string[] {
  banco = abrirBanco(':memory:');
  migrar(banco, todas.filter((m) => m.numero < 503), agora);
  const ctx: Contexto = { banco, agora };
  mexer(ctx, (nome) => banco.valor<number>('SELECT id FROM tamanhos WHERE nome = ?', [nome]));
  const antes = banco.todos<{ id: number }>('SELECT * FROM tamanhos ORDER BY id');
  expect(migrar(banco, todas, agora)).toContain(503);
  expect(banco.todos('SELECT * FROM tamanhos ORDER BY id').slice(0, antes.length)).toEqual(antes);
  return listarTamanhos(ctx, true).map((t) => t.nome);
}
const mover = (ctx: Contexto, id: number, para: number) => {
  const ids = listarTamanhos(ctx, true).map((t) => t.id).filter((x) => x !== id);
  ids.splice(para, 0, id);
  ordenarTamanhos(ctx, ids);
};
const NUMEROS = ['34', '36', '38', '40', '42', '44', '46', '48', '50'];
const LETRAS = ['Único', 'PP', 'P', 'M', 'G', 'GG'];
const G = ['G1', 'G2', 'G3'];

it('banco novo: G1, G2 e G3 entre o XG e o 34', () => {
  expect(atualizar()).toEqual([...LETRAS, 'XG', ...G, ...NUMEROS]);
});

it('lista já arrumada pela loja, numerada de 10 em 10: cabem os três no mesmo lugar', () => {
  expect(atualizar((ctx, id) => { mover(ctx, id('50'), 7); })).toEqual([...LETRAS, 'XG', ...G, '50', ...NUMEROS.slice(0, -1)]);
});

it('já tem algum deles, em minúscula: não repete nem muda o lugar dele', () => {
  expect(atualizar((ctx) => { salvarTamanho(ctx, { id: null, nome: 'g2' }); })).toEqual([...LETRAS, 'XG', 'G1', ...NUMEROS, 'g2', 'G3']);
});

it('já tem os três: nada muda', () => {
  const nomes = atualizar((ctx) => { for (const nome of ['g1', 'G2', 'g3']) salvarTamanho(ctx, { id: null, nome }); });
  expect(nomes).toEqual([...LETRAS, 'XG', ...NUMEROS, 'g1', 'G2', 'g3']);
});

it('XG levado para o começo, renomeado ou desativado: ficam depois do GG', () => {
  expect(atualizar((ctx, id) => { mover(ctx, id('XG'), 1); })).toEqual(['Único', 'XG', ...LETRAS.slice(1), ...G, ...NUMEROS]);
  banco.fechar();
  expect(atualizar((ctx, id) => { salvarTamanho(ctx, { id: id('XG'), nome: 'Extra' }); })).toEqual([...LETRAS, ...G, 'Extra', ...NUMEROS]);
  banco.fechar();
  expect(atualizar((ctx, id) => { definirGradeAtiva(ctx, 'tamanhos', id('XG'), false); })).toEqual([...LETRAS, ...G, 'XG', ...NUMEROS]);
});
