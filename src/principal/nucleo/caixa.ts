import { FORMAS_PAGAMENTO, type FormaPagamento, type TipoLancamento } from '../../compartilhado/dominio';
import type { Contexto } from './contexto';
import { ErroNegocio } from './erros';

export interface Caixa {
  id: number;
  aberto_em: string;
  saldo_inicial_centavos: number;
}

export type Documento =
  | { tipo: 'venda'; id: number }
  | { tipo: 'devolucao'; id: number }
  | { tipo: 'recebimento'; id: number }
  | { tipo: 'conta_pagar'; id: number };

export interface NovoPagamento {
  documento: Documento;
  forma: FormaPagamento;
  /** Positivo = a loja recebeu. Negativo = a loja pagou ou devolveu. */
  valorCentavos: number;
  parcelasCartao?: number;
  /** Dinheiro que o cliente entregou. O troco é entregue - valor e não entra no caixa. */
  entregueCentavos?: number | null;
  /** Obrigatório quando a forma é credito_loja. */
  clienteId?: number | null;
  /** Conta paga com dinheiro de fora da loja: registra o pagamento sem mexer no caixa. */
  foraDoCaixa?: boolean;
}

const COLUNA = {
  venda: 'venda_id',
  devolucao: 'devolucao_id',
  recebimento: 'recebimento_id',
  conta_pagar: 'conta_pagar_id',
} as const;
const LANCAMENTO: Record<Documento['tipo'], { tipo: TipoLancamento; estorno: TipoLancamento; rotulo: string }> = {
  venda: { tipo: 'venda', estorno: 'estorno_venda', rotulo: 'Venda' },
  devolucao: { tipo: 'devolucao', estorno: 'estorno', rotulo: 'Devolução' },
  recebimento: { tipo: 'recebimento', estorno: 'estorno', rotulo: 'Recebimento de fiado' },
  conta_pagar: { tipo: 'conta_paga', estorno: 'estorno', rotulo: 'Conta paga' },
};

export function caixaAberto(ctx: Contexto): Caixa | null {
  return (
    ctx.banco.um<Caixa>("SELECT id, aberto_em, saldo_inicial_centavos FROM caixas WHERE status = 'aberto'") ?? null
  );
}

export function exigirCaixaAberto(ctx: Contexto): Caixa {
  const caixa = caixaAberto(ctx);
  if (!caixa) throw new ErroNegocio('O caixa está fechado. Abra o caixa do dia antes de continuar.', 'caixa_fechado');
  return caixa;
}

function exigirCentavos(valor: number, minimo: number): void {
  if (!Number.isSafeInteger(valor) || valor < minimo) {
    throw new ErroNegocio(
      minimo > 0 ? 'O valor precisa ser maior que zero.' : 'O valor não pode ser negativo.',
      'validacao',
      'valor',
    );
  }
}

export function abrirCaixa(ctx: Contexto, saldoInicialCentavos: number): number {
  exigirCentavos(saldoInicialCentavos, 0);
  if (caixaAberto(ctx)) throw new ErroNegocio('Já existe um caixa aberto. Feche-o antes de abrir outro.', 'conflito');
  return ctx.banco.executar('INSERT INTO caixas (aberto_em, saldo_inicial_centavos) VALUES (?, ?)', [
    ctx.agora(),
    saldoInicialCentavos,
  ]).id;
}

/** Quanto deve haver em cada forma. Em dinheiro, já com o saldo inicial, sangrias e suprimentos. */
export function esperadoNoCaixa(ctx: Contexto, caixaId: number): Partial<Record<FormaPagamento, number>> {
  const inicial = ctx.banco.valor<number | undefined>('SELECT saldo_inicial_centavos FROM caixas WHERE id = ?', [
    caixaId,
  ]);
  if (inicial === undefined) throw new ErroNegocio('Caixa não encontrado.', 'nao_encontrado');
  const esperado: Partial<Record<FormaPagamento, number>> = { dinheiro: inicial };
  for (const l of ctx.banco.todos<{ forma: FormaPagamento; total: number }>(
    'SELECT forma, SUM(valor_centavos) AS total FROM caixa_lancamentos WHERE caixa_id = ? GROUP BY forma',
    [caixaId],
  )) {
    esperado[l.forma] = (esperado[l.forma] ?? 0) + l.total;
  }
  return esperado;
}

/** Não deixa devolver mais dinheiro do que há na gaveta. */
export function semFaltarDinheiro<T>(ctx: Contexto, fazer: () => T): T {
  const dinheiro = () => {
    const caixa = caixaAberto(ctx);
    return caixa ? (esperadoNoCaixa(ctx, caixa.id).dinheiro ?? 0) : 0;
  };
  return ctx.banco.transacao(() => {
    const antes = dinheiro();
    const resultado = fazer();
    const depois = dinheiro();
    if (depois < 0 && depois < antes) {
      throw new ErroNegocio(
        'Não há dinheiro suficiente no caixa para devolver esse valor. Faça um suprimento em Caixa do dia e tente de novo.',
        'conflito',
      );
    }
    return resultado;
  });
}

/** Sangria (retirada) ou suprimento (reforço) de dinheiro. O valor é sempre positivo. */
export function lancarSangriaOuSuprimento(
  ctx: Contexto,
  dados: { tipo: 'sangria' | 'suprimento'; valorCentavos: number; descricao: string },
): number {
  exigirCentavos(dados.valorCentavos, 1);
  if (!dados.descricao.trim()) throw new ErroNegocio('Informe o motivo.', 'validacao', 'descricao');
  return ctx.banco.transacao(() => {
    const caixa = exigirCaixaAberto(ctx);
    if (dados.tipo === 'sangria' && dados.valorCentavos > (esperadoNoCaixa(ctx, caixa.id).dinheiro ?? 0)) {
      throw new ErroNegocio('Não há esse valor em dinheiro no caixa.', 'conflito', 'valor');
    }
    return ctx.banco.executar(
      `INSERT INTO caixa_lancamentos (caixa_id, tipo, forma, valor_centavos, descricao, criado_em)
       VALUES (?, ?, 'dinheiro', ?, ?, ?)`,
      [
        caixa.id,
        dados.tipo,
        dados.tipo === 'sangria' ? -dados.valorCentavos : dados.valorCentavos,
        dados.descricao.trim(),
        ctx.agora(),
      ],
    ).id;
  });
}

/** Fecha o caixa aberto e guarda, por forma, o esperado e o contado. Forma não contada fica com zero. */
export function fecharCaixa(
  ctx: Contexto,
  dados: { contado: Partial<Record<FormaPagamento, number>>; observacao?: string | null },
): number {
  for (const [forma, valor] of Object.entries(dados.contado)) {
    // Cartão ou Pix pode fechar negativo: estorno de uma venda feita em outro dia.
    if (forma === 'dinheiro' || !Number.isSafeInteger(valor)) exigirCentavos(valor, 0);
  }
  return ctx.banco.transacao(() => {
    const caixa = exigirCaixaAberto(ctx);
    const esperado = esperadoNoCaixa(ctx, caixa.id);
    const formas = new Set([...Object.keys(esperado), ...Object.keys(dados.contado)]) as Set<FormaPagamento>;
    for (const forma of formas) {
      ctx.banco.executar(
        'INSERT INTO caixa_conferencias (caixa_id, forma, esperado_centavos, contado_centavos) VALUES (?, ?, ?, ?)',
        [caixa.id, forma, esperado[forma] ?? 0, dados.contado[forma] ?? 0],
      );
    }
    ctx.banco.executar("UPDATE caixas SET status = 'fechado', fechado_em = ?, observacao = ? WHERE id = ?", [
      ctx.agora(),
      dados.observacao ?? null,
      caixa.id,
    ]);
    return caixa.id;
  });
}

export function creditoDoCliente(ctx: Contexto, clienteId: number): number {
  return ctx.banco.valor<number>(
    'SELECT COALESCE(SUM(valor_centavos), 0) FROM creditos_cliente WHERE cliente_id = ?',
    [clienteId],
  );
}

/** Gera (positivo) ou usa (negativo) crédito do cliente na loja. */
export function lancarCredito(
  ctx: Contexto,
  dados: { clienteId: number; valorCentavos: number; motivo: string; vendaId?: number; devolucaoId?: number },
): number {
  return ctx.banco.transacao(() => {
    if (dados.valorCentavos < 0 && creditoDoCliente(ctx, dados.clienteId) + dados.valorCentavos < 0) {
      throw new ErroNegocio('O cliente não tem esse valor de crédito na loja.', 'conflito', 'pagamentos');
    }
    return ctx.banco.executar(
      `INSERT INTO creditos_cliente (cliente_id, valor_centavos, venda_id, devolucao_id, motivo, criado_em)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        dados.clienteId,
        dados.valorCentavos,
        dados.vendaId ?? null,
        dados.devolucaoId ?? null,
        dados.motivo,
        ctx.agora(),
      ],
    ).id;
  });
}

/**
 * Registra um pagamento e, na mesma transação, o lançamento no caixa (dinheiro, Pix, cartão...) ou o uso do
 * crédito do cliente. Fiado só registra a forma: as parcelas são de criarCrediario().
 */
export function registrarPagamento(ctx: Contexto, p: NovoPagamento): number {
  if (!Number.isSafeInteger(p.valorCentavos) || p.valorCentavos === 0) {
    throw new ErroNegocio('Informe o valor do pagamento.', 'validacao', 'pagamentos');
  }
  if (p.documento.tipo === 'conta_pagar' ? p.valorCentavos > 0 : p.documento.tipo === 'devolucao' && p.valorCentavos > 0) {
    throw new ErroNegocio('Conta paga e devolução tiram dinheiro da loja: o valor deve ser negativo.', 'validacao');
  }
  if (p.entregueCentavos != null && p.entregueCentavos < p.valorCentavos) {
    throw new ErroNegocio('O dinheiro entregue é menor que o valor a pagar.', 'validacao', 'pagamentos');
  }
  return ctx.banco.transacao(() => {
    const pagamentoId = inserirPagamento(ctx, p, null);
    const doc = LANCAMENTO[p.documento.tipo];
    if (FORMAS_PAGAMENTO[p.forma].noCaixa) {
      // Valor negativo numa venda é dinheiro devolvido por cancelamento (fiado que já tinha sido pago).
      const devolvido = p.documento.tipo === 'venda' && p.valorCentavos < 0;
      const descricao = `${devolvido ? 'Cancelamento: ' : ''}${doc.rotulo} nº ${p.documento.id}`;
      if (!p.foraDoCaixa) lancarNoCaixa(ctx, pagamentoId, p, devolvido ? doc.estorno : doc.tipo, descricao);
    } else if (p.forma === 'credito_loja') {
      if (!p.clienteId) {
        throw new ErroNegocio('Escolha o cliente para usar o crédito da loja.', 'validacao', 'clienteId');
      }
      lancarCredito(ctx, {
        clienteId: p.clienteId,
        valorCentavos: -p.valorCentavos,
        motivo: `${doc.rotulo} nº ${p.documento.id}`,
        ...(p.documento.tipo === 'venda' ? { vendaId: p.documento.id } : {}),
      });
    }
    return pagamentoId;
  });
}

/** Desfaz os pagamentos de um documento cancelado. O dinheiro sai (ou volta) no caixa aberto agora. */
export function estornarPagamentos(ctx: Contexto, documento: Documento, clienteId?: number | null): number {
  return ctx.banco.transacao(() => {
    const originais = ctx.banco.todos<{ id: number; forma: FormaPagamento; valor_centavos: number; no_caixa: number }>(
      `SELECT p.id, p.forma, p.valor_centavos,
         EXISTS (SELECT 1 FROM caixa_lancamentos l WHERE l.pagamento_id = p.id) AS no_caixa
       FROM pagamentos p
       WHERE p.${COLUNA[documento.tipo]} = ? AND p.estorno_de_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM pagamentos e WHERE e.estorno_de_id = p.id)
       ORDER BY p.id`,
      [documento.id],
    );
    const doc = LANCAMENTO[documento.tipo];
    for (const o of originais) {
      const contrario: NovoPagamento = { documento, forma: o.forma, valorCentavos: -o.valor_centavos };
      const pagamentoId = inserirPagamento(ctx, contrario, o.id);
      const descricao = `Cancelamento: ${doc.rotulo} nº ${documento.id}`;
      if (o.no_caixa) lancarNoCaixa(ctx, pagamentoId, contrario, doc.estorno, descricao);
      if (o.forma === 'credito_loja') {
        if (!clienteId) throw new ErroNegocio('Informe o cliente para devolver o crédito.', 'validacao', 'clienteId');
        lancarCredito(ctx, {
          clienteId,
          valorCentavos: o.valor_centavos,
          motivo: descricao,
          ...(documento.tipo === 'venda' ? { vendaId: documento.id } : {}),
        });
      }
    }
    return originais.length;
  });
}

function inserirPagamento(ctx: Contexto, p: NovoPagamento, estornoDe: number | null): number {
  return ctx.banco.executar(
    `INSERT INTO pagamentos (${COLUNA[p.documento.tipo]}, forma, valor_centavos, parcelas_cartao, entregue_centavos,
       estorno_de_id, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      p.documento.id,
      p.forma,
      p.valorCentavos,
      p.parcelasCartao ?? 1,
      p.entregueCentavos ?? null,
      estornoDe,
      ctx.agora(),
    ],
  ).id;
}

function lancarNoCaixa(
  ctx: Contexto,
  pagamentoId: number,
  p: NovoPagamento,
  tipo: TipoLancamento,
  descricao: string,
): void {
  ctx.banco.executar(
    `INSERT INTO caixa_lancamentos (caixa_id, tipo, forma, valor_centavos, pagamento_id, descricao, criado_em)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [exigirCaixaAberto(ctx).id, tipo, p.forma, p.valorCentavos, pagamentoId, descricao, ctx.agora()],
  );
}
