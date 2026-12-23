import { expect, it } from 'vitest';
import { calcularEncargos, diasEntre, distribuirRecebimento, proximoMes, vencimentoNoMes } from './calculos';

it('vencimento no dia 31 cai no último dia dos meses curtos e volta ao 31', () => {
  expect(['2027-01', '2027-02', '2027-03', '2027-04', '2028-02'].map((m) => vencimentoNoMes(m, 31))).toEqual([
    '2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30', '2028-02-29',
  ]);
  expect(vencimentoNoMes('2027-02', 5)).toBe('2027-02-05');
  expect(proximoMes('2026-12')).toBe('2027-01');
  expect(diasEntre('2026-12-30', '2027-01-02 23:59:59')).toBe(3);
});

it('encargos: zero por padrão, multa uma vez e juros por dia', () => {
  const taxas = { multaPontos: 200, jurosMesPontos: 100 };
  const p = { abertoCentavos: 10000, vencimento: '2026-12-01', ultimoPagamento: null };
  expect(calcularEncargos(p, '2026-12-31', { multaPontos: 0, jurosMesPontos: 0 })).toBe(0);
  expect(calcularEncargos(p, '2026-12-01', taxas)).toBe(0);
  expect(calcularEncargos(p, '2026-12-31', taxas)).toBe(200 + 100);
  // Pagou uma parte no dia 16: só juros dos 15 dias seguintes, sem repetir a multa.
  expect(calcularEncargos({ ...p, ultimoPagamento: '2026-12-16 10:00:00' }, '2026-12-31', taxas)).toBe(50);
  // Pagamento antes de vencer não livra da multa.
  expect(calcularEncargos({ ...p, ultimoPagamento: '2026-11-20 10:00:00' }, '2026-12-31', taxas)).toBe(300);
});

it('reparte pagamento e desconto sem perder centavo', () => {
  const parcelas = [{ parcelaId: 1, abertoCentavos: 4000 }, { parcelaId: 2, abertoCentavos: 4000 }];
  expect(distribuirRecebimento(parcelas, 5000, 1000)).toEqual([
    { parcelaId: 1, pagoCentavos: 4000, descontoCentavos: 0 },
    { parcelaId: 2, pagoCentavos: 1000, descontoCentavos: 1000 },
  ]);
  expect(distribuirRecebimento(parcelas, 3000, 5000)).toEqual([
    { parcelaId: 1, pagoCentavos: 3000, descontoCentavos: 1000 },
    { parcelaId: 2, pagoCentavos: 0, descontoCentavos: 4000 },
  ]);
});
