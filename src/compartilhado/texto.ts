/** Tira acentos, maiúsculas e espaços sobrando, para busca e comparação: "  Calça  JEANS" → "calca jeans". */
export function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Aviso de produto desativado que voltou a aparecer porque uma peça dele voltou. Vazio se não houve nenhum. */
export function avisoReativados(nomes: readonly string[]): string {
  if (nomes.length === 0) return '';
  const lista = nomes.map((n) => `"${n}"`).join(', ');
  return nomes.length === 1
    ? `${lista} estava desativado e foi reativado, porque a peça voltou.`
    : `${lista} estavam desativados e foram reativados, porque as peças voltaram.`;
}

/** Verdadeiro se todas as palavras da busca aparecem no texto, em qualquer ordem. */
export function combinaBusca(texto: string, busca: string): boolean {
  const alvo = normalizar(texto);
  return normalizar(busca)
    .split(' ')
    .every((palavra) => alvo.includes(palavra));
}
