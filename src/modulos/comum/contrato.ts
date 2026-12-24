import type { Operacao } from '../../compartilhado/contrato';

/** Consultas que mais de um módulo usa. Só leitura. Quem precisar de algo muito específico cria no próprio módulo. */
export interface ContratoComum {
  /** Busca por nome, referência, cor, tamanho ou código de barras. Código exato vem sozinho. */
  'comum.pecas.buscar': Operacao<{ texto: string; limite?: number }, Peca[]>;
  /** Para o leitor de código de barras. null = código não cadastrado. */
  'comum.pecas.porCodigo': Operacao<{ codigo: string }, Peca | null>;
  'comum.clientes.buscar': Operacao<{ texto: string; limite?: number }, ClienteResumo[]>;
  'comum.vendedores.listar': Operacao<undefined, ItemLista[]>;
  'comum.fornecedores.listar': Operacao<undefined, ItemLista[]>;
  /** Tamanhos e cores ativos, na ordem da grade. */
  'comum.grade.listar': Operacao<undefined, { tamanhos: ItemLista[]; cores: CorLista[] }>;
  /** null = caixa fechado. */
  'comum.caixa.atual': Operacao<undefined, { id: number; abertoEm: string } | null>;
}

export interface ItemLista {
  id: number;
  nome: string;
}

export interface CorLista extends ItemLista {
  hex: string | null;
}

/** Uma variação (produto + tamanho + cor) pronta para mostrar. */
export interface Peca {
  variacaoId: number;
  produtoId: number;
  codigoBarras: string;
  referencia: string | null;
  /** "Camiseta básica Azul M" */
  descricao: string;
  produtoNome: string;
  tamanhoId: number;
  tamanhoNome: string;
  corId: number;
  corNome: string;
  corHex: string | null;
  custoCentavos: number;
  /** Preço que vale agora (promocional, se houver). */
  precoCentavos: number;
  precoTabelaCentavos: number;
  disponivel: number;
  condicional: number;
  /** Foto pequena do produto, "data:image/jpeg;base64,...". null = sem foto, ou ainda sendo preparada. */
  miniatura: string | null;
}
/** Como sai do banco, antes de juntar a miniatura. */
export type PecaSemMiniatura = Omit<Peca, 'miniatura'>;

export interface ClienteResumo extends ItemLista {
  telefone: string | null;
  /** O que falta pagar do fiado. */
  dividaCentavos: number;
  /** Crédito na loja, de trocas e devoluções. */
  creditoCentavos: number;
}
