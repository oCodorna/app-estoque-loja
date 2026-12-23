import { ratear } from '../../compartilhado/dinheiro';
import type { FormaPagamento } from '../../compartilhado/dominio';
import { exigirCaixaAberto, registrarPagamento } from './caixa';
import { lerConfig } from './configuracoes';
import { hoje, type Contexto } from './contexto';
import { calcularParcelas, criarCrediario, dividaDoCliente } from './crediario';
import { ErroNegocio } from './erros';
import { movimentar } from './estoque';

export interface NovaVenda {
  clienteId?: number | null;
  vendedorId?: number | null;
  itens: {
    variacaoId: number;
    quantidade: number;
    /** Sem informar, usa o preço atual (promocional, se houver). */
    precoUnitarioCentavos?: number;
    descontoCentavos?: number;
    /** Peça que já estava com o cliente em condicional: sai de lá, não do disponível. */
    condicionalItemId?: number | null;
  }[];
  /** Desconto na venda inteira, além do desconto de cada item. */
  descontoCentavos?: number;
  pagamentos: {
    forma: FormaPagamento;
    valorCentavos: number;
    parcelasCartao?: number;
    entregueCentavos?: number | null;
  }[];
  /** Obrigatório quando há pagamento no fiado. */
  fiado?: { parcelas: number; primeiroVencimento: string; ignorarLimite?: boolean };
  condicionalId?: number | null;
  observacao?: string | null;
}

export interface VendaRegistrada {
  vendaId: number;
  totalCentavos: number;
  trocoCentavos: number;
}

interface PecaVenda {
  descricao: string;
  preco_centavos: number;
  custo_centavos: number;
}

/**
 * Registra a venda inteira ou nada: itens com preço e custo do momento, baixa no estoque, pagamentos, caixa
 * e parcelas do fiado. Usado pela tela de venda e pelo acerto de condicional.
 *
 * Na troca, o módulo Vendas chama esta função e grava a devolução na mesma transação; o pagamento de forma
 * "troca" é o valor das peças que voltaram (devolucoes.abatido_venda_centavos).
 */
export function registrarVenda(ctx: Contexto, venda: NovaVenda): VendaRegistrada {
  if (venda.itens.length === 0) throw new ErroNegocio('Inclua pelo menos uma peça na venda.', 'validacao', 'itens');
  return ctx.banco.transacao(() => {
    const caixa = exigirCaixaAberto(ctx);
    const itens = venda.itens.map((item) => {
      const peca = ctx.banco.um<PecaVenda>(
        'SELECT descricao, preco_centavos, custo_centavos FROM v_variacoes WHERE variacao_id = ?',
        [item.variacaoId],
      );
      if (!peca) throw new ErroNegocio('Peça não encontrada.', 'nao_encontrado');
      if (!Number.isSafeInteger(item.quantidade) || item.quantidade <= 0) {
        throw new ErroNegocio('A quantidade precisa ser um número inteiro maior que zero.', 'validacao', 'itens');
      }
      const preco = item.precoUnitarioCentavos ?? peca.preco_centavos;
      const desconto = item.descontoCentavos ?? 0;
      const total = preco * item.quantidade - desconto;
      if (![preco, desconto, total].every((v) => Number.isSafeInteger(v) && v >= 0)) {
        throw new ErroNegocio(`Preço ou desconto inválido em "${peca.descricao}".`, 'validacao', 'itens');
      }
      return { ...item, peca, preco, desconto, total };
    });
    const subtotal = itens.reduce((s, i) => s + i.total, 0);
    const desconto = venda.descontoCentavos ?? 0;
    if (!Number.isSafeInteger(desconto) || desconto < 0 || desconto > subtotal) {
      throw new ErroNegocio('O desconto não pode ser maior que o total da venda.', 'validacao', 'descontoCentavos');
    }
    const total = subtotal - desconto;
    if (venda.pagamentos.some((p) => !Number.isSafeInteger(p.valorCentavos) || p.valorCentavos <= 0)) {
      throw new ErroNegocio('Cada pagamento precisa ter valor maior que zero.', 'validacao', 'pagamentos');
    }
    if (venda.pagamentos.reduce((s, p) => s + p.valorCentavos, 0) !== total) {
      throw new ErroNegocio('A soma dos pagamentos é diferente do total da venda.', 'validacao', 'pagamentos');
    }

    const comissao = venda.vendedorId
      ? (ctx.banco.valor<number | undefined>('SELECT comissao_pontos FROM vendedores WHERE id = ?', [
          venda.vendedorId,
        ]) ?? 0)
      : 0;
    const vendaId = ctx.banco.executar(
      `INSERT INTO vendas (cliente_id, vendedor_id, caixa_id, condicional_id, subtotal_centavos, desconto_centavos,
         total_centavos, comissao_pontos, observacao, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        venda.clienteId ?? null,
        venda.vendedorId ?? null,
        caixa.id,
        venda.condicionalId ?? null,
        subtotal,
        desconto,
        total,
        comissao,
        venda.observacao ?? null,
        ctx.agora(),
      ],
    ).id;

    const rateio = ratear(
      desconto,
      itens.map((i) => i.total),
    );
    itens.forEach((item, indice) => {
      ctx.banco.executar(
        `INSERT INTO venda_itens (venda_id, variacao_id, condicional_item_id, descricao, quantidade,
           preco_unitario_centavos, custo_unitario_centavos, desconto_centavos, total_centavos, desconto_rateado_centavos)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          vendaId,
          item.variacaoId,
          item.condicionalItemId ?? null,
          item.peca.descricao,
          item.quantidade,
          item.preco,
          item.peca.custo_centavos,
          item.desconto,
          item.total,
          rateio[indice] ?? 0,
        ],
      );
      if (item.condicionalItemId) baixarDaCondicional(ctx, venda, item.condicionalItemId, item);
      movimentar(ctx, {
        variacaoId: item.variacaoId,
        tipo: item.condicionalItemId ? 'venda_condicional' : 'venda',
        quantidade: item.quantidade,
        motivo: `Venda nº ${vendaId}`,
        origem: { tipo: 'venda', id: vendaId },
      });
    });

    for (const p of venda.pagamentos) {
      registrarPagamento(ctx, { ...p, documento: { tipo: 'venda', id: vendaId }, clienteId: venda.clienteId });
    }
    const noFiado = venda.pagamentos.filter((p) => p.forma === 'crediario').reduce((s, p) => s + p.valorCentavos, 0);
    if (noFiado > 0) venderFiado(ctx, venda, vendaId, noFiado);

    const troco = venda.pagamentos.reduce((s, p) => s + (p.entregueCentavos ?? p.valorCentavos) - p.valorCentavos, 0);
    return { vendaId, totalCentavos: total, trocoCentavos: troco };
  });
}

function baixarDaCondicional(
  ctx: Contexto,
  venda: NovaVenda,
  condicionalItemId: number,
  item: { variacaoId: number; quantidade: number },
): void {
  const { alteradas } = ctx.banco.executar(
    `UPDATE condicional_itens SET quantidade_vendida = quantidade_vendida + :qtd
     WHERE id = :item AND condicional_id = :condicional AND variacao_id = :variacao
       AND quantidade - quantidade_devolvida - quantidade_vendida >= :qtd
       AND EXISTS (SELECT 1 FROM condicionais c WHERE c.id = condicional_id AND c.status = 'aberta')`,
    {
      qtd: item.quantidade,
      item: condicionalItemId,
      condicional: venda.condicionalId ?? null,
      variacao: item.variacaoId,
    },
  );
  if (alteradas === 0) {
    throw new ErroNegocio('Esta peça não está mais pendente na condicional do cliente.', 'conflito', 'itens');
  }
}

function venderFiado(ctx: Contexto, venda: NovaVenda, vendaId: number, valorCentavos: number): void {
  if (!venda.clienteId) throw new ErroNegocio('Escolha o cliente para vender fiado.', 'validacao', 'clienteId');
  if (!venda.fiado || !Number.isInteger(venda.fiado.parcelas) || venda.fiado.parcelas < 1) {
    throw new ErroNegocio('Informe as parcelas e o primeiro vencimento do fiado.', 'validacao', 'fiado');
  }
  const limite = ctx.banco.valor<number | null | undefined>('SELECT limite_fiado_centavos FROM clientes WHERE id = ?', [
    venda.clienteId,
  ]);
  if (limite != null && !venda.fiado.ignorarLimite && dividaDoCliente(ctx, venda.clienteId) + valorCentavos > limite) {
    throw new ErroNegocio('Esta venda passa do limite de fiado do cliente.', 'conflito', 'fiado');
  }
  criarCrediario(ctx, {
    clienteId: venda.clienteId,
    vendaId,
    parcelas: calcularParcelas(valorCentavos, venda.fiado.parcelas, venda.fiado.primeiroVencimento),
  });
}

/** Vale para todo fiado novo de venda: na tela Vender, na troca e no acerto de condicional. */
export function conferirParcelasDoFiado(
  ctx: Contexto,
  valorCentavos: number,
  fiado: { parcelas: number; primeiroVencimento: string },
): void {
  const maximo = Math.max(1, lerConfig(ctx, 'crediario.max_parcelas'));
  if (fiado.parcelas > maximo) {
    throw new ErroNegocio(`A loja vende fiado em até ${maximo} ${maximo === 1 ? 'parcela' : 'parcelas'}.`, 'validacao', 'fiado');
  }
  if (fiado.primeiroVencimento < hoje(ctx)) {
    throw new ErroNegocio('O primeiro vencimento do fiado não pode ser antes de hoje.', 'validacao', 'fiado');
  }
  if (fiado.parcelas > valorCentavos) throw new ErroNegocio('Parcelas demais para esse valor.', 'validacao', 'fiado');
}

/** Se a loja cadastrou vendedores, a venda precisa de um: é o que faz o relatório e a comissão baterem. */
export function exigirVendedor(ctx: Contexto, vendedorId: number | null | undefined): void {
  if (vendedorId) {
    if (!ctx.banco.um('SELECT 1 FROM vendedores WHERE id = ? AND ativo = 1', [vendedorId])) {
      throw new ErroNegocio('Este vendedor foi desativado. Escolha outro.', 'validacao', 'vendedorId');
    }
  } else if (ctx.banco.valor<number>('SELECT COUNT(*) FROM vendedores WHERE ativo = 1') > 0) {
    throw new ErroNegocio('Escolha o vendedor.', 'validacao', 'vendedorId');
  }
}
