import { beforeEach, describe, expect, it } from 'vitest';
import { comCaixaAberto, criarCliente, criarContextoTeste, criarPeca, type ContextoTeste } from '../../../../testes/apoio';
import { conferirSaldos, movimentar } from '../../../principal/nucleo/estoque';
import { registrarVenda } from '../../../principal/nucleo/vendas';
import { cancelarVenda, obterVenda } from './feitas';
import { cancelarDevolucao, registrarTroca } from './trocas';

let ctx: ContextoTeste;
let clienteId: number;
let peca: number;
let condicionalId: number;
let vendaId: number;

const saldo = () =>
  ctx.banco.um('SELECT disponivel, condicional, total_da_loja FROM v_variacoes WHERE variacao_id = ?', [peca]);
const item = () =>
  ctx.banco.um('SELECT quantidade_vendida, quantidade_devolvida FROM condicional_itens WHERE condicional_id = ?', [condicionalId]);

/** Leva peças em condicional: saem do disponível e ficam com o cliente. */
const levar = (quantidade: number) => {
  const id = ctx.banco.executar(
    "INSERT INTO condicionais (cliente_id, retorno_previsto, criado_em) VALUES (?, '2026-12-26', ?)",
    [clienteId, ctx.agora()],
  ).id;
  const itemId = ctx.banco.executar(
    'INSERT INTO condicional_itens (condicional_id, variacao_id, quantidade, preco_unitario_centavos) VALUES (?, ?, ?, 5000)',
    [id, peca, quantidade],
  ).id;
  movimentar(ctx, { variacaoId: peca, tipo: 'condicional_saida', quantidade, motivo: 'x', origem: { tipo: 'condicional', id } });
  return { id, itemId };
};
const mudarSituacao = (status: string) =>
  ctx.banco.executar('UPDATE condicionais SET status = ? WHERE id = ?', [status, condicionalId]);

// Das 4 peças, 2 foram na condicional e ficaram vendidas; outra pessoa tem 1 em condicional aberta.
beforeEach(() => {
  ctx = criarContextoTeste();
  comCaixaAberto(ctx, 10000);
  clienteId = criarCliente(ctx);
  peca = criarPeca(ctx, { preco: 5000, saldo: 4 });
  const levada = levar(2);
  condicionalId = levada.id;
  levar(1);
  vendaId = registrarVenda(ctx, {
    clienteId,
    condicionalId,
    itens: [{ variacaoId: peca, quantidade: 2, condicionalItemId: levada.itemId }],
    pagamentos: [{ forma: 'dinheiro', valorCentavos: 10000 }],
  }).vendaId;
  expect(saldo()).toEqual({ disponivel: 1, condicional: 1, total_da_loja: 2 });
});

describe('cancelar venda que veio de condicional', () => {
  it('condicional aberta: a peça volta a ficar pendente com o cliente', () => {
    cancelarVenda(ctx, { vendaId, motivo: 'engano' });
    expect(saldo()).toEqual({ disponivel: 1, condicional: 3, total_da_loja: 4 });
    expect(item()).toEqual({ quantidade_vendida: 0, quantidade_devolvida: 0 });
    expect(conferirSaldos(ctx)).toEqual([]);
  });

  it.each(['encerrada', 'cancelada'])('condicional %s: a peça termina no disponível, com movimentação', (status) => {
    mudarSituacao(status);
    cancelarVenda(ctx, { vendaId, motivo: 'engano' });
    expect(saldo()).toEqual({ disponivel: 3, condicional: 1, total_da_loja: 4 });
    expect(item()).toEqual({ quantidade_vendida: 0, quantidade_devolvida: 2 });
    expect(
      ctx.banco.todos('SELECT tipo, delta_disponivel, delta_condicional FROM movimentacoes ORDER BY id DESC LIMIT 2'),
    ).toEqual([
      { tipo: 'condicional_retorno', delta_disponivel: 2, delta_condicional: -2 },
      { tipo: 'estorno', delta_disponivel: 0, delta_condicional: 2 },
    ]);
    expect(conferirSaldos(ctx)).toEqual([]);
  });
});

describe('devolver ou trocar peça que veio de condicional', () => {
  const devolver = (novas: { variacaoId: number; quantidade: number }[]) =>
    registrarTroca(ctx, {
      chave: 'troca-condicional',
      vendaId,
      itens: [{ vendaItemId: obterVenda(ctx, vendaId).itens[0]?.id ?? 0, quantidade: 1, comDefeito: false }],
      motivo: 'Não serviu',
      novas,
      manterValorPago: true,
      pagamentos: [],
      diferencaCentavos: novas.length ? 0 : -5000,
      ...(novas.length ? {} : { destinoSobra: { tipo: 'credito' as const } }),
    });

  it.each(['aberta', 'encerrada', 'cancelada'])('condicional %s: a peça vai para o disponível e a pendência não muda', (status) => {
    mudarSituacao(status);
    const { devolucaoId } = devolver([]);
    expect(saldo()).toEqual({ disponivel: 2, condicional: 1, total_da_loja: 3 });
    expect(item()).toEqual({ quantidade_vendida: 2, quantidade_devolvida: 0 });
    cancelarDevolucao(ctx, devolucaoId, 'engano');
    expect(saldo()).toEqual({ disponivel: 1, condicional: 1, total_da_loja: 2 });
    expect(conferirSaldos(ctx)).toEqual([]);
  });

  it.each(['aberta', 'encerrada'])('condicional %s: cancelar a troca e depois a venda não perde peça', (status) => {
    mudarSituacao(status);
    const nova = criarPeca(ctx, { preco: 5000, saldo: 1 });
    const { devolucaoId } = devolver([{ variacaoId: nova, quantidade: 1 }]);
    expect(saldo()).toEqual({ disponivel: 2, condicional: 1, total_da_loja: 3 });
    cancelarDevolucao(ctx, devolucaoId, 'engano');
    cancelarVenda(ctx, { vendaId, motivo: 'engano' });
    expect(saldo()).toEqual({
      disponivel: status === 'aberta' ? 1 : 3,
      condicional: status === 'aberta' ? 3 : 1,
      total_da_loja: 4,
    });
    expect(conferirSaldos(ctx)).toEqual([]);
  });
});
