import type { Operacao } from '../../compartilhado/contrato';
import type { FormaPagamento } from '../../compartilhado/dominio';
import type { ItemLista } from '../comum/contrato';

/**
 * Módulo C: condicional, fiado, contas a pagar e balanço.
 *
 * `pedido` é um código que a tela cria ao abrir o formulário. Se o mesmo pedido chegar duas vezes (clique duplo,
 * Enter repetido), a segunda vez só devolve o resultado da primeira, sem gravar de novo.
 */
export interface ContratoRotinas {
  'rotinas.condicional.listar': Operacao<{ situacao: 'abertas' | 'todas' }, CondicionalResumo[]>;
  'rotinas.condicional.obter': Operacao<{ id: number }, Condicional>;
  'rotinas.condicional.criar': Operacao<NovaCondicional, number>;
  /** Acerto parcial ou total: o que voltou, o que foi vendido e, se sobrar peça com o cliente, o novo prazo. */
  'rotinas.condicional.acertar': Operacao<AcertoCondicional, ResultadoAcerto>;
  'rotinas.condicional.mudarPrazo': Operacao<{ id: number; retornoPrevisto: string }, null>;
  /** Só antes de vender alguma peça: tudo que está com o cliente volta para a loja. */
  'rotinas.condicional.cancelar': Operacao<{ id: number }, { reativados: string[] }>;
  /** Devolve o caminho do PDF, ou null se a pessoa desistiu de salvar. */
  'rotinas.condicional.comprovante': Operacao<{ id: number }, string | null>;

  'rotinas.fiado.devedores': Operacao<{ incluirQuitados?: boolean }, Devedor[]>;
  'rotinas.fiado.ficha': Operacao<{ clienteId: number }, FichaFiado>;
  'rotinas.fiado.receber': Operacao<NovoRecebimento, { recebimentoId: number; trocoCentavos: number }>;
  'rotinas.fiado.estornar': Operacao<{ recebimentoId: number; motivo: string }, null>;
  /** A primeira parcela escolhida vence no dia informado; as outras, nos meses seguintes. */
  'rotinas.fiado.renegociar': Operacao<
    { pedido: string; clienteId: number; parcelaIds: number[]; primeiroVencimento: string; motivo?: string | null },
    null
  >;
  /** Dá baixa sem receber: dívida perdoada, perdida ou lançada errada. */
  'rotinas.fiado.perdoar': Operacao<{ clienteId: number; parcelaIds: number[]; motivo: string }, null>;
  /** Dívida que já existia no caderno, sem venda no programa. */
  'rotinas.fiado.lancarDivida': Operacao<
    {
      pedido: string;
      clienteId: number;
      valorCentavos: number;
      parcelas: number;
      primeiroVencimento: string;
      observacao?: string | null;
    },
    number
  >;
  'rotinas.fiado.recibo': Operacao<{ recebimentoId: number }, string | null>;
  'rotinas.fiado.carne': Operacao<{ crediarioId: number }, string | null>;

  /** Cria as contas das despesas fixas deste mês e do próximo. Pode chamar à vontade: não duplica. */
  'rotinas.contas.gerarFixas': Operacao<undefined, number>;
  'rotinas.contas.listar': Operacao<{ visao: VisaoContas; categoriaId?: number | null }, Conta[]>;
  'rotinas.contas.resumo': Operacao<undefined, ResumoContas>;
  'rotinas.contas.obter': Operacao<{ id: number }, ContaDetalhe>;
  /** Conta avulsa ou parcelada. valorCentavos é o total; as parcelas somam exatamente esse valor. */
  'rotinas.contas.criar': Operacao<NovaConta, number[]>;
  'rotinas.contas.alterar': Operacao<AlteracaoConta, null>;
  'rotinas.contas.cancelar': Operacao<{ id: number; motivo: string }, null>;
  'rotinas.contas.pagar': Operacao<PagamentoConta, null>;
  /** Desfaz todos os pagamentos da conta, que volta a ficar em aberto. */
  'rotinas.contas.estornar': Operacao<{ id: number }, null>;
  'rotinas.contas.categorias': Operacao<undefined, ItemLista[]>;
  'rotinas.contas.salvarCategoria': Operacao<{ nome: string }, number>;
  'rotinas.contas.fixas': Operacao<undefined, DespesaFixa[]>;
  'rotinas.contas.salvarFixa': Operacao<DadosDespesaFixa, number>;
  'rotinas.contas.definirFixaAtiva': Operacao<{ id: number; ativa: boolean }, null>;

  'rotinas.balanco.listar': Operacao<undefined, BalancoResumo[]>;
  'rotinas.balanco.filtros': Operacao<undefined, { categorias: ItemLista[]; marcas: ItemLista[] }>;
  'rotinas.balanco.criar': Operacao<{ categoriaId?: number | null; marcaId?: number | null }, number>;
  'rotinas.balanco.obter': Operacao<{ id: number }, Balanco>;
  /** Leitor de código de barras: soma uma peça. */
  'rotinas.balanco.contarCodigo': Operacao<{ id: number; codigo: string }, PecaContada>;
  /** Quantidade digitada: vale no lugar do que já tinha sido contado dessa peça. */
  'rotinas.balanco.definirQuantidade': Operacao<{ id: number; variacaoId: number; quantidade: number }, PecaContada>;
  /** Volta a peça para "não contada". */
  'rotinas.balanco.apagarContagem': Operacao<{ id: number; variacaoId: number }, null>;
  'rotinas.balanco.revisao': Operacao<{ id: number }, RevisaoBalanco>;
  /** conferencia vem da revisão: se algo mudou desde que a pessoa olhou, nada é aplicado. */
  'rotinas.balanco.aplicar': Operacao<{ id: number; naoContadas: 'manter' | 'zerar'; conferencia: string }, { reativados: string[] }>;
  'rotinas.balanco.cancelar': Operacao<{ id: number }, null>;
  'rotinas.balanco.relatorio': Operacao<{ id: number }, string | null>;
}

export interface Pagamento {
  forma: FormaPagamento;
  valorCentavos: number;
  parcelasCartao?: number;
  /** Dinheiro que o cliente entregou, para o troco. */
  entregueCentavos?: number | null;
}

// ===== Condicional =====
export interface CondicionalResumo {
  id: number;
  clienteNome: string;
  telefone: string | null;
  status: 'aberta' | 'encerrada' | 'cancelada';
  criadoEm: string;
  retornoPrevisto: string;
  /** 0 = no prazo (ou já encerrada). */
  diasAtraso: number;
  pecas: number;
  pecasPendentes: number;
  valorPendenteCentavos: number;
}

export interface CondicionalItem {
  id: number;
  variacaoId: number;
  descricao: string;
  codigoBarras: string;
  quantidade: number;
  devolvida: number;
  vendida: number;
  pendente: number;
  precoCentavos: number;
}

export interface Condicional extends CondicionalResumo {
  clienteId: number;
  vendedorId: number | null;
  vendedorNome: string | null;
  observacao: string | null;
  encerradaEm: string | null;
  itens: CondicionalItem[];
  vendas: { id: number; criadoEm: string; totalCentavos: number; cancelada: boolean }[];
}

export interface NovaCondicional {
  pedido: string;
  clienteId: number;
  vendedorId?: number | null;
  retornoPrevisto: string;
  observacao?: string | null;
  itens: { variacaoId: number; quantidade: number }[];
}

export interface AcertoCondicional {
  pedido: string;
  id: number;
  itens: { itemId: number; devolver: number; vender: number }[];
  /** Desconto na venda inteira. */
  descontoCentavos?: number;
  pagamentos: Pagamento[];
  fiado?: { parcelas: number; primeiroVencimento: string; ignorarLimite?: boolean };
  /** Novo prazo para o que continuar com o cliente. */
  novoRetorno?: string | null;
}

export interface ResultadoAcerto {
  vendaId: number | null;
  totalCentavos: number;
  trocoCentavos: number;
  encerrada: boolean;
  /** Produtos desativados que voltaram a aparecer porque a peça voltou. */
  reativados: string[];
}

// ===== Fiado =====
export interface Devedor {
  clienteId: number;
  nome: string;
  telefone: string | null;
  abertoCentavos: number;
  atrasadoCentavos: number;
  /** Dias da parcela mais atrasada. 0 = em dia. */
  diasAtraso: number;
  proximoVencimento: string | null;
}

export interface ParcelaFiado {
  parcelaId: number;
  crediarioId: number;
  /** null = dívida trazida do caderno. */
  vendaId: number | null;
  numero: number;
  totalParcelas: number;
  vencimento: string;
  /** Preenchido quando o vencimento foi renegociado. */
  vencimentoOriginal: string | null;
  valorCentavos: number;
  abertoCentavos: number;
  /** Quanto da parcela foi pago de verdade, sem contar desconto, devolução ou cancelamento. */
  recebidoCentavos: number;
  /** Quanto foi perdoado: o cliente deixou de dever sem pagar. */
  perdoadoCentavos: number;
  diasAtraso: number;
  /** Multa e juros sugeridos hoje. Zero quando a loja não cobra. */
  encargosCentavos: number;
}

export interface RecebimentoFiado {
  id: number;
  criadoEm: string;
  totalCentavos: number;
  jurosCentavos: number;
  descontoCentavos: number;
  formas: FormaPagamento[];
  cancelado: boolean;
  motivoCancelamento: string | null;
}

export interface FichaFiado {
  clienteId: number;
  nome: string;
  telefone: string | null;
  abertoCentavos: number;
  atrasadoCentavos: number;
  creditoCentavos: number;
  limiteCentavos: number | null;
  parcelas: ParcelaFiado[];
  recebimentos: RecebimentoFiado[];
  renegociacoes: {
    id: number;
    criadoEm: string;
    parcela: string;
    de: string;
    para: string;
    motivo: string | null;
  }[];
}

export interface NovoRecebimento {
  pedido: string;
  clienteId: number;
  /** A baixa começa pela que vence primeiro. */
  parcelaIds: number[];
  descontoCentavos?: number;
  /** Multa e juros cobrados agora. Fazem parte do valor pago. */
  jurosCentavos?: number;
  /** A soma é o valor que o cliente está pagando. Pode ser menos que a dívida. */
  pagamentos: Pagamento[];
  observacao?: string | null;
}

// ===== Contas a pagar =====
export const VISOES_CONTAS = {
  atrasadas: 'Atrasadas',
  semana: 'Próximos 7 dias',
  mes: 'Este mês',
  abertas: 'Todas em aberto',
  pagas: 'Já pagas',
  canceladas: 'Canceladas',
} as const;
export type VisaoContas = keyof typeof VISOES_CONTAS;

export interface Conta {
  id: number;
  descricao: string;
  categoriaId: number | null;
  categoriaNome: string | null;
  fornecedorId: number | null;
  fornecedorNome: string | null;
  numeroDocumento: string | null;
  parcela: number;
  totalParcelas: number;
  fixa: boolean;
  vencimento: string;
  valorCentavos: number;
  jurosCentavos: number;
  descontoCentavos: number;
  pagoCentavos: number;
  /** O que falta pagar. */
  abertoCentavos: number;
  status: 'aberta' | 'paga' | 'cancelada';
  diasAtraso: number;
  pagaEm: string | null;
}

export interface ContaDetalhe extends Conta {
  observacao: string | null;
  motivoCancelamento: string | null;
  pagamentos: {
    id: number;
    criadoEm: string;
    forma: FormaPagamento;
    /** Negativo = pagamento desfeito. */
    valorCentavos: number;
    noCaixa: boolean;
  }[];
}

export interface TotalContas {
  quantidade: number;
  totalCentavos: number;
}

export interface ResumoContas {
  atrasadas: TotalContas;
  semana: TotalContas;
  mes: TotalContas;
  abertas: TotalContas;
  /** Do que está em aberto, da maior para a menor. */
  porCategoria: (TotalContas & { categoriaId: number | null; nome: string })[];
}

export interface NovaConta {
  pedido: string;
  descricao: string;
  valorCentavos: number;
  parcelas: number;
  primeiroVencimento: string;
  categoriaId?: number | null;
  fornecedorId?: number | null;
  numeroDocumento?: string | null;
  observacao?: string | null;
}

export interface AlteracaoConta {
  id: number;
  descricao: string;
  /** Só muda enquanto não houver pagamento. */
  valorCentavos: number;
  vencimento: string;
  categoriaId?: number | null;
  fornecedorId?: number | null;
  numeroDocumento?: string | null;
  observacao?: string | null;
}

export interface PagamentoConta {
  pedido: string;
  id: number;
  valorCentavos: number;
  jurosCentavos?: number;
  descontoCentavos?: number;
  forma: FormaPagamento;
  /** true = saiu do caixa da loja; false = pago pelo banco ou com dinheiro de fora. */
  doCaixa: boolean;
}

export interface DespesaFixa {
  id: number;
  descricao: string;
  valorCentavos: number;
  diaVencimento: number;
  categoriaId: number | null;
  categoriaNome: string | null;
  fornecedorId: number | null;
  ativa: boolean;
}

export interface DadosDespesaFixa {
  pedido: string;
  id?: number | null;
  descricao: string;
  valorCentavos: number;
  diaVencimento: number;
  categoriaId?: number | null;
  fornecedorId?: number | null;
  /** Só ao criar: a primeira conta é deste mês ou do próximo. */
  comecarNoProximoMes?: boolean;
}

// ===== Balanço =====
export interface BalancoResumo {
  id: number;
  descricao: string;
  status: 'em_andamento' | 'concluido' | 'cancelado';
  criadoEm: string;
  concluidoEm: string | null;
  pecasContadas: number;
}

export interface PecaContada {
  variacaoId: number;
  descricao: string;
  codigoBarras: string;
  quantidade: number;
  contadoEm: string;
  /** O estoque mudou no meio da contagem desta peça (venda, entrada...): precisa contar de novo. */
  recontar: boolean;
}

export interface Balanco extends BalancoResumo {
  modelosContados: number;
  /** Tamanhos e cores com estoque no sistema que ainda não foram contados. */
  naoContados: number;
  /** Da contagem mais recente para a mais antiga. */
  contagens: PecaContada[];
}

export interface LinhaRevisao {
  variacaoId: number;
  descricao: string;
  codigoBarras: string;
  /** Saldo na loja quando a peça foi contada (para a não contada, o de agora). */
  sistema: number;
  contada: number;
  diferenca: number;
  emCondicional: number;
  custoCentavos: number;
  precoCentavos: number;
}

export interface RevisaoBalanco extends BalancoResumo {
  /** Tamanhos e cores com contagem gravada, inclusive os que precisam contar de novo. */
  modelosContados: number;
  /** Contadas com quantidade diferente do sistema. */
  diferencas: LinhaRevisao[];
  /** Quantos tamanhos e cores bateram certinho. */
  certas: number;
  /** O estoque mudou depois da última leitura (ou do começo, se não foi lida): só se acerta contando de novo. */
  recontar: LinhaRevisao[];
  naoContadas: LinhaRevisao[];
  /** Balanço concluído em que o não contado foi zerado. */
  zerouNaoContadas: boolean;
  sobra: { pecas: number; custoCentavos: number; vendaCentavos: number };
  falta: { pecas: number; custoCentavos: number; vendaCentavos: number };
  conferencia: string;
}
