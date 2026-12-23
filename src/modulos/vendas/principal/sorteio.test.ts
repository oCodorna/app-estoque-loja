/**
 * Operações sorteadas de venda, troca, fiado e condicional, com as contas conferidas no fim de cada passo.
 * Inclui perdão, desconto no fiado e recebimento desfeito.
 */
import { expect, it, vi } from 'vitest';
import { comCaixaAberto, criarCliente, criarContextoTeste, criarPeca } from '../../../../testes/apoio';
import { gerarRelatorio } from '../../relatorios/principal/gerar';
import { acertarCondicional, criarCondicional, obterCondicional } from '../../rotinas/principal/condicional';
import { estornarRecebimento, obterFicha, perdoarParcelas, receberFiado } from '../../rotinas/principal/fiado';
import type { FormaReembolso } from '../contrato';
import { cancelarVenda, obterVenda } from './feitas';
import { cancelarDevolucao, registrarTroca } from './trocas';
import { creditoDoCliente, esperadoNoCaixa } from '../../../principal/nucleo/caixa';
import { ErroNegocio } from '../../../principal/nucleo/erros';
import { conferirSaldos } from '../../../principal/nucleo/estoque';
import { registrarVenda } from '../../../principal/nucleo/vendas';

vi.setConfig({ testTimeout: 120_000 });

const sorteador = (semente: number) => () => {
  semente = (semente * 1103515245 + 12345) % 2147483648;
  return semente / 2147483648;
};

it.each([1, 2, 3, 4, 5, 6])('sorteio %i: estoque, caixa, fiado e relatórios continuam batendo', (semente) => {
  const r = sorteador(semente);
  const ate = (n: number) => Math.floor(r() * n);
  const ctx = criarContextoTeste();
  const caixa = comCaixaAberto(ctx, 10_000_000);
  const clientes = [criarCliente(ctx, 'Ana'), criarCliente(ctx, 'Bia')];
  const precos = [3333, 4999, 10001, 7, 12990];
  const pecas = precos.map((preco) => criarPeca(ctx, { preco, custo: Math.floor(preco / 3), saldo: 400 }));
  const pecasNaLoja = () => ctx.banco.valor<number>('SELECT SUM(total_da_loja) FROM v_variacoes');
  const inicio = pecasNaLoja();
  const vendas: number[] = [];
  const devolucoes: number[] = [];
  const condicionais: number[] = [];
  const recebimentos: number[] = [];
  const feitas = new Map<string, number>();
  const cliente = () => clientes[ate(2)] ?? 0;
  const formas: FormaReembolso[] = ['dinheiro', 'pix', 'debito', 'credito'];
  let n = 0;
  const pedido = () => `sorteio-${semente}-${++n}`;

  /** Número da venda → venda de onde ela veio, nas trocas que valem. */
  const origens = () => new Map(ctx.banco
    .todos<{ de: number; para: number }>("SELECT venda_id AS de, venda_nova_id AS para FROM devolucoes WHERE status = 'concluida' AND venda_nova_id IS NOT NULL")
    .map((t) => [t.para, t.de]));
  const compra = (vendaId: number) => {
    const de = origens();
    const vendasDela = [vendaId];
    for (let v = de.get(vendaId); v !== undefined; v = de.get(v)) vendasDela.push(v);
    return vendasDela;
  };
  /** O que cada compra, com todas as trocas dela, deixou na loja: entrou menos voltou. */
  const deixadoPorCompra = () => {
    const soma = new Map<number, number>();
    for (const l of ctx.banco.todos<{ venda: number; valor: number }>(`
      SELECT v.id AS venda,
        COALESCE((SELECT SUM(valor_centavos) FROM pagamentos WHERE venda_id = v.id AND forma NOT IN ('crediario', 'troca')), 0)
        + COALESCE((SELECT SUM(b.valor_centavos) FROM parcela_baixas b JOIN v_parcelas p ON p.parcela_id = b.parcela_id
            LEFT JOIN parcela_baixas o ON o.id = b.estorno_de_id
            WHERE p.venda_id = v.id AND COALESCE(o.tipo, b.tipo) = 'recebimento'), 0)
        - COALESCE((SELECT SUM(reembolsado_centavos + credito_centavos) FROM devolucoes WHERE venda_id = v.id AND status = 'concluida'), 0) AS valor
      FROM vendas v WHERE v.status = 'concluida'`)) {
      const original = compra(l.venda).at(-1) ?? 0;
      soma.set(original, (soma.get(original) ?? 0) + l.valor);
    }
    return [...soma.values()];
  };
  /** Da receita, o que ninguém pagou nem vai pagar: perdão e desconto no fiado, menos a parte que saiu junto com a peça devolvida. */
  const naoRecebido = () =>
    ctx.banco.valor<number>(`
      SELECT COALESCE(SUM(b.valor_centavos), 0) FROM parcela_baixas b JOIN v_parcelas p ON p.parcela_id = b.parcela_id
      JOIN vendas v ON v.id = p.venda_id LEFT JOIN parcela_baixas o ON o.id = b.estorno_de_id
      WHERE v.status = 'concluida' AND COALESCE(o.tipo, b.tipo) IN ('perda', 'desconto')`)
    - ctx.banco.valor<number>(`
      SELECT COALESCE(SUM(d.abatido_fiado_centavos - COALESCE((SELECT SUM(b.valor_centavos) FROM parcela_baixas b WHERE b.devolucao_id = d.id), 0)), 0)
      FROM devolucoes d WHERE d.status = 'concluida'`);

  const passos: Record<string, () => void> = {
    vender: () => {
      const itens = [0, 1].map(() => ate(5)).filter((p, i, l) => l.indexOf(p) === i)
        .map((p) => ({ variacaoId: pecas[p] ?? 0, quantidade: 1 + ate(3), preco: precos[p] ?? 0 }));
      const soma = itens.reduce((s, i) => s + i.preco * i.quantidade, 0);
      const descontoCentavos = ate(Math.floor(soma / 5) + 1);
      const total = soma - descontoCentavos;
      const c = cliente();
      const credito = Math.min(creditoDoCliente(ctx, c), total);
      const fiado = r() < 0.5 ? ate(total - credito + 1) : 0;
      const resto = total - credito - fiado;
      vendas.push(registrarVenda(ctx, {
        clienteId: c, descontoCentavos, itens: itens.map(({ variacaoId, quantidade }) => ({ variacaoId, quantidade })),
        pagamentos: [
          ...(credito > 0 ? [{ forma: 'credito_loja' as const, valorCentavos: credito }] : []),
          ...(fiado > 0 ? [{ forma: 'crediario' as const, valorCentavos: fiado }] : []),
          ...(resto > 0 ? [{ forma: formas[ate(4)] ?? 'pix', valorCentavos: resto }] : []),
        ],
        ...(fiado > 0 ? { fiado: { parcelas: Math.min(fiado, 1 + ate(4)), primeiroVencimento: '2027-01-31' } } : {}),
      }).vendaId);
    },
    devolverOuTrocar: () => {
      const venda = obterVenda(ctx, vendas[ate(vendas.length)] ?? 0);
      const item = venda.itens[ate(venda.itens.length)];
      if (!item) return;
      const quantidade = 1 + ate(item.quantidade);
      const nova = r() < 0.5 ? ate(5) : null;
      const novas = nova === null ? [] : [{ variacaoId: pecas[nova] ?? 0, quantidade: 1 }];
      const acumulado = (q: number) => Math.round((item.pagoCentavos * q) / item.quantidade);
      const volta = acumulado(item.devolvida + quantidade) - acumulado(item.devolvida);
      const diferenca = (nova === null ? 0 : (precos[nova] ?? 0)) - volta;
      const t = registrarTroca(ctx, {
        chave: pedido(), vendaId: venda.id, itens: [{ vendaItemId: item.id, quantidade, comDefeito: false }], motivo: 'x', novas,
        manterValorPago: false, pagamentos: diferenca > 0 ? [{ forma: 'pix', valorCentavos: diferenca }] : [],
        destinoSobra: r() < 0.5 ? { tipo: 'credito' } : { tipo: 'reembolso', forma: formas[ate(4)] ?? 'pix' }, diferencaCentavos: diferenca,
      });
      devolucoes.push(t.devolucaoId);
      // Dinheiro ou crédito só volta quando a compra, desde a original, não deve mais nada.
      if (t.reembolsadoCentavos + t.creditoCentavos > 0) {
        expect(compra(venda.id).reduce((s, id) => s + obterVenda(ctx, id).fiadoAbertoCentavos, 0)).toBe(0);
      }
      if (t.vendaNovaId) vendas.push(t.vendaNovaId);
    },
    cancelarVenda: () => { cancelarVenda(ctx, { vendaId: vendas[ate(vendas.length)] ?? 0, motivo: 'x', devolverFiadoPagoEm: r() < 0.5 ? 'credito' : 'dinheiro' }); },
    cancelarDevolucao: () => { cancelarDevolucao(ctx, devolucoes[ate(devolucoes.length)] ?? 0, 'x'); },
    receber: () => {
      const c = cliente();
      const parcelas = obterFicha(ctx, c).parcelas.filter((p) => p.abertoCentavos > 0).slice(0, 1 + ate(3));
      const soma = parcelas.reduce((s, p) => s + p.abertoCentavos, 0);
      if (soma === 0) return;
      const descontoCentavos = r() < 0.4 ? ate(soma) : 0;
      recebimentos.push(receberFiado(ctx, {
        pedido: pedido(), clienteId: c, parcelaIds: parcelas.map((p) => p.parcelaId), descontoCentavos,
        pagamentos: [{ forma: 'dinheiro', valorCentavos: 1 + ate(soma - descontoCentavos) }],
      }).recebimentoId);
    },
    perdoar: () => {
      const c = cliente();
      const parcela = obterFicha(ctx, c).parcelas.find((p) => p.abertoCentavos > 0);
      if (parcela && r() < 0.6) perdoarParcelas(ctx, { clienteId: c, parcelaIds: [parcela.parcelaId], motivo: 'x' });
    },
    desfazerRecebimento: () => {
      const id = recebimentos[ate(recebimentos.length)] ?? 0;
      // Com peça já devolvida, desfazer é outra regra, do módulo rotinas (achado 6).
      const devolvida = ctx.banco.um(
        `SELECT 1 FROM parcela_baixas b JOIN v_parcelas p ON p.parcela_id = b.parcela_id
         JOIN devolucoes d ON d.venda_id = p.venda_id AND d.status = 'concluida' WHERE b.recebimento_id = ?`, [id]);
      if (!devolvida) estornarRecebimento(ctx, id, 'x');
    },
    condicional: () => {
      condicionais.push(criarCondicional(ctx, { pedido: pedido(), clienteId: cliente(), retornoPrevisto: '2026-12-30', itens: [{ variacaoId: pecas[ate(5)] ?? 0, quantidade: 1 + ate(4) }] }));
    },
    acertar: () => {
      const c = obterCondicional(ctx, condicionais[ate(condicionais.length)] ?? 0);
      const item = c.itens[0];
      if (!item || item.pendente === 0) return;
      const vender = ate(item.pendente + 1);
      const v = acertarCondicional(ctx, {
        pedido: pedido(), id: c.id, itens: [{ itemId: item.id, vender, devolver: ate(item.pendente - vender + 1) }],
        pagamentos: vender > 0 ? [{ forma: 'pix', valorCentavos: vender * item.precoCentavos }] : [], novoRetorno: '2027-01-05',
      });
      if (v.vendaId) vendas.push(v.vendaId);
    },
  };
  const nomes = Object.keys(passos);
  for (let i = 0; i < 200; i++) {
    const nome = i < 5 ? 'vender' : (nomes[ate(nomes.length)] ?? 'vender');
    try {
      passos[nome]?.();
      feitas.set(nome, (feitas.get(nome) ?? 0) + 1);
    } catch (erro) {
      if (!(erro instanceof ErroNegocio)) throw erro; // recusa com mensagem é normal; erro interno não
    }
    const receita = ctx.banco.valor<number>('SELECT COALESCE(SUM(receita_centavos), 0) FROM v_resultado_itens');
    const vendidas = ctx.banco.valor<number>('SELECT COALESCE(SUM(quantidade), 0) FROM v_resultado_itens');
    const aberto = ctx.banco.valor<number>('SELECT COALESCE(SUM(aberto_centavos), 0) FROM v_parcelas');
    const credito = clientes.reduce((s, c) => s + creditoDoCliente(ctx, c), 0);
    const noCaixa = Object.values(esperadoNoCaixa(ctx, caixa)).reduce((s, v) => s + v, 0) - 10_000_000;
    const onde = `passo ${i} (${nome})`;
    expect(conferirSaldos(ctx), onde).toEqual([]);
    expect(pecasNaLoja() + vendidas, onde).toBe(inicio);
    expect(ctx.banco.valor('SELECT COUNT(*) FROM v_parcelas WHERE aberto_centavos < 0'), onde).toBe(0);
    // Tudo que foi vendido está no caixa, no fiado em aberto, foi pago com crédito que ainda se deve, ou foi perdoado ou descontado.
    expect(noCaixa + aberto - credito, onde).toBe(receita - naoRecebido());
    // Nenhuma compra devolve mais do que o cliente pagou por ela.
    expect(Math.min(0, ...deixadoPorCompra()), onde).toBe(0);
  }
  const total = (id: 'vendas-periodo' | 'vendas-formas' | 'vendas-por' | 'lucro' | 'mais-vendidos', filtros = {}, chave = 'receita') =>
    gerarRelatorio(ctx, id, { periodo: 'hoje', ...filtros }).total?.[chave];
  const receita = ctx.banco.valor<number>('SELECT SUM(receita_centavos) FROM v_resultado_itens');
  expect([total('vendas-periodo'), total('vendas-formas', {}, 'liquido'), total('vendas-por'), total('lucro'), total('mais-vendidos')])
    .toEqual([receita, receita, receita, receita, receita]);
  for (const nome of nomes) expect(feitas.get(nome) ?? 0, `${nome} precisa ter acontecido`).toBeGreaterThan(3);
});
