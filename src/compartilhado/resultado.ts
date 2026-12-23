export type CodigoErro =
  | 'validacao' // a pessoa preencheu algo errado
  | 'nao_encontrado'
  | 'conflito' // já existe, está em uso, situação mudou
  | 'estoque_insuficiente'
  | 'caixa_fechado'
  | 'manutencao' // restauração em andamento
  | 'disco' // sem espaço, sem permissão, arquivo danificado
  | 'interno'; // defeito do programa

export interface ErroApp {
  codigo: CodigoErro;
  /** Mensagem pronta para mostrar ao lojista. */
  mensagem: string;
  /** Campo do formulário que causou o erro, quando houver. */
  campo?: string;
}

/** O que atravessa a ponte entre o processo principal e a tela. */
export type Resultado<T> = { ok: true; valor: T } | { ok: false; erro: ErroApp };
