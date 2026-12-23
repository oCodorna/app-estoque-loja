import { beforeEach, describe, expect, it } from 'vitest';
import { comCaixaAberto, criarCliente, criarContextoTeste, criarPeca, type ContextoTeste } from '../../../../testes/apoio';
import { creditoDoCliente, esperadoNoCaixa, lancarCredito, registrarPagamento } from '../../../principal/nucleo/caixa';
import { gravarConfig } from '../../../principal/nucleo/configuracoes';
import { baixarParcela, dividaDoCliente } from '../../../principal/nucleo/crediario';
import { conferirSaldos, movimentar, obterSaldo } from '../../../principal/nucleo/estoque';
import { registrarVenda } from '../../../principal/nucleo/vendas';
import type { NovaVendaTela, PagamentoTela } from '../contrato';
import { cancelarVenda, listarVendas, obterVenda } from './feitas';
import { gradeDoProduto, registrarVendaDaTela } from './vender';

let ctx: ContextoTeste;
let caixaId: number;
beforeEach(() => {
  ctx = criarContextoTeste();
  caixaId = comCaixaAberto(ctx, 10000);
});

let sequencia = 0;
const dinheiro = (valorCentavos: number, entregueCentavos?: number): PagamentoTela => ({ forma: 'dinheiro', valorCentavos, entregueCentavos });
const vender = (variacaoId: number, preco: number, resto: Partial<NovaVendaTela> = {}) =>
  registrarVendaDaTela(ctx, {
    chave: `chave-teste-${++sequencia}`,
    itens: [{ variacaoId, quantidade: 1, precoUnitarioCentavos: preco, descontoCentavos: 0 }],
    descontoCentavos: 0,
    pagamentos: [dinheiro(preco)],
    ...resto,
  });
const contarVendas = () => ctx.banco.valor<number>('SELECT COUNT(*) FROM vendas');
const parcelas = () => ctx.banco.todos<{ parcela_id: number; aberto_centavos: number }>('SELECT * FROM v_parcelas ORDER BY parcela_id');
/** O cliente paga parte do fiado, como o módulo Rotinas faz. */
const receber = (clienteId: number, parcelaId: number, valorCentavos: number) => {
  const recebimentoId = ctx.banco.executar(
    'INSERT INTO recebimentos (cliente_id, caixa_id, total_centavos, criado_em) VALUES (?, ?, ?, ?)',
    [clienteId, caixaId, valorCentavos, ctx.agora()],
  ).id;
  baixarParcela(ctx, { parcelaId, tipo: 'recebimento', valorCentavos, recebimentoId });
  registrarPagamento(ctx, { documento: { tipo: 'recebimento', id: recebimentoId }, forma: 'dinheiro', valorCentavos });
};

describe('registrar venda na tela', () => {
  it('a mesma chave não grava duas vendas e devolve a primeira', () => {
    const p = criarPeca(ctx, { preco: 5000, saldo: 5 });
    const pedido = { chave: 'clique-duplo-1', pagamentos: [dinheiro(5000, 10000)] };
    const primeira = vender(p, 5000, pedido);
    expect(vender(p, 5000, pedido)).toEqual(primeira);
    expect(primeira.trocoCentavos).toBe(5000);
    expect(contarVendas()).toBe(1);
    expect(obterSaldo(ctx, p).disponivel).toBe(4);
    expect(() => vender(p, 5000, { ...pedido, observacao: 'outra' })).toThrow(/já foi gravada/);
    expect(contarVendas()).toBe(1);
  });

  it('chave de venda recusada pode ser usada de novo', () => {
    const p = criarPeca(ctx, { preco: 5000, saldo: 1 });
    expect(() => vender(p, 5000, { chave: 'tentativa-1', pagamentos: [dinheiro(1)] })).toThrow(/soma dos pagamentos/);
    expect(vender(p, 5000, { chave: 'tentativa-1' }).totalCentavos).toBe(5000);
  });

  it('pagamento misto: cada forma vai para o seu lugar', () => {
    const clienteId = criarCliente(ctx);
    lancarCredito(ctx, { clienteId, valorCentavos: 1500, motivo: 'troca' });
    const { vendaId, trocoCentavos } = vender(criarPeca(ctx, { preco: 10000, saldo: 1 }), 10000, {
      clienteId,
      pagamentos: [
        dinheiro(2000, 5000),
        { forma: 'pix', valorCentavos: 1000 },
        { forma: 'credito', valorCentavos: 2500, parcelasCartao: 3 },
        { forma: 'credito_loja', valorCentavos: 1500 },
        { forma: 'crediario', valorCentavos: 3000 },
      ],
      fiado: { parcelas: 2, primeiroVencimento: '2027-01-23' },
    });
    expect(trocoCentavos).toBe(3000);
    expect(esperadoNoCaixa(ctx, caixaId)).toEqual({ dinheiro: 12000, pix: 1000, credito: 2500 });
    expect(creditoDoCliente(ctx, clienteId)).toBe(0);
    expect(obterVenda(ctx, vendaId)).toMatchObject({ fiadoAbertoCentavos: 3000, fiadoPagoCentavos: 0, parcelas: [{ valorCentavos: 1500 }, { valorCentavos: 1500 }] });
    expect(() =>
      vender(criarPeca(ctx, { preco: 100, saldo: 1 }), 100, { clienteId, pagamentos: [{ forma: 'credito_loja', valorCentavos: 100 }] }),
    ).toThrow(/não tem esse valor de crédito/);
  });

  it('desconto rateado: o que cada item pagou soma o total da venda', () => {
    gravarConfig(ctx, { 'vendas.desconto_maximo_pontos': 10000 });
    const precos = [3333, 3333, 1, 4999];
    const { vendaId } = vender(0, 0, {
      itens: precos.map((preco) => ({ variacaoId: criarPeca(ctx, { preco, saldo: 1 }), quantidade: 1, precoUnitarioCentavos: preco, descontoCentavos: preco > 4000 ? 499 : 0 })),
      descontoCentavos: 1001,
      pagamentos: [dinheiro(10166)],
    });
    const venda = obterVenda(ctx, vendaId);
    expect(venda.itens.reduce((s, i) => s + i.pagoCentavos, 0)).toBe(10166);
    expect(venda.itens.every((i) => i.pagoCentavos >= 0)).toBe(true);
  });

  it('sem saldo: bloqueia quando a loja não permite e nada é gravado', () => {
    const p = criarPeca(ctx, { nome: 'Saia', preco: 5000, saldo: 1 });
    const duas = { itens: [1, 1].map(() => ({ variacaoId: p, quantidade: 1, precoUnitarioCentavos: 5000, descontoCentavos: 0 })), pagamentos: [dinheiro(10000)] };
    expect(() => vender(p, 5000, { ...duas, confirmacoes: ['sem_saldo'] })).toThrow(/Sem estoque no sistema: "Saia Azul M" \(tem 1, pedido 2\)/);
    expect(contarVendas()).toBe(0);
  });

  it('sem saldo: quando a loja permite, exige confirmação e deixa registrado', () => {
    gravarConfig(ctx, { 'estoque.permitir_negativo': true });
    const p = criarPeca(ctx, { nome: 'Saia', preco: 5000 });
    expect(() => vender(p, 5000)).toThrow(expect.objectContaining({ campo: 'confirmar:sem_saldo' }));
    const { vendaId } = vender(p, 5000, { confirmacoes: ['sem_saldo'], observacao: 'Cliente antiga' });
    expect(obterVenda(ctx, vendaId).observacao).toBe('Cliente antiga\nVendido sem saldo no sistema: "Saia Azul M" (tem 0, pedido 1).');
    expect(obterSaldo(ctx, p).disponivel).toBe(-1);
  });

  it('desconto acima do limite pede confirmação; no limite, não', () => {
    const p = criarPeca(ctx, { preco: 5000, saldo: 5 });
    const com = (descontoCentavos: number) => ({ descontoCentavos, pagamentos: [dinheiro(5000 - descontoCentavos)] });
    vender(p, 5000, com(500));
    expect(() => vender(p, 5000, com(501))).toThrow(expect.objectContaining({ campo: 'confirmar:desconto' }));
    vender(p, 5000, { ...com(501), confirmacoes: ['desconto'] });
    vender(p, 5000, { descontoCentavos: 5000, pagamentos: [], confirmacoes: ['desconto'] });
    expect(contarVendas()).toBe(3);
  });

  it('fiado: limite do cliente, parcelas e data', () => {
    const clienteId = criarCliente(ctx, 'João', 6000);
    const p = criarPeca(ctx, { preco: 5000, saldo: 5 });
    const fiado = (parcelas = 1, primeiroVencimento = '2027-01-23', resto: Partial<NovaVendaTela> = {}) =>
      vender(p, 5000, { clienteId, pagamentos: [{ forma: 'crediario', valorCentavos: 5000 }], fiado: { parcelas, primeiroVencimento }, ...resto });
    expect(() => fiado(7)).toThrow(/até 6 parcela/);
    expect(() => fiado(1, '2026-12-22')).toThrow(/antes de hoje/);
    expect(() => fiado(1, undefined, { clienteId: null })).toThrow(/Escolha o cliente/);
    fiado();
    expect(() => fiado()).toThrow(/já deve R\$\s50,00.*limite dele é R\$\s60,00/);
    fiado(1, undefined, { confirmacoes: ['limite_fiado'] });
    expect(dividaDoCliente(ctx, clienteId)).toBe(10000);
  });

  it('preço que mudou, peça desativada e vendedor que falta são recusados', () => {
    const p = criarPeca(ctx, { preco: 5000, saldo: 5 });
    expect(() => vender(p, 4000)).toThrow(/mudou para R\$\s50,00/);
    ctx.banco.executar("INSERT INTO vendedores (nome, criado_em) VALUES ('Ana', 'x')");
    expect(() => vender(p, 5000)).toThrow(/Escolha o vendedor/);
    expect(vender(p, 5000, { vendedorId: 1 }).totalCentavos).toBe(5000);
    ctx.banco.executar('UPDATE variacoes SET ativo = 0');
    expect(() => vender(p, 5000, { vendedorId: 1 })).toThrow(/desativada/);
  });

  it('a grade traz só tamanhos e cores do modelo, na ordem', () => {
    const p = criarPeca(ctx, { tamanhoId: 6 });
    const produtoId = ctx.banco.valor<number>('SELECT produto_id FROM variacoes WHERE id = ?', [p]);
    ctx.banco.executar("INSERT INTO variacoes (produto_id, tamanho_id, cor_id, codigo_barras, criado_em) VALUES (?, 3, 5, 'x1', 'x')", [produtoId]);
    const grade = gradeDoProduto(ctx, produtoId);
    expect([grade.tamanhos.map((t) => t.nome), grade.cores.map((c) => c.nome), grade.pecas.length]).toEqual([['P', 'GG'], ['Azul'], 2]);
  });
});

describe('lista de vendas', () => {
  it('filtra por período, texto, forma e situação; número acha venda de qualquer dia', () => {
    const maria = criarCliente(ctx, 'Maria José');
    const antiga = vender(criarPeca(ctx, { nome: 'Calça', preco: 5000, saldo: 1 }), 5000, { clienteId: maria }).vendaId;
    ctx.irPara('2026-12-24 09:00:00');
    const nova = vender(criarPeca(ctx, { nome: 'Blusa', preco: 7000, saldo: 1 }), 7000, { pagamentos: [{ forma: 'pix', valorCentavos: 7000 }] }).vendaId;
    const hoje = { de: '2026-12-24', ate: '2026-12-24' };
    const tudo = { de: '2026-12-01', ate: '2026-12-31' };
    const ids = (f: Parameters<typeof listarVendas>[1]) => listarVendas(ctx, f).vendas.map((v) => v.id);
    expect(ids(hoje)).toEqual([nova]);
    expect(ids({ ...hoje, texto: String(antiga) })).toEqual([antiga]);
    expect(ids({ ...tudo, texto: 'calca jose' })).toEqual([antiga]);
    expect(ids({ ...tudo, forma: 'pix' })).toEqual([nova]);
    cancelarVenda(ctx, { vendaId: nova, motivo: 'engano' });
    expect(ids({ ...tudo, situacao: 'cancelada' })).toEqual([nova]);
    expect(listarVendas(ctx, tudo)).toMatchObject({ quantidade: 1, totalCentavos: 5000, cortada: false });
  });
});

describe('cancelar venda', () => {
  it('devolve estoque, dinheiro e crédito, uma vez só', () => {
    const clienteId = criarCliente(ctx);
    lancarCredito(ctx, { clienteId, valorCentavos: 1000, motivo: 'troca' });
    const p = criarPeca(ctx, { preco: 5000, saldo: 1 });
    const { vendaId } = vender(p, 5000, { clienteId, pagamentos: [dinheiro(4000), { forma: 'credito_loja', valorCentavos: 1000 }] });
    cancelarVenda(ctx, { vendaId, motivo: 'desistiu' });
    expect(obterSaldo(ctx, p).disponivel).toBe(1);
    expect(esperadoNoCaixa(ctx, caixaId).dinheiro).toBe(10000);
    expect(creditoDoCliente(ctx, clienteId)).toBe(1000);
    expect(obterVenda(ctx, vendaId)).toMatchObject({ situacao: 'cancelada', motivoCancelamento: 'desistiu', pagamentos: [{}, {}] });
    expect(() => {
      cancelarVenda(ctx, { vendaId, motivo: 'x' });
    }).toThrow(/já foi cancelada/);
    expect(conferirSaldos(ctx)).toEqual([]);
  });

  describe('com fiado já parcialmente pago', () => {
    const preparar = () => {
      const clienteId = criarCliente(ctx);
      const { vendaId } = vender(criarPeca(ctx, { preco: 9000, saldo: 1 }), 9000, {
        clienteId,
        pagamentos: [{ forma: 'crediario', valorCentavos: 9000 }],
        fiado: { parcelas: 3, primeiroVencimento: '2027-01-23' },
      });
      const [a, b] = parcelas();
      receber(clienteId, a?.parcela_id ?? 0, 3000);
      receber(clienteId, b?.parcela_id ?? 0, 1000);
      return { clienteId, vendaId };
    };

    it('exige escolher como devolver e não grava nada sem a escolha', () => {
      const { clienteId, vendaId } = preparar();
      expect(() => {
        cancelarVenda(ctx, { vendaId, motivo: 'desistiu' });
      }).toThrow(/já pagou parte do fiado/);
      expect(obterVenda(ctx, vendaId)).toMatchObject({ situacao: 'concluida', fiadoPagoCentavos: 4000 });
      expect(dividaDoCliente(ctx, clienteId)).toBe(5000);
    });

    it('como crédito: zera a dívida, o pago vira crédito e o caixa não muda', () => {
      const { clienteId, vendaId } = preparar();
      cancelarVenda(ctx, { vendaId, motivo: 'desistiu', devolverFiadoPagoEm: 'credito' });
      expect(dividaDoCliente(ctx, clienteId)).toBe(0);
      expect(creditoDoCliente(ctx, clienteId)).toBe(4000);
      expect(esperadoNoCaixa(ctx, caixaId).dinheiro).toBe(14000);
    });

    it('em dinheiro: sai do caixa, se houver na gaveta', () => {
      const { clienteId, vendaId } = preparar();
      ctx.banco.executar(
        "INSERT INTO caixa_lancamentos (caixa_id, tipo, forma, valor_centavos, descricao, criado_em) VALUES (?, 'sangria', 'dinheiro', -11000, 'banco', 'x')",
        [caixaId],
      );
      const cancelar = () => {
        cancelarVenda(ctx, { vendaId, motivo: 'desistiu', devolverFiadoPagoEm: 'dinheiro' });
      };
      expect(cancelar).toThrow(/Não há dinheiro suficiente no caixa/);
      expect(obterVenda(ctx, vendaId).situacao).toBe('concluida');
      ctx.banco.executar(
        "INSERT INTO caixa_lancamentos (caixa_id, tipo, forma, valor_centavos, descricao, criado_em) VALUES (?, 'suprimento', 'dinheiro', 1000, 'troco', 'x')",
        [caixaId],
      );
      cancelar();
      expect(esperadoNoCaixa(ctx, caixaId).dinheiro).toBe(0);
      expect(creditoDoCliente(ctx, clienteId)).toBe(0);
      expect(dividaDoCliente(ctx, clienteId)).toBe(0);
    });
  });

  it.each([
    ['aberta', { disponivel: 0, condicional: 1 }, { quantidade_vendida: 0, quantidade_devolvida: 0 }],
    ['encerrada', { disponivel: 1, condicional: 0 }, { quantidade_vendida: 0, quantidade_devolvida: 1 }],
  ])('peça de condicional %s volta para o lugar certo', (status, saldo, item) => {
    const clienteId = criarCliente(ctx);
    const p = criarPeca(ctx, { preco: 5000, saldo: 1 });
    const condicionalId = ctx.banco.executar(
      "INSERT INTO condicionais (cliente_id, retorno_previsto, criado_em) VALUES (?, '2026-12-26', ?)",
      [clienteId, ctx.agora()],
    ).id;
    const itemId = ctx.banco.executar(
      'INSERT INTO condicional_itens (condicional_id, variacao_id, quantidade, preco_unitario_centavos) VALUES (?, ?, 1, 5000)',
      [condicionalId, p],
    ).id;
    movimentar(ctx, { variacaoId: p, tipo: 'condicional_saida', quantidade: 1, motivo: 'x', origem: { tipo: 'condicional', id: condicionalId } });
    const { vendaId } = registrarVenda(ctx, {
      clienteId,
      condicionalId,
      itens: [{ variacaoId: p, quantidade: 1, condicionalItemId: itemId }],
      pagamentos: [dinheiro(5000)],
    });
    ctx.banco.executar('UPDATE condicionais SET status = ? WHERE id = ?', [status, condicionalId]);
    cancelarVenda(ctx, { vendaId, motivo: 'engano' });
    expect(obterSaldo(ctx, p)).toEqual(saldo);
    expect(ctx.banco.um('SELECT quantidade_vendida, quantidade_devolvida FROM condicional_itens')).toEqual(item);
    expect(conferirSaldos(ctx)).toEqual([]);
  });
});
