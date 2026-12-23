/** Contas da venda usadas pela tela e pelo processo principal. Funções puras, sempre em centavos inteiros. */

/** valor: em centavos quando "valor"; em centésimos de por cento quando "percentual" (1000 = 10%). */
export interface Desconto {
  tipo: 'valor' | 'percentual';
  valor: number;
}
export const SEM_DESCONTO: Desconto = { tipo: 'valor', valor: 0 };

/** Nunca passa da base: o desconto em reais fica igual quando a quantidade diminui. */
export function descontoEmCentavos(desconto: Desconto, base: number): number {
  return Math.min(base, desconto.tipo === 'valor' ? desconto.valor : Math.round((base * desconto.valor) / 10_000));
}

export interface LinhaCalculo {
  precoCentavos: number;
  quantidade: number;
  desconto: Desconto;
}

export interface TotaisVenda {
  /** Preço cheio, sem nenhum desconto. */
  brutoCentavos: number;
  /** Desconto de cada linha, na ordem recebida. */
  descontosItens: number[];
  subtotalCentavos: number;
  /** Desconto dado na venda inteira. */
  descontoCentavos: number;
  totalCentavos: number;
}

export function totalizar(linhas: readonly LinhaCalculo[], desconto: Desconto): TotaisVenda {
  const brutos = linhas.map((l) => l.precoCentavos * l.quantidade);
  const descontosItens = linhas.map((l, i) => descontoEmCentavos(l.desconto, brutos[i] ?? 0));
  const brutoCentavos = brutos.reduce((s, v) => s + v, 0);
  const subtotalCentavos = brutoCentavos - descontosItens.reduce((s, v) => s + v, 0);
  const descontoCentavos = descontoEmCentavos(desconto, subtotalCentavos);
  return { brutoCentavos, descontosItens, subtotalCentavos, descontoCentavos, totalCentavos: subtotalCentavos - descontoCentavos };
}

/**
 * Quanto vale a devolução de parte de um item: o que o cliente pagou de fato, já com os descontos.
 * Calcula pelo acumulado, então devolver tudo aos poucos soma exatamente o valor pago.
 */
export function valorDaDevolucao(item: {
  quantidade: number;
  pagoCentavos: number;
  jaDevolvida: number;
  jaDevolvidoCentavos: number;
  devolver: number;
}): number {
  const acumulado = Math.round((item.pagoCentavos * (item.jaDevolvida + item.devolver)) / item.quantidade);
  return Math.max(0, acumulado - item.jaDevolvidoCentavos);
}

/** Para onde vai o que sobra de uma devolução: primeiro o fiado em aberto, depois o cliente, até o que ele pagou de fato. */
export function acertoDaSobra(
  sobraCentavos: number,
  limite: { fiadoAbertoCentavos: number; pagoCentavos: number },
): { abateFiado: number; volta: number; naoPago: number } {
  const abateFiado = Math.min(sobraCentavos, limite.fiadoAbertoCentavos);
  const volta = Math.min(sobraCentavos - abateFiado, limite.pagoCentavos);
  return { abateFiado, volta, naoPago: sobraCentavos - abateFiado - volta };
}

export interface PecaDaTroca {
  produtoId: number;
  quantidade: number;
}
export interface LinhaPrecificada {
  precoUnitarioCentavos: number;
  descontoCentavos: number;
  totalCentavos: number;
  /** Quantas unidades ficaram pelo valor pago, por serem do mesmo modelo que voltou. */
  mantidas: number;
}

/**
 * Preço das peças novas de uma troca. Trocar por outro tamanho ou cor do mesmo modelo mantém o valor pago,
 * mesmo que a peça tenha sido comprada com desconto ou que o preço tenha mudado. O resto sai pelo preço atual.
 */
export function precificarTroca(
  devolvidas: readonly (PecaDaTroca & { valorCentavos: number })[],
  novas: readonly (PecaDaTroca & { precoCentavos: number })[],
  manterValorPago: boolean,
): LinhaPrecificada[] {
  const sobra = new Map<number, { quantidade: number; valor: number }>();
  if (manterValorPago) {
    for (const d of devolvidas) {
      const s = sobra.get(d.produtoId) ?? { quantidade: 0, valor: 0 };
      sobra.set(d.produtoId, { quantidade: s.quantidade + d.quantidade, valor: s.valor + d.valorCentavos });
    }
  }
  return novas.map((n) => {
    const s = sobra.get(n.produtoId) ?? { quantidade: 0, valor: 0 };
    const mantidas = Math.min(s.quantidade, n.quantidade);
    const valorMantido = mantidas === 0 ? 0 : mantidas === s.quantidade ? s.valor : Math.round((s.valor * mantidas) / s.quantidade);
    sobra.set(n.produtoId, { quantidade: s.quantidade - mantidas, valor: s.valor - valorMantido });
    const totalCentavos = valorMantido + (n.quantidade - mantidas) * n.precoCentavos;
    // Preço caiu depois da compra: usa o menor preço inteiro que cobre o valor mantido.
    const precoUnitarioCentavos = Math.max(n.precoCentavos, Math.ceil(totalCentavos / n.quantidade));
    return {
      precoUnitarioCentavos,
      descontoCentavos: precoUnitarioCentavos * n.quantidade - totalCentavos,
      totalCentavos,
      mantidas,
    };
  });
}
