import { expect, it } from 'vitest';
import { criarContextoTeste } from '../testes/apoio';
import { conferirSaldos } from '../src/principal/nucleo/estoque';
import { popular } from './dados-ficticios';

it('gera uma loja coerente, com dado em todas as telas', () => {
  const ctx = criarContextoTeste();
  const { banco } = ctx;
  expect(popular(banco, { hoje: '2026-12-23' }).vendas).toBeGreaterThan(150);
  expect(conferirSaldos(ctx)).toEqual([]);
  for (const tabela of ['entradas', 'devolucoes', 'condicionais', 'crediarios', 'recebimentos', 'contas_pagar', 'caixa_conferencias', 'creditos_cliente']) {
    expect(banco.valor<number>(`SELECT COUNT(*) FROM ${tabela}`), tabela).toBeGreaterThan(0);
  }
  // Pagamentos de cada venda válida somam o total, e o rateio do desconto fecha.
  expect(
    banco.todos(`SELECT v.id FROM vendas v WHERE v.status = 'concluida' AND (
      v.total_centavos <> (SELECT SUM(valor_centavos) FROM pagamentos WHERE venda_id = v.id)
      OR v.total_centavos <> (SELECT SUM(total_centavos - desconto_rateado_centavos) FROM venda_itens WHERE venda_id = v.id))`),
  ).toEqual([]);
  // Venda cancelada não deixa dinheiro no caixa.
  expect(
    banco.todos(`SELECT v.id FROM vendas v WHERE v.status = 'cancelada'
      AND (SELECT SUM(valor_centavos) FROM pagamentos WHERE venda_id = v.id) <> 0`),
  ).toEqual([]);
  expect(() => popular(banco, { hoje: '2026-12-23' })).toThrow(/vazio/);
}, 30_000); // Monta meses de loja: passa dos 5 s padrão em máquina carregada.
