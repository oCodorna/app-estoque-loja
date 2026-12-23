import { expect, it } from 'vitest';
import { arredondarPreco, formatarPontos, lerPontos, lucroSobreCusto, margemSobreVenda, precoPeloLucro } from './calculos';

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
