import { expect, it } from 'vitest';
import { arredondarPreco, dividirEmPartes, formatarPontos, lerPontos, lucroSobreCusto, margemSobreVenda, precoPeloLucro } from './calculos';

it('lucro e preço se calculam nos dois sentidos', () => {
  expect(lucroSobreCusto(2000, 5000)).toBe(15000);
  expect(precoPeloLucro(2000, 15000)).toBe(5000);
  expect(margemSobreVenda(2000, 5000)).toBe(6000);
  expect(lucroSobreCusto(0, 5000)).toBeNull();
  expect(margemSobreVenda(2000, 0)).toBeNull();
  expect(lucroSobreCusto(5000, 4000)).toBe(-2000);
});

it('lê e mostra porcentagem com vírgula', () => {
  expect(['33,5', '100%', ' 7.25 ', '-10', 'abc', ''].map(lerPontos)).toEqual([3350, 10000, 725, -1000, null, null]);
  expect(formatarPontos(15050)).toBe('150,5%');
});

it('arredonda para o preço de vitrine mais próximo', () => {
  expect(arredondarPreco(4792, 'final_90')).toBe(4790);
  expect(arredondarPreco(4741, 'final_90')).toBe(4790);
  expect(arredondarPreco(4740, 'final_90')).toBe(4690);
  expect(arredondarPreco(30, 'final_90')).toBe(90);
  expect(arredondarPreco(4792, 'final_99')).toBe(4799);
  expect(arredondarPreco(4792, 'inteiro')).toBe(4800);
  expect(arredondarPreco(4792, 'nenhum')).toBe(4792);
});

it('divide as etiquetas em partes, enchendo a folha até o fim', () => {
  const itens = [{ variacaoId: 1, quantidade: 7 }, { variacaoId: 2, quantidade: 0 }, { variacaoId: 3, quantidade: 6 }];
  const total = (p: { quantidade: number }[]) => p.reduce((s, i) => s + i.quantidade, 0);
  expect(dividirEmPartes(itens, { maximo: 20, porPagina: 4, inicio: 1 })).toEqual([[itens[0], itens[2]]]);
  // Até 10 por vez, 4 por folha: duas folhas cheias de cada vez.
  const partes = dividirEmPartes(itens, { maximo: 10, porPagina: 4, inicio: 1 });
  expect(partes).toEqual([[itens[0], { variacaoId: 3, quantidade: 1 }], [{ variacaoId: 3, quantidade: 5 }]]);
  // Folha começada na 3ª etiqueta: a primeira parte termina junto com a folha.
  expect(dividirEmPartes(itens, { maximo: 10, porPagina: 4, inicio: 3 }).map(total)).toEqual([10, 3]);
  expect(dividirEmPartes(itens, { maximo: 10, porPagina: 4, inicio: 2 }).map(total)).toEqual([7, 6]);
  expect(dividirEmPartes([{ variacaoId: 1, quantidade: 9 }], { maximo: 3, porPagina: 1, inicio: 1 }).map(total)).toEqual([3, 3, 3]);
  expect(dividirEmPartes([], { maximo: 3, porPagina: 1, inicio: 1 })).toEqual([[]]);
});
