import type { Operacao } from '../../compartilhado/contrato';

/** Categorias, marcas e coleções têm os mesmos campos, então dividem o código. */
export type ListaCadastro = 'categorias' | 'marcas' | 'colecoes';

export interface ItemCadastro {
  id: number;
  nome: string;
  ativo: boolean;
  /** Quantos produtos usam. */
  produtos: number;
}
export interface CorCadastro extends ItemCadastro {
  hex: string | null;
}

/** "Único" (tamanho) e "Única" (cor) são da base do programa: peça sem grade usa os dois. Não mudam. */
export const ID_SEM_GRADE = 1;

/** Entrada e saída de cada operação. Este arquivo é importado pela tela: só tipos e constantes. */
export interface ContratoCadastros {
  'cadastros.itens.listar': Operacao<{ lista: ListaCadastro; incluirInativos?: boolean }, ItemCadastro[]>;
  /** Sem id cria; com id renomeia. Devolve o id. */
  'cadastros.itens.salvar': Operacao<{ lista: ListaCadastro; id?: number | null; nome: string }, number>;
  /** Inativo some das listas de escolha, mas continua nos produtos e no histórico. */
  'cadastros.itens.definirAtivo': Operacao<{ lista: ListaCadastro; id: number; ativo: boolean }, null>;

  /** Na ordem da grade. */
  'cadastros.tamanhos.listar': Operacao<{ incluirInativos?: boolean }, ItemCadastro[]>;
  'cadastros.tamanhos.salvar': Operacao<{ id?: number | null; nome: string }, number>;
  'cadastros.tamanhos.definirAtivo': Operacao<{ id: number; ativo: boolean }, null>;
  /** Todos os tamanhos, na ordem nova. */
  'cadastros.tamanhos.ordenar': Operacao<{ ids: number[] }, null>;

  'cadastros.cores.listar': Operacao<{ incluirInativos?: boolean }, CorCadastro[]>;
  'cadastros.cores.salvar': Operacao<{ id?: number | null; nome: string; hex?: string | null }, number>;
  'cadastros.cores.definirAtivo': Operacao<{ id: number; ativo: boolean }, null>;
}
