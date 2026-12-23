/** Regressão dos achados da revisão: devolução de compra fiada, cadeia de trocas, produto desativado e total da lista. */
import { beforeEach, describe, expect, it } from 'vitest';
import { comCaixaAberto, criarCliente, criarContextoTeste, criarPeca, type ContextoTeste } from '../../../../testes/apoio';
import { creditoDoCliente, esperadoNoCaixa } from '../../../principal/nucleo/caixa';
import { dividaDoCliente } from '../../../principal/nucleo/crediario';
import { obterSaldo } from '../../../principal/nucleo/estoque';
import { registrarVenda, type NovaVenda } from '../../../principal/nucleo/vendas';
import { pecaPorCodigo } from '../../comum/principal/servico';
import { definirProdutoAtivo, listarProdutos } from '../../estoque/principal/produtos';
import { gerarRelatorio } from '../../relatorios/principal/gerar';
import { acertarCondicional, criarCondicional, obterCondicional } from '../../rotinas/principal/condicional';
import { obterFicha, perdoarParcelas, receberFiado } from '../../rotinas/principal/fiado';
import type { NovaTroca } from '../contrato';
import { cancelarVenda, listarVendas, obterVenda } from './feitas';
import { cancelarDevolucao, obterDevolucao, registrarTroca } from './trocas';

let ctx: ContextoTeste;
let caixa: number;
let cliente: number;
let n = 0;
const pedido = () => `pedido-revisao-${++n}`;
beforeEach(() => {
  ctx = criarContextoTeste();
  caixa = comCaixaAberto(ctx, 50000);
  cliente = criarCliente(ctx, 'Maria');
});
const peca = (preco = 10000) => criarPeca(ctx, { preco, saldo: 1 });
const vender = (precos: number[], pagamentos: NovaVenda['pagamentos']) =>
  registrarVenda(ctx, {
    clienteId: cliente,
    itens: precos.map((p) => ({ variacaoId: peca(p), quantidade: 1 })),
    pagamentos,
    ...(pagamentos.some((p) => p.forma === 'crediario') ? { fiado: { parcelas: 1, primeiroVencimento: '2027-01-23' } } : {}),
  }).vendaId;
const venderFiado = (preco = 10000) => vender([preco], [{ forma: 'crediario', valorCentavos: preco }]);
const abertas = () => obterFicha(ctx, cliente).parcelas.filter((p) => p.abertoCentavos > 0).map((p) => p.parcelaId);
const perdoar = () => {
  perdoarParcelas(ctx, { clienteId: cliente, parcelaIds: abertas(), motivo: 'Não vai pagar' });
};
const receber = (valorCentavos: number, descontoCentavos = 0) =>
  receberFiado(ctx, { pedido: pedido(), clienteId: cliente, parcelaIds: abertas(), descontoCentavos, pagamentos: [{ forma: 'dinheiro', valorCentavos }] });
/** Devolve os itens da venda (todos, ou só o de número indicado). */
const devolver = (vendaId: number, diferencaCentavos: number, dados: Partial<NovaTroca> & { so?: number } = {}) => {
  const { so, ...resto } = dados;
  return registrarTroca(ctx, {
    chave: pedido(),
    vendaId,
    itens: obterVenda(ctx, vendaId).itens.filter((_, i) => so === undefined || i === so).map((i) => ({ vendaItemId: i.id, quantidade: 1, comDefeito: false })),
    motivo: 'Desistiu',
    novas: [],
    manterValorPago: false,
    pagamentos: [],
    destinoSobra: { tipo: 'reembolso', forma: 'dinheiro' },
    diferencaCentavos,
    ...resto,
  });
};
const trocarPor = (vendaId: number, preco: number, diferenca: number, dados: Partial<NovaTroca> & { so?: number } = {}) =>
  devolver(vendaId, diferenca, { novas: [{ variacaoId: peca(preco), quantidade: 1 }], ...dados }).vendaNovaId ?? 0;
const situacao = () => ({
  gaveta: esperadoNoCaixa(ctx, caixa).dinheiro ?? 0,
  divida: dividaDoCliente(ctx, cliente),
  credito: creditoDoCliente(ctx, cliente),
});

describe('devolução de compra fiada só devolve o que o cliente pagou (achado 1)', () => {
  it('fiado perdoado: nada sai da gaveta nem vira crédito, e o documento diz por quê', () => {
    const venda = venderFiado();
    perdoar();
    const r = devolver(venda, -10000);
    expect(situacao()).toEqual({ gaveta: 50000, divida: 0, credito: 0 });
    expect(r).toMatchObject({ reembolsadoCentavos: 0, abatidoFiadoCentavos: 0, naoPagoCentavos: 10000 });
    expect(obterDevolucao(ctx, r.devolucaoId)).toMatchObject({ abatidoFiadoCentavos: 0, naoPagoCentavos: 10000 });
  });

  it('100 quitados por 90: volta 90, e também quando vira crédito', () => {
    const uma = venderFiado();
    receber(9000, 1000);
    expect(devolver(uma, -10000)).toMatchObject({ reembolsadoCentavos: 9000, naoPagoCentavos: 1000 });
    const outra = venderFiado();
    receber(9000, 1000);
    devolver(outra, -10000, { destinoSobra: { tipo: 'credito' } });
    expect(situacao()).toEqual({ gaveta: 59000, divida: 0, credito: 9000 });
  });

  it('em partes, não passa do que foi pago somando as duas devoluções', () => {
    const venda = vender([6000, 4000], [{ forma: 'crediario', valorCentavos: 10000 }]);
    receber(5000);
    perdoar();
    expect(devolver(venda, -4000, { so: 1 }).reembolsadoCentavos).toBe(4000);
    expect(devolver(venda, -6000, { so: 0 }).reembolsadoCentavos).toBe(1000);
    expect(situacao().gaveta).toBe(50000);
  });

  it('cancelar a devolução desfaz só o que ela fez: a dívida perdoada continua perdoada', () => {
    const venda = venderFiado();
    receber(3000);
    perdoar();
    const { devolucaoId } = devolver(venda, -10000);
    expect(situacao().gaveta).toBe(50000);
    cancelarDevolucao(ctx, devolucaoId, 'engano');
    expect(situacao()).toEqual({ gaveta: 53000, divida: 0, credito: 0 });
  });

  it('a troca não vira dinheiro: perdoada, trocada e devolvida, continua sem sair nada', () => {
    const venda = venderFiado();
    perdoar();
    const nova = trocarPor(venda, 6000, -4000);
    devolver(nova, -6000);
    expect(situacao()).toEqual({ gaveta: 50000, divida: 0, credito: 0 });
  });
});

describe('cadeia de trocas até a compra original (achado 4)', () => {
  it('compra fiada, troca e devolução da peça nova: zera a dívida e não sai dinheiro', () => {
    const nova = trocarPor(venderFiado(), 10000, 0);
    const maisNova = trocarPor(nova, 10000, 0);
    const { devolucaoId } = devolver(maisNova, -10000);
    expect(situacao()).toEqual({ gaveta: 50000, divida: 0, credito: 0 });
    cancelarDevolucao(ctx, devolucaoId, 'engano');
    expect(situacao()).toEqual({ gaveta: 50000, divida: 10000, credito: 0 });
  });

  it('abate primeiro a compra original e depois o fiado da troca; o que sobra é o que ele pagou', () => {
    const venda = venderFiado();
    receber(2000);
    const nova = trocarPor(venda, 15000, 5000, {
      pagamentos: [{ forma: 'dinheiro', valorCentavos: 1000 }, { forma: 'crediario', valorCentavos: 4000 }],
      fiado: { parcelas: 1, primeiroVencimento: '2027-01-23' },
    });
    expect(devolver(nova, -15000)).toMatchObject({ abatidoFiadoCentavos: 12000, reembolsadoCentavos: 3000 });
    expect(situacao()).toEqual({ gaveta: 50000, divida: 0, credito: 0 });
  });

  it('dinheiro já devolvido por uma troca não volta de novo pela outra', () => {
    const venda = vender([5000, 5000], [{ forma: 'crediario', valorCentavos: 10000 }]);
    receber(5000);
    perdoar();
    const a = trocarPor(venda, 5000, 0, { so: 0 });
    const b = trocarPor(venda, 5000, 0, { so: 1 });
    expect(devolver(a, -5000).reembolsadoCentavos).toBe(5000);
    expect(devolver(b, -5000)).toMatchObject({ reembolsadoCentavos: 0, naoPagoCentavos: 5000 });
    expect(situacao().gaveta).toBe(50000);
  });

  it('o que foi pago só na troca não paga a devolução de outra peça, e a troca ainda pode ser cancelada', () => {
    const venda = vender([5000, 5000], [{ forma: 'crediario', valorCentavos: 10000 }]);
    perdoar();
    const troca = devolver(venda, 5000, { so: 0, novas: [{ variacaoId: peca(10000), quantidade: 1 }], pagamentos: [{ forma: 'dinheiro', valorCentavos: 5000 }] });
    expect(devolver(venda, -5000, { so: 1 }).reembolsadoCentavos).toBe(0);
    cancelarDevolucao(ctx, troca.devolucaoId, 'engano');
    expect(situacao().gaveta).toBe(50000);
  });
});

describe('peça que volta de produto desativado (achado 7)', () => {
  const codigo = (v: number) => ctx.banco.valor<string>('SELECT codigo_barras FROM variacoes WHERE id = ?', [v]);
  const produto = (v: number) => ctx.banco.valor<number>('SELECT produto_id FROM variacoes WHERE id = ?', [v]);
  const vendida = () => {
    const v = criarPeca(ctx, { nome: 'Vestido', preco: 5000, saldo: 1 });
    const { vendaId } = registrarVenda(ctx, { itens: [{ variacaoId: v, quantidade: 1 }], pagamentos: [{ forma: 'pix', valorCentavos: 5000 }] });
    definirProdutoAtivo(ctx, produto(v), false);
    return { v, vendaId };
  };

  it('venda cancelada: o produto volta a ser achado, e a tela recebe o nome dele', () => {
    const { v, vendaId } = vendida();
    ctx.banco.executar('UPDATE variacoes SET ativo = 0 WHERE id = ?', [v]);
    expect(cancelarVenda(ctx, { vendaId, motivo: 'Desistiu' }).reativados).toEqual(['Vestido']);
    expect(obterSaldo(ctx, v).disponivel).toBe(1);
    expect(listarProdutos(ctx, {})).toHaveLength(1);
    expect(pecaPorCodigo(ctx, codigo(v))).toBeTruthy();
  });

  it('devolução reativa; com defeito a peça não fica na loja, então o produto continua desativado', () => {
    const boa = vendida();
    expect(devolver(boa.vendaId, -5000).reativados).toEqual(['Vestido']);
    expect(pecaPorCodigo(ctx, codigo(boa.v))).toBeTruthy();
    const ruim = vendida();
    const itens = [{ vendaItemId: obterVenda(ctx, ruim.vendaId).itens[0]?.id ?? 0, quantidade: 1, comDefeito: true }];
    expect(devolver(ruim.vendaId, -5000, { itens }).reativados).toEqual([]);
    expect(pecaPorCodigo(ctx, codigo(ruim.v))).toBeNull();
  });

  it('troca cancelada: a peça nova volta e o produto dela reaparece', () => {
    const venda = vender([5000], [{ forma: 'pix', valorCentavos: 5000 }]);
    const v = criarPeca(ctx, { nome: 'Saia', preco: 5000, saldo: 1 });
    const troca = devolver(venda, 0, { novas: [{ variacaoId: v, quantidade: 1 }] });
    definirProdutoAtivo(ctx, produto(v), false);
    expect(cancelarDevolucao(ctx, troca.devolucaoId, 'engano').reativados).toEqual(['Saia']);
    expect(pecaPorCodigo(ctx, codigo(v))).toBeTruthy();
  });

  it('condicional: reativa quando a venda dela é cancelada e quando a peça volta no acerto', () => {
    const v = criarPeca(ctx, { nome: 'Blazer', preco: 5000, saldo: 1 });
    const id = criarCondicional(ctx, { pedido: pedido(), clienteId: cliente, retornoPrevisto: '2026-12-26', itens: [{ variacaoId: v, quantidade: 1 }] });
    // Banco que já tinha o problema: peça com o cliente e produto desativado.
    ctx.banco.executar('UPDATE produtos SET ativo = 0 WHERE id = ?', [produto(v)]);
    const itemId = obterCondicional(ctx, id).itens[0]?.id ?? 0;
    const r = acertarCondicional(ctx, { pedido: pedido(), id, itens: [{ itemId, devolver: 1, vender: 0 }], pagamentos: [] });
    expect(r.reativados).toEqual(['Blazer']);
    expect(pecaPorCodigo(ctx, codigo(v))).toBeTruthy();
  });
});

describe('total de Vendas feitas (achado 13)', () => {
  const total = () => listarVendas(ctx, { de: '2026-12-23', ate: '2026-12-23' }).totalCentavos;

  it('troca sem diferença não soma em dobro e bate com o relatório', () => {
    trocarPor(vender([10000], [{ forma: 'dinheiro', valorCentavos: 10000 }]), 10000, 0);
    const relatorio = gerarRelatorio(ctx, 'vendas-periodo', { periodo: 'hoje' }).resumo[0]?.valor;
    expect(relatorio).toBe(10000);
    expect(total()).toBe(relatorio);
  });

  it('troca com diferença soma só a diferença', () => {
    trocarPor(vender([10000], [{ forma: 'dinheiro', valorCentavos: 10000 }]), 13000, 3000, { pagamentos: [{ forma: 'pix', valorCentavos: 3000 }] });
    expect(total()).toBe(13000);
  });
});
