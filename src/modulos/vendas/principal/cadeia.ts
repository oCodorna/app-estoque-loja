/** De onde veio o dinheiro de uma peça: a venda dela e, se saiu numa troca, as vendas anteriores até a original. */
import type { Contexto } from '../../../principal/nucleo/contexto';

/** Recebido do fiado da venda e ainda não estornado. Juros, descontos e perdão não entram. */
export const FIADO_PAGO = `
  SELECT COALESCE(SUM(b.valor_centavos), 0) FROM parcela_baixas b
  JOIN crediario_parcelas cp ON cp.id = b.parcela_id JOIN crediarios cr ON cr.id = cp.crediario_id
  WHERE cr.venda_id = ? AND b.tipo = 'recebimento'
    AND NOT EXISTS (SELECT 1 FROM parcela_baixas e WHERE e.estorno_de_id = b.id)`;

/** Da venda original até esta, em ordem. */
export function vendasDaCadeia(ctx: Contexto, vendaId: number): number[] {
  const cadeia = [vendaId];
  for (;;) {
    const anterior = ctx.banco.um<{ id: number | null }>(
      "SELECT venda_id AS id FROM devolucoes WHERE venda_nova_id = ? AND status = 'concluida'",
      [cadeia[0] ?? 0],
    )?.id;
    if (!anterior) return cadeia;
    cadeia.unshift(anterior);
  }
}

/** Parcelas em aberto na ordem em que a devolução abate: primeiro a compra original; em cada uma, da última para a primeira. */
export const parcelasDaCadeia = (ctx: Contexto, vendaId: number): { id: number; aberto: number }[] =>
  vendasDaCadeia(ctx, vendaId).flatMap((id) =>
    ctx.banco.todos<{ id: number; aberto: number }>(
      'SELECT parcela_id AS id, aberto_centavos AS aberto FROM v_parcelas WHERE venda_id = ? AND aberto_centavos > 0 ORDER BY numero DESC',
      [id],
    ),
  );

/** O que entrou por esta venda (sem fiado em aberto, perdoado ou descontado), menos o que já saiu nas devoluções dela. */
function saldoPago(ctx: Contexto, vendaId: number): number {
  const naVenda = ctx.banco.valor<number>(
    "SELECT COALESCE(SUM(valor_centavos), 0) FROM pagamentos WHERE venda_id = ? AND forma NOT IN ('crediario', 'troca')",
    [vendaId],
  );
  const saiu = ctx.banco.valor<number>(
    "SELECT COALESCE(SUM(reembolsado_centavos + credito_centavos), 0) FROM devolucoes WHERE venda_id = ? AND status = 'concluida'",
    [vendaId],
  );
  return naVenda + ctx.banco.valor<number>(FIADO_PAGO, [vendaId]) - saiu;
}

/** Quanto as trocas que saíram desta venda já gastaram além do que entrou por elas. Zero ou negativo. */
function faltaNasTrocas(ctx: Contexto, vendaId: number, menos: number | undefined): number {
  return ctx.banco
    .todos<{ id: number }>(
      "SELECT venda_nova_id AS id FROM devolucoes WHERE venda_id = ? AND venda_nova_id IS NOT NULL AND status = 'concluida'",
      [vendaId],
    )
    .filter((t) => t.id !== menos)
    .reduce((s, t) => s + Math.min(0, saldoPago(ctx, t.id) + faltaNasTrocas(ctx, t.id, undefined)), 0);
}

/**
 * O máximo que ainda pode voltar para o cliente, em dinheiro ou crédito, por peça desta venda: o que ele pagou de fato
 * nela e nas compras de onde ela veio, menos o já devolvido, inclusive por outras trocas da mesma compra.
 */
export function pagoQuePodeVoltar(ctx: Contexto, vendaId: number): number {
  const cadeia = vendasDaCadeia(ctx, vendaId);
  return Math.max(0, cadeia.reduce((s, id, i) => s + saldoPago(ctx, id) + faltaNasTrocas(ctx, id, cadeia[i + 1]), 0));
}
