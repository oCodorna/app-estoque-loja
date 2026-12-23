/**
 * Vocabulário usado por mais de um módulo. Os textos são o que fica gravado no banco:
 * não renomeie um valor existente sem migração.
 */

/**
 * Tipos de movimentação e o efeito de cada unidade no saldo.
 * disponivel = na loja, pode vender. condicional = com o cliente, mas ainda é da loja.
 */
export const TIPOS_MOVIMENTACAO = {
  saldo_inicial: { disponivel: 1, condicional: 0, rotulo: 'Saldo inicial' },
  entrada: { disponivel: 1, condicional: 0, rotulo: 'Entrada de mercadoria' },
  venda: { disponivel: -1, condicional: 0, rotulo: 'Venda' },
  venda_condicional: { disponivel: 0, condicional: -1, rotulo: 'Venda de peça em condicional' },
  devolucao: { disponivel: 1, condicional: 0, rotulo: 'Devolução ou troca' },
  condicional_saida: { disponivel: -1, condicional: 1, rotulo: 'Saída em condicional' },
  condicional_retorno: { disponivel: 1, condicional: -1, rotulo: 'Retorno de condicional' },
  ajuste_entrada: { disponivel: 1, condicional: 0, rotulo: 'Ajuste (entrada)' },
  ajuste_saida: { disponivel: -1, condicional: 0, rotulo: 'Ajuste (saída)' },
  balanco_entrada: { disponivel: 1, condicional: 0, rotulo: 'Balanço (sobra)' },
  balanco_saida: { disponivel: -1, condicional: 0, rotulo: 'Balanço (falta)' },
} as const;
export type TipoMovimentacao = keyof typeof TIPOS_MOVIMENTACAO;
/** "estorno" só é criado por estornarMovimentacoes(). */
export type TipoMovimentacaoGravado = TipoMovimentacao | 'estorno';

export function rotuloMovimentacao(tipo: TipoMovimentacaoGravado): string {
  return tipo === 'estorno' ? 'Estorno' : TIPOS_MOVIMENTACAO[tipo].rotulo;
}

export const MOTIVOS_AJUSTE = {
  perda: 'Perda',
  defeito: 'Defeito',
  furto: 'Furto',
  brinde: 'Brinde',
  uso_proprio: 'Uso próprio',
  correcao: 'Correção de lançamento',
  outro: 'Outro',
} as const;
export type MotivoAjuste = keyof typeof MOTIVOS_AJUSTE;

/** De onde veio uma movimentação: tipo do documento + id dele na tabela correspondente. */
export type TipoOrigem =
  | 'entrada' // entradas
  | 'venda' // vendas
  | 'devolucao' // devolucoes
  | 'condicional' // condicionais
  | 'balanco' // balancos
  | 'ajuste' // manual, sem documento (id nulo)
  | 'importacao'; // planilha, sem documento (id nulo)
export interface Origem {
  tipo: TipoOrigem;
  id: number | null;
}

/**
 * noCaixa: gera lançamento no caixa do dia. Fiado, crédito da loja e troca não trazem dinheiro novo.
 */
export const FORMAS_PAGAMENTO = {
  dinheiro: { rotulo: 'Dinheiro', noCaixa: true },
  pix: { rotulo: 'Pix', noCaixa: true },
  debito: { rotulo: 'Cartão de débito', noCaixa: true },
  credito: { rotulo: 'Cartão de crédito', noCaixa: true },
  transferencia: { rotulo: 'Transferência', noCaixa: true },
  boleto: { rotulo: 'Boleto', noCaixa: true },
  crediario: { rotulo: 'Fiado / crediário', noCaixa: false },
  credito_loja: { rotulo: 'Crédito da loja', noCaixa: false },
  troca: { rotulo: 'Valor da troca', noCaixa: false },
} as const;
export type FormaPagamento = keyof typeof FORMAS_PAGAMENTO;

export const TIPOS_LANCAMENTO = {
  venda: 'Venda',
  estorno_venda: 'Cancelamento de venda',
  devolucao: 'Devolução ao cliente',
  recebimento: 'Recebimento de fiado',
  conta_paga: 'Conta paga',
  sangria: 'Sangria (retirada)',
  suprimento: 'Suprimento (reforço)',
  estorno: 'Estorno',
} as const;
export type TipoLancamento = keyof typeof TIPOS_LANCAMENTO;

/** Baixa de parcela do fiado: tudo que diminui (ou, no estorno, devolve) o que o cliente deve. */
export const TIPOS_BAIXA = {
  recebimento: 'Recebimento',
  desconto: 'Desconto',
  devolucao: 'Peça devolvida',
  cancelamento: 'Venda cancelada',
  perda: 'Dívida perdoada ou perdida',
  estorno: 'Estorno',
} as const;
export type TipoBaixa = keyof typeof TIPOS_BAIXA;
