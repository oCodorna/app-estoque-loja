import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import { formatarDia, somarDias } from '../../../compartilhado/datas';
import type { FormaPagamento } from '../../../compartilhado/dominio';
import {
  creditoDoCliente,
  estornarPagamentos,
  exigirCaixaAberto,
  lancarCredito,
  registrarPagamento,
  semFaltarDinheiro,
} from '../../../principal/nucleo/caixa';
import { lerConfig } from '../../../principal/nucleo/configuracoes';
import { hoje, type Contexto } from '../../../principal/nucleo/contexto';
import { baixarParcela, estornarBaixas } from '../../../principal/nucleo/crediario';
import { ErroNegocio } from '../../../principal/nucleo/erros';
import { estornarMovimentacoes, movimentar, reativandoPecas } from '../../../principal/nucleo/estoque';
import { acertoDaSobra, precificarTroca, valorDaDevolucao } from '../calculo';
import type { DevolucaoDetalhe, DevolucaoResumo, NovaTroca, Reativados, TrocaFeita, VendaDetalhe } from '../contrato';
import { parcelasDaCadeia } from './cadeia';
import { desfazerVenda, exigirSemDevolucao, obterVenda, resumosDeDevolucao } from './feitas';
import { exigirConfirmacao, umaVezPorChave } from './regras';
import { conferirPecas, venderNoBalcao } from './vender';

interface ItemDevolvido {
  vendaItemId: number;
  variacaoId: number;
  produtoId: number;
  quantidade: number;
  valorCentavos: number;
  custoCentavos: number;
  comDefeito: boolean;
}

function avaliarItens(ctx: Contexto, venda: VendaDetalhe, itens: NovaTroca['itens']): ItemDevolvido[] {
  const andamento = new Map(venda.itens.map((i) => [i.id, { ...i }]));
  return itens.map((pedido) => {
    const item = andamento.get(pedido.vendaItemId);
    if (!item) throw new ErroNegocio('Esta peça não é da venda escolhida.', 'validacao', 'itens');
    const resta = item.quantidade - item.devolvida;
    if (pedido.quantidade > resta) {
      throw new ErroNegocio(
        resta === 0
          ? `"${item.descricao}" já foi toda devolvida.`
          : `De "${item.descricao}" só dá para devolver ${resta} (vendidas ${item.quantidade}, já devolvidas ${item.devolvida}).`,
        'conflito',
        'itens',
      );
    }
    const valorCentavos = valorDaDevolucao({
      quantidade: item.quantidade,
      pagoCentavos: item.pagoCentavos,
      jaDevolvida: item.devolvida,
      jaDevolvidoCentavos: item.devolvidoCentavos,
      devolver: pedido.quantidade,
    });
    item.devolvida += pedido.quantidade;
    item.devolvidoCentavos += valorCentavos;
    return {
      ...pedido,
      variacaoId: item.variacaoId,
      produtoId: item.produtoId,
      valorCentavos,
      custoCentavos: ctx.banco.valor<number>('SELECT custo_unitario_centavos FROM venda_itens WHERE id = ?', [item.id]),
    };
  });
}

export function registrarTroca(ctx: Contexto, dados: NovaTroca): TrocaFeita {
  const { chave, confirmacoes, ...conteudo } = dados;
  return umaVezPorChave(ctx, chave, conteudo, () => {
    const { valor, reativados } = reativandoPecas(ctx, () => semFaltarDinheiro(ctx, () => gravarTroca(ctx, dados, confirmacoes)));
    return { ...valor, reativados };
  });
}

function gravarTroca(ctx: Contexto, dados: NovaTroca, confirmacoes: NovaTroca['confirmacoes']): Omit<TrocaFeita, 'reativados'> {
  const caixa = exigirCaixaAberto(ctx);
  const venda = obterVenda(ctx, dados.vendaId);
  if (venda.situacao === 'cancelada') {
    throw new ErroNegocio('Esta venda foi cancelada. Não há o que trocar ou devolver.', 'conflito');
  }
  if (dados.itens.length === 0) throw new ErroNegocio('Escolha pelo menos uma peça que voltou.', 'validacao', 'itens');
  const limite = somarDias(venda.criadoEm.slice(0, 10), lerConfig(ctx, 'vendas.prazo_troca_dias'));
  if (hoje(ctx) > limite) {
    exigirConfirmacao(confirmacoes, 'prazo_troca', `O prazo de troca desta venda terminou em ${formatarDia(limite)}.`);
  }

  const devolvidos = avaliarItens(ctx, venda, dados.itens);
  const total = devolvidos.reduce((s, i) => s + i.valorCentavos, 0);
  const atuais = new Map(conferirPecas(ctx, dados.novas.map((n) => n.variacaoId)).map((p) => [p.variacaoId, p]));
  const novas = dados.novas.map((n) => {
    const peca = atuais.get(n.variacaoId);
    if (!peca) throw new ErroNegocio('Uma das peças novas não está mais à venda.', 'nao_encontrado', 'novas');
    return { ...n, produtoId: peca.produtoId, precoCentavos: peca.precoCentavos };
  });
  const precos = precificarTroca(devolvidos, novas, dados.manterValorPago);
  const totalNovas = precos.reduce((s, p) => s + p.totalCentavos, 0);
  if (totalNovas - total !== dados.diferencaCentavos) {
    throw new ErroNegocio('Os valores mudaram enquanto a tela estava aberta. Confira a diferença e conclua de novo.', 'conflito', 'precos');
  }

  const abatido = Math.min(total, totalNovas);
  const { abateFiado, volta: resta, naoPago } = acertoDaSobra(total - abatido, venda.paraDevolver);
  const clienteId = venda.clienteId ?? dados.clienteId ?? null;
  if (resta > 0 && !dados.destinoSobra) {
    throw new ErroNegocio('Escolha se o valor vira crédito ou volta para o cliente.', 'validacao', 'destinoSobra');
  }
  const credito = dados.destinoSobra?.tipo === 'credito' ? resta : 0;
  if (credito > 0 && !clienteId) throw new ErroNegocio('Escolha o cliente que vai ficar com o crédito.', 'validacao', 'clienteId');
  if (dados.novas.length === 0 && dados.pagamentos.length > 0) {
    throw new ErroNegocio('Devolução sem peça nova não recebe pagamento.', 'validacao', 'pagamentos');
  }

  // A peça nova sai antes de a devolvida entrar: peça com defeito não pode ser vendida de novo.
  const nova =
    novas.length === 0
      ? null
      : venderNoBalcao(
          ctx,
          {
            clienteId,
            vendedorId: dados.vendedorId ?? venda.vendedorId,
            itens: novas.map((n, i) => ({
              variacaoId: n.variacaoId,
              quantidade: n.quantidade,
              precoUnitarioCentavos: precos[i]?.precoUnitarioCentavos,
              descontoCentavos: precos[i]?.descontoCentavos,
            })),
            pagamentos: [...(abatido > 0 ? [{ forma: 'troca' as const, valorCentavos: abatido }] : []), ...dados.pagamentos],
            fiado: dados.fiado ?? undefined,
            observacao: `Troca de peça da venda nº ${venda.id}.`,
          },
          { confirmacoes, descontoLivre: true },
        );

  const devolucaoId = ctx.banco.executar(
    `INSERT INTO devolucoes (venda_id, venda_nova_id, cliente_id, vendedor_id, caixa_id, total_centavos,
       abatido_venda_centavos, reembolsado_centavos, credito_centavos, abatido_fiado_centavos, motivo, criado_em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    // Vendedor da venda original: é da venda dele que o valor sai.
    // O que foi perdoado ou descontado entra junto do fiado: é a parte da compra que ninguém pagou nem deve mais.
    [venda.id, nova?.vendaId ?? null, clienteId, venda.vendedorId, caixa.id, total, abatido, resta - credito, credito,
      abateFiado + naoPago, dados.motivo, ctx.agora()],
  ).id;
  const origem = { tipo: 'devolucao', id: devolucaoId } as const;
  for (const i of devolvidos) {
    ctx.banco.executar(
      `INSERT INTO devolucao_itens (devolucao_id, venda_item_id, variacao_id, quantidade, total_centavos,
         custo_unitario_centavos, com_defeito) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [devolucaoId, i.vendaItemId, i.variacaoId, i.quantidade, i.valorCentavos, i.custoCentavos, i.comDefeito ? 1 : 0],
    );
    const movimento = { variacaoId: i.variacaoId, quantidade: i.quantidade, origem, custoUnitarioCentavos: i.custoCentavos };
    movimentar(ctx, { ...movimento, tipo: 'devolucao', motivo: `Devolução nº ${devolucaoId}: ${dados.motivo}` });
    if (i.comDefeito) {
      movimentar(ctx, { ...movimento, tipo: 'ajuste_saida', motivo: 'defeito', observacao: `Devolução nº ${devolucaoId}` });
    }
  }
  abaterFiado(ctx, venda.id, devolucaoId, abateFiado);
  if (credito > 0 && clienteId) {
    lancarCredito(ctx, { clienteId, valorCentavos: credito, devolucaoId, motivo: `Devolução nº ${devolucaoId}` });
  } else if (resta > 0 && dados.destinoSobra?.tipo === 'reembolso') {
    registrarPagamento(ctx, { documento: origem, forma: dados.destinoSobra.forma, valorCentavos: -resta });
  }
  return {
    devolucaoId,
    vendaNovaId: nova?.vendaId ?? null,
    trocoCentavos: nova?.trocoCentavos ?? 0,
    creditoCentavos: credito,
    reembolsadoCentavos: resta - credito,
    abatidoFiadoCentavos: abateFiado,
    naoPagoCentavos: naoPago,
  };
}

/** Abate a compra original antes da troca e, em cada uma, das últimas parcelas para as primeiras: o que o cliente já combinou de pagar logo não muda. */
function abaterFiado(ctx: Contexto, vendaId: number, devolucaoId: number, valorCentavos: number): void {
  let falta = valorCentavos;
  for (const p of parcelasDaCadeia(ctx, vendaId)) {
    if (falta === 0) return;
    const parte = Math.min(falta, p.aberto);
    baixarParcela(ctx, { parcelaId: p.id, tipo: 'devolucao', valorCentavos: parte, devolucaoId });
    falta -= parte;
  }
}

export const listarDevolucoes = (ctx: Contexto, de: string, ate: string): DevolucaoResumo[] =>
  resumosDeDevolucao(ctx, 'd.criado_em >= ? AND d.criado_em < ?', [de, somarDias(ate, 1)]);

/** O que a devolução tirou da dívida. O resto de abatido_fiado_centavos já tinha sido perdoado ou descontado. */
const BAIXADO = `(SELECT COALESCE(SUM(b.valor_centavos), 0) FROM parcela_baixas b WHERE b.devolucao_id = d.id AND b.tipo = 'devolucao')`;

export function obterDevolucao(ctx: Contexto, devolucaoId: number): DevolucaoDetalhe {
  const resumo = resumosDeDevolucao(ctx, 'd.id = ?', [devolucaoId])[0];
  const extra = ctx.banco.um<{
    canceladaEm: string | null;
    motivoCancelamento: string | null;
    abatidoVendaCentavos: number;
    reembolsadoCentavos: number;
    creditoCentavos: number;
    abatidoFiadoCentavos: number;
    naoPagoCentavos: number;
    reembolsoForma: FormaPagamento | null;
  }>(
    `SELECT cancelada_em AS canceladaEm, motivo_cancelamento AS motivoCancelamento,
       abatido_venda_centavos AS abatidoVendaCentavos, reembolsado_centavos AS reembolsadoCentavos,
       credito_centavos AS creditoCentavos, ${BAIXADO} AS abatidoFiadoCentavos,
       abatido_fiado_centavos - ${BAIXADO} AS naoPagoCentavos,
       (SELECT forma FROM pagamentos p WHERE p.devolucao_id = d.id AND p.estorno_de_id IS NULL LIMIT 1) AS reembolsoForma
     FROM devolucoes d WHERE id = ?`,
    [devolucaoId],
  );
  if (!resumo || !extra) throw new ErroNegocio('Troca ou devolução não encontrada.', 'nao_encontrado');
  return {
    ...resumo,
    ...extra,
    itens: ctx.banco
      .todos<{ descricao: string; quantidade: number; totalCentavos: number; comDefeito: number }>(
        `SELECT COALESCE(i.descricao, va.descricao) AS descricao, di.quantidade, di.total_centavos AS totalCentavos,
           di.com_defeito AS comDefeito
         FROM devolucao_itens di LEFT JOIN venda_itens i ON i.id = di.venda_item_id
         JOIN v_variacoes va ON va.variacao_id = di.variacao_id WHERE di.devolucao_id = ? ORDER BY di.id`,
        [devolucaoId],
      )
      .map((i) => ({ ...i, comDefeito: i.comDefeito === 1 })),
    vendaNova: resumo.vendaNovaId === null ? null : obterVenda(ctx, resumo.vendaNovaId),
  };
}

/** Desfaz a troca inteira: a peça nova volta para a loja e a devolvida volta para o cliente. */
export function cancelarDevolucao(ctx: Contexto, devolucaoId: number, motivo: string): Reativados {
  const { reativados } = reativandoPecas(ctx, () => semFaltarDinheiro(ctx, () => {
    const d = obterDevolucao(ctx, devolucaoId);
    if (d.situacao === 'cancelada') throw new ErroNegocio('Esta troca ou devolução já foi cancelada.', 'conflito');
    if (d.vendaNova) exigirSemDevolucao(d.vendaNova);
    ctx.banco.executar("UPDATE devolucoes SET status = 'cancelada', cancelada_em = ?, motivo_cancelamento = ? WHERE id = ?", [
      ctx.agora(),
      motivo,
      devolucaoId,
    ]);
    // Se a diferença foi no fiado e o cliente já pagou parte, o valor fica como crédito dele.
    if (d.vendaNova) desfazerVenda(ctx, d.vendaNova, `Troca nº ${devolucaoId} cancelada: ${motivo}`, 'credito');
    const documento = { tipo: 'devolucao', id: devolucaoId } as const;
    estornarMovimentacoes(ctx, documento, `Devolução nº ${devolucaoId} cancelada`);
    estornarPagamentos(ctx, documento);
    estornarBaixas(ctx, { devolucaoId });
    if (d.creditoCentavos > 0) {
      const clienteId = ctx.banco.valor<number>('SELECT cliente_id FROM devolucoes WHERE id = ?', [devolucaoId]);
      const saldo = creditoDoCliente(ctx, clienteId);
      if (saldo < d.creditoCentavos) {
        throw new ErroNegocio(
          `O cliente já usou o crédito desta devolução: sobraram ${formatarDinheiro(saldo)} de ${formatarDinheiro(d.creditoCentavos)}. Não dá mais para cancelar.`,
          'conflito',
        );
      }
      lancarCredito(ctx, {
        clienteId,
        valorCentavos: -d.creditoCentavos,
        devolucaoId,
        motivo: `Devolução nº ${devolucaoId} cancelada`,
      });
    }
  }));
  return { reativados };
}
