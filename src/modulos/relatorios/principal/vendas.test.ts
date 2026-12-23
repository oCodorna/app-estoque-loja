import { beforeEach, describe, expect, it } from 'vitest';
import { comCaixaAberto, criarCliente, criarContextoTeste, type ContextoTeste } from '../../../../testes/apoio';
import { esperadoNoCaixa, registrarPagamento } from '../../../principal/nucleo/caixa';
import { criarContasPagar } from '../../../principal/nucleo/contas';
import { baixarParcela } from '../../../principal/nucleo/crediario';
import { registrarVenda } from '../../../principal/nucleo/vendas';
import type { Filtros, IdRelatorio } from '../contrato';
import { cadastro, cancelarVenda, cartao, devolver, linhaDe, pecaEm, somaDaColuna } from './apoio-teste';
import { gerarRelatorio } from './gerar';

let ctx: ContextoTeste;
const gerar = (id: IdRelatorio, filtros: Filtros = {}) => gerarRelatorio(ctx, id, { periodo: 'mes', ...filtros });

beforeEach(() => {
  ctx = criarContextoTeste('2026-12-23 10:00:00');
});

/**
 * Conta feita à mão (reais):
 *   V1  2 camisetas de 50, desconto de 10 na venda: 90, pago 40 em dinheiro + 50 no Pix. Custo 40.
 *   V2  1 calça de 100 no crédito, CANCELADA. Vale 0.
 *   V3  1 calça de 100 no fiado, em 2 vezes. Custo 30.
 *   D1  devolve 1 camiseta da V1: valia 45 com o desconto, dinheiro de volta. Custo volta 20.
 *   V4  troca: a outra camiseta da V1 (45) por uma calça de 100, diferença de 55 no Pix. Custo 30, volta 20.
 * Vendido 90+100+100 = 290. Devolvido 45+45 = 90. Vendas 200. Custo 40+30+30-20-20 = 60. Lucro 140, margem 70%.
 * Peças 2+1+1-1-1 = 2. Dinheiro novo: 90, 100 e 55 = 245 em 3 vendas, ticket 81,67.
 */
function cenario() {
  const camisetas = cadastro(ctx, 'categorias', 'Camisetas');
  const calcas = cadastro(ctx, 'categorias', 'Calças');
  const ana = cadastro(ctx, 'vendedores', 'Ana');
  const bia = cadastro(ctx, 'vendedores', 'Bia');
  const camiseta = pecaEm(ctx, camisetas, { nome: 'Camiseta', custo: 2000, preco: 5000, saldo: 10 });
  const calca = pecaEm(ctx, calcas, { nome: 'Calça', custo: 3000, preco: 10000, saldo: 10, tamanhoId: 10 });
  const cliente = criarCliente(ctx);
  const caixaId = comCaixaAberto(ctx, 10000);
  const v1 = registrarVenda(ctx, {
    vendedorId: ana,
    itens: [{ variacaoId: camiseta, quantidade: 2 }],
    descontoCentavos: 1000,
    pagamentos: [
      { forma: 'dinheiro', valorCentavos: 4000, entregueCentavos: 5000 },
      { forma: 'pix', valorCentavos: 5000 },
    ],
  }).vendaId;
  const v2 = registrarVenda(ctx, {
    vendedorId: ana,
    itens: [{ variacaoId: calca, quantidade: 1 }],
    pagamentos: [{ forma: 'credito', valorCentavos: 10000, parcelasCartao: 3 }],
  }).vendaId;
  cancelarVenda(ctx, v2);
  registrarVenda(ctx, {
    clienteId: cliente,
    vendedorId: bia,
    itens: [{ variacaoId: calca, quantidade: 1 }],
    pagamentos: [{ forma: 'crediario', valorCentavos: 10000 }],
    fiado: { parcelas: 2, primeiroVencimento: '2027-01-20' },
  });
  // Quem recebeu a devolução foi a Bia, mas a venda era da Ana.
  devolver(ctx, { vendaId: v1, valor: 4500, destino: { reembolso: 'dinheiro' }, vendedorId: bia });
  const v4 = registrarVenda(ctx, {
    vendedorId: bia,
    itens: [{ variacaoId: calca, quantidade: 1 }],
    pagamentos: [
      { forma: 'troca', valorCentavos: 4500 },
      { forma: 'pix', valorCentavos: 5500 },
    ],
  }).vendaId;
  devolver(ctx, { vendaId: v1, valor: 4500, destino: { vendaNova: v4 }, vendedorId: bia });
  return { camisetas, calcas, ana, bia, camiseta, calca, cliente, caixaId, v1 };
}

describe('vendas sem contar em dobro', () => {
  it('soma do dia: cancelada fora, desconto tirado, troca e devolução descontadas', () => {
    cenario();
    const r = gerar('vendas-periodo');
    expect(cartao(r, 'Vendas')).toBe(20000);
    expect(cartao(r, 'Peças vendidas')).toBe(2);
    expect(cartao(r, 'Número de vendas')).toBe(3);
    expect(cartao(r, 'Ticket médio')).toBe(8167);
    expect(r.linhas).toHaveLength(23); // dia 1 a 23, com zero nos dias sem venda
    expect(linhaDe(r, 'inicio', '2026-12-23')).toEqual({
      inicio: '2026-12-23', semana: 'Quarta', numero: 3, pecas: 2, vendido: 29000, devolvido: 9000, receita: 20000, ticket: 8167,
    });
    expect(r.total).toMatchObject({ receita: 20000, vendido: 29000, devolvido: 9000, numero: 3 });
  });

  it('por forma: venda em duas formas aparece nas duas, sem dobrar o total, e a troca se anula', () => {
    cenario();
    const r = gerar('vendas-formas');
    expect(linhaDe(r, 'nome', 'Dinheiro')).toMatchObject({ numero: 1, recebido: 4000, devolvido: 4500, liquido: -500 });
    expect(linhaDe(r, 'nome', 'Pix')).toMatchObject({ numero: 2, recebido: 10500, devolvido: 0, liquido: 10500 });
    expect(linhaDe(r, 'nome', 'Fiado / crediário')).toMatchObject({ liquido: 10000 });
    expect(linhaDe(r, 'nome', 'Valor da troca')).toMatchObject({ recebido: 4500, devolvido: 4500, liquido: 0 });
    expect(r.linhas).toHaveLength(4); // o crédito da venda cancelada não aparece
    expect(r.total).toMatchObject({ recebido: 29000, devolvido: 9000, liquido: 20000 });
    expect(cartao(r, 'Pagas em mais de uma forma')).toBe(2);
  });

  it('bate com o caixa', () => {
    const { caixaId } = cenario();
    const caixa = linhaDe(gerar('caixas'), 'id', caixaId);
    // 40 + 50 + 100 - 100 (cancelada) + 55 = 145; esperado 100 + 145 - 45 = 200.
    expect(caixa).toMatchObject({ inicial: 10000, vendas: 14500, devolucoes: -4500, esperado: 20000, contado: null });
    const formas = gerar('vendas-formas');
    const recebidoNoCaixa = ['Dinheiro', 'Pix'].reduce((s, f) => s + Number(linhaDe(formas, 'nome', f).recebido), 0);
    expect(recebidoNoCaixa).toBe(caixa.vendas);
    expect(Object.values(esperadoNoCaixa(ctx, caixaId)).reduce((s, v) => s + v, 0)).toBe(caixa.esperado);
  });

  it('por categoria e por vendedor; a devolução desconta de quem vendeu', () => {
    const { ana } = cenario();
    const categoria = gerar('vendas-por');
    expect(linhaDe(categoria, 'nome', 'Calças')).toMatchObject({ pecas: 2, receita: 20000, parte: 1, medio: 10000 });
    expect(linhaDe(categoria, 'nome', 'Camisetas')).toMatchObject({ pecas: 0, receita: 0, medio: null });
    const vendedor = gerar('vendas-por', { agrupar: 'vendedor' });
    expect(linhaDe(vendedor, 'nome', 'Ana')).toMatchObject({ receita: 0, numero: 1, ticket: 9000 });
    expect(linhaDe(vendedor, 'nome', 'Bia')).toMatchObject({ receita: 20000, numero: 2, ticket: 7750 });
    expect(vendedor.total).toMatchObject({ receita: 20000, numero: 3, ticket: 8167 });
    const soAna = gerar('vendas-formas', { vendedorId: ana });
    expect(soAna.total).toMatchObject({ recebido: 9000, devolvido: 9000, liquido: 0 });
  });

  it('lucro e resultado: despesa entra, boleto de mercadoria não', () => {
    cenario();
    const conta = (categoriaDespesaId: number, valorCentavos: number, vencimento = '2026-12-10') =>
      criarContasPagar(ctx, { descricao: 'Conta', categoriaDespesaId, parcelas: [{ vencimento, valorCentavos }] })[0] ?? 0;
    conta(2, 3000); // aluguel
    conta(1, 99999); // mercadoria
    conta(2, 7777, '2027-01-10'); // outro mês
    const cancelada = conta(2, 5555);
    ctx.banco.executar("UPDATE contas_pagar SET status = 'cancelada', cancelada_em = 'x', motivo_cancelamento = 'x' WHERE id = ?", [cancelada]);

    const lucro = gerar('lucro');
    expect(cartao(lucro, 'Custo das peças')).toBe(6000);
    expect(cartao(lucro, 'Lucro bruto')).toBe(14000);
    expect(cartao(lucro, 'Margem')).toBeCloseTo(0.7);
    const r = gerar('resultado');
    expect(cartao(r, 'Despesas')).toBe(3000);
    expect(cartao(r, 'Resultado')).toBe(11000);
    expect(r.linhas.filter((l) => l.estilo !== 'informativo').map((l) => l.valores.valor)).toEqual([
      29000, -9000, 20000, -6000, 14000, -3000, 11000,
    ]);
    expect(r.linhas.filter((l) => l.estilo === 'informativo').map((l) => l.valores.valor)).toEqual([1000, 99999]);
  });

  it('receber fiado antigo entra no caixa e não vira venda de novo', () => {
    const { cliente, caixaId } = cenario();
    const parcela = ctx.banco.valor<number>('SELECT MIN(id) FROM crediario_parcelas');
    const recebimento = ctx.banco.executar(
      'INSERT INTO recebimentos (cliente_id, caixa_id, juros_centavos, total_centavos, criado_em) VALUES (?, ?, 200, 5200, ?)',
      [cliente, caixaId, ctx.agora()],
    ).id;
    baixarParcela(ctx, { parcelaId: parcela, tipo: 'recebimento', valorCentavos: 5000, recebimentoId: recebimento });
    registrarPagamento(ctx, { documento: { tipo: 'recebimento', id: recebimento }, forma: 'pix', valorCentavos: 5200 });
    expect(cartao(gerar('vendas-periodo'), 'Vendas')).toBe(20000);
    expect(gerar('vendas-formas').total).toMatchObject({ liquido: 20000 });
    expect(linhaDe(gerar('caixas'), 'id', caixaId)).toMatchObject({ vendas: 14500, fiado: 5200, esperado: 25200 });
    expect(cartao(gerar('resultado'), 'Vendas')).toBe(20000);
    expect(cartao(gerar('fiado'), 'Falta receber')).toBe(5000);
  });

  it('troca sem diferença não é venda nova, e crédito na loja devolvido volta quando é usado', () => {
    const camiseta = pecaEm(ctx, cadastro(ctx, 'categorias', 'X'), { custo: 2000, preco: 6000, saldo: 9 });
    const cliente = criarCliente(ctx);
    comCaixaAberto(ctx);
    const vender = (forma: 'pix' | 'troca' | 'credito_loja') =>
      registrarVenda(ctx, { clienteId: cliente, itens: [{ variacaoId: camiseta, quantidade: 1 }], pagamentos: [{ forma, valorCentavos: 6000 }] }).vendaId;
    const v1 = vender('pix');
    const v2 = vender('troca');
    devolver(ctx, { vendaId: v1, valor: 6000, destino: { vendaNova: v2 } });
    let r = gerar('vendas-periodo');
    expect([cartao(r, 'Vendas'), cartao(r, 'Número de vendas'), cartao(r, 'Ticket médio')]).toEqual([6000, 1, 6000]);

    devolver(ctx, { vendaId: v2, valor: 6000, destino: { creditoDe: cliente } });
    ctx.banco.executar(
      "INSERT INTO creditos_cliente (cliente_id, valor_centavos, motivo, criado_em) VALUES (?, 6000, 'Devolução', ?)",
      [cliente, ctx.agora()],
    );
    expect(cartao(gerar('vendas-periodo'), 'Vendas')).toBe(0);
    vender('credito_loja');
    r = gerar('vendas-formas');
    expect(r.total).toMatchObject({ liquido: 6000 });
    expect(linhaDe(r, 'nome', 'Crédito da loja')).toMatchObject({ recebido: 6000, devolvido: 6000, liquido: 0 });
  });

  it('devolução em outro mês desconta no mês em que voltou', () => {
    ctx.irPara('2026-11-20 10:00:00');
    const camiseta = pecaEm(ctx, cadastro(ctx, 'categorias', 'X'), { preco: 5000, saldo: 5 });
    comCaixaAberto(ctx);
    const venda = registrarVenda(ctx, { itens: [{ variacaoId: camiseta, quantidade: 1 }], pagamentos: [{ forma: 'pix', valorCentavos: 5000 }] }).vendaId;
    ctx.irPara('2026-12-02 10:00:00');
    devolver(ctx, { vendaId: venda, valor: 5000, destino: { reembolso: 'pix' } });
    expect(cartao(gerar('vendas-periodo', { periodo: 'mes_passado' }), 'Vendas')).toBe(5000);
    const dezembro = gerar('vendas-periodo');
    expect(cartao(dezembro, 'Vendas')).toBe(-5000);
    expect(cartao(dezembro, 'Ticket médio')).toBeNull();
  });
});

describe('listas de produtos', () => {
  it('curva ABC: quem cruza os 80% ainda é A', () => {
    const cat = cadastro(ctx, 'categorias', 'X');
    comCaixaAberto(ctx);
    // 700 + 150 + 100 + 50 = 1000. Antes de cada um: 0%, 70%, 85%, 95%.
    for (const [nome, preco] of [['Um', 70000], ['Dois', 15000], ['Três', 10000], ['Quatro', 5000]] as const) {
      const p = pecaEm(ctx, cat, { nome, preco, saldo: 1 });
      registrarVenda(ctx, { itens: [{ variacaoId: p, quantidade: 1 }], pagamentos: [{ forma: 'pix', valorCentavos: preco }] });
    }
    const r = gerar('curva-abc');
    expect(r.linhas.map((l) => [l.valores.nome, l.valores.classe])).toEqual([['Um', 'A'], ['Dois', 'A'], ['Três', 'B'], ['Quatro', 'C']]);
    expect(r.linhas.map((l) => l.valores.acumulado)).toEqual([0.7, 0.85, 0.95, 1]);
    expect(r.resumo[0]?.significado).toContain('85%');
  });

  it('menos vendidos traz o que tem estoque e não vendeu nada', () => {
    const { camisetas } = cenario();
    pecaEm(ctx, camisetas, { nome: 'Encalhada', saldo: 3 });
    pecaEm(ctx, camisetas, { nome: 'Sem estoque' });
    expect(gerar('mais-vendidos').linhas.map((l) => l.valores.nome)).toEqual(['Calça', 'Camiseta']);
    const menos = gerar('mais-vendidos', { situacao: 'menos' });
    expect(menos.linhas.map((l) => l.valores.nome).sort()).toEqual(['Calça', 'Camiseta', 'Encalhada']);
    expect(menos.linhas.at(-1)?.valores.nome).toBe('Calça');
    expect(somaDaColuna(menos, 'receita')).toBe(20000);
  });
});

describe('períodos e filtros', () => {
  it('calcula hoje, semana de segunda a domingo, mês e mês passado', () => {
    const periodo = (p: Filtros) => gerar('vendas-periodo', p).periodo;
    expect(periodo({ periodo: 'hoje' })).toEqual({ inicio: '2026-12-23', fim: '2026-12-23' });
    expect(periodo({ periodo: 'semana' })).toEqual({ inicio: '2026-12-21', fim: '2026-12-27' });
    expect(periodo({ periodo: 'mes' })).toEqual({ inicio: '2026-12-01', fim: '2026-12-31' });
    expect(periodo({ periodo: 'mes_passado' })).toEqual({ inicio: '2026-11-01', fim: '2026-11-30' });
    ctx.irPara('2026-12-27 10:00:00'); // domingo ainda é da mesma semana
    expect(periodo({ periodo: 'semana' })).toEqual({ inicio: '2026-12-21', fim: '2026-12-27' });
  });

  it('recusa data faltando ou invertida, dizendo o campo', () => {
    expect(() => gerar('lucro', { periodo: 'escolher' })).toThrow('Escolha a data de início.');
    expect(() => gerar('lucro', { periodo: 'escolher', inicio: '2026-12-10', fim: '2026-12-01' })).toThrow(/data final precisa ser/);
    expect(() => gerar('lucro', { agrupar: 'inventado' })).toThrow('Este filtro não existe neste relatório.');
    expect(() => gerar('lucro', { categoriaId: 999 })).toThrow(/não encontrada no cadastro/);
  });

  it('filtra por produto, mostra o filtro usado e esconde o ticket, que não vale para parte da venda', () => {
    const { calcas } = cenario();
    const r = gerar('vendas-periodo', { categoriaId: calcas });
    expect(cartao(r, 'Vendas')).toBe(20000);
    expect(r.resumo.map((n) => n.rotulo)).toEqual(['Vendas', 'Peças vendidas']);
    expect(r.filtros).toContainEqual({ rotulo: 'Categoria', valor: 'Calças' });
    expect(gerar('lucro', { busca: 'calca' }).linhas).toHaveLength(1);
    expect(gerar('lucro', { busca: '100%' }).linhas).toHaveLength(0);
  });

  it('agrupa por semana e por mês com o mesmo total', () => {
    cenario();
    const semana = gerar('vendas-periodo', { agrupar: 'semana' });
    expect(semana.linhas.map((l) => [l.valores.inicio, l.valores.fim])).toEqual([
      ['2026-12-01', '2026-12-06'], ['2026-12-07', '2026-12-13'], ['2026-12-14', '2026-12-20'], ['2026-12-21', '2026-12-23'],
    ]);
    const mes = gerar('vendas-periodo', { agrupar: 'mes' });
    expect(somaDaColuna(semana, 'receita')).toBe(20000);
    expect(linhaDe(mes, 'mes', 'dez/2026')).toMatchObject({ receita: 20000, numero: 3 });
  });

  it('sem nenhum dado, todo relatório abre vazio', () => {
    for (const id of ['vendas-periodo', 'vendas-por', 'vendas-formas', 'mais-vendidos', 'curva-abc', 'estoque-posicao', 'pecas-paradas',
      'grade-furada', 'reposicao', 'lucro', 'caixas', 'fiado', 'contas', 'condicionais'] as const) {
      expect(gerar(id).linhas, id).toEqual([]);
    }
    expect(cartao(gerar('resultado'), 'Resultado')).toBe(0);
  });
});
