import type { Operacao } from '../../compartilhado/contrato';
import type { MotivoAjuste, TipoMovimentacaoGravado, TipoOrigem } from '../../compartilhado/dominio';
import type { CorLista, ItemLista, Peca } from '../comum/contrato';
import type { Arredondamento } from './calculos';

/** Módulo A: produtos, fornecedores, entrada, ajustes, consulta, remarcação, etiquetas e importação. */
export interface ContratoEstoque {
  /** Listas de escolha com os inativos marcados, para o cadastro antigo continuar mostrando o que tinha. */
  'estoque.opcoes.listar': Operacao<undefined, Opcoes>;

  'estoque.produtos.listar': Operacao<FiltroProdutos, ProdutoLinha[]>;
  /** Para o rodapé e a paginação da lista. */
  'estoque.produtos.totais': Operacao<FiltroProdutos, TotaisProdutos>;
  'estoque.produtos.ler': Operacao<{ id: number }, ProdutoCompleto>;
  /** Sem id cria. Variação que saiu da lista é desativada, nunca apagada. Devolve o id do produto. */
  'estoque.produtos.salvar': Operacao<ProdutoParaSalvar, number>;
  'estoque.produtos.definirAtivo': Operacao<{ id: number; ativo: boolean }, null>;
  /** Do mais novo para o mais antigo. */
  'estoque.produtos.historico': Operacao<
    { produtoId: number; variacaoId?: number | null; limite: number },
    { linhas: LinhaHistorico[]; total: number }
  >;

  'estoque.fornecedores.listar': Operacao<{ incluirInativos?: boolean }, Fornecedor[]>;
  'estoque.fornecedores.salvar': Operacao<FornecedorParaSalvar, number>;
  'estoque.fornecedores.definirAtivo': Operacao<{ id: number; ativo: boolean }, null>;

  'estoque.entradas.listar': Operacao<undefined, EntradaLinha[]>;
  'estoque.entradas.ler': Operacao<{ id: number }, EntradaCompleta>;
  /** Guarda para terminar depois. Não mexe no estoque. */
  'estoque.entradas.guardarRascunho': Operacao<EntradaParaSalvar, number>;
  /** Grava, soma no estoque, atualiza o custo e, se pedido, cria as contas a pagar. */
  'estoque.entradas.concluir': Operacao<EntradaParaSalvar & { parcelas: ParcelaCompra[] }, number>;
  'estoque.entradas.apagarRascunho': Operacao<{ id: number }, null>;
  'estoque.entradas.cancelar': Operacao<{ id: number; motivo: string }, null>;

  /** Devolve quantas peças mudaram. */
  'estoque.ajustes.registrar': Operacao<NovoAjuste, number>;
  'estoque.ajustes.listar': Operacao<{ de: string; ate: string }, AjusteLinha[]>;
  'estoque.ajustes.desfazer': Operacao<{ id: number; motivo: string }, { reativados: string[] }>;

  'estoque.remarcacao.previa': Operacao<PedidoRemarcacao, LinhaRemarcacao[]>;
  /** Recebe o que a pessoa viu na prévia; se algum preço mudou nesse meio tempo, recusa. Devolve quantos mudaram. */
  'estoque.remarcacao.aplicar': Operacao<PedidoRemarcacao & { conferidos: PrecoConferido[] }, number>;

  'estoque.etiquetas.modelos': Operacao<undefined, ModeloEtiqueta[]>;
  'estoque.etiquetas.salvarModelo': Operacao<Omit<ModeloEtiqueta, 'id'> & { id?: number | null }, number>;
  'estoque.etiquetas.apagarModelo': Operacao<{ id: number }, null>;
  /** Peças de uma entrada (na quantidade que chegou), de um produto ou da loja toda (na quantidade em estoque). */
  'estoque.etiquetas.sugerir': Operacao<PedidoSugestao, PecaEtiqueta[]>;
  /** abrir: mostra o PDF no leitor do computador. salvar: pergunta onde guardar; null = a pessoa cancelou. */
  'estoque.etiquetas.gerar': Operacao<PedidoEtiquetas, { caminho: string; etiquetas: number; folhas: number } | null>;

  /** null = a pessoa cancelou a janela. */
  'estoque.importacao.baixarModelo': Operacao<undefined, string | null>;
  'estoque.importacao.escolher': Operacao<undefined, PlanilhaLida | null>;
  'estoque.importacao.conferir': Operacao<PedidoImportacao, PreviaImportacao>;
  /** Tudo ou nada. Faz uma cópia de segurança antes. */
  'estoque.importacao.aplicar': Operacao<PedidoImportacao, ResumoImportacao>;
}

export interface OpcaoLista extends ItemLista {
  ativo: boolean;
}
export interface Opcoes {
  categorias: OpcaoLista[];
  marcas: OpcaoLista[];
  colecoes: OpcaoLista[];
  fornecedores: OpcaoLista[];
  tamanhos: OpcaoLista[];
  cores: (CorLista & { ativo: boolean })[];
}

// ===== Produtos =====
export const SITUACOES_ESTOQUE = {
  todas: 'Todas',
  com_estoque: 'Com peça na loja',
  zeradas: 'Sem nenhuma peça',
  abaixo_minimo: 'Abaixo do mínimo',
  em_condicional: 'Com peça em condicional',
} as const;
export type SituacaoEstoque = keyof typeof SITUACOES_ESTOQUE;

export const ORDENS_PRODUTOS = [
  'nome', 'referencia', 'categoria', 'marca', 'preco', 'disponivel', 'condicional', 'abaixoMinimo',
] as const;
/** preco: o menor preço que vale agora. */
export type OrdemProdutos = (typeof ORDENS_PRODUTOS)[number];

export interface FiltroProdutos {
  /** Nome, referência, cor, tamanho ou código de barras. */
  texto?: string;
  categoriaId?: number | null;
  marcaId?: number | null;
  colecaoId?: number | null;
  fornecedorId?: number | null;
  tamanhoId?: number | null;
  corId?: number | null;
  situacao?: SituacaoEstoque;
  incluirInativos?: boolean;
  /** Vale para a lista toda, antes da página. Padrão: nome, crescente. Sem o dado (sem marca, por exemplo), fica no fim. */
  ordem?: OrdemProdutos;
  sentido?: 'crescente' | 'decrescente';
  /** Página: pula `inicio` produtos e traz até `limite`. Sem limite, vêm todos, sem miniatura. */
  inicio?: number;
  limite?: number;
}

/** Soma de um tamanho em todas as cores. */
export interface TamanhoDoProduto {
  /** 1 = tamanho único. */
  id: number;
  nome: string;
  /** Na loja, sem o que está em condicional. */
  saldo: number;
  minimo: number;
  /** Alguma cor deste tamanho está abaixo do mínimo dela, mesmo que a soma não esteja. */
  faltaEmAlgumaCor: boolean;
}

/** Os totais, as cores e os tamanhos contam só o que passou no filtro. Tamanho e cor desativados não entram. */
export interface ProdutoLinha {
  id: number;
  nome: string;
  referencia: string | null;
  categoria: string | null;
  marca: string | null;
  colecao: string | null;
  fornecedor: string | null;
  /** Preço que vale agora. Diferentes entre tamanhos: menor e maior. */
  precoMinCentavos: number;
  precoMaxCentavos: number;
  precoTabelaCentavos: number;
  emPromocao: boolean;
  variacoes: number;
  disponivel: number;
  condicional: number;
  /** Quantas variações estão abaixo do mínimo. */
  abaixoMinimo: number;
  ativo: boolean;
  /** "data:image/jpeg;base64,...", até 96 px. null = sem foto, ainda sendo preparada ou lista pedida sem limite. */
  miniatura: string | null;
  /** Tem foto e a miniatura está sendo feita: leia de novo daqui a pouco. */
  miniaturaPendente: boolean;
  /** Na ordem do cadastro. id 1 = sem cor. */
  cores: CorLista[];
  /** Na ordem dos tamanhos. */
  tamanhos: TamanhoDoProduto[];
}

/** Do filtro inteiro, sem contar a página. */
export interface TotaisProdutos {
  produtos: number;
  disponivel: number;
  condicional: number;
}

export interface VariacaoCompleta {
  id: number;
  tamanhoId: number;
  tamanhoNome: string;
  corId: number;
  corNome: string;
  corHex: string | null;
  codigoBarras: string;
  /** null = usa o do produto. */
  precoCentavos: number | null;
  estoqueMinimo: number | null;
  /** O que vale agora. */
  precoAtualCentavos: number;
  custoAtualCentavos: number;
  disponivel: number;
  condicional: number;
  ativo: boolean;
}

export interface ProdutoCompleto {
  id: number;
  nome: string;
  referencia: string | null;
  descricao: string | null;
  categoriaId: number | null;
  marcaId: number | null;
  colecaoId: number | null;
  fornecedorId: number | null;
  /** O da última compra, se for igual em toda a grade; senão, o do cadastro. */
  custoCentavos: number;
  custosDiferentes: boolean;
  precoCentavos: number;
  precoPromocionalCentavos: number | null;
  estoqueMinimo: number;
  ativo: boolean;
  /** "data:image/jpeg;base64,..." */
  foto: string | null;
  variacoes: VariacaoCompleta[];
}

export interface VariacaoParaSalvar {
  tamanhoId: number;
  corId: number;
  /** Vazio: o programa gera na criação e mantém o que já tinha na edição. */
  codigoBarras?: string | null;
  precoCentavos?: number | null;
  estoqueMinimo?: number | null;
}
export interface ProdutoParaSalvar {
  id?: number | null;
  nome: string;
  referencia?: string | null;
  descricao?: string | null;
  categoriaId?: number | null;
  marcaId?: number | null;
  colecaoId?: number | null;
  fornecedorId?: number | null;
  custoCentavos: number;
  precoCentavos: number;
  precoPromocionalCentavos?: number | null;
  estoqueMinimo: number;
  /** Ausente: não mexe. null: tira a foto. */
  foto?: string | null;
  variacoes: VariacaoParaSalvar[];
}

export interface LinhaHistorico {
  id: number;
  criadoEm: string;
  variacaoId: number;
  /** "Azul M" */
  variacao: string;
  tipo: TipoMovimentacaoGravado;
  deltaDisponivel: number;
  deltaCondicional: number;
  /** Disponível desta variação logo depois do lançamento. */
  saldoDepois: number;
  motivo: string;
  observacao: string | null;
  origemTipo: TipoOrigem;
  origemId: number | null;
  /** "Entrada nº 3 (Atacado Modelo)", "Venda nº 12 (Maria)". */
  origem: string;
  estornada: boolean;
}

// ===== Fornecedores =====
export interface FornecedorParaSalvar {
  id?: number | null;
  nome: string;
  documento?: string | null;
  telefone?: string | null;
  email?: string | null;
  contato?: string | null;
  endereco?: string | null;
  observacao?: string | null;
}
export interface Fornecedor {
  id: number;
  nome: string;
  documento: string | null;
  telefone: string | null;
  email: string | null;
  contato: string | null;
  endereco: string | null;
  observacao: string | null;
  ativo: boolean;
  produtos: number;
  ultimaCompra: string | null;
}

// ===== Entradas =====
export const STATUS_ENTRADA = { rascunho: 'Para terminar', confirmada: 'Concluída', cancelada: 'Cancelada' } as const;
export type StatusEntrada = keyof typeof STATUS_ENTRADA;

export interface EntradaLinha {
  id: number;
  data: string;
  fornecedor: string | null;
  numeroDocumento: string | null;
  pecas: number;
  totalCentavos: number;
  status: StatusEntrada;
}
export interface ItemEntrada {
  variacaoId: number;
  quantidade: number;
  custoCentavos: number;
}
/** As contas a pagar como a pessoa montou, para a entrada que fica para terminar depois. */
export interface ContasGuardadas {
  vezes: number;
  primeiroVencimento: string;
  /** null = divididas pelo programa. */
  parcelas: ParcelaCompra[] | null;
}
export interface EntradaParaSalvar {
  id?: number | null;
  fornecedorId?: number | null;
  numeroDocumento?: string | null;
  data: string;
  freteCentavos: number;
  descontoCentavos: number;
  observacao?: string | null;
  itens: ItemEntrada[];
  /** Só enquanto não foi concluída. null = sem contas a pagar. */
  contas?: ContasGuardadas | null;
}
export interface ParcelaCompra {
  vencimento: string;
  valorCentavos: number;
}
export interface EntradaCompleta {
  id: number;
  status: StatusEntrada;
  data: string;
  fornecedorId: number | null;
  fornecedor: string | null;
  numeroDocumento: string | null;
  freteCentavos: number;
  descontoCentavos: number;
  totalCentavos: number;
  observacao: string | null;
  confirmadaEm: string | null;
  canceladaEm: string | null;
  motivoCancelamento: string | null;
  contasGuardadas: ContasGuardadas | null;
  itens: (ItemEntrada & { produtoId: number; produtoNome: string; corNome: string; tamanhoNome: string; descricao: string })[];
  contas: { id: number; parcela: number; vencimento: string; valorCentavos: number; status: 'aberta' | 'paga' | 'cancelada' }[];
}

// ===== Ajustes =====
/** Motivos que só tiram peça. Correção e outro podem somar ou tirar. */
export const MOTIVOS_SO_SAIDA: readonly MotivoAjuste[] = ['perda', 'defeito', 'furto', 'brinde', 'uso_proprio'];
export interface NovoAjuste {
  motivo: MotivoAjuste;
  sentido: 'entrada' | 'saida';
  observacao?: string | null;
  itens: { variacaoId: number; quantidade: number }[];
}
export interface AjusteLinha {
  id: number;
  criadoEm: string;
  descricao: string;
  quantidade: number;
  motivo: string;
  observacao: string | null;
  custoTotalCentavos: number;
  desfeito: boolean;
}

// ===== Remarcação =====
export type RegraRemarcacao =
  | { tipo: 'percentual'; /** 1000 = 10% */ pontos: number; sentido: 'desconto' | 'aumento' }
  | { tipo: 'valor'; centavos: number; sentido: 'desconto' | 'aumento' }
  | { tipo: 'preco_fixo'; centavos: number }
  | { tipo: 'encerrar' };
export interface PedidoRemarcacao {
  produtoIds: number[];
  /** promocao: guarda o preço normal e mostra "de/por". definitivo: troca o preço normal. */
  modo: 'promocao' | 'definitivo';
  regra: RegraRemarcacao;
  arredondamento: Arredondamento;
}
export interface LinhaRemarcacao {
  produtoId: number;
  nome: string;
  referencia: string | null;
  custoCentavos: number;
  /** Preço normal, de tabela. */
  precoTabelaCentavos: number;
  precoAtualCentavos: number;
  /** null = não muda; o motivo está em aviso. */
  precoNovoCentavos: number | null;
  aviso: string | null;
}
export interface PrecoConferido {
  produtoId: number;
  precoAtualCentavos: number;
  precoNovoCentavos: number;
}

// ===== Etiquetas =====
export interface ModeloEtiqueta {
  id: number;
  nome: string;
  /** termica: cada página do PDF é uma fileira do rolo. folha: A4. */
  tipo: 'termica' | 'folha';
  larguraMm: number;
  alturaMm: number;
  colunas: number;
  /** Só na folha; na térmica é 1. */
  linhas: number;
  margemEsquerdaMm: number;
  margemSuperiorMm: number;
  espacoHorizontalMm: number;
  espacoVerticalMm: number;
}
export interface PecaEtiqueta {
  /** miniatura vem sempre nula aqui. */
  peca: Peca;
  quantidade: number;
}
export interface PedidoSugestao {
  entradaId?: number;
  produtoId?: number;
  /** Todas as peças com estoque, ou só as da categoria e da marca. */
  todas?: { categoriaId?: number | null; marcaId?: number | null };
}
export interface PedidoEtiquetas {
  modeloId: number;
  itens: { variacaoId: number; quantidade: number }[];
  /** Na folha, em qual etiqueta começar (1 = a primeira), para aproveitar folha já usada. */
  posicaoInicial: number;
  mostrarPreco: boolean;
  mostrarLoja: boolean;
  destino: 'abrir' | 'salvar';
  /** Quando o pedido não cabe num arquivo só: entra no nome do arquivo. */
  parte?: number;
}
export const MAXIMO_ETIQUETAS = 3000;
/** No rolo cada fileira é uma página, e o PDF demora cada vez mais: arquivos menores saem bem mais depressa. */
export const MAXIMO_FILEIRAS_ROLO = 1000;

// ===== Importação =====
export const COLUNAS_PLANILHA = {
  produto: 'Produto',
  referencia: 'Referência',
  categoria: 'Categoria',
  marca: 'Marca',
  colecao: 'Coleção',
  fornecedor: 'Fornecedor',
  tamanho: 'Tamanho',
  cor: 'Cor',
  quantidade: 'Quantidade',
  custo: 'Custo',
  preco: 'Preço',
  codigo: 'Código de barras',
  minimo: 'Estoque mínimo',
} as const;
export type ColunaPlanilha = keyof typeof COLUNAS_PLANILHA;
/** Uma linha como veio da planilha, tudo em texto. */
export interface LinhaPlanilha {
  /** Número da linha no Excel, para a pessoa achar. */
  numero: number;
  celulas: Partial<Record<ColunaPlanilha, string>>;
}
export interface PlanilhaLida {
  nomeArquivo: string;
  linhas: LinhaPlanilha[];
  colunasIgnoradas: string[];
}
export interface PedidoImportacao {
  nomeArquivo: string;
  linhas: LinhaPlanilha[];
  /** Deixa de fora as peças que já têm movimentação, em vez de recusar a planilha. */
  pularExistentes: boolean;
}
export interface ResumoImportacao {
  produtosNovos: number;
  variacoesNovas: number;
  pecas: number;
  custoTotalCentavos: number;
  puladas: number;
}
export interface LinhaConferida {
  numero: number;
  produto: string;
  tamanho: string;
  cor: string;
  quantidade: number;
  custoCentavos: number;
  precoCentavos: number;
  erros: string[];
  avisos: string[];
  pulada: boolean;
}
export interface PreviaImportacao {
  linhas: LinhaConferida[];
  comErro: number;
  resumo: ResumoImportacao;
  /** Cadastros que ainda não existem e serão criados. */
  novos: { rotulo: string; nomes: string[] }[];
  /** Quando esta mesma planilha já foi importada. */
  jaImportadaEm: string | null;
}
