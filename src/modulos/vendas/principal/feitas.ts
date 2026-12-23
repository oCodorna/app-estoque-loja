import { somarDias } from '../../../compartilhado/datas';
import type { FormaPagamento } from '../../../compartilhado/dominio';
import { normalizar } from '../../../compartilhado/texto';
import { estornarPagamentos, lancarCredito, registrarPagamento, semFaltarDinheiro } from '../../../principal/nucleo/caixa';
import type { Contexto } from '../../../principal/nucleo/contexto';
import { baixarParcela } from '../../../principal/nucleo/crediario';
import { ErroNegocio } from '../../../principal/nucleo/erros';
import { estornarMovimentacoes, movimentar, reativandoPecas } from '../../../principal/nucleo/estoque';
import type {
  DestinoFiadoPago,
  DevolucaoResumo,
  FiltroVendas,
  ItemVendido,
  ListaVendas,
  PagamentoFeito,
  ParcelaFiado,
  Reativados,
  VendaDetalhe,
  VendaResumo,
} from '../contrato';
import { FIADO_PAGO, pagoQuePodeVoltar, parcelasDaCadeia } from './cadeia';
import { condicaoDePalavras } from './regras';

const LIMITE_LISTA = 500;

const COLUNAS_RESUMO = `
  v.id, v.criado_em AS criadoEm, c.nome AS clienteNome, ve.nome AS vendedorNome, v.total_centavos AS totalCentavos,
  v.status AS situacao,
  (SELECT SUM(quantidade) FROM venda_itens i WHERE i.venda_id = v.id) AS pecas,
  (SELECT group_concat(DISTINCT p.forma) FROM pagamentos p
    WHERE p.venda_id = v.id AND p.estorno_de_id IS NULL AND p.valor_centavos > 0) AS formas,
  EXISTS (SELECT 1 FROM devolucoes d WHERE d.venda_id = v.id AND d.status = 'concluida') AS temDevolucao`;
const ORIGEM = `
  FROM vendas v LEFT JOIN clientes c ON c.id = v.cliente_id LEFT JOIN vendedores ve ON ve.id = v.vendedor_id`;

type LinhaResumo = Omit<VendaResumo, 'formas' | 'temDevolucao'> & { formas: string | null; temDevolucao: number };
const paraResumo = (l: LinhaResumo): VendaResumo => ({
  ...l,
  formas: (l.formas?.split(',') ?? []) as FormaPagamento[],
  temDevolucao: l.temDevolucao === 1,
});

export function listarVendas(ctx: Contexto, filtro: FiltroVendas): ListaVendas {
  const condicoes: string[] = [];
  const parametros: (string | number)[] = [];
  const exigir = (sql: string, ...valores: (string | number)[]) => {
    condicoes.push(sql);
    parametros.push(...valores);
  };
  const texto = filtro.texto?.trim() ?? '';
  // Quem digita o número da venda quer aquela venda, seja de que dia for.
  const numero = /^\d{1,8}$/.test(texto) ? Number(texto) : null;
  if (numero !== null && ctx.banco.um('SELECT 1 FROM vendas WHERE id = ?', [numero])) exigir('v.id = ?', numero);
  else {
    exigir('v.criado_em >= ? AND v.criado_em < ?', filtro.de, somarDias(filtro.ate, 1));
    if (texto) {
      const palavras = condicaoDePalavras(
        normalizar(texto).split(' ').filter(Boolean),
        `normalizar(COALESCE(c.nome, '') || ' ' || i.descricao || ' ' || va.codigo_barras)`,
      );
      exigir(
        `EXISTS (SELECT 1 FROM venda_itens i JOIN variacoes va ON va.id = i.variacao_id WHERE i.venda_id = v.id AND ${palavras.sql})`,
        ...palavras.parametros,
      );
    }
  }
  if (filtro.vendedorId) exigir('v.vendedor_id = ?', filtro.vendedorId);
  if (filtro.clienteId) exigir('v.cliente_id = ?', filtro.clienteId);
  if (filtro.situacao) exigir('v.status = ?', filtro.situacao);
  if (filtro.forma) {
    exigir('EXISTS (SELECT 1 FROM pagamentos p WHERE p.venda_id = v.id AND p.estorno_de_id IS NULL AND p.valor_centavos > 0 AND p.forma = ?)', filtro.forma);
  }
  const onde = `WHERE ${condicoes.join(' AND ')}`;
  const linhas = ctx.banco.todos<LinhaResumo>(
    `SELECT ${COLUNAS_RESUMO} ${ORIGEM} ${onde} ORDER BY v.id DESC LIMIT ${LIMITE_LISTA + 1}`,
    parametros,
  );
  const soma = ctx.banco.um<{ quantidade: number; total: number }>(
    `SELECT COUNT(*) AS quantidade, COALESCE(SUM(v.total_centavos - (
       SELECT COALESCE(SUM(t.valor_centavos), 0) FROM pagamentos t WHERE t.venda_id = v.id AND t.forma = 'troca')), 0) AS total
     ${ORIGEM} ${onde} AND v.status = 'concluida'`,
    parametros,
  );
  return {
    vendas: linhas.slice(0, LIMITE_LISTA).map(paraResumo),
    quantidade: soma?.quantidade ?? 0,
    totalCentavos: soma?.total ?? 0,
    cortada: linhas.length > LIMITE_LISTA,
  };
}

export const vendasDoCliente = (ctx: Contexto, clienteId: number): VendaResumo[] =>
  ctx.banco
    .todos<LinhaResumo>(`SELECT ${COLUNAS_RESUMO} ${ORIGEM} WHERE v.cliente_id = ? ORDER BY v.id DESC LIMIT ${LIMITE_LISTA}`, [clienteId])
    .map(paraResumo);

export function resumosDeDevolucao(ctx: Contexto, onde: string, parametros: (string | number)[]): DevolucaoResumo[] {
  return ctx.banco.todos<DevolucaoResumo>(
    `SELECT d.id, d.criado_em AS criadoEm, d.venda_id AS vendaId, d.venda_nova_id AS vendaNovaId, c.nome AS clienteNome,
       d.status AS situacao, d.total_centavos AS totalCentavos, d.motivo
     FROM devolucoes d LEFT JOIN clientes c ON c.id = d.cliente_id WHERE ${onde} ORDER BY d.id DESC LIMIT ${LIMITE_LISTA}`,
    parametros,
  );
}

type LinhaVenda = Pick<
  VendaDetalhe,
  | 'id' | 'criadoEm' | 'situacao' | 'canceladaEm' | 'motivoCancelamento' | 'clienteId' | 'clienteNome' | 'vendedorId'
  | 'vendedorNome' | 'condicionalId' | 'subtotalCentavos' | 'descontoCentavos' | 'totalCentavos' | 'observacao'
>;

export function obterVenda(ctx: Contexto, vendaId: number): VendaDetalhe {
  const venda = ctx.banco.um<LinhaVenda>(
    `SELECT v.id, v.criado_em AS criadoEm, v.status AS situacao, v.cancelada_em AS canceladaEm,
       v.motivo_cancelamento AS motivoCancelamento, v.cliente_id AS clienteId, c.nome AS clienteNome,
       v.vendedor_id AS vendedorId, ve.nome AS vendedorNome, v.condicional_id AS condicionalId,
       v.subtotal_centavos AS subtotalCentavos, v.desconto_centavos AS descontoCentavos,
       v.total_centavos AS totalCentavos, v.observacao ${ORIGEM} WHERE v.id = ?`,
    [vendaId],
  );
  if (!venda) throw new ErroNegocio('Venda não encontrada.', 'nao_encontrado');
  const pagamentos = ctx.banco.todos<PagamentoFeito>(
    `SELECT forma, valor_centavos AS valorCentavos, parcelas_cartao AS parcelasCartao, entregue_centavos AS entregueCentavos
     FROM pagamentos WHERE venda_id = ? AND estorno_de_id IS NULL AND valor_centavos > 0 ORDER BY id`,
    [vendaId],
  );
  const parcelas = ctx.banco.todos<ParcelaFiado>(
    `SELECT numero, vencimento, valor_centavos AS valorCentavos, aberto_centavos AS abertoCentavos
     FROM v_parcelas WHERE venda_id = ? ORDER BY numero`,
    [vendaId],
  );
  return {
    ...venda,
    itens: ctx.banco.todos<ItemVendido>(
      `SELECT i.id, i.variacao_id AS variacaoId, va.produto_id AS produtoId, i.descricao, i.quantidade,
         i.preco_unitario_centavos AS precoUnitarioCentavos, i.desconto_centavos AS descontoCentavos,
         i.total_centavos - i.desconto_rateado_centavos AS pagoCentavos,
         COALESCE(SUM(di.quantidade), 0) AS devolvida, COALESCE(SUM(di.total_centavos), 0) AS devolvidoCentavos
       FROM venda_itens i JOIN variacoes va ON va.id = i.variacao_id
       LEFT JOIN devolucao_itens di ON di.venda_item_id = i.id
         AND di.devolucao_id IN (SELECT id FROM devolucoes WHERE venda_id = i.venda_id AND status = 'concluida')
       WHERE i.venda_id = ? GROUP BY i.id ORDER BY i.id`,
      [vendaId],
    ),
    pagamentos,
    trocoCentavos: pagamentos.reduce((s, p) => s + (p.entregueCentavos ?? p.valorCentavos) - p.valorCentavos, 0),
    parcelas,
    fiadoAbertoCentavos: parcelas.reduce((s, p) => s + p.abertoCentavos, 0),
    fiadoPagoCentavos: ctx.banco.valor<number>(FIADO_PAGO, [vendaId]),
    paraDevolver: {
      fiadoAbertoCentavos: parcelasDaCadeia(ctx, vendaId).reduce((s, p) => s + p.aberto, 0),
      pagoCentavos: pagoQuePodeVoltar(ctx, vendaId),
    },
    devolucoes: resumosDeDevolucao(ctx, 'd.venda_id = ?', [vendaId]),
    veioDaTroca: ctx.banco.um<{ id: number }>('SELECT id FROM devolucoes WHERE venda_nova_id = ? ORDER BY id DESC', [vendaId])?.id ?? null,
  };
}

export function exigirSemDevolucao(venda: VendaDetalhe): void {
  const ativa = venda.devolucoes.find((d) => d.situacao === 'concluida');
  if (ativa) {
    throw new ErroNegocio(
      `A venda nº ${venda.id} já teve peça devolvida. Cancele antes a troca ou devolução nº ${ativa.id}.`,
      'conflito',
    );
  }
}

export function cancelarVenda(
  ctx: Contexto,
  dados: { vendaId: number; motivo: string; devolverFiadoPagoEm?: DestinoFiadoPago | null },
): Reativados {
  const { reativados } = reativandoPecas(ctx, () => semFaltarDinheiro(ctx, () => {
    const venda = obterVenda(ctx, dados.vendaId);
    if (venda.situacao === 'cancelada') throw new ErroNegocio('Esta venda já foi cancelada.', 'conflito');
    exigirSemDevolucao(venda);
    if (venda.veioDaTroca !== null) {
      throw new ErroNegocio(
        `Esta venda faz parte da troca nº ${venda.veioDaTroca}. Cancele a troca, em Trocas e devoluções.`,
        'conflito',
      );
    }
    desfazerVenda(ctx, venda, dados.motivo, dados.devolverFiadoPagoEm ?? null);
  }));
  return { reativados };
}

/** Desfaz a venda inteira: estoque, pagamentos, fiado e condicional. Quem chama já conferiu se pode. */
export function desfazerVenda(
  ctx: Contexto,
  venda: VendaDetalhe,
  motivo: string,
  devolverFiadoPagoEm: DestinoFiadoPago | null,
): void {
  if (venda.fiadoPagoCentavos > 0 && !devolverFiadoPagoEm) {
    throw new ErroNegocio(
      'O cliente já pagou parte do fiado desta venda. Escolha como devolver esse valor.',
      'validacao',
      'devolverFiadoPagoEm',
    );
  }
  const documento = { tipo: 'venda', id: venda.id } as const;
  ctx.banco.executar("UPDATE vendas SET status = 'cancelada', cancelada_em = ?, motivo_cancelamento = ? WHERE id = ?", [
    ctx.agora(),
    motivo,
    venda.id,
  ]);
  estornarMovimentacoes(ctx, documento, `Venda nº ${venda.id} cancelada`);
  voltarParaCondicional(ctx, venda);
  estornarPagamentos(ctx, documento, venda.clienteId);
  for (const p of ctx.banco.todos<{ id: number; aberto: number }>(
    'SELECT parcela_id AS id, aberto_centavos AS aberto FROM v_parcelas WHERE venda_id = ? AND aberto_centavos > 0',
    [venda.id],
  )) {
    baixarParcela(ctx, { parcelaId: p.id, tipo: 'cancelamento', valorCentavos: p.aberto, observacao: motivo });
  }
  if (venda.fiadoPagoCentavos > 0 && venda.clienteId && devolverFiadoPagoEm) {
    if (devolverFiadoPagoEm === 'credito') {
      lancarCredito(ctx, {
        clienteId: venda.clienteId,
        valorCentavos: venda.fiadoPagoCentavos,
        vendaId: venda.id,
        motivo: `Fiado já pago da venda nº ${venda.id}, cancelada`,
      });
    } else {
      registrarPagamento(ctx, { documento, forma: devolverFiadoPagoEm, valorCentavos: -venda.fiadoPagoCentavos });
    }
  }
}

/**
 * O estorno da venda põe a peça de volta em "condicional". Se a condicional ainda está aberta, ela continua com o
 * cliente. Se já foi encerrada, ninguém mais vai dar o retorno: a peça volta para a loja aqui mesmo.
 */
function voltarParaCondicional(ctx: Contexto, venda: VendaDetalhe): void {
  const itens = ctx.banco.todos<{ item: number; quantidade: number; variacaoId: number; condicional: number; aberta: number }>(
    `SELECT ci.id AS item, i.quantidade, i.variacao_id AS variacaoId, c.id AS condicional, c.status = 'aberta' AS aberta
     FROM venda_itens i JOIN condicional_itens ci ON ci.id = i.condicional_item_id
     JOIN condicionais c ON c.id = ci.condicional_id WHERE i.venda_id = ? ORDER BY i.id`,
    [venda.id],
  );
  for (const i of itens) {
    ctx.banco.executar(
      `UPDATE condicional_itens SET quantidade_vendida = quantidade_vendida - :qtd,
         quantidade_devolvida = quantidade_devolvida + :devolvida WHERE id = :item`,
      { qtd: i.quantidade, devolvida: i.aberta ? 0 : i.quantidade, item: i.item },
    );
    if (i.aberta) continue;
    movimentar(ctx, {
      variacaoId: i.variacaoId,
      tipo: 'condicional_retorno',
      quantidade: i.quantidade,
      motivo: `Venda nº ${venda.id} cancelada: peça de volta à loja`,
      origem: { tipo: 'condicional', id: i.condicional },
    });
  }
}
