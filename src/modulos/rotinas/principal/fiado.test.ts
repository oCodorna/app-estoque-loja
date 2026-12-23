import { beforeEach, describe, expect, it } from 'vitest';
import { comCaixaAberto, criarCliente, criarContextoTeste, criarPeca, type ContextoTeste } from '../../../../testes/apoio';
import { creditoDoCliente, esperadoNoCaixa, lancarCredito, lancarSangriaOuSuprimento } from '../../../principal/nucleo/caixa';
import { gravarConfig } from '../../../principal/nucleo/configuracoes';
import { dividaDoCliente } from '../../../principal/nucleo/crediario';
import { registrarVenda } from '../../../principal/nucleo/vendas';
import type { NovoRecebimento } from '../contrato';
import { obterVenda } from '../../vendas/principal/feitas';
import { cancelarDevolucao, registrarTroca } from '../../vendas/principal/trocas';
import type { NovaTroca } from '../../vendas/contrato';
import { criarConta, pagarConta } from './contas';
import {
  estornarRecebimento,
  htmlCarne,
  htmlRecibo,
  lancarDividaAntiga,
  listarDevedores,
  obterFicha,
  perdoarParcelas,
  receberFiado,
  renegociar,
} from './fiado';

let ctx: ContextoTeste;
let cliente: number;
let caixa: number;
let n = 0;
const pedido = () => `pedido-${++n}`;
const parcelas = () => obterFicha(ctx, cliente).parcelas;
const ids = (...numeros: number[]) => parcelas().filter((p) => numeros.includes(p.numero)).map((p) => p.parcelaId);
const abertos = () => parcelas().map((p) => p.abertoCentavos);
const receber = (dados: Partial<NovoRecebimento>) =>
  receberFiado(ctx, { pedido: pedido(), clienteId: cliente, parcelaIds: ids(1), pagamentos: [], ...dados });
const pix = (valorCentavos: number) => ({ forma: 'pix' as const, valorCentavos });

beforeEach(() => {
  ctx = criarContextoTeste();
  cliente = criarCliente(ctx, 'Maria');
  caixa = comCaixaAberto(ctx, 0);
  registrarVenda(ctx, {
    clienteId: cliente,
    itens: [{ variacaoId: criarPeca(ctx, { preco: 10000, saldo: 1 }), quantidade: 1 }],
    pagamentos: [{ forma: 'crediario', valorCentavos: 10000 }],
    fiado: { parcelas: 3, primeiroVencimento: '2027-01-31' },
  });
});

describe('ficha e devedores', () => {
  it('parcelas somam o total e o dia 31 respeita fevereiro', () => {
    expect(parcelas().map((p) => [p.vencimento, p.valorCentavos])).toEqual([
      ['2027-01-31', 3334], ['2027-02-28', 3333], ['2027-03-31', 3333],
    ]);
  });

  it('separa o que está atrasado do que está em dia', () => {
    const outro = criarCliente(ctx, 'Bia');
    lancarDividaAntiga(ctx, { pedido: pedido(), clienteId: outro, valorCentavos: 5000, parcelas: 1, primeiroVencimento: '2027-06-01' });
    ctx.irPara('2027-02-10 10:00:00');
    expect(listarDevedores(ctx, false)).toMatchObject([
      { nome: 'Maria', abertoCentavos: 10000, atrasadoCentavos: 3334, diasAtraso: 10, proximoVencimento: '2027-02-28' },
      { nome: 'Bia', abertoCentavos: 5000, atrasadoCentavos: 0, diasAtraso: 0, proximoVencimento: '2027-06-01' },
    ]);
  });

  it('quem quitou só aparece quando pedido', () => {
    receber({ parcelaIds: ids(1, 2, 3), pagamentos: [pix(10000)] });
    expect(listarDevedores(ctx, false)).toEqual([]);
    expect(listarDevedores(ctx, true)).toMatchObject([{ nome: 'Maria', abertoCentavos: 0, diasAtraso: 0 }]);
  });
});

describe('receber', () => {
  it('várias parcelas em duas formas, com troco, uma quitada e outra parcial', () => {
    const r = receber({
      parcelaIds: ids(2, 1),
      pagamentos: [{ forma: 'dinheiro', valorCentavos: 3000, entregueCentavos: 5000 }, pix(2000)],
    });
    expect(r.trocoCentavos).toBe(2000);
    expect(abertos()).toEqual([0, 1667, 3333]);
    expect(esperadoNoCaixa(ctx, caixa)).toEqual({ dinheiro: 3000, pix: 2000 });
  });

  it('parcial seguido de estorno devolve a dívida e o dinheiro, e dá para receber de novo', () => {
    const { recebimentoId } = receber({ pagamentos: [pix(1000)] });
    expect(abertos()).toEqual([2334, 3333, 3333]);
    estornarRecebimento(ctx, recebimentoId, 'Engano');
    expect(abertos()).toEqual([3334, 3333, 3333]);
    expect(esperadoNoCaixa(ctx, caixa).pix).toBe(0);
    expect(obterFicha(ctx, cliente).recebimentos).toMatchObject([{ cancelado: true, motivoCancelamento: 'Engano', totalCentavos: 1000 }]);
    expect(() => { estornarRecebimento(ctx, recebimentoId, 'De novo'); }).toThrow(/já foi desfeito/);
    expect(abertos()).toEqual([3334, 3333, 3333]);
    receber({ pagamentos: [pix(3334)] });
    expect(abertos()).toEqual([0, 3333, 3333]);
  });

  it('desconto quita a parcela sem entrar no caixa, e o estorno desfaz os dois', () => {
    const { recebimentoId } = receber({ pagamentos: [pix(3000)], descontoCentavos: 334 });
    expect(abertos()[0]).toBe(0);
    expect(esperadoNoCaixa(ctx, caixa).pix).toBe(3000);
    expect(obterFicha(ctx, cliente).recebimentos[0]).toMatchObject({ descontoCentavos: 334, totalCentavos: 3000 });
    estornarRecebimento(ctx, recebimentoId, 'x');
    expect(abertos()[0]).toBe(3334);
  });

  it('juros entram no caixa mas não abatem a dívida', () => {
    receber({ pagamentos: [pix(3400)], jurosCentavos: 66 });
    expect(dividaDoCliente(ctx, cliente)).toBe(6666);
    expect(ctx.banco.um('SELECT total_centavos, juros_centavos FROM recebimentos')).toEqual({ total_centavos: 3400, juros_centavos: 66 });
  });

  it('multa e juros só são sugeridos quando a loja liga', () => {
    ctx.irPara('2027-03-02 10:00:00');
    expect(parcelas()[0]?.encargosCentavos).toBe(0);
    gravarConfig(ctx, { 'crediario.multa_pontos': 200, 'crediario.juros_mes_pontos': 100 });
    expect(parcelas()[0]?.encargosCentavos).toBe(67 + 33);
    expect(parcelas()[2]?.encargosCentavos).toBe(0);
  });

  it('crédito da loja paga a dívida e volta no estorno', () => {
    lancarCredito(ctx, { clienteId: cliente, valorCentavos: 2000, motivo: 'x' });
    const { recebimentoId } = receber({ pagamentos: [{ forma: 'credito_loja', valorCentavos: 2000 }] });
    expect(creditoDoCliente(ctx, cliente)).toBe(0);
    estornarRecebimento(ctx, recebimentoId, 'x');
    expect(creditoDoCliente(ctx, cliente)).toBe(2000);
  });

  it('clique duplo recebe uma vez só', () => {
    const dados = { pedido: 'mesmo-pedido', pagamentos: [pix(1000)] };
    const primeiro = receber(dados);
    expect(receber(dados)).toEqual(primeiro);
    expect(dividaDoCliente(ctx, cliente)).toBe(9000);
  });

  it.each([
    ['mais que a dívida', { pagamentos: [pix(3335)] }, /máximo a receber é R\$\s33,34/],
    ['sem valor', { pagamentos: [] }, /quanto o cliente está pagando/],
    ['só juros', { pagamentos: [pix(100)], jurosCentavos: 100 }, /maior que a multa/],
    ['fiado com fiado', { pagamentos: [{ forma: 'crediario' as const, valorCentavos: 10 }] }, /Escolha outra forma/],
    ['crédito que não tem', { pagamentos: [{ forma: 'credito_loja' as const, valorCentavos: 10 }] }, /não tem esse valor/],
    ['desconto maior que a dívida', { pagamentos: [pix(1)], descontoCentavos: 4000 }, /desconto é maior/],
    ['parcela de ninguém', { parcelaIds: [999], pagamentos: [pix(1)] }, /não encontrada/],
  ])('recusa %s e não grava nada', (_nome, dados, mensagem) => {
    expect(() => receber(dados)).toThrow(mensagem);
    expect(ctx.banco.valor('SELECT COUNT(*) FROM recebimentos')).toBe(0);
    expect(dividaDoCliente(ctx, cliente)).toBe(10000);
  });

  it('recusa parcela já quitada, parcela de outro cliente e caixa fechado', () => {
    const [primeira = 0] = ids(1);
    receber({ pagamentos: [pix(3334)] });
    expect(() => receber({ parcelaIds: [primeira], pagamentos: [pix(1)] })).toThrow(/já está quitada/);
    expect(() => receber({ clienteId: criarCliente(ctx, 'Outra'), parcelaIds: ids(2), pagamentos: [pix(1)] })).toThrow(/não encontrada/);
    ctx.banco.executar("UPDATE caixas SET status = 'fechado', fechado_em = ?", [ctx.agora()]);
    expect(() => receber({ parcelaIds: ids(2), pagamentos: [pix(1)] })).toThrow(/caixa está fechado/);
  });

  it('não desfaz recebimento de venda cancelada', () => {
    const { recebimentoId } = receber({ pagamentos: [pix(3334)] });
    ctx.banco.executar("UPDATE vendas SET status = 'cancelada', cancelada_em = ?, motivo_cancelamento = 'x'", [ctx.agora()]);
    expect(() => { estornarRecebimento(ctx, recebimentoId, 'x'); }).toThrow(/venda desta parcela foi cancelada/);
  });
});

describe('renegociar, perdoar e dívida antiga', () => {
  it('muda os vencimentos mês a mês e guarda o original', () => {
    ctx.irPara('2027-02-10 10:00:00');
    const primeiras = ids(1, 2);
    renegociar(ctx, { pedido: pedido(), clienteId: cliente, parcelaIds: primeiras, primeiroVencimento: '2027-05-31', motivo: 'Doença' });
    renegociar(ctx, { pedido: pedido(), clienteId: cliente, parcelaIds: primeiras.slice(0, 1), primeiroVencimento: '2027-07-01' });
    const ficha = obterFicha(ctx, cliente);
    expect(ficha.parcelas.map((p) => [p.numero, p.vencimento, p.vencimentoOriginal])).toEqual([
      [3, '2027-03-31', null], [2, '2027-06-30', '2027-02-28'], [1, '2027-07-01', '2027-01-31'],
    ]);
    expect(ficha.atrasadoCentavos).toBe(0);
    expect(ficha.renegociacoes).toHaveLength(3);
    expect(() => ctx.banco.executar('DELETE FROM parcela_renegociacoes')).toThrow(/histórico/);
    expect(() => renegociar(ctx, { pedido: pedido(), clienteId: cliente, parcelaIds: primeiras, primeiroVencimento: '2027-01-01' })).toThrow(/hoje em diante/);
  });

  it('perdoar zera a parcela sem mexer no caixa', () => {
    perdoarParcelas(ctx, { clienteId: cliente, parcelaIds: ids(2, 3), motivo: 'Mudou de cidade' });
    expect(abertos()).toEqual([3334, 0, 0]);
    expect(esperadoNoCaixa(ctx, caixa)).toEqual({ dinheiro: 0 });
    expect(() => { perdoarParcelas(ctx, { clienteId: cliente, parcelaIds: ids(2), motivo: 'x' }); }).toThrow(/já está quitada/);
  });

  it('dívida do caderno pode já estar vencida e o clique duplo não duplica', () => {
    const dados = { pedido: 'caderno-1', clienteId: cliente, valorCentavos: 10001, parcelas: 2, primeiroVencimento: '2026-10-31' };
    lancarDividaAntiga(ctx, dados);
    lancarDividaAntiga(ctx, dados);
    const antigas = parcelas().filter((p) => p.vendaId === null);
    expect(() => lancarDividaAntiga(ctx, { ...dados, valorCentavos: 20000 })).toThrow(/já foi gravad/);
    expect(antigas.map((p) => [p.vencimento, p.valorCentavos])).toEqual([['2026-10-31', 5001], ['2026-11-30', 5000]]);
    expect(() => lancarDividaAntiga(ctx, { ...dados, pedido: pedido(), valorCentavos: 1 })).toThrow(/parcelas demais/);
  });
});

describe('achado 6: desfazer recebimento confere a gaveta e as devoluções', () => {
  const dinheiro = (valorCentavos: number) => ({ forma: 'dinheiro' as const, valorCentavos });
  const quitar = () => receber({ parcelaIds: ids(1, 2, 3), pagamentos: [dinheiro(10000)] }).recebimentoId;
  const devolver = (vendaId: number, dados: Partial<NovaTroca> = {}) =>
    registrarTroca(ctx, {
      chave: pedido(), vendaId, motivo: 'Desistiu', novas: [], manterValorPago: false, pagamentos: [],
      itens: [{ vendaItemId: obterVenda(ctx, vendaId).itens[0]?.id ?? 0, quantidade: 1, comDefeito: false }],
      destinoSobra: { tipo: 'reembolso', forma: 'dinheiro' }, diferencaCentavos: -10000, ...dados,
    });
  const desfazer = (id: number) => { estornarRecebimento(ctx, id, 'Errei'); };

  it('recusa quando o dinheiro já saiu da gaveta', () => {
    const recebimentoId = quitar();
    const [conta = 0] = criarConta(ctx, { pedido: pedido(), descricao: 'Aluguel', valorCentavos: 8000, parcelas: 1, primeiroVencimento: '2026-12-23' });
    pagarConta(ctx, { pedido: pedido(), id: conta, valorCentavos: 8000, forma: 'dinheiro', doCaixa: true });
    expect(() => { desfazer(recebimentoId); }).toThrow(/Não há dinheiro suficiente/);
    expect(dividaDoCliente(ctx, cliente)).toBe(0);
  });

  it.each([{ tipo: 'reembolso', forma: 'dinheiro' }, { tipo: 'credito' }] as const)('recusa depois de devolver a peça com $tipo', (destinoSobra) => {
    const recebimentoId = quitar();
    const { devolucaoId } = devolver(1, { destinoSobra });
    lancarSangriaOuSuprimento(ctx, { tipo: 'suprimento', valorCentavos: 50000, descricao: 'Reforço' });
    expect(() => { desfazer(recebimentoId); }).toThrow(/devolução nº 1/);
    expect(dividaDoCliente(ctx, cliente)).toBe(0);
    cancelarDevolucao(ctx, devolucaoId, 'Engano');
    desfazer(recebimentoId);
    expect(dividaDoCliente(ctx, cliente)).toBe(10000);
  });

  it('recusa também quando a devolução foi da peça que saiu na troca, mesmo com a troca antes do recebimento', () => {
    const { vendaNovaId } = devolver(1, { novas: [{ variacaoId: criarPeca(ctx, { preco: 10000, saldo: 1 }), quantidade: 1 }], diferencaCentavos: 0 });
    ctx.irPara('2026-12-23 11:00:00');
    const recebimentoId = quitar();
    ctx.irPara('2026-12-23 12:00:00');
    devolver(vendaNovaId ?? 0);
    lancarSangriaOuSuprimento(ctx, { tipo: 'suprimento', valorCentavos: 50000, descricao: 'Reforço' });
    expect(() => { desfazer(recebimentoId); }).toThrow(/devolução nº 2/);
  });

  it('N4: recusa quando a peça voltou sem baixar a dívida, porque o valor dela tinha sido desconto', () => {
    cliente = criarCliente(ctx, 'Bia');
    const { vendaId } = registrarVenda(ctx, {
      clienteId: cliente,
      itens: [1, 2].map(() => ({ variacaoId: criarPeca(ctx, { preco: 5000, saldo: 1 }), quantidade: 1 })),
      pagamentos: [{ forma: 'crediario', valorCentavos: 10000 }], fiado: { parcelas: 1, primeiroVencimento: '2027-01-23' },
    });
    const { recebimentoId } = receber({ descontoCentavos: 5000, pagamentos: [dinheiro(5000)] });
    const itens = obterVenda(ctx, vendaId).itens.map((i) => [{ vendaItemId: i.id, quantidade: 1, comDefeito: false }]);
    const primeira = devolver(vendaId, { itens: itens[0], diferencaCentavos: -5000 }); // volta tudo o que foi pago
    const segunda = devolver(vendaId, { itens: itens[1], diferencaCentavos: -5000 }); // não volta nada
    cancelarDevolucao(ctx, primeira.devolucaoId, 'A peça ficou com o cliente');
    expect(() => { desfazer(recebimentoId); }).toThrow(new RegExp(`devolução nº ${segunda.devolucaoId}`));
    expect(dividaDoCliente(ctx, cliente)).toBe(0);
    cancelarDevolucao(ctx, segunda.devolucaoId, 'Engano');
    desfazer(recebimentoId);
    expect(dividaDoCliente(ctx, cliente)).toBe(10000);
  });

  it('continua deixando quando a devolução só abateu a dívida: o que volta é de peça que ficou com o cliente', () => {
    const vendaId = registrarVenda(ctx, {
      clienteId: criarCliente(ctx, 'Bia'),
      itens: [1, 2].map(() => ({ variacaoId: criarPeca(ctx, { preco: 10000, saldo: 1 }), quantidade: 1 })),
      pagamentos: [{ forma: 'crediario', valorCentavos: 20000 }], fiado: { parcelas: 1, primeiroVencimento: '2027-01-23' },
    }).vendaId;
    cliente = ctx.banco.valor<number>("SELECT id FROM clientes WHERE nome = 'Bia'");
    const { recebimentoId } = receber({ pagamentos: [dinheiro(5000)] });
    devolver(vendaId);
    desfazer(recebimentoId);
    expect(dividaDoCliente(ctx, cliente)).toBe(10000);
  });
});

it('recibo e carnê', () => {
  const { recebimentoId } = receber({ pagamentos: [pix(3334)] });
  expect(htmlRecibo(ctx, recebimentoId).html).toMatch(/33,34[\s\S]*parcela 1\/3[\s\S]*Pix[\s\S]*66,66/);
  const crediarioId = parcelas()[0]?.crediarioId ?? 0;
  const carne = htmlCarne(ctx, crediarioId).html;
  expect(carne.match(/class="via"/g)).toHaveLength(2); // a parcela paga não sai
  receber({ parcelaIds: ids(2, 3), pagamentos: [pix(6666)] });
  expect(() => htmlCarne(ctx, crediarioId)).toThrow(/quitadas/);
  estornarRecebimento(ctx, recebimentoId, 'x');
  expect(() => htmlRecibo(ctx, recebimentoId)).toThrow(/desfeito/);
});
