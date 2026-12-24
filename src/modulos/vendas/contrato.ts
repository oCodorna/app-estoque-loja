import type { Operacao } from '../../compartilhado/contrato';
import type { FormaPagamento, TipoLancamento } from '../../compartilhado/dominio';
import type { CorLista, ItemLista, Peca } from '../comum/contrato';

/** Módulo B: venda, pagamentos, troca, clientes, vendedores e caixa do dia. */
export interface ContratoVendas {
  /** Tamanhos e cores de um modelo, para escolher na grade. */
  'vendas.pecas.grade': Operacao<{ produtoId: number }, GradeProduto>;
  /** Preço e saldo de agora. Peça que não vende mais não volta na lista. */
  'vendas.pecas.conferir': Operacao<{ variacaoIds: number[] }, Peca[]>;

  'vendas.venda.registrar': Operacao<NovaVendaTela, VendaFeita>;
  'vendas.feitas.listar': Operacao<FiltroVendas, ListaVendas>;
  'vendas.feitas.obter': Operacao<{ vendaId: number }, VendaDetalhe>;
  'vendas.feitas.cancelar': Operacao<
    {
      vendaId: number;
      motivo: string;
      /** Obrigatório quando o cliente já pagou parte do fiado: como o valor volta para ele. */
      devolverFiadoPagoEm?: DestinoFiadoPago | null;
    },
    Reativados
  >;
  /** Monta o PDF e abre no leitor do computador, de onde a pessoa imprime. */
  'vendas.feitas.comprovante': Operacao<{ vendaId: number; formato: FormatoPapel }, null>;

  'vendas.trocas.listar': Operacao<{ de: string; ate: string }, DevolucaoResumo[]>;
  'vendas.trocas.obter': Operacao<{ devolucaoId: number }, DevolucaoDetalhe>;
  'vendas.trocas.registrar': Operacao<NovaTroca, TrocaFeita>;
  'vendas.trocas.cancelar': Operacao<{ devolucaoId: number; motivo: string }, Reativados>;
  'vendas.trocas.comprovante': Operacao<{ devolucaoId: number; formato: FormatoPapel }, null>;

  'vendas.clientes.listar': Operacao<{ incluirInativos?: boolean }, ClienteLista[]>;
  'vendas.clientes.obter': Operacao<{ id: number }, ClienteDetalhe>;
  /** Sem id cria; com id altera. Devolve o id. */
  'vendas.clientes.salvar': Operacao<DadosCliente, number>;
  'vendas.clientes.definirAtivo': Operacao<{ id: number; ativo: boolean }, null>;

  'vendas.vendedores.listar': Operacao<{ incluirInativos?: boolean }, VendedorLista[]>;
  'vendas.vendedores.salvar': Operacao<
    { id?: number | null; nome: string; telefone?: string | null; comissaoPontos: number },
    number
  >;
  'vendas.vendedores.definirAtivo': Operacao<{ id: number; ativo: boolean }, null>;

  'vendas.caixa.situacao': Operacao<undefined, SituacaoCaixa>;
  'vendas.caixa.abrir': Operacao<{ trocoInicialCentavos: number }, number>;
  'vendas.caixa.lancar': Operacao<
    { tipo: 'sangria' | 'suprimento'; valorCentavos: number; descricao: string },
    number
  >;
  'vendas.caixa.fechar': Operacao<
    {
      /** O caixa que a pessoa está vendo, para não fechar outro por engano. */
      caixaId: number;
      contado: Partial<Record<FormaPagamento, number>>;
      observacao?: string | null;
      confirmacoes?: Confirmacao[];
    },
    number
  >;
  'vendas.caixa.listar': Operacao<{ de: string; ate: string }, CaixaResumo[]>;
  'vendas.caixa.obter': Operacao<{ caixaId: number }, CaixaDetalhe>;
  'vendas.caixa.resumo': Operacao<{ caixaId: number; formato: FormatoPapel }, null>;
}

export type FormatoPapel = 'cupom' | 'a4';
export type DestinoFiadoPago = 'credito' | 'dinheiro' | 'pix';

/**
 * Situações que o programa só aceita se a pessoa confirmar. O serviço recusa com campo "confirmar:<nome>";
 * a tela pergunta e manda de novo com o nome nesta lista.
 */
export type Confirmacao = 'sem_saldo' | 'desconto' | 'limite_fiado' | 'prazo_troca' | 'diferenca_caixa';
export const PREFIXO_CONFIRMAR = 'confirmar:';

export interface GradeProduto {
  produtoNome: string;
  tamanhos: ItemLista[];
  cores: CorLista[];
  pecas: Peca[];
}

/** Formas aceitas no balcão, na ordem em que aparecem na tela. */
export const FORMAS_VENDA = ['dinheiro', 'pix', 'debito', 'credito', 'crediario', 'credito_loja'] as const;
export type FormaVenda = (typeof FORMAS_VENDA)[number];

export interface PagamentoTela {
  forma: FormaVenda;
  valorCentavos: number;
  parcelasCartao?: number;
  entregueCentavos?: number | null;
}
export interface FiadoTela {
  parcelas: number;
  primeiroVencimento: string;
}

export interface NovaVendaTela {
  /** Criada uma vez por venda na tela. A mesma chave nunca grava duas vendas. */
  chave: string;
  clienteId?: number | null;
  vendedorId?: number | null;
  itens: {
    variacaoId: number;
    quantidade: number;
    /** O preço que a pessoa viu. Se mudou no cadastro, a venda é recusada para conferir. */
    precoUnitarioCentavos: number;
    descontoCentavos: number;
  }[];
  descontoCentavos: number;
  pagamentos: PagamentoTela[];
  fiado?: FiadoTela | null;
  observacao?: string | null;
  confirmacoes?: Confirmacao[];
}
export interface VendaFeita {
  vendaId: number;
  totalCentavos: number;
  trocoCentavos: number;
}

export type SituacaoVenda = 'concluida' | 'cancelada';

export interface FiltroVendas {
  de: string;
  ate: string;
  /** Número da venda, nome do cliente, nome da peça ou código de barras. */
  texto?: string;
  vendedorId?: number | null;
  clienteId?: number | null;
  forma?: FormaPagamento | null;
  situacao?: SituacaoVenda | null;
}
export interface VendaResumo {
  id: number;
  criadoEm: string;
  clienteNome: string | null;
  vendedorNome: string | null;
  pecas: number;
  totalCentavos: number;
  formas: FormaPagamento[];
  situacao: SituacaoVenda;
  temDevolucao: boolean;
}
export interface ListaVendas {
  vendas: VendaResumo[];
  /** Só vendas válidas, contando também as que passaram do limite da lista. */
  quantidade: number;
  /** Sem o que foi pago com peça devolvida: esse valor já está na venda original. */
  totalCentavos: number;
  /** Verdadeiro se há mais vendas do que as mostradas. */
  cortada: boolean;
}

export interface ItemVendido {
  id: number;
  variacaoId: number;
  produtoId: number;
  descricao: string;
  quantidade: number;
  precoUnitarioCentavos: number;
  descontoCentavos: number;
  /** O que o cliente pagou pelo item, já com a parte dele no desconto da venda. */
  pagoCentavos: number;
  devolvida: number;
  devolvidoCentavos: number;
}
export interface PagamentoFeito {
  forma: FormaPagamento;
  valorCentavos: number;
  parcelasCartao: number;
  entregueCentavos: number | null;
}
export interface ParcelaFiado {
  numero: number;
  vencimento: string;
  valorCentavos: number;
  abertoCentavos: number;
}
/** Produtos desativados que voltaram a aparecer porque a peça voltou. */
export interface Reativados {
  reativados: string[];
}
export interface VendaDetalhe {
  id: number;
  criadoEm: string;
  situacao: SituacaoVenda;
  canceladaEm: string | null;
  motivoCancelamento: string | null;
  clienteId: number | null;
  clienteNome: string | null;
  vendedorId: number | null;
  vendedorNome: string | null;
  condicionalId: number | null;
  subtotalCentavos: number;
  descontoCentavos: number;
  totalCentavos: number;
  trocoCentavos: number;
  observacao: string | null;
  itens: ItemVendido[];
  /** Como foi pago na hora da venda. Os estornos de um cancelamento não aparecem aqui. */
  pagamentos: PagamentoFeito[];
  parcelas: ParcelaFiado[];
  /** O que já foi recebido do fiado desta venda. */
  fiadoPagoCentavos: number;
  fiadoAbertoCentavos: number;
  /** Para devolver peça desta venda. Contam também as compras de onde ela veio, quando saiu numa troca. */
  paraDevolver: {
    /** Fiado em aberto, abatido antes de voltar qualquer valor. */
    fiadoAbertoCentavos: number;
    /** O máximo que volta em dinheiro ou crédito: o que o cliente pagou de fato, menos o já devolvido. */
    pagoCentavos: number;
  };
  /** Trocas e devoluções das peças desta venda. */
  devolucoes: DevolucaoResumo[];
  /** Se esta venda é a parte nova de uma troca, o número da troca. */
  veioDaTroca: number | null;
}

export type FormaReembolso = 'dinheiro' | 'pix' | 'debito' | 'credito';
export const FORMAS_REEMBOLSO: readonly FormaReembolso[] = ['dinheiro', 'pix', 'debito', 'credito'];

export interface NovaTroca {
  chave: string;
  vendaId: number;
  itens: { vendaItemId: number; quantidade: number; comDefeito: boolean }[];
  motivo: string;
  /** Peças que o cliente leva no lugar. Vazio = só devolução. */
  novas: { variacaoId: number; quantidade: number }[];
  /** Mesmo modelo em outro tamanho ou cor sai pelo valor pago. */
  manterValorPago: boolean;
  vendedorId?: number | null;
  /** Necessário para gerar crédito quando a venda original não tinha cliente. */
  clienteId?: number | null;
  /** O que o cliente completa, quando as peças novas valem mais. */
  pagamentos: PagamentoTela[];
  fiado?: FiadoTela | null;
  /** Para onde vai o que sobra para o cliente, depois de abater o fiado em aberto da mesma venda. */
  destinoSobra?: { tipo: 'credito' } | { tipo: 'reembolso'; forma: FormaReembolso } | null;
  /** Quanto a tela mostrou de diferença: positivo = cliente paga, negativo = volta para o cliente. */
  diferencaCentavos: number;
  confirmacoes?: Confirmacao[];
}
export interface TrocaFeita extends Reativados {
  devolucaoId: number;
  vendaNovaId: number | null;
  trocoCentavos: number;
  creditoCentavos: number;
  reembolsadoCentavos: number;
  abatidoFiadoCentavos: number;
  /** Parte que não volta, porque o fiado foi perdoado ou teve desconto. */
  naoPagoCentavos: number;
}
export interface DevolucaoResumo {
  id: number;
  criadoEm: string;
  vendaId: number | null;
  vendaNovaId: number | null;
  clienteNome: string | null;
  situacao: SituacaoVenda;
  totalCentavos: number;
  motivo: string;
}
export interface DevolucaoDetalhe extends DevolucaoResumo {
  canceladaEm: string | null;
  motivoCancelamento: string | null;
  abatidoVendaCentavos: number;
  reembolsadoCentavos: number;
  creditoCentavos: number;
  abatidoFiadoCentavos: number;
  /** Parte que não volta, porque o fiado foi perdoado ou teve desconto. */
  naoPagoCentavos: number;
  reembolsoForma: FormaPagamento | null;
  itens: { descricao: string; quantidade: number; totalCentavos: number; comDefeito: boolean }[];
  vendaNova: VendaDetalhe | null;
}

export interface ClienteLista {
  id: number;
  nome: string;
  telefone: string | null;
  documento: string | null;
  ativo: boolean;
  dividaCentavos: number;
  vencidoCentavos: number;
  creditoCentavos: number;
}
export interface DadosCliente {
  id?: number | null;
  nome: string;
  telefone?: string | null;
  documento?: string | null;
  email?: string | null;
  endereco?: string | null;
  nascimento?: string | null;
  /** null = sem limite. Zero = não pode comprar fiado sem confirmação. */
  limiteFiadoCentavos?: number | null;
  observacao?: string | null;
}
export interface ClienteDetalhe extends ClienteLista {
  email: string | null;
  endereco: string | null;
  nascimento: string | null;
  limiteFiadoCentavos: number | null;
  observacao: string | null;
  /** Compras válidas, menos o que foi devolvido. */
  compradoCentavos: number;
  compras: VendaResumo[];
  devolucoes: DevolucaoResumo[];
  parcelas: (ParcelaFiado & { id: number; vendaId: number | null })[];
  creditos: { id: number; criadoEm: string; valorCentavos: number; motivo: string }[];
}

export interface VendedorLista {
  id: number;
  nome: string;
  telefone: string | null;
  comissaoPontos: number;
  ativo: boolean;
  vendasNoMes: number;
  vendidoNoMesCentavos: number;
}

export interface LancamentoCaixa {
  id: number;
  criadoEm: string;
  tipo: TipoLancamento;
  forma: FormaPagamento;
  valorCentavos: number;
  descricao: string;
}
export interface FormaDoCaixa {
  forma: FormaPagamento;
  esperadoCentavos: number;
  /** null enquanto o caixa está aberto. */
  contadoCentavos: number | null;
}
export interface CaixaResumo {
  id: number;
  abertoEm: string;
  fechadoEm: string | null;
  trocoInicialCentavos: number;
  /** Vendas menos cancelamentos e devoluções pagas, em todas as formas que passam pelo caixa. */
  movimentoCentavos: number;
  /** Contado menos esperado. null enquanto está aberto. */
  diferencaCentavos: number | null;
  /** Só as formas que não bateram. A soma pode dar zero mesmo assim: falta em uma, sobra em outra. */
  diferencas: { forma: FormaPagamento; centavos: number }[];
}
export interface CaixaDetalhe extends CaixaResumo {
  observacao: string | null;
  formas: FormaDoCaixa[];
  porTipo: { tipo: TipoLancamento; forma: FormaPagamento; valorCentavos: number; quantidade: number }[];
  lancamentos: LancamentoCaixa[];
  vendas: number;
  /** Vendido no fiado e pago com crédito da loja: não entra no caixa, mas ajuda a conferir o dia. */
  fiadoCentavos: number;
  creditoLojaCentavos: number;
}
export interface SituacaoCaixa {
  aberto: CaixaDetalhe | null;
  /** O caixa aberto é de um dia anterior: precisa ser fechado. */
  esquecido: boolean;
  /** Dinheiro contado no último fechamento, sugestão de troco inicial. null = nunca fechou um caixa. */
  sugestaoTrocoCentavos: number | null;
}
