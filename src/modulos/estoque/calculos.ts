/** Contas puras do módulo, usadas na tela (enquanto a pessoa digita) e no serviço (na hora de gravar). */

/** Porcentagem em centésimos: 10000 = 100%. Lucro sobre o custo: custo 20, preço 50 = 150%. null = sem custo, não há conta. */
export function lucroSobreCusto(custoCentavos: number, precoCentavos: number): number | null {
  return custoCentavos > 0 ? Math.round(((precoCentavos - custoCentavos) * 10000) / custoCentavos) : null;
}

/** Margem sobre a venda: custo 20, preço 50 = 60%. */
export function margemSobreVenda(custoCentavos: number, precoCentavos: number): number | null {
  return precoCentavos > 0 ? Math.round(((precoCentavos - custoCentavos) * 10000) / precoCentavos) : null;
}

export function precoPeloLucro(custoCentavos: number, lucroPontos: number): number {
  return Math.max(0, Math.round((custoCentavos * (10000 + lucroPontos)) / 10000));
}

/** 15050 → "150,5%" */
export function formatarPontos(pontos: number): string {
  return `${(pontos / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
}

/** Para frase, onde a casa decimal só atrapalha: 5455 → "55%" */
export const formatarPontosInteiros = (pontos: number) => formatarPontos(Math.round(pontos / 100) * 100);

/** "33,5" → 3350. null = não deu para entender. */
export function lerPontos(texto: string): number | null {
  const partes = /^(-?)(\d{1,6})(?:[.,](\d{1,2}))?%?$/.exec(texto.replace(/\s/g, ''));
  if (!partes) return null;
  const valor = Number(partes[2]) * 100 + Number((partes[3] ?? '').padEnd(2, '0'));
  return partes[1] && valor !== 0 ? -valor : valor;
}

export type Arredondamento = 'nenhum' | 'final_90' | 'final_99' | 'inteiro';

/** Leva ao preço "de vitrine" mais próximo. Empate fica no menor. */
export function arredondarPreco(centavos: number, modo: Arredondamento): number {
  if (modo === 'nenhum' || centavos <= 0) return Math.max(0, centavos);
  const final = { final_90: 90, final_99: 99, inteiro: 100 }[modo];
  const abaixo = Math.floor((centavos - final) / 100) * 100 + final;
  if (abaixo < final) return final;
  return centavos - abaixo <= abaixo + 100 - centavos ? abaixo : abaixo + 100;
}

/** Reparte as etiquetas em arquivos de até `maximo`, sempre com a folha (ou a fileira do rolo) cheia no fim de cada um. */
export function dividirEmPartes(
  itens: readonly { variacaoId: number; quantidade: number }[],
  { maximo, porPagina, inicio }: { maximo: number; porPagina: number; inicio: number },
): { variacaoId: number; quantidade: number }[][] {
  const cabem = (jaUsadas: number) => Math.floor((maximo + jaUsadas) / porPagina) * porPagina - jaUsadas;
  const total = itens.reduce((s, i) => s + i.quantidade, 0);
  let livre = total <= maximo ? maximo : cabem(inicio - 1);
  let atual: { variacaoId: number; quantidade: number }[] = [];
  const partes = [atual];
  for (const { variacaoId, quantidade } of itens) {
    let falta = quantidade;
    while (falta > 0) {
      if (livre === 0) {
        partes.push((atual = []));
        livre = cabem(0);
      }
      const agora = Math.min(falta, livre);
      atual.push({ variacaoId, quantidade: agora });
      falta -= agora;
      livre -= agora;
    }
  }
  return partes;
}
