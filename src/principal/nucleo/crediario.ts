import { somarMeses } from '../../compartilhado/datas';
import { dividirEmParcelas } from '../../compartilhado/dinheiro';
import type { TipoBaixa } from '../../compartilhado/dominio';
import type { Contexto } from './contexto';
import { ErroNegocio } from './erros';

export interface Parcela {
  vencimento: string;
  valorCentavos: number;
}

/** Parcelas mensais iguais. Os centavos que sobram ficam nas primeiras. */
export function calcularParcelas(totalCentavos: number, quantidade: number, primeiroVencimento: string): Parcela[] {
  return dividirEmParcelas(totalCentavos, quantidade).map((valorCentavos, i) => ({
    valorCentavos,
    vencimento: somarMeses(primeiroVencimento, i),
  }));
}

/** Cria a dívida e as parcelas. vendaId nulo = dívida antiga, trazida do caderno. */
export function criarCrediario(
  ctx: Contexto,
  dados: { clienteId: number; vendaId?: number | null; parcelas: Parcela[]; observacao?: string | null },
): number {
  if (dados.parcelas.length === 0 || dados.parcelas.some((p) => p.valorCentavos <= 0)) {
    throw new ErroNegocio('Cada parcela do fiado precisa ter valor maior que zero.', 'validacao', 'parcelas');
  }
  return ctx.banco.transacao(() => {
    const total = dados.parcelas.reduce((s, p) => s + p.valorCentavos, 0);
    const { id } = ctx.banco.executar(
      'INSERT INTO crediarios (cliente_id, venda_id, valor_centavos, observacao, criado_em) VALUES (?, ?, ?, ?, ?)',
      [dados.clienteId, dados.vendaId ?? null, total, dados.observacao ?? null, ctx.agora()],
    );
    dados.parcelas.forEach((p, i) => {
      ctx.banco.executar(
        'INSERT INTO crediario_parcelas (crediario_id, numero, vencimento, valor_centavos) VALUES (?, ?, ?, ?)',
        [id, i + 1, p.vencimento, p.valorCentavos],
      );
    });
    return id;
  });
}

export function dividaDoCliente(ctx: Contexto, clienteId: number): number {
  return ctx.banco.valor<number>('SELECT COALESCE(SUM(aberto_centavos), 0) FROM v_parcelas WHERE cliente_id = ?', [
    clienteId,
  ]);
}

/** Diminui o que falta pagar de uma parcela. Não mexe no caixa: dinheiro é com registrarPagamento(). */
export function baixarParcela(
  ctx: Contexto,
  dados: {
    parcelaId: number;
    tipo: Exclude<TipoBaixa, 'estorno'>;
    valorCentavos: number;
    recebimentoId?: number;
    devolucaoId?: number;
    observacao?: string | null;
  },
): number {
  return ctx.banco.transacao(() => {
    const aberto = ctx.banco.valor<number | undefined>('SELECT aberto_centavos FROM v_parcelas WHERE parcela_id = ?', [
      dados.parcelaId,
    ]);
    if (aberto === undefined) throw new ErroNegocio('Parcela não encontrada.', 'nao_encontrado');
    if (!Number.isSafeInteger(dados.valorCentavos) || dados.valorCentavos <= 0 || dados.valorCentavos > aberto) {
      throw new ErroNegocio('O valor precisa ser maior que zero e até o que falta pagar da parcela.', 'validacao', 'valor');
    }
    return ctx.banco.executar(
      `INSERT INTO parcela_baixas (parcela_id, tipo, valor_centavos, recebimento_id, devolucao_id, observacao, criado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        dados.parcelaId,
        dados.tipo,
        dados.valorCentavos,
        dados.recebimentoId ?? null,
        dados.devolucaoId ?? null,
        dados.observacao ?? null,
        ctx.agora(),
      ],
    ).id;
  });
}

/** Desfaz as baixas de um recebimento ou devolução cancelados: a dívida volta. */
export function estornarBaixas(ctx: Contexto, de: { recebimentoId: number } | { devolucaoId: number }): number {
  const [coluna, id] =
    'recebimentoId' in de ? (['recebimento_id', de.recebimentoId] as const) : (['devolucao_id', de.devolucaoId] as const);
  return ctx.banco.executar(
    `INSERT INTO parcela_baixas (parcela_id, tipo, valor_centavos, recebimento_id, devolucao_id, estorno_de_id, criado_em)
     SELECT b.parcela_id, 'estorno', -b.valor_centavos, b.recebimento_id, b.devolucao_id, b.id, ?
     FROM parcela_baixas b
     WHERE b.${coluna} = ? AND b.tipo <> 'estorno'
       AND NOT EXISTS (SELECT 1 FROM parcela_baixas e WHERE e.estorno_de_id = b.id)`,
    [ctx.agora(), id],
  ).alteradas;
}
