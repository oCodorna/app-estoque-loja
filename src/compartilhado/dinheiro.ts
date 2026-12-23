/** Dinheiro é sempre um inteiro em centavos. Nada de número com vírgula fora destas funções. */

const formatador = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const formatadorSemSimbolo = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 1990 → "R$ 19,90" */
export function formatarDinheiro(centavos: number): string {
  return formatador.format(centavos / 100);
}

/** 1990 → "19,90" */
export function formatarValor(centavos: number): string {
  return formatadorSemSimbolo.format(centavos / 100);
}

/**
 * Lê o que a pessoa digitou e devolve centavos, ou null se não der para entender.
 * Aceita "20", "19,9", "19,90", "1.234,50", "R$ 19,90" e "19.90" (ponto como decimal).
 */
export function lerDinheiro(texto: string): number | null {
  const limpo = texto.replace(/R\$/i, '').replace(/\s/g, '');
  const partes =
    /^(-?)(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2})?)?$/.exec(limpo) ?? /^(-?)(\d+)\.(\d{1,2})$/.exec(limpo);
  if (!partes) return null;
  const reais = Number((partes[2] ?? '').replace(/\./g, ''));
  const centavos = Number((partes[3] ?? '').padEnd(2, '0'));
  const total = reais * 100 + centavos;
  if (!Number.isSafeInteger(total)) return null;
  return partes[1] && total !== 0 ? -total : total;
}

/**
 * Divide um total em partes proporcionais aos pesos, sem perder nem criar centavo:
 * a soma do resultado é sempre igual ao total. Usado no rateio de desconto e nas parcelas.
 */
export function ratear(totalCentavos: number, pesos: readonly number[]): number[] {
  if (pesos.length === 0) return [];
  const soma = pesos.reduce((a, b) => a + b, 0);
  const usados = soma === 0 ? pesos.map(() => 1) : pesos;
  const somaUsada = soma === 0 ? pesos.length : soma;
  const partes = usados.map((peso) => Math.floor((totalCentavos * peso) / somaUsada));
  let resto = totalCentavos - partes.reduce((a, b) => a + b, 0);
  for (let i = 0; resto > 0; i = (i + 1) % partes.length) {
    if (usados[i] === 0) continue;
    partes[i] = (partes[i] ?? 0) + 1;
    resto -= 1;
  }
  return partes;
}

/** Divide em parcelas iguais; os centavos que sobram ficam nas primeiras. */
export function dividirEmParcelas(totalCentavos: number, quantidade: number): number[] {
  return ratear(totalCentavos, Array.from({ length: quantidade }, () => 1));
}
