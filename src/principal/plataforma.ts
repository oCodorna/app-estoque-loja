/** O que os módulos pedem ao Windows/Electron. A versão real está em plataforma-electron.ts; testes usam uma falsa. */
export interface FiltroArquivo {
  nome: string;
  extensoes: string[];
}

export interface Plataforma {
  /** Janela "escolher pasta". null = a pessoa cancelou. */
  escolherPasta(titulo: string): Promise<string | null>;
  /** Janela "abrir arquivo", só o caminho (arquivo grande). null = cancelou. */
  escolherCaminho(opcoes: { titulo: string; filtros: FiltroArquivo[] }): Promise<string | null>;
  /** Janela "abrir arquivo", já com o conteúdo. null = cancelou. */
  escolherArquivo(opcoes: {
    titulo: string;
    filtros: FiltroArquivo[];
  }): Promise<{ caminho: string; nome: string; dados: Uint8Array } | null>;
  /** Janela "salvar como". Devolve o caminho gravado, ou null se cancelou. */
  salvarArquivo(opcoes: {
    nomeSugerido: string;
    filtros: FiltroArquivo[];
    dados: Uint8Array;
  }): Promise<string | null>;
  /** Transforma HTML completo (com o CSS dentro) em PDF. Sem tamanho = A4. Escape os textos com escaparHtml(). */
  gerarPdf(html: string, opcoes?: { larguraMm?: number; alturaMm?: number; paisagem?: boolean }): Promise<Uint8Array>;
  /** Reduz uma foto JPEG ou PNG para caber num quadrado e devolve JPEG. null = não deu para ler a imagem. */
  reduzirImagem(dados: Uint8Array, lado: number): Uint8Array | null;
  /** Abre no programa padrão do computador (o PDF abre no leitor, de onde a pessoa imprime). */
  abrirArquivo(caminho: string): Promise<void>;
}

export function escaparHtml(texto: string): string {
  return texto.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
  );
}
