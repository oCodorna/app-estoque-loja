import { beforeEach, describe, expect, it } from 'vitest';
import { comCaixaAberto, criarCliente, criarContextoTeste, criarPeca, type ContextoTeste } from '../../../testes/apoio';
import {
  abrirCaixa,
  creditoDoCliente,
  esperadoNoCaixa,
  estornarPagamentos,
  fecharCaixa,
  lancarCredito,
  lancarSangriaOuSuprimento,
  registrarPagamento,
} from './caixa';
import { gravarConfig, lerConfig } from './configuracoes';
import { criarContasPagar } from './contas';
import { baixarParcela, dividaDoCliente, estornarBaixas } from './crediario';
import { conferirSaldos, movimentar, obterSaldo } from './estoque';
import { registrarVenda } from './vendas';

let ctx: ContextoTeste;
beforeEach(() => {
  ctx = criarContextoTeste();
});
const dinheiro = (valorCentavos: number, entregueCentavos?: number) => ({
  forma: 'dinheiro' as const,
  valorCentavos,
  entregueCentavos,
});

describe('registrarVenda', () => {
  it('baixa o estoque, divide o pagamento, calcula troco e lança no caixa', () => {
    const caixa = comCaixaAberto(ctx, 10000);
    const p = criarPeca(ctx, { preco: 5000, saldo: 3 });
    const v = registrarVenda(ctx, {
      itens: [{ variacaoId: p, quantidade: 2 }],
      descontoCentavos: 1000,
      pagamentos: [dinheiro(4000, 5000), { forma: 'credito', valorCentavos: 5000, parcelasCartao: 3 }],
    });
    expect(v).toMatchObject({ totalCentavos: 9000, trocoCentavos: 1000 });
    expect(obterSaldo(ctx, p).disponivel).toBe(1);
    expect(esperadoNoCaixa(ctx, caixa)).toEqual({ dinheiro: 14000, credito: 5000 });
  });

  it('o lucro antigo não muda quando preço e custo do cadastro mudam', () => {
    comCaixaAberto(ctx);
    const p = criarPeca(ctx, { custo: 2000, preco: 5000, saldo: 3 });
    registrarVenda(ctx, { itens: [{ variacaoId: p, quantidade: 1 }], pagamentos: [dinheiro(5000)] });
    const lucro = () => ctx.banco.valor('SELECT SUM(receita_centavos - custo_centavos) FROM v_resultado_itens');
    expect(lucro()).toBe(3000);
    ctx.banco.executar('UPDATE produtos SET custo_centavos = 4900, preco_centavos = 9900');
    expect(lucro()).toBe(3000);
    expect(() => ctx.banco.executar('UPDATE venda_itens SET custo_unitario_centavos = 1')).toThrow(/definitivo/);
  });

  it('rateia o desconto da venda entre os itens sem perder centavo', () => {
    comCaixaAberto(ctx);
    const itens = [3333, 3333, 1].map((preco) => ({ variacaoId: criarPeca(ctx, { preco, saldo: 1 }), quantidade: 1 }));
    registrarVenda(ctx, { itens, descontoCentavos: 1000, pagamentos: [dinheiro(5667)] });
    expect(ctx.banco.valor('SELECT SUM(receita_centavos) FROM v_resultado_itens')).toBe(5667);
  });

  it.each([
    ['caixa fechado', false, {}, /caixa está fechado/],
    ['pagamento que não fecha', true, { pagamentos: [dinheiro(1)] }, /diferente do total/],
    ['desconto maior que a venda', true, { descontoCentavos: 5001 }, /desconto/],
    ['fiado sem cliente', true, { pagamentos: [{ forma: 'crediario', valorCentavos: 5000 }] }, /Escolha o cliente/],
    ['sem itens', true, { itens: [] }, /pelo menos uma peça/],
  ] as const)('recusa %s e não grava nada', (_nome, aberto, mudanca, mensagem) => {
    const p = criarPeca(ctx, { preco: 5000, saldo: 1 });
    if (aberto) comCaixaAberto(ctx);
    const base = { itens: [{ variacaoId: p, quantidade: 1 }], pagamentos: [dinheiro(5000)] };
    expect(() => registrarVenda(ctx, { ...base, ...mudanca } as Parameters<typeof registrarVenda>[1])).toThrow(mensagem);
    expect(ctx.banco.valor('SELECT COUNT(*) FROM vendas')).toBe(0);
    expect(obterSaldo(ctx, p).disponivel).toBe(1);
  });

  it('vende peça que está em condicional sem mexer no disponível', () => {
    comCaixaAberto(ctx);
    const clienteId = criarCliente(ctx);
    const p = criarPeca(ctx, { preco: 5000, saldo: 3 });
    const condicionalId = ctx.banco.executar(
      "INSERT INTO condicionais (cliente_id, retorno_previsto, criado_em) VALUES (?, '2026-12-26', ?)",
      [clienteId, ctx.agora()],
    ).id;
    const itemId = ctx.banco.executar(
      'INSERT INTO condicional_itens (condicional_id, variacao_id, quantidade, preco_unitario_centavos) VALUES (?, ?, 2, 5000)',
      [condicionalId, p],
    ).id;
    movimentar(ctx, { variacaoId: p, tipo: 'condicional_saida', quantidade: 2, motivo: 'x', origem: { tipo: 'condicional', id: condicionalId } });
    const vender = (quantidade: number) =>
      registrarVenda(ctx, {
        clienteId,
        condicionalId,
        itens: [{ variacaoId: p, quantidade, condicionalItemId: itemId }],
        pagamentos: [dinheiro(5000 * quantidade)],
      });
    vender(1);
    expect(obterSaldo(ctx, p)).toEqual({ disponivel: 1, condicional: 1 });
    expect(() => vender(2)).toThrow(/não está mais pendente/);
  });

  it('venda registrada só pode ser cancelada, uma vez, e não pode ser apagada', () => {
    comCaixaAberto(ctx);
    const p = criarPeca(ctx, { preco: 5000, saldo: 1 });
    const { vendaId } = registrarVenda(ctx, { itens: [{ variacaoId: p, quantidade: 1 }], pagamentos: [dinheiro(5000)] });
    expect(() => ctx.banco.executar('UPDATE vendas SET subtotal_centavos = 1, total_centavos = 1')).toThrow(/só cancelada/);
    expect(() => ctx.banco.executar('DELETE FROM vendas')).toThrow(/histórico/);
    const cancelar = () =>
      ctx.banco.executar(
        "UPDATE vendas SET status = 'cancelada', cancelada_em = ?, motivo_cancelamento = 'engano' WHERE id = ?",
        [ctx.agora(), vendaId],
      );
    cancelar();
    expect(cancelar).toThrow(/só cancelada uma vez/);
    expect(ctx.banco.valor('SELECT COUNT(*) FROM v_resultado_itens')).toBe(0);
  });
});

describe('fiado', () => {
  const vender = (clienteId: number, ignorarLimite = false) =>
    registrarVenda(ctx, {
      clienteId,
      itens: [{ variacaoId: criarPeca(ctx, { preco: 10000, saldo: 1 }), quantidade: 1 }],
      pagamentos: [{ forma: 'crediario', valorCentavos: 10000 }],
      fiado: { parcelas: 3, primeiroVencimento: '2027-01-31', ignorarLimite },
    });

  it('cria parcelas mensais, não entra no caixa e a baixa diminui a dívida', () => {
    const caixaId = comCaixaAberto(ctx, 0);
    const clienteId = criarCliente(ctx);
    vender(clienteId);
    const parcelas = ctx.banco.todos<{ parcela_id: number }>('SELECT parcela_id, vencimento, valor_centavos FROM v_parcelas ORDER BY numero');
    expect(parcelas).toMatchObject([
      { vencimento: '2027-01-31', valor_centavos: 3334 },
      { vencimento: '2027-02-28', valor_centavos: 3333 },
      { vencimento: '2027-03-31', valor_centavos: 3333 },
    ]);
    expect(esperadoNoCaixa(ctx, caixaId)).toEqual({ dinheiro: 0 });

    const recebimentoId = ctx.banco.executar(
      'INSERT INTO recebimentos (cliente_id, caixa_id, total_centavos, criado_em) VALUES (?, ?, 3334, ?)',
      [clienteId, caixaId, ctx.agora()],
    ).id;
    const parcelaId = parcelas[0]?.parcela_id ?? 0;
    baixarParcela(ctx, { parcelaId, tipo: 'recebimento', valorCentavos: 3334, recebimentoId });
    registrarPagamento(ctx, { documento: { tipo: 'recebimento', id: recebimentoId }, ...dinheiro(3334) });
    expect(dividaDoCliente(ctx, clienteId)).toBe(6666);
    expect(esperadoNoCaixa(ctx, caixaId).dinheiro).toBe(3334);
    expect(() => baixarParcela(ctx, { parcelaId, tipo: 'desconto', valorCentavos: 1 })).toThrow(/falta pagar/);

    expect(estornarBaixas(ctx, { recebimentoId })).toBe(1);
    expect(estornarBaixas(ctx, { recebimentoId })).toBe(0);
    expect(dividaDoCliente(ctx, clienteId)).toBe(10000);
  });

  it('respeita o limite do cliente, a não ser que a pessoa confirme', () => {
    comCaixaAberto(ctx);
    const clienteId = criarCliente(ctx, 'João', 15000);
    vender(clienteId);
    expect(() => vender(clienteId)).toThrow(/limite de fiado/);
    expect(vender(clienteId, true).totalCentavos).toBe(10000);
  });
});

describe('caixa', () => {
  it('só um aberto por vez; fechamento guarda esperado e contado; fechado não muda', () => {
    const id = comCaixaAberto(ctx, 5000);
    expect(() => abrirCaixa(ctx, 0)).toThrow(/Já existe um caixa aberto/);
    lancarSangriaOuSuprimento(ctx, { tipo: 'suprimento', valorCentavos: 2000, descricao: 'troco' });
    lancarSangriaOuSuprimento(ctx, { tipo: 'sangria', valorCentavos: 3000, descricao: 'banco' });
    expect(() => lancarSangriaOuSuprimento(ctx, { tipo: 'sangria', valorCentavos: 4001, descricao: 'x' })).toThrow(/Não há esse valor/);
    fecharCaixa(ctx, { contado: { dinheiro: 3900 } });
    expect(ctx.banco.todos('SELECT * FROM caixa_conferencias')).toEqual([
      { caixa_id: id, forma: 'dinheiro', esperado_centavos: 4000, contado_centavos: 3900 },
    ]);
    expect(() => ctx.banco.executar("UPDATE caixas SET observacao = 'x'")).toThrow(/já foi fechado/);
    expect(() =>
      ctx.banco.executar(
        "INSERT INTO caixa_lancamentos (caixa_id, tipo, forma, valor_centavos, descricao, criado_em) VALUES (?, 'suprimento', 'dinheiro', 1, 'x', 'x')",
        [id],
      ),
    ).toThrow(/já foi fechado/);
  });

  it('estorno devolve dinheiro no caixa e crédito ao cliente, uma vez só', () => {
    const caixaId = comCaixaAberto(ctx, 0);
    const clienteId = criarCliente(ctx);
    lancarCredito(ctx, { clienteId, valorCentavos: 3000, motivo: 'troca' });
    const p = criarPeca(ctx, { preco: 5000, saldo: 2 });
    const venda = (credito: number) =>
      registrarVenda(ctx, {
        clienteId,
        itens: [{ variacaoId: p, quantidade: 1 }],
        pagamentos: [{ forma: 'credito_loja', valorCentavos: credito }, dinheiro(5000 - credito)],
      });
    const { vendaId } = venda(3000);
    expect(creditoDoCliente(ctx, clienteId)).toBe(0);
    expect(() => venda(1)).toThrow(/não tem esse valor de crédito/);
    expect(estornarPagamentos(ctx, { tipo: 'venda', id: vendaId }, clienteId)).toBe(2);
    expect(estornarPagamentos(ctx, { tipo: 'venda', id: vendaId }, clienteId)).toBe(0);
    expect(creditoDoCliente(ctx, clienteId)).toBe(3000);
    expect(esperadoNoCaixa(ctx, caixaId).dinheiro).toBe(0);
  });

  it('dinheiro devolvido numa venda entra no caixa como cancelamento', () => {
    comCaixaAberto(ctx, 9000);
    const p = criarPeca(ctx, { preco: 5000, saldo: 1 });
    const { vendaId } = registrarVenda(ctx, { itens: [{ variacaoId: p, quantidade: 1 }], pagamentos: [dinheiro(5000)] });
    registrarPagamento(ctx, { documento: { tipo: 'venda', id: vendaId }, forma: 'pix', valorCentavos: -2000 });
    expect(ctx.banco.um("SELECT tipo, descricao, valor_centavos FROM caixa_lancamentos WHERE forma = 'pix'")).toEqual({
      tipo: 'estorno_venda',
      descricao: `Cancelamento: Venda nº ${vendaId}`,
      valor_centavos: -2000,
    });
    // O caixa fecha sem diferença: em cartão e Pix o contado pode ser negativo; em dinheiro, não.
    expect(() => fecharCaixa(ctx, { contado: { dinheiro: -1 } })).toThrow(/negativo/);
    fecharCaixa(ctx, { contado: { dinheiro: 14000, pix: -2000 } });
    expect(ctx.banco.valor('SELECT COUNT(*) FROM caixa_conferencias WHERE esperado_centavos <> contado_centavos')).toBe(0);
  });

  it('conta paga sai do caixa, ou não, conforme a escolha', () => {
    const caixaId = comCaixaAberto(ctx, 9000);
    const [a, b] = criarContasPagar(ctx, {
      descricao: 'Boleto',
      parcelas: [
        { vencimento: '2027-01-10', valorCentavos: 4000 },
        { vencimento: '2027-02-10', valorCentavos: 4000 },
      ],
    });
    registrarPagamento(ctx, { documento: { tipo: 'conta_pagar', id: a ?? 0 }, forma: 'dinheiro', valorCentavos: -4000 });
    registrarPagamento(ctx, { documento: { tipo: 'conta_pagar', id: b ?? 0 }, forma: 'boleto', valorCentavos: -4000, foraDoCaixa: true });
    expect(esperadoNoCaixa(ctx, caixaId)).toEqual({ dinheiro: 5000 });
    expect(() =>
      registrarPagamento(ctx, { documento: { tipo: 'conta_pagar', id: a ?? 0 }, forma: 'pix', valorCentavos: 1 }),
    ).toThrow(/negativo/);
  });
});

describe('devolução', () => {
  it('não aceita devolver mais do que foi vendido', () => {
    const caixaId = comCaixaAberto(ctx);
    const p = criarPeca(ctx, { preco: 5000, saldo: 2 });
    const { vendaId } = registrarVenda(ctx, { itens: [{ variacaoId: p, quantidade: 2 }], pagamentos: [dinheiro(10000)] });
    const itemId = ctx.banco.valor<number>('SELECT id FROM venda_itens WHERE venda_id = ?', [vendaId]);
    const devolver = (quantidade: number) =>
      ctx.banco.transacao(() => {
        const id = ctx.banco.executar(
          `INSERT INTO devolucoes (venda_id, caixa_id, total_centavos, reembolsado_centavos, motivo, criado_em)
           VALUES (?, ?, ?, ?, 'não serviu', ?)`,
          [vendaId, caixaId, 5000 * quantidade, 5000 * quantidade, ctx.agora()],
        ).id;
        ctx.banco.executar(
          `INSERT INTO devolucao_itens (devolucao_id, venda_item_id, variacao_id, quantidade, total_centavos, custo_unitario_centavos)
           VALUES (?, ?, ?, ?, ?, 2000)`,
          [id, itemId, p, quantidade, 5000 * quantidade],
        );
        movimentar(ctx, { variacaoId: p, tipo: 'devolucao', quantidade, motivo: 'não serviu', origem: { tipo: 'devolucao', id } });
      });
    devolver(1);
    expect(() => {
      devolver(2);
    }).toThrow(/maior que a quantidade vendida/);
    expect(ctx.banco.valor('SELECT SUM(receita_centavos - custo_centavos) FROM v_resultado_itens')).toBe(3000);
    expect(conferirSaldos(ctx)).toEqual([]);
  });
});

describe('configurações', () => {
  it('usa o padrão até gravar e recusa chave ou tipo errado', () => {
    expect(lerConfig(ctx, 'vendas.prazo_troca_dias')).toBe(30);
    gravarConfig(ctx, { 'vendas.prazo_troca_dias': 7, 'loja.nome': 'Bella Moda' });
    expect(lerConfig(ctx, 'vendas.prazo_troca_dias')).toBe(7);
    expect(() => {
      gravarConfig(ctx, { 'vendas.prazo_troca_dias': '7' } as never);
    }).toThrow(/inválida/);
    expect(() => {
      gravarConfig(ctx, { 'loja.nome': 'X', inventada: 1 } as never);
    }).toThrow(/inválida/);
    expect(lerConfig(ctx, 'loja.nome')).toBe('Bella Moda');
  });

  it.each([
    ['vendas.prazo_troca_dias', 365, 'Informe até 365 dias.'],
    ['condicional.prazo_dias', 365, 'Informe até 365 dias.'],
    ['estoque.dias_peca_parada', 3650, 'Informe até 3650 dias.'],
    ['crediario.max_parcelas', 60, 'Informe até 60 parcelas.'],
    ['vendas.desconto_maximo_pontos', 10_000, 'Informe até 100%.'],
    ['crediario.multa_pontos', 10_000, 'Informe até 100%.'],
    ['crediario.juros_mes_pontos', 10_000, 'Informe até 100%.'],
  ] as const)('%s aceita até %i e recusa o seguinte', (chave, maximo, frase) => {
    gravarConfig(ctx, { [chave]: maximo });
    expect(() => {
      gravarConfig(ctx, { [chave]: maximo + 1 });
    }).toThrow(frase);
    expect(lerConfig(ctx, chave)).toBe(maximo);
  });
});
