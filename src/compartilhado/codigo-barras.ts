export function digitoEan13(doze: string): number {
  let soma = 0;
  for (let i = 0; i < 12; i++) soma += Number(doze[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (soma % 10)) % 10;
}

export function ean13Valido(codigo: string): boolean {
  return /^\d{13}$/.test(codigo) && digitoEan13(codigo) === Number(codigo[12]);
}

/**
 * Código de barras próprio da loja, para peça que não veio com código do fabricante.
 * EAN-13 com prefixo 2, faixa reservada para uso interno: não colide com código de fábrica.
 */
export function gerarEan13Interno(sequencia: number): string {
  if (!Number.isInteger(sequencia) || sequencia < 1 || sequencia > 99_999_999_999) {
    throw new RangeError('Sequência fora da faixa do código de barras interno.');
  }
  const doze = `2${String(sequencia).padStart(11, '0')}`;
  return `${doze}${digitoEan13(doze)}`;
}
