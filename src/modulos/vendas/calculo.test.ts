import { describe, expect, it } from 'vitest';
import { precificarTroca, SEM_DESCONTO, totalizar, valorDaDevolucao } from './calculo';

describe('totalizar', () => {
  it('soma desconto por item e no total, em valor e em percentual, sem centavo quebrado', () => {
    const t = totalizar(
      [
        { precoCentavos: 3333, quantidade: 3, desconto: { tipo: 'percentual', valor: 750 } }, // 7,5% de 99,99
        { precoCentavos: 5000, quantidade: 1, desconto: { tipo: 'valor', valor: 500 } },
      ],
      { tipo: 'percentual', valor: 1000 },
    );
    expect(t).toEqual({
      brutoCentavos: 14999,
      descontosItens: [750, 500],
      subtotalCentavos: 13749,
      descontoCentavos: 1375,
      totalCentavos: 12374,
    });
    expect(totalizar([], SEM_DESCONTO).totalCentavos).toBe(0);
  });

  it('desconto em reais maior que o valor (a quantidade diminuiu) para no zero, nunca fica negativo', () => {
    const peca = { precoCentavos: 2000, quantidade: 1, desconto: { tipo: 'valor', valor: 3000 } } as const;
    expect(totalizar([peca], SEM_DESCONTO)).toMatchObject({ descontosItens: [2000], subtotalCentavos: 0, totalCentavos: 0 });
    expect(totalizar([{ ...peca, desconto: SEM_DESCONTO }], { tipo: 'valor', valor: 3000 })).toMatchObject({ descontoCentavos: 2000, totalCentavos: 0 });
  });
});

describe('valorDaDevolucao', () => {
  it('devolver aos poucos soma exatamente o que foi pago', () => {
    for (const pago of [10000, 9999, 1, 0, 3334]) {
      let devolvido = 0;
      for (let ja = 0; ja < 3; ja++) {
        devolvido += valorDaDevolucao({ quantidade: 3, pagoCentavos: pago, jaDevolvida: ja, jaDevolvidoCentavos: devolvido, devolver: 1 });
      }
      expect(devolvido).toBe(pago);
    }
  });
});

describe('precificarTroca', () => {
  const nova = (produtoId: number, quantidade: number, precoCentavos: number) => ({ produtoId, quantidade, precoCentavos });

  it('mesmo modelo mantém o valor pago, com desconto ou com preço que caiu', () => {
    const paga = [{ produtoId: 1, quantidade: 1, valorCentavos: 4000 }];
    expect(precificarTroca(paga, [nova(1, 1, 5000)], true)).toEqual([
      { precoUnitarioCentavos: 5000, descontoCentavos: 1000, totalCentavos: 4000, mantidas: 1 },
    ]);
    expect(precificarTroca(paga, [nova(1, 1, 3000)], true)).toEqual([
      { precoUnitarioCentavos: 4000, descontoCentavos: 0, totalCentavos: 4000, mantidas: 1 },
    ]);
    expect(precificarTroca(paga, [nova(1, 1, 5000)], false)[0]?.totalCentavos).toBe(5000);
  });

  it('só as peças que voltaram seguram o valor; o resto e outro modelo saem pelo preço atual', () => {
    const r = precificarTroca([{ produtoId: 1, quantidade: 2, valorCentavos: 6667 }], [nova(1, 1, 5000), nova(1, 2, 5000), nova(2, 1, 900)], true);
    expect(r.map((l) => l.totalCentavos)).toEqual([3334, 3333 + 5000, 900]);
    for (const l of r) expect(Number.isInteger(l.precoUnitarioCentavos) && l.descontoCentavos >= 0).toBe(true);
  });
});
