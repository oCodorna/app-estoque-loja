import type { Operacao } from '../../compartilhado/contrato';

export interface ContratoRelatorios {
  /** Resumo do dia, avisos e, na loja nova, por onde começar. */
  'relatorios.painel.ler': Operacao<undefined, Painel>;
  /** Listas para os filtros. Traz também os inativos, que continuam no histórico. */
  'relatorios.filtros.listar': Operacao<undefined, ListasFiltro>;
  'relatorios.relatorio.gerar': Operacao<{ id: IdRelatorio; filtros?: Filtros }, Relatorio>;
  /** Pergunta onde salvar. Devolve o nome do arquivo, ou null se a pessoa cancelou. */
  'relatorios.relatorio.exportar': Operacao<
    { id: IdRelatorio; filtros?: Filtros; formato: 'excel' | 'pdf' },
    { nome: string } | null
  >;
  /** Abre o último arquivo exportado, no programa padrão do computador. */
  'relatorios.relatorio.abrirExportado': Operacao<undefined, null>;
}

// ===== Filtros =====
export const PERIODOS = {
  hoje: 'Hoje',
  semana: 'Esta semana',
  mes: 'Este mês',
  mes_passado: 'Mês passado',
  escolher: 'Escolher datas',
} as const;
export type TipoPeriodo = keyof typeof PERIODOS;

export interface Filtros {
  periodo?: TipoPeriodo;
  /** Só com periodo "escolher". */
  inicio?: string;
  fim?: string;
  /** Uma das opções de "agrupar" ou "situacao" do catálogo. Sem informar, a primeira. */
  agrupar?: string;
  situacao?: string;
  /** Janela em dias (peça parada, vendas da reposição). */
  dias?: number;
  /** Reposição: por quantos dias a compra deve durar. */
  cobrir?: number;
  busca?: string;
  categoriaId?: number;
  marcaId?: number;
  colecaoId?: number;
  fornecedorId?: number;
  vendedorId?: number;
}
export type FiltroLista = 'categoriaId' | 'marcaId' | 'colecaoId' | 'fornecedorId' | 'vendedorId';
export const ROTULO_FILTRO: Record<FiltroLista, string> = {
  categoriaId: 'Categoria',
  marcaId: 'Marca',
  colecaoId: 'Coleção',
  fornecedorId: 'Fornecedor',
  vendedorId: 'Vendedor',
};
export type ListasFiltro = Record<FiltroLista, { id: number; nome: string }[]>;

// ===== Catálogo =====
interface Opcao {
  valor: string;
  rotulo: string;
}
export interface DefinicaoRelatorio {
  grupo: 'Vendas' | 'Estoque' | 'Dinheiro';
  titulo: string;
  /** Uma frase: o que o relatório responde. */
  descricao: string;
  periodo?: boolean;
  listas?: readonly FiltroLista[];
  busca?: string;
  agrupar?: readonly Opcao[];
  situacao?: readonly Opcao[];
  /** Sem padrao: usa o das configurações da loja. */
  dias?: { rotulo: string; padrao?: number };
  cobrir?: { rotulo: string; padrao: number };
  /** Tela onde a pessoa resolve o que o relatório mostra. */
  acao?: { rotulo: string; caminho: string };
}

const DO_PRODUTO = ['categoriaId', 'marcaId', 'colecaoId'] as const;
const BUSCA_PRODUTO = 'Nome ou referência';

export const RELATORIOS = {
  'vendas-periodo': {
    grupo: 'Vendas',
    titulo: 'Vendas por dia, semana ou mês',
    descricao: 'Quanto a loja vendeu em cada dia, semana ou mês, e o ticket médio.',
    periodo: true,
    listas: ['vendedorId', ...DO_PRODUTO],
    agrupar: [
      { valor: 'dia', rotulo: 'Dia' },
      { valor: 'semana', rotulo: 'Semana (segunda a domingo)' },
      { valor: 'mes', rotulo: 'Mês' },
    ],
  },
  'vendas-por': {
    grupo: 'Vendas',
    titulo: 'Vendas por categoria, marca, tamanho…',
    descricao: 'Que tipo de peça vende mais: por categoria, marca, coleção, tamanho, cor ou vendedor.',
    periodo: true,
    listas: ['vendedorId', ...DO_PRODUTO],
    agrupar: [
      { valor: 'categoria', rotulo: 'Categoria' },
      { valor: 'marca', rotulo: 'Marca' },
      { valor: 'colecao', rotulo: 'Coleção' },
      { valor: 'tamanho', rotulo: 'Tamanho' },
      { valor: 'cor', rotulo: 'Cor' },
      { valor: 'vendedor', rotulo: 'Vendedor' },
    ],
  },
  'vendas-formas': {
    grupo: 'Vendas',
    titulo: 'Vendas por forma de pagamento',
    descricao: 'Como os clientes pagaram: dinheiro, Pix, cartão, fiado…',
    periodo: true,
    listas: ['vendedorId'],
  },
  'mais-vendidos': {
    grupo: 'Vendas',
    titulo: 'Mais e menos vendidos',
    descricao: 'Os produtos que mais saem e os que quase não saem.',
    periodo: true,
    listas: DO_PRODUTO,
    busca: BUSCA_PRODUTO,
    situacao: [
      { valor: 'mais', rotulo: 'Mais vendidos primeiro' },
      { valor: 'menos', rotulo: 'Menos vendidos primeiro' },
    ],
    agrupar: [
      { valor: 'produto', rotulo: 'Produto' },
      { valor: 'peca', rotulo: 'Produto, cor e tamanho' },
    ],
  },
  'curva-abc': {
    grupo: 'Vendas',
    titulo: 'Produtos mais importantes (curva ABC)',
    descricao: 'Separa os poucos produtos que trazem a maior parte do dinheiro dos muitos que trazem pouco.',
    periodo: true,
    listas: DO_PRODUTO,
  },
  'estoque-posicao': {
    grupo: 'Estoque',
    titulo: 'Estoque atual e valor',
    descricao: 'O que há no estoque agora e quanto vale, a custo e a preço de venda.',
    listas: [...DO_PRODUTO, 'fornecedorId'],
    busca: BUSCA_PRODUTO,
    situacao: [
      { valor: 'com_estoque', rotulo: 'Com estoque' },
      { valor: 'baixo', rotulo: 'Abaixo do mínimo' },
      { valor: 'zerado', rotulo: 'Sem estoque' },
      { valor: 'todos', rotulo: 'Todas as peças' },
    ],
    agrupar: [
      { valor: 'peca', rotulo: 'Produto, cor e tamanho' },
      { valor: 'produto', rotulo: 'Produto' },
      { valor: 'categoria', rotulo: 'Categoria' },
      { valor: 'marca', rotulo: 'Marca' },
      { valor: 'colecao', rotulo: 'Coleção' },
      { valor: 'tamanho', rotulo: 'Tamanho' },
      { valor: 'cor', rotulo: 'Cor' },
      { valor: 'fornecedor', rotulo: 'Fornecedor' },
    ],
    acao: { rotulo: 'Ir para Entrada de mercadoria', caminho: '/estoque/entradas' },
  },
  'pecas-paradas': {
    grupo: 'Estoque',
    titulo: 'Peças paradas',
    descricao: 'O que está na loja há muito tempo sem vender. Bom para escolher o que vai para a liquidação.',
    listas: [...DO_PRODUTO, 'fornecedorId'],
    busca: BUSCA_PRODUTO,
    dias: { rotulo: 'Sem vender há (dias)' },
    agrupar: [
      { valor: 'produto', rotulo: 'Produto' },
      { valor: 'peca', rotulo: 'Produto, cor e tamanho' },
    ],
    acao: { rotulo: 'Ir para Remarcar preços', caminho: '/estoque/remarcacao' },
  },
  'grade-furada': {
    grupo: 'Estoque',
    titulo: 'Grade furada',
    descricao: 'Produto que está vendendo, mas ficou sem algum tamanho.',
    listas: [...DO_PRODUTO, 'fornecedorId'],
    busca: BUSCA_PRODUTO,
    dias: { rotulo: 'Vendeu nos últimos (dias)', padrao: 60 },
    acao: { rotulo: 'Ir para Entrada de mercadoria', caminho: '/estoque/entradas' },
  },
  reposicao: {
    grupo: 'Estoque',
    titulo: 'Sugestão de compra',
    descricao: 'Quantas peças comprar de cada tamanho e cor, pelo que vendeu nos últimos dias.',
    listas: ['fornecedorId', ...DO_PRODUTO],
    busca: BUSCA_PRODUTO,
    dias: { rotulo: 'Olhar as vendas dos últimos (dias)', padrao: 30 },
    cobrir: { rotulo: 'Comprar para durar (dias)', padrao: 30 },
    acao: { rotulo: 'Ir para Entrada de mercadoria', caminho: '/estoque/entradas' },
  },
  resultado: {
    grupo: 'Dinheiro',
    titulo: 'Resultado do período',
    descricao: 'O que sobrou: vendas, menos o custo das peças vendidas, menos as despesas da loja.',
    periodo: true,
  },
  lucro: {
    grupo: 'Dinheiro',
    titulo: 'Lucro por produto ou categoria',
    descricao: 'Quanto cada produto ou categoria deixou de lucro, antes das despesas da loja.',
    periodo: true,
    listas: DO_PRODUTO,
    busca: BUSCA_PRODUTO,
    agrupar: [
      { valor: 'produto', rotulo: 'Produto' },
      { valor: 'categoria', rotulo: 'Categoria' },
      { valor: 'marca', rotulo: 'Marca' },
      { valor: 'colecao', rotulo: 'Coleção' },
    ],
  },
  caixas: {
    grupo: 'Dinheiro',
    titulo: 'Caixas',
    descricao: 'Cada caixa aberto no período: o que entrou, o que saiu e se a contagem bateu.',
    periodo: true,
    acao: { rotulo: 'Ir para Caixa do dia', caminho: '/vendas/caixa' },
  },
  fiado: {
    grupo: 'Dinheiro',
    titulo: 'Fiado a receber',
    descricao: 'Quem está devendo para a loja, quanto e há quantos dias está atrasado.',
    busca: 'Nome do cliente',
    situacao: [
      { valor: 'aberto', rotulo: 'Tudo que falta receber' },
      { valor: 'atrasado', rotulo: 'Só o atrasado' },
    ],
    agrupar: [
      { valor: 'cliente', rotulo: 'Cliente' },
      { valor: 'parcela', rotulo: 'Parcela' },
    ],
    acao: { rotulo: 'Ir para Fiado', caminho: '/rotinas/fiado' },
  },
  contas: {
    grupo: 'Dinheiro',
    titulo: 'Contas a pagar',
    descricao: 'As contas da loja: o que está vencido, o que vence logo e o que já foi pago.',
    // O período só vale para "pagas"; as em aberto aparecem todas.
    periodo: true,
    busca: 'Descrição ou fornecedor',
    situacao: [
      { valor: 'aberto', rotulo: 'Todas em aberto' },
      { valor: 'semana', rotulo: 'Vencidas e dos próximos 7 dias' },
      { valor: 'atrasado', rotulo: 'Só as vencidas' },
      { valor: 'pagas', rotulo: 'Pagas no período' },
    ],
    acao: { rotulo: 'Ir para Contas a pagar', caminho: '/rotinas/contas' },
  },
  condicionais: {
    grupo: 'Dinheiro',
    titulo: 'Condicionais em aberto',
    descricao: 'Peças que estão com clientes para provar em casa, e quem passou do prazo.',
    busca: 'Nome do cliente',
    situacao: [
      { valor: 'aberto', rotulo: 'Todas em aberto' },
      { valor: 'atrasado', rotulo: 'Só as atrasadas' },
    ],
    acao: { rotulo: 'Ir para Condicional', caminho: '/rotinas/condicional' },
  },
} as const satisfies Record<string, DefinicaoRelatorio>;
export type IdRelatorio = keyof typeof RELATORIOS;
export const definicao = (id: IdRelatorio): DefinicaoRelatorio => RELATORIOS[id];
/** O filtro de período aparece e vale? */
export const usaPeriodo = (id: IdRelatorio, filtros: Filtros): boolean =>
  definicao(id).periodo === true && (id !== 'contas' || filtros.situacao === 'pagas');

// ===== Resultado =====
/** dinheiro em centavos; percentual em fração (0,25 = 25%); dia e momento como no banco. */
export type TipoValor = 'texto' | 'inteiro' | 'dinheiro' | 'percentual' | 'dia' | 'momento';
export type Valor = string | number | null;

export interface Coluna {
  chave: string;
  titulo: string;
  tipo: TipoValor;
  /** O que o número quer dizer, em uma frase. */
  significado?: string;
}
export interface Linha {
  valores: Record<string, Valor>;
  /** subtotal: linha em destaque. informativo: não entra na conta. */
  estilo?: 'subtotal' | 'informativo';
}
export interface NumeroResumo {
  rotulo: string;
  valor: Valor;
  tipo: TipoValor;
  significado: string;
}
export interface Grafico {
  titulo: string;
  /** colunas: passagem do tempo. barras: comparação entre nomes. */
  forma: 'colunas' | 'barras';
  tipo: 'dinheiro' | 'inteiro';
  pontos: { rotulo: string; valor: number }[];
}
export interface Relatorio {
  id: IdRelatorio;
  titulo: string;
  descricao: string;
  geradoEm: string;
  periodo: { inicio: string; fim: string } | null;
  /** Filtros usados, prontos para mostrar. */
  filtros: { rotulo: string; valor: string }[];
  resumo: NumeroResumo[];
  colunas: Coluna[];
  linhas: Linha[];
  total: Record<string, Valor> | null;
  grafico: Grafico | null;
  /** O que a pessoa precisa saber para não se enganar com os números. */
  avisos: string[];
}

// ===== Painel =====
export interface Comparacao {
  valorCentavos: number;
  anteriorCentavos: number;
  /** null quando não havia venda antes para comparar. */
  variacao: number | null;
  /** "na quarta da semana passada, até esta hora" */
  comparadoCom: string;
}
export type TipoAlerta =
  | 'backup'
  | 'caixa'
  | 'fiado'
  | 'contas'
  | 'condicional'
  | 'estoque_baixo'
  | 'grade_furada'
  | 'pecas_paradas';
export interface Alerta {
  tipo: TipoAlerta;
  nivel: 'erro' | 'atencao';
  titulo: string;
  detalhe: string;
  destino: string;
}
export interface PassoInicial {
  titulo: string;
  detalhe: string;
  destino: string;
  feito: boolean;
}
export interface Painel {
  loja: string;
  hoje: string;
  /** Preenchido até a primeira venda. */
  primeirosPassos: PassoInicial[] | null;
  vendasHoje: Comparacao;
  vendasMes: Comparacao;
  numeroVendasHoje: number;
  numeroVendasMes: number;
  lucroHojeCentavos: number;
  lucroMesCentavos: number;
  margemMes: number | null;
  ticketMesCentavos: number | null;
  caixa: { abertoEm: string; dinheiroCentavos: number; outrasFormasCentavos: number } | null;
  alertas: Alerta[];
  ultimosDias: Grafico;
}
