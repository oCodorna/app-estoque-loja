import { beforeEach, describe, expect, it } from 'vitest';
import { comCaixaAberto, criarCliente, criarContextoTeste, criarPeca, type ContextoTeste } from '../../../../testes/apoio';
import { registrarPagamento } from '../../../principal/nucleo/caixa';
import { gravarConfig } from '../../../principal/nucleo/configuracoes';
import { criarContasPagar } from '../../../principal/nucleo/contas';
import { criarCrediario } from '../../../principal/nucleo/crediario';
import { movimentar } from '../../../principal/nucleo/estoque';
import { registrarVenda } from '../../../principal/nucleo/vendas';
import type { Filtros, IdRelatorio } from '../contrato';
import { cancelarVenda, cartao, comoOperacao, linhaDe, outraVariacao } from './apoio-teste';
import { estornarConta, pagarConta, resumirContas } from '../../rotinas/principal/contas';
import { resumoContas } from './dinheiro';
import { gerarRelatorio } from './gerar';
import { lerPainel } from './painel';

let ctx: ContextoTeste;
const gerar = (id: IdRelatorio, filtros: Filtros = {}) => gerarRelatorio(ctx, id, filtros);
const vender = (variacaoId: number, quantidade = 1) =>
  registrarVenda(ctx, { itens: [{ variacaoId, quantidade }], pagamentos: [{ forma: 'pix', valorCentavos: 5000 * quantidade }] }).vendaId;
const minimo = (peca: number, valor: number) =>
  ctx.banco.executar('UPDATE variacoes SET estoque_minimo = ? WHERE id = ?', [valor, peca]);

/** Uma peça da variação com o cliente, prevista para voltar no dia dado. */
function emprestar(variacaoId: number, retorno: string): void {
  const id = ctx.banco.executar('INSERT INTO condicionais (cliente_id, retorno_previsto, criado_em) VALUES (?, ?, ?)', [
    criarCliente(ctx, 'João'), retorno, ctx.agora(),
  ]).id;
  ctx.banco.executar('INSERT INTO condicional_itens (condicional_id, variacao_id, quantidade, preco_unitario_centavos) VALUES (?, ?, 1, 5000)', [id, variacaoId]);
  movimentar(ctx, { variacaoId, tipo: 'condicional_saida', quantidade: 1, motivo: 'Condicional', origem: { tipo: 'condicional', id } });
}

beforeEach(() => {
  ctx = criarContextoTeste('2026-12-23 10:00:00');
});

describe('estoque atual', () => {
  it('soma loja e condicional e avalia a custo e a preço de venda', () => {
    const p = criarPeca(ctx, { nome: 'Blusa', custo: 2000, preco: 5000, saldo: 4 });
    const g = outraVariacao(ctx, p, 5, 5, 2);
    ctx.banco.executar('UPDATE variacoes SET custo_centavos = 2500 WHERE id = ?', [g]);
    criarPeca(ctx, { nome: 'Zerada' });
    emprestar(p, '2026-12-26');
    const r = gerar('estoque-posicao');
    // 4 x 20 + 2 x 25 = 130; 6 x 50 = 300
    expect([cartao(r, 'Peças da loja'), cartao(r, 'Valor a custo'), cartao(r, 'Valor de venda')]).toEqual([6, 13000, 30000]);
    expect(linhaDe(r, 'tamanho', 'M')).toMatchObject({ disponivel: 3, condicional: 1, total: 4, valorCusto: 8000 });
    expect(r.linhas).toHaveLength(2);
    for (const agrupar of ['produto', 'categoria', 'marca', 'colecao', 'tamanho', 'cor', 'fornecedor']) {
      expect(gerar('estoque-posicao', { agrupar }).total, agrupar).toMatchObject({ total: 6, valorCusto: 13000 });
    }
    expect(gerar('estoque-posicao', { situacao: 'zerado' }).linhas.map((l) => l.valores.nome)).toEqual(['Zerada']);
  });

  it('abaixo do mínimo: igual ao mínimo ainda está bom, e sem mínimo não avisa', () => {
    const baixa = criarPeca(ctx, { nome: 'Baixa', saldo: 1 });
    const certa = criarPeca(ctx, { nome: 'Certa', saldo: 2 });
    criarPeca(ctx, { nome: 'Sem mínimo' });
    minimo(baixa, 2);
    minimo(certa, 2);
    expect(gerar('estoque-posicao', { situacao: 'baixo' }).linhas.map((l) => l.valores.nome)).toEqual(['Baixa']);
  });
});

describe('peças paradas', () => {
  it('conta da última venda ou da última chegada; venda cancelada não conta', () => {
    comCaixaAberto(ctx);
    ctx.irPara('2026-08-01 10:00:00');
    const nunca = criarPeca(ctx, { nome: 'Nunca vendeu', saldo: 3, custo: 2000 });
    const cancelou = criarPeca(ctx, { nome: 'Só cancelada', saldo: 3 });
    const vendeu = criarPeca(ctx, { nome: 'Vendeu', saldo: 3 });
    const chegou = criarPeca(ctx, { nome: 'Chegou mais', saldo: 3 });
    const acabou = criarPeca(ctx, { nome: 'Acabou', saldo: 1 });
    vender(acabou);
    ctx.irPara('2026-12-01 10:00:00');
    cancelarVenda(ctx, vender(cancelou));
    vender(vendeu);
    movimentar(ctx, { variacaoId: chegou, tipo: 'entrada', quantidade: 1, motivo: 'Entrada', origem: { tipo: 'entrada', id: 1 } });
    ctx.irPara('2026-12-23 10:00:00');
    const r = gerar('pecas-paradas');
    expect(r.linhas.map((l) => l.valores.nome).sort()).toEqual(['Nunca vendeu', 'Só cancelada']);
    // 1º de agosto a 23 de dezembro: 30 + 31... = 144 dias
    expect(linhaDe(r, 'nome', 'Nunca vendeu')).toMatchObject({ dias: 144, ultimaVenda: null, disponivel: 3, valorCusto: 6000 });
    expect(gerar('pecas-paradas', { dias: 145 }).linhas).toEqual([]);
    expect(gerar('pecas-paradas', { dias: 22 }).linhas).toHaveLength(4);
    gravarConfig(ctx, { 'estoque.dias_peca_parada': 200 });
    expect(gerar('pecas-paradas').linhas).toEqual([]);
    expect(nunca).toBeGreaterThan(0);
  });
});

describe('grade furada e sugestão de compra', () => {
  it('só produto e cor que venderam e estão sem algum tamanho', () => {
    comCaixaAberto(ctx);
    const m = criarPeca(ctx, { nome: 'Furada', saldo: 2, tamanhoId: 4, corId: 2 });
    outraVariacao(ctx, m, 5, 2); // G preto sem estoque
    outraVariacao(ctx, m, 4, 3, 1); // M branco, que não vendeu
    outraVariacao(ctx, m, 5, 3);
    const unica = criarPeca(ctx, { nome: 'Tamanho único', saldo: 1, tamanhoId: 1 });
    vender(m);
    vender(unica);
    const r = gerar('grade-furada');
    expect(r.linhas.map((l) => l.valores)).toEqual([
      { nome: 'Furada', referencia: null, cor: 'Preto', faltam: 'G', tem: 'M: 1', vendidas: 1, situacao: 'Falta tamanho' },
    ]);
    vender(m);
    expect(linhaDe(gerar('grade-furada'), 'nome', 'Furada')).toMatchObject({ faltam: 'M, G', situacao: 'Acabou tudo' });
  });

  it('até o G3: os tamanhos que faltam saem na ordem da loja', () => {
    comCaixaAberto(ctx);
    const id = (nome: string) => ctx.banco.um<{ id: number }>('SELECT id FROM tamanhos WHERE nome = ?', [nome])?.id ?? 0;
    const p = criarPeca(ctx, { nome: 'Vai até G3', saldo: 2, tamanhoId: id('P'), corId: 2 });
    for (const nome of ['G3', 'GG', 'G1', 'M']) outraVariacao(ctx, p, id(nome), 2);
    outraVariacao(ctx, p, id('G2'), 2, 3);
    outraVariacao(ctx, p, id('G'), 2, 1);
    vender(p);
    expect(linhaDe(gerar('grade-furada'), 'nome', 'Vai até G3')).toMatchObject({ faltam: 'M, GG, G1, G3', tem: 'P: 1, G: 1, G2: 3' });
  });

  it('sugere pelo ritmo de venda e respeita o mínimo', () => {
    comCaixaAberto(ctx);
    const boa = criarPeca(ctx, { nome: 'Boa', custo: 2000, saldo: 10 });
    const parada = criarPeca(ctx, { nome: 'Parada', custo: 1000, saldo: 1 });
    criarPeca(ctx, { nome: 'Sem venda', saldo: 1 });
    minimo(parada, 3);
    vender(boa, 7); // sobram 3
    const r = gerar('reposicao');
    // 7 em 30 dias, para 30 dias: precisa 7, tem 3, compra 4. Parada: mínimo 3, tem 1, compra 2.
    expect(r.linhas.map((l) => [l.valores.nome, l.valores.comprar, l.valores.valor])).toEqual([['Boa', 4, 8000], ['Parada', 2, 2000]]);
    // para 45 dias: 10,5 arredonda para 11, compra 8
    expect(linhaDe(gerar('reposicao', { cobrir: 45 }), 'nome', 'Boa')).toMatchObject({ comprar: 8 });
  });
});

describe('fiado, contas e condicionais', () => {
  it('separa o atrasado do que ainda vai vencer; quem vence hoje está em dia', () => {
    const maria = criarCliente(ctx, 'Maria');
    criarCrediario(ctx, {
      clienteId: maria,
      parcelas: [
        { vencimento: '2026-12-13', valorCentavos: 3000 },
        { vencimento: '2026-12-23', valorCentavos: 2000 },
        { vencimento: '2027-01-23', valorCentavos: 1000 },
      ],
    });
    expect(gerar('fiado').linhas.map((l) => l.valores)).toEqual([
      { cliente: 'Maria', telefone: null, parcelas: 3, falta: 6000, atrasado: 3000, dias: 10, proximo: '2026-12-23' },
    ]);
    const atrasado = gerar('fiado', { situacao: 'atrasado', agrupar: 'parcela' });
    expect(atrasado.linhas.map((l) => l.valores.vencimento)).toEqual(['2026-12-13']);
  });

  it('contas: vencidas, próximos 7 dias e pagas no período', () => {
    const ids = criarContasPagar(ctx, {
      descricao: 'Boleto',
      parcelas: ['2026-12-20', '2026-12-29', '2026-12-30', '2026-12-05'].map((vencimento) => ({ vencimento, valorCentavos: 1000 })),
    });
    comCaixaAberto(ctx);
    registrarPagamento(ctx, { documento: { tipo: 'conta_pagar', id: ids[3] ?? 0 }, forma: 'boleto', valorCentavos: -1000 });
    ctx.banco.executar("UPDATE contas_pagar SET status = 'paga', paga_em = '2026-12-06 10:00:00' WHERE id = ?", [ids[3] ?? 0]);
    const quantas = (situacao: string) => gerar('contas', { situacao }).linhas.length;
    expect([quantas('aberto'), quantas('semana'), quantas('atrasado'), quantas('pagas')]).toEqual([3, 2, 1, 1]);
    expect(gerar('contas').periodo).toBeNull();
    expect(gerar('contas', { situacao: 'pagas', periodo: 'mes_passado' }).linhas).toEqual([]);
  });

  it('achado 8: conta paga em parte aparece com o que falta, igual a Contas a pagar', () => {
    const [vencida = 0, perto = 0] = criarContasPagar(ctx, {
      descricao: 'Boleto',
      parcelas: [{ vencimento: '2026-12-20', valorCentavos: 50000 }, { vencimento: '2026-12-26', valorCentavos: 100000 }],
    });
    const pagar = (id: number, valorCentavos: number) =>
      pagarConta(ctx, { pedido: `pagamento-${id}`, id, valorCentavos, jurosCentavos: 1000, forma: 'pix', doCaixa: false });
    pagar(vencida, 20000);
    pagar(perto, 60000);
    const { atrasadas, semana, abertas } = resumirContas(ctx);
    expect([atrasadas, semana, abertas].map((t) => t.totalCentavos)).toEqual([31000, 41000, 72000]);
    expect(resumoContas(ctx)).toEqual({ vencidas: 1, valorVencido: 31000, proximas: 1, valorProximo: 41000 });
    const r = gerar('contas');
    expect([cartao(r, 'Total a pagar'), cartao(r, 'Vencido')]).toEqual([72000, 31000]);
    estornarConta(ctx, perto);
    expect(resumoContas(ctx).valorProximo).toBe(100000);
  });

  it('condicional conta só o que ainda está com o cliente', () => {
    const p = criarPeca(ctx, { saldo: 5 });
    emprestar(p, '2026-12-20');
    emprestar(p, '2026-12-23');
    const r = gerar('condicionais');
    expect([cartao(r, 'Condicionais'), cartao(r, 'Peças com clientes'), cartao(r, 'Valor das peças'), cartao(r, 'Atrasadas')]).toEqual([2, 2, 10000, 1]);
    expect(gerar('condicionais', { situacao: 'atrasado' }).linhas).toHaveLength(1);
  });
});

describe('painel inicial', () => {
  it('loja nova: diz por onde começar e não inventa alerta', () => {
    const p = lerPainel(comoOperacao(ctx));
    expect(p.primeirosPassos?.map((s) => s.feito)).toEqual([false, false, false, false, false, false]);
    expect(p).toMatchObject({ alertas: [], caixa: null, ticketMesCentavos: null, margemMes: null });
    criarPeca(ctx, { saldo: 1 });
    comCaixaAberto(ctx);
    expect(lerPainel(comoOperacao(ctx)).primeirosPassos?.map((s) => s.feito)).toEqual([false, false, true, true, true, false]);
  });

  it('compara com o mesmo dia da semana passada e o mesmo pedaço do mês passado, até a mesma hora', () => {
    const p = criarPeca(ctx, { custo: 2000, preco: 5000, saldo: 50 });
    comCaixaAberto(ctx);
    const em = (momento: string, quantidade: number) => {
      ctx.irPara(momento);
      vender(p, quantidade);
    };
    em('2026-11-10 09:00:00', 2);
    em('2026-11-23 15:00:00', 9); // depois desta hora: não entra
    em('2026-12-16 09:00:00', 4);
    em('2026-12-16 16:00:00', 9); // depois desta hora
    em('2026-12-23 09:00:00', 1);
    ctx.irPara('2026-12-23 10:00:00');
    const painel = lerPainel(comoOperacao(ctx));
    expect(painel.primeirosPassos).toBeNull();
    expect(painel.vendasHoje).toEqual({
      valorCentavos: 5000, anteriorCentavos: 20000, variacao: -0.75, comparadoCom: 'na quarta da semana passada, até esta hora',
    });
    expect(painel.vendasMes).toMatchObject({ valorCentavos: 70000, anteriorCentavos: 10000, variacao: 6 });
    expect(painel).toMatchObject({ lucroHojeCentavos: 3000, lucroMesCentavos: 42000, numeroVendasMes: 3, ticketMesCentavos: 23333 });
    expect(painel.ultimosDias.pontos).toHaveLength(14);
    expect(painel.ultimosDias.pontos.at(-1)).toEqual({ rotulo: '23/12', valor: 5000 });
  });

  it('cada alerta que leva a um relatório mostra lá a mesma contagem', () => {
    ctx.irPara('2026-08-01 10:00:00');
    comCaixaAberto(ctx);
    criarPeca(ctx, { nome: 'Parada', saldo: 1 });
    ctx.irPara('2026-12-23 10:00:00');
    const m = criarPeca(ctx, { saldo: 2 });
    minimo(outraVariacao(ctx, m, 5, 5), 1);
    vender(m);
    emprestar(m, '2026-12-22');
    criarCrediario(ctx, { clienteId: criarCliente(ctx), parcelas: [{ vencimento: '2026-12-01', valorCentavos: 100 }] });
    criarContasPagar(ctx, { descricao: 'Luz', parcelas: [{ vencimento: '2026-12-28', valorCentavos: 100 }] });
    const { alertas } = lerPainel(comoOperacao(ctx, { backup: { nivel: 'erro', mensagem: 'A cópia falhou.' } }));
    expect(alertas.map((a) => a.tipo)).toEqual([
      'backup', 'caixa', 'contas', 'fiado', 'condicional', 'estoque_baixo', 'grade_furada', 'pecas_paradas',
    ]);
    for (const a of alertas.filter((x) => x.destino.startsWith('/relatorios/'))) {
      const [id = '', consulta = ''] = a.destino.slice('/relatorios/'.length).split('?');
      expect(gerar(id as IdRelatorio, Object.fromEntries(new URLSearchParams(consulta))).linhas, a.tipo).toHaveLength(1);
    }
  });
});
