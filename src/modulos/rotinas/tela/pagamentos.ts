import type { FormaPagamento } from '../../../compartilhado/dominio';
import type { Pagamento } from '../contrato';

export interface LinhaPagamento {
  chave: number;
  forma: FormaPagamento;
  /** null = completa sozinha o que falta para o total. */
  valor: number | null;
  entregue: number | null;
  parcelasCartao: number;
}

export const linhaInicial = (forma: FormaPagamento = 'dinheiro', chave = 1): LinhaPagamento => ({
  chave,
  forma,
  valor: null,
  entregue: null,
  parcelasCartao: 1,
});

/** Valor de cada linha, com a automática completando o total. */
export function valoresDasLinhas(linhas: readonly LinhaPagamento[], totalCentavos: number): number[] {
  const digitado = linhas.reduce((s, l) => s + (l.valor ?? 0), 0);
  return linhas.map((l) => l.valor ?? Math.max(0, totalCentavos - digitado));
}

export function paraEnviar(linhas: readonly LinhaPagamento[], totalCentavos: number): Pagamento[] {
  const valores = valoresDasLinhas(linhas, totalCentavos);
  return linhas
    .map((l, i) => ({
      forma: l.forma,
      valorCentavos: valores[i] ?? 0,
      ...(l.forma === 'credito' ? { parcelasCartao: l.parcelasCartao } : {}),
      ...(l.forma === 'dinheiro' && l.entregue !== null ? { entregueCentavos: l.entregue } : {}),
    }))
    .filter((p) => p.valorCentavos > 0);
}
