import { beforeEach, describe, expect, it } from 'vitest';
import { comCaixaAberto, criarCliente, criarContextoTeste, criarPeca, type ContextoTeste } from '../../../../testes/apoio';
import { creditoDoCliente, esperadoNoCaixa } from '../../../principal/nucleo/caixa';
import { gravarConfig } from '../../../principal/nucleo/configuracoes';
import { dividaDoCliente } from '../../../principal/nucleo/crediario';
import { conferirSaldos, obterSaldo } from '../../../principal/nucleo/estoque';
import { registrarVenda, type NovaVenda } from '../../../principal/nucleo/vendas';
import type { NovaTroca } from '../contrato';
import { cancelarVenda, obterVenda } from './feitas';
import { cancelarDevolucao, obterDevolucao, registrarTroca } from './trocas';

let ctx: ContextoTeste;
let caixaId: number;
beforeEach(() => {
  ctx = criarContextoTeste();
  caixaId = comCaixaAberto(ctx, 10000);
});

const vender = (itens: NovaVenda['itens'], total: number, resto: Partial<NovaVenda> = {}) =>
  obterVenda(ctx, registrarVenda(ctx, { itens, pagamentos: [{ forma: 'dinheiro', valorCentavos: total }], ...resto }).vendaId);
/** Outra variação (tamanho G) do mesmo produto. */
const outroTamanho = (variacaoId: number, saldo = 1): number => {
  const id = ctx.banco.executar(
    `INSERT INTO variacoes (produto_id, tamanho_id, cor_id, codigo_barras, criado_em)
     SELECT produto_id, 5, cor_id, codigo_barras || 'G', criado_em FROM variacoes WHERE id = ?`,
    [variacaoId],
  ).id;
  ctx.banco.executar(
    `INSERT INTO movimentacoes (variacao_id, tipo, delta_disponivel, delta_condicional, custo_unitario_centavos, motivo, origem_tipo, criado_em)
     VALUES (?, 'saldo_inicial', ?, 0, 2000, 'x', 'ajuste', 'x')`,
    [id, saldo],
  );
  return id;
};
let sequencia = 0;
const trocar = (vendaId: number, dados: Partial<NovaTroca>) =>
  registrarTroca(ctx, {
    chave: `chave-troca-${++sequencia}`,
    vendaId,
    itens: [],
    motivo: 'Não serviu',
    novas: [],
    manterValorPago: true,
    pagamentos: [],
    diferencaCentavos: 0,
    ...dados,
  });
const volta = (vendaItemId: number | undefined, quantidade = 1, comDefeito = false) => ({ vendaItemId: vendaItemId ?? 0, quantidade, comDefeito });
const lucro = () => ctx.banco.valor<number>('SELECT SUM(receita_centavos) FROM v_resultado_itens');

describe('troca', () => {
  it('peça comprada com desconto: outro tamanho do mesmo modelo sai sem diferença', () => {
    const p = criarPeca(ctx, { preco: 5000, saldo: 1 });
    const g = outroTamanho(p);
    const outra = criarPeca(ctx, { preco: 3333, saldo: 1 });
    const venda = vender([{ variacaoId: p, quantidade: 1 }, { variacaoId: outra, quantidade: 1 }], 7333, { descontoCentavos: 1000 });
    const pago = venda.itens[0]?.pagoCentavos ?? 0;
    expect(pago).toBeLessThan(5000);
    const { devolucaoId, vendaNovaId } = trocar(venda.id, { itens: [volta(venda.itens[0]?.id)], novas: [{ variacaoId: g, quantidade: 1 }] });
    expect(obterDevolucao(ctx, devolucaoId)).toMatchObject({ totalCentavos: pago, abatidoVendaCentavos: pago, vendaNova: { totalCentavos: pago } });
    expect(obterVenda(ctx, vendaNovaId ?? 0)).toMatchObject({ veioDaTroca: devolucaoId, pagamentos: [{ forma: 'troca', valorCentavos: pago }] });
    expect([obterSaldo(ctx, p).disponivel, obterSaldo(ctx, g).disponivel]).toEqual([1, 0]);
    expect(lucro()).toBe(7333);
    expect(esperadoNoCaixa(ctx, caixaId).dinheiro).toBe(17333);
  });

  it('sem manter o valor pago, a diferença é cobrada; valor diferente do mostrado é recusado', () => {
    const p = criarPeca(ctx, { preco: 5000, saldo: 1 });
    const g = outroTamanho(p);
    const venda = vender([{ variacaoId: p, quantidade: 1, descontoCentavos: 1000 }], 4000);
    const dados: Partial<NovaTroca> = {
      itens: [volta(venda.itens[0]?.id)],
      novas: [{ variacaoId: g, quantidade: 1 }],
      manterValorPago: false,
      pagamentos: [{ forma: 'pix', valorCentavos: 1000 }],
    };
    expect(() => trocar(venda.id, dados)).toThrow(/valores mudaram/);
    trocar(venda.id, { ...dados, diferencaCentavos: 1000 });
    expect(esperadoNoCaixa(ctx, caixaId)).toEqual({ dinheiro: 14000, pix: 1000 });
  });

  it('peça nova mais barata: a sobra vira crédito ou volta em dinheiro', () => {
    const clienteId = criarCliente(ctx);
    const barata = criarPeca(ctx, { preco: 3000, saldo: 2 });
    for (const destinoSobra of [{ tipo: 'credito' }, { tipo: 'reembolso', forma: 'dinheiro' }] as const) {
      const venda = vender([{ variacaoId: criarPeca(ctx, { preco: 5000, saldo: 1 }), quantidade: 1 }], 5000);
      const dados: Partial<NovaTroca> = { itens: [volta(venda.itens[0]?.id)], novas: [{ variacaoId: barata, quantidade: 1 }], diferencaCentavos: -2000 };
      expect(() => trocar(venda.id, dados)).toThrow(/vira crédito ou volta/);
      if (destinoSobra.tipo === 'credito') expect(() => trocar(venda.id, { ...dados, destinoSobra })).toThrow(/Escolha o cliente/);
      trocar(venda.id, { ...dados, destinoSobra, clienteId });
    }
    expect(creditoDoCliente(ctx, clienteId)).toBe(2000);
    expect(esperadoNoCaixa(ctx, caixaId).dinheiro).toBe(18000);
  });
});

describe('devolução', () => {
  it('não devolve mais do que foi vendido, nem aos poucos, nem na mesma vez, nem com a mesma chave', () => {
    const p = criarPeca(ctx, { nome: 'Saia', preco: 3333, saldo: 3 });
    const venda = vender([{ variacaoId: p, quantidade: 3, descontoCentavos: 1 }], 9998);
    const item = venda.itens[0]?.id;
    const dinheiro = { destinoSobra: { tipo: 'reembolso', forma: 'dinheiro' } } as const;
    trocar(venda.id, { chave: 'repetida-1', itens: [volta(item)], diferencaCentavos: -3333, ...dinheiro });
    trocar(venda.id, { chave: 'repetida-1', itens: [volta(item)], diferencaCentavos: -3333, ...dinheiro });
    expect(obterVenda(ctx, venda.id).itens[0]?.devolvida).toBe(1);
    expect(() => trocar(venda.id, { itens: [volta(item, 3)], ...dinheiro })).toThrow(/só dá para devolver 2 \(vendidas 3, já devolvidas 1\)/);
    expect(() => trocar(venda.id, { itens: [volta(item, 2), volta(item, 1, true)], ...dinheiro })).toThrow(/já foi toda devolvida/);
    trocar(venda.id, { itens: [volta(item, 2)], diferencaCentavos: -6665, ...dinheiro });
    expect(lucro()).toBe(0);
    expect(esperadoNoCaixa(ctx, caixaId).dinheiro).toBe(10000);
    expect(() => trocar(venda.id, { itens: [] })).toThrow(/pelo menos uma peça/);
  });

  it('peça com defeito volta e sai do estoque como perda', () => {
    const p = criarPeca(ctx, { preco: 5000, saldo: 1 });
    const venda = vender([{ variacaoId: p, quantidade: 1 }], 5000);
    const { devolucaoId } = trocar(venda.id, {
      itens: [volta(venda.itens[0]?.id, 1, true)],
      destinoSobra: { tipo: 'reembolso', forma: 'dinheiro' },
      diferencaCentavos: -5000,
    });
    expect(obterSaldo(ctx, p).disponivel).toBe(0);
    expect(ctx.banco.todos("SELECT tipo, motivo FROM movimentacoes WHERE origem_tipo = 'devolucao' ORDER BY id")).toEqual([
      { tipo: 'devolucao', motivo: `Devolução nº ${devolucaoId}: Não serviu` },
      { tipo: 'ajuste_saida', motivo: 'defeito' },
    ]);
    cancelarDevolucao(ctx, devolucaoId, 'engano');
    expect(obterSaldo(ctx, p).disponivel).toBe(0);
    expect(esperadoNoCaixa(ctx, caixaId).dinheiro).toBe(15000);
    expect(conferirSaldos(ctx)).toEqual([]);
  });

  it('venda no fiado: abate a dívida primeiro, da última parcela para a primeira', () => {
    const clienteId = criarCliente(ctx);
    const itens = [6000, 3000].map((preco) => ({ variacaoId: criarPeca(ctx, { preco, saldo: 1 }), quantidade: 1 }));
    const venda = vender(itens, 0, {
      clienteId,
      pagamentos: [{ forma: 'dinheiro', valorCentavos: 4000 }, { forma: 'crediario', valorCentavos: 5000 }],
      fiado: { parcelas: 2, primeiroVencimento: '2027-01-23' },
    });
    const r = trocar(venda.id, { itens: [volta(venda.itens[1]?.id)], diferencaCentavos: -3000 });
    expect(r).toMatchObject({ abatidoFiadoCentavos: 3000, creditoCentavos: 0, reembolsadoCentavos: 0 });
    expect(obterVenda(ctx, venda.id).parcelas.map((p) => p.abertoCentavos)).toEqual([2000, 0]);
    const r2 = trocar(venda.id, { itens: [volta(venda.itens[0]?.id)], diferencaCentavos: -6000, destinoSobra: { tipo: 'credito' } });
    expect(r2).toMatchObject({ abatidoFiadoCentavos: 2000, creditoCentavos: 4000 });
    expect(dividaDoCliente(ctx, clienteId)).toBe(0);
    cancelarDevolucao(ctx, r2.devolucaoId, 'engano');
    expect([dividaDoCliente(ctx, clienteId), creditoDoCliente(ctx, clienteId)]).toEqual([2000, 0]);
  });

  it('fora do prazo pede confirmação; venda cancelada não aceita', () => {
    gravarConfig(ctx, { 'vendas.prazo_troca_dias': 7 });
    const venda = vender([{ variacaoId: criarPeca(ctx, { preco: 5000, saldo: 1 }), quantidade: 1 }], 5000);
    const dados: Partial<NovaTroca> = {
      itens: [volta(venda.itens[0]?.id)],
      diferencaCentavos: -5000,
      destinoSobra: { tipo: 'reembolso', forma: 'dinheiro' },
    };
    ctx.irPara('2026-12-31 10:00:00');
    expect(() => trocar(venda.id, dados)).toThrow(expect.objectContaining({ campo: 'confirmar:prazo_troca' }));
    const { devolucaoId } = trocar(venda.id, { ...dados, confirmacoes: ['prazo_troca'] });
    expect(() => {
      cancelarVenda(ctx, { vendaId: venda.id, motivo: 'x' });
    }).toThrow(/Cancele antes a troca/);
    cancelarDevolucao(ctx, devolucaoId, 'engano');
    cancelarVenda(ctx, { vendaId: venda.id, motivo: 'x' });
    expect(() => trocar(venda.id, dados)).toThrow(/foi cancelada/);
  });
});

describe('cancelar troca', () => {
  it('desfaz os dois lados; a venda nova não pode ser cancelada sozinha', () => {
    const p = criarPeca(ctx, { preco: 5000, saldo: 1 });
    const cara = criarPeca(ctx, { preco: 8000, saldo: 1 });
    const venda = vender([{ variacaoId: p, quantidade: 1 }], 5000);
    const { devolucaoId, vendaNovaId } = trocar(venda.id, {
      itens: [volta(venda.itens[0]?.id)],
      novas: [{ variacaoId: cara, quantidade: 1 }],
      pagamentos: [{ forma: 'dinheiro', valorCentavos: 3000, entregueCentavos: 5000 }],
      diferencaCentavos: 3000,
    });
    expect(() => {
      cancelarVenda(ctx, { vendaId: vendaNovaId ?? 0, motivo: 'x' });
    }).toThrow(/faz parte da troca/);
    cancelarDevolucao(ctx, devolucaoId, 'engano');
    expect([obterSaldo(ctx, p).disponivel, obterSaldo(ctx, cara).disponivel]).toEqual([0, 1]);
    expect(esperadoNoCaixa(ctx, caixaId).dinheiro).toBe(15000);
    expect(lucro()).toBe(5000);
    expect(obterVenda(ctx, vendaNovaId ?? 0).situacao).toBe('cancelada');
    expect(() => {
      cancelarDevolucao(ctx, devolucaoId, 'x');
    }).toThrow(/já foi cancelada/);
  });

  it('não cancela se o crédito já foi usado', () => {
    const clienteId = criarCliente(ctx);
    const venda = vender([{ variacaoId: criarPeca(ctx, { preco: 5000, saldo: 1 }), quantidade: 1 }], 5000, { clienteId });
    const { devolucaoId } = trocar(venda.id, { itens: [volta(venda.itens[0]?.id)], diferencaCentavos: -5000, destinoSobra: { tipo: 'credito' } });
    vender([{ variacaoId: criarPeca(ctx, { preco: 2000, saldo: 1 }), quantidade: 1 }], 0, {
      clienteId,
      pagamentos: [{ forma: 'credito_loja', valorCentavos: 2000 }],
    });
    expect(() => {
      cancelarDevolucao(ctx, devolucaoId, 'x');
    }).toThrow(/já usou o crédito/);
    expect(obterDevolucao(ctx, devolucaoId).situacao).toBe('concluida');
  });
});
