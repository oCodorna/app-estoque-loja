/** Tira acentos, maiúsculas e espaços sobrando, para busca e comparação: "  Calça  JEANS" → "calca jeans". */
export function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Verdadeiro se todas as palavras da busca aparecem no texto, em qualquer ordem. */
export function combinaBusca(texto: string, busca: string): boolean {
  const alvo = normalizar(texto);
  return normalizar(busca)
    .split(' ')
    .every((palavra) => alvo.includes(palavra));
}
