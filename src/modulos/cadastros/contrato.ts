import type { Operacao } from '../../compartilhado/contrato';

/** Categorias e marcas têm os mesmos campos, então dividem o código. */
export type ListaCadastro = 'categorias' | 'marcas';

export interface ItemCadastro {
  id: number;
  nome: string;
  ativo: boolean;
  /** Quantos produtos usam. */
  produtos: number;
}

/** Entrada e saída de cada operação. Este arquivo é importado pela tela: só tipos e constantes. */
export interface ContratoCadastros {
  'cadastros.itens.listar': Operacao<{ lista: ListaCadastro; incluirInativos?: boolean }, ItemCadastro[]>;
  /** Sem id cria; com id renomeia. Devolve o id. */
  'cadastros.itens.salvar': Operacao<{ lista: ListaCadastro; id?: number | null; nome: string }, number>;
  /** Inativo some das listas de escolha, mas continua nos produtos e no histórico. */
  'cadastros.itens.definirAtivo': Operacao<{ lista: ListaCadastro; id: number; ativo: boolean }, null>;
}
