import { describe, expect, it } from 'vitest';
import { ean13Valido, gerarEan13Interno } from './codigo-barras';
import { diaValido, formatarMomento, somarDias, somarMeses } from './datas';
import { dividirEmParcelas, formatarDinheiro, lerDinheiro, ratear } from './dinheiro';
import { combinaBusca, normalizar } from './texto';

const soma = (n: number[]) => n.reduce((a, b) => a + b, 0);

describe('dinheiro', () => {
  it.each([
    ['20', 2000],
    ['19,9', 1990],
    ['19,90', 1990],
    ['19.90', 1990],
    ['1.234,50', 123450],
    ['1.234', 123400],
    ['R$ 0,05', 5],
    ['-3,00', -300],
    ['', null],
    ['abc', null],
    ['1,234', null],
    ['12.34.5', null],
  ])('lê %j como %j', (texto, esperado) => {
    expect(lerDinheiro(texto)).toBe(esperado);
  });
  it('formata em reais', () => {
    expect(formatarDinheiro(123450).replace(/\s/g, ' ')).toBe('R$ 1.234,50');
  });
  it('rateia sem perder centavo e sem passar do peso', () => {
    expect(dividirEmParcelas(10000, 3)).toEqual([3334, 3333, 3333]);
    for (const [total, pesos] of [
      [100, [333, 333, 334]],
      [999, [1000, 0, 1]],
      [1, [5, 5, 5]],
      [0, [5, 5]],
    ] as const) {
      const partes = ratear(total, pesos);
      expect(soma(partes)).toBe(total);
      partes.forEach((p, i) => {
        expect(p).toBeLessThanOrEqual(pesos[i] ?? 0);
      });
    }
  });
});

describe('datas', () => {
  it('soma dias e meses respeitando o fim do mês', () => {
    expect(somarDias('2026-12-31', 1)).toBe('2027-01-01');
    expect(somarMeses('2026-01-31', 1)).toBe('2026-02-28');
    expect(somarMeses('2028-01-31', 1)).toBe('2028-02-29');
    expect(somarMeses('2026-11-15', 3)).toBe('2027-02-15');
  });
  it('recusa dia que não existe', () => {
    expect(diaValido('2026-02-30')).toBe(false);
    expect(diaValido('2028-02-29')).toBe(true);
  });
  it('mostra no formato brasileiro', () => {
    expect(formatarMomento('2026-12-23 18:05:09')).toBe('23/12/2026 18:05');
  });
});

describe('texto e código de barras', () => {
  it('busca sem acento e em qualquer ordem', () => {
    expect(normalizar('  Calça  JEANS ')).toBe('calca jeans');
    expect(combinaBusca('Calça Jeans Azul', 'azul calca')).toBe(true);
    expect(combinaBusca('Calça Jeans Azul', 'azul blusa')).toBe(false);
  });
  it('gera EAN-13 interno válido', () => {
    expect(ean13Valido('7891000315507')).toBe(true);
    expect(gerarEan13Interno(1)).toMatch(/^2\d{12}$/);
    expect(ean13Valido(gerarEan13Interno(98765))).toBe(true);
  });
});
