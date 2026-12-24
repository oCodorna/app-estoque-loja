import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import { hoje, type Contexto } from '../../../principal/nucleo/contexto';
import { criarContasPagar } from '../../../principal/nucleo/contas';
import { ErroNegocio } from '../../../principal/nucleo/erros';
import { estornarMovimentacoes, movimentar } from '../../../principal/nucleo/estoque';
import type { ContasGuardadas, EntradaCompleta, EntradaLinha, EntradaParaSalvar, ItemEntrada, ParcelaCompra, StatusEntrada } from '../contrato';

export function listarEntradas(ctx: Contexto): EntradaLinha[] {
  return ctx.banco.todos<EntradaLinha>(
    `SELECT e.id, e.data, f.nome AS fornecedor, e.numero_documento AS numeroDocumento, e.total_centavos AS totalCentavos, e.status,
       COALESCE((SELECT SUM(quantidade) FROM entrada_itens i WHERE i.entrada_id = e.id), 0) AS pecas
     FROM entradas e LEFT JOIN fornecedores f ON f.id = e.fornecedor_id
     ORDER BY e.status = 'rascunho' DESC, e.data DESC, e.id DESC`,
  );
}

export function lerEntrada(ctx: Contexto, id: number): EntradaCompleta {
  const e = ctx.banco.um<Omit<EntradaCompleta, 'itens' | 'contas' | 'contasGuardadas'> & { contasGuardadas: string | null }>(
    `SELECT e.id, e.status, e.data, e.fornecedor_id AS fornecedorId, f.nome AS fornecedor, e.numero_documento AS numeroDocumento,
       e.frete_centavos AS freteCentavos, e.desconto_centavos AS descontoCentavos, e.total_centavos AS totalCentavos,
       e.observacao, e.confirmada_em AS confirmadaEm, e.cancelada_em AS canceladaEm, e.motivo_cancelamento AS motivoCancelamento,
       e.contas_guardadas AS contasGuardadas
     FROM entradas e LEFT JOIN fornecedores f ON f.id = e.fornecedor_id WHERE e.id = ?`,
    [id],
  );
  if (!e) throw new ErroNegocio('Entrada não encontrada.', 'nao_encontrado');
  return {
    ...e,
    contasGuardadas: e.contasGuardadas === null ? null : (JSON.parse(e.contasGuardadas) as ContasGuardadas),
    itens: ctx.banco.todos(
      `SELECT i.variacao_id AS variacaoId, i.quantidade, i.custo_unitario_centavos AS custoCentavos, v.produto_id AS produtoId,
         v.produto_nome AS produtoNome, v.cor_nome AS corNome, v.tamanho_nome AS tamanhoNome, v.descricao
       FROM entrada_itens i JOIN v_variacoes v ON v.variacao_id = i.variacao_id
       WHERE i.entrada_id = ? ORDER BY i.id`,
      [id],
    ),
    contas: ctx.banco.todos(
      `SELECT id, parcela, vencimento, valor_centavos AS valorCentavos, status FROM contas_pagar WHERE entrada_id = ? ORDER BY parcela`,
      [id],
    ),
  };
}

export function totalDaEntrada(e: { itens: ItemEntrada[]; freteCentavos: number; descontoCentavos: number }): number {
  return e.itens.reduce((s, i) => s + i.quantidade * i.custoCentavos, 0) + e.freteCentavos - e.descontoCentavos;
}

function exigirRascunho(ctx: Contexto, id: number): void {
  const status = ctx.banco.um<{ status: StatusEntrada }>('SELECT status FROM entradas WHERE id = ?', [id])?.status;
  if (!status) throw new ErroNegocio('Entrada não encontrada.', 'nao_encontrado');
  if (status !== 'rascunho') throw new ErroNegocio('Esta entrada já foi concluída e não pode mais ser alterada.', 'conflito');
}

export function guardarRascunho(ctx: Contexto, d: EntradaParaSalvar): number {
  if (d.data > hoje(ctx)) throw new ErroNegocio('A data da entrada não pode ser no futuro.', 'validacao', 'data');
  if (new Set(d.itens.map((i) => i.variacaoId)).size !== d.itens.length) {
    throw new ErroNegocio('A mesma peça está duas vezes nesta entrada. Junte as quantidades.', 'validacao', 'itens');
  }
  // Desconto digitado antes dos custos deixa a conta negativa: guarda assim mesmo, e concluir confere.
  const total = Math.max(0, totalDaEntrada(d));
  return ctx.banco.transacao(() => {
    let id = d.id ?? null;
    const valores = {
      fornecedor: d.fornecedorId ?? null,
      numero: d.numeroDocumento ?? null,
      data: d.data,
      frete: d.freteCentavos,
      desconto: d.descontoCentavos,
      total,
      observacao: d.observacao ?? null,
      contas: d.contas ? JSON.stringify(d.contas) : null,
    };
    if (id === null) {
      id = ctx.banco.executar(
        `INSERT INTO entradas (fornecedor_id, numero_documento, data, frete_centavos, desconto_centavos, total_centavos, observacao, contas_guardadas, criado_em)
         VALUES (:fornecedor, :numero, :data, :frete, :desconto, :total, :observacao, :contas, :agora)`,
        { ...valores, agora: ctx.agora() },
      ).id;
    } else {
      exigirRascunho(ctx, id);
      ctx.banco.executar(
        `UPDATE entradas SET fornecedor_id = :fornecedor, numero_documento = :numero, data = :data, frete_centavos = :frete,
           desconto_centavos = :desconto, total_centavos = :total, observacao = :observacao, contas_guardadas = :contas WHERE id = :id`,
        { ...valores, id },
      );
      ctx.banco.executar('DELETE FROM entrada_itens WHERE entrada_id = ?', [id]);
    }
    for (const i of d.itens) {
      ctx.banco.executar(
        'INSERT INTO entrada_itens (entrada_id, variacao_id, quantidade, custo_unitario_centavos) VALUES (?, ?, ?, ?)',
        [id, i.variacaoId, i.quantidade, i.custoCentavos],
      );
    }
    return id;
  });
}

export function concluirEntrada(ctx: Contexto, d: EntradaParaSalvar & { parcelas: ParcelaCompra[] }): number {
  if (d.itens.length === 0) {
    throw new ErroNegocio('Coloque pelo menos uma peça na entrada, com a quantidade que chegou.', 'validacao', 'itens');
  }
  const total = totalDaEntrada(d);
  if (total < 0) throw new ErroNegocio('O desconto é maior que o valor da compra.', 'validacao', 'descontoCentavos');
  if (d.parcelas.length > 0) {
    const soma = d.parcelas.reduce((s, p) => s + p.valorCentavos, 0);
    if (soma !== total) {
      throw new ErroNegocio(
        `As parcelas somam ${formatarDinheiro(soma)}, mas a compra é de ${formatarDinheiro(total)}. Acerte os valores.`,
        'validacao',
        'parcelas',
      );
    }
  }
  return ctx.banco.transacao(() => {
    const id = guardarRascunho(ctx, { ...d, contas: null });
    const inativa = ctx.banco.um<{ descricao: string }>(
      `SELECT v.descricao FROM entrada_itens i JOIN v_variacoes v ON v.variacao_id = i.variacao_id WHERE i.entrada_id = ? AND NOT v.ativo`,
      [id],
    );
    if (inativa) {
      throw new ErroNegocio(`"${inativa.descricao}" está desativada. Reative no cadastro do produto ou tire da entrada.`, 'conflito', 'itens');
    }
    ctx.banco.executar("UPDATE entradas SET status = 'confirmada', confirmada_em = ? WHERE id = ?", [ctx.agora(), id]);
    for (const i of d.itens) {
      movimentar(ctx, {
        variacaoId: i.variacaoId,
        tipo: 'entrada',
        quantidade: i.quantidade,
        motivo: `Entrada nº ${id}`,
        origem: { tipo: 'entrada', id },
        custoUnitarioCentavos: i.custoCentavos,
      });
    }
    if (d.parcelas.length > 0) {
      criarContasPagar(ctx, {
        descricao: d.numeroDocumento ? `Compra nº ${id}, nota ${d.numeroDocumento}` : `Compra nº ${id}`,
        parcelas: d.parcelas,
        fornecedorId: d.fornecedorId ?? null,
        entradaId: id,
        categoriaDespesaId:
          ctx.banco.um<{ id: number }>("SELECT id FROM categorias_despesa WHERE nome = 'Mercadoria'")?.id ?? null,
        numeroDocumento: d.numeroDocumento ?? null,
      });
    }
    return id;
  });
}

export function apagarRascunho(ctx: Contexto, id: number): void {
  exigirRascunho(ctx, id);
  ctx.banco.executar('DELETE FROM entradas WHERE id = ?', [id]);
}

/** Entradas que ainda valem para a peça, da mais nova para a mais antiga. */
const ULTIMO_CUSTO = `
  SELECT m.origem_id AS entradaId, m.custo_unitario_centavos AS custo FROM movimentacoes m
  WHERE m.variacao_id = ? AND m.tipo IN ('entrada', 'saldo_inicial')
    AND NOT EXISTS (SELECT 1 FROM movimentacoes e WHERE e.estorno_de_id = m.id)
  ORDER BY m.id DESC LIMIT 1`;

export function cancelarEntrada(ctx: Contexto, id: number, motivo: string): void {
  ctx.banco.transacao(() => {
    const entrada = lerEntrada(ctx, id);
    if (entrada.status === 'rascunho') {
      throw new ErroNegocio('Esta entrada ainda não foi concluída. Apague em vez de cancelar.', 'conflito');
    }
    if (entrada.status === 'cancelada') throw new ErroNegocio('Esta entrada já foi cancelada.', 'conflito');
    // Conta paga só em parte continua "aberta", mas o dinheiro já saiu.
    const pago = ctx.banco.valor<number>(
      `SELECT COUNT(*) FROM contas_pagar c WHERE c.entrada_id = ? AND (c.status = 'paga'
         OR COALESCE((SELECT SUM(p.valor_centavos) FROM pagamentos p WHERE p.conta_pagar_id = c.id), 0) <> 0)`,
      [id],
    );
    if (pago > 0) {
      throw new ErroNegocio(
        'Esta compra já tem conta paga. Desfaça o pagamento em Contas a pagar e depois cancele a entrada.',
        'conflito',
      );
    }
    // Se o custo atual da peça veio desta entrada, ele volta para o da compra anterior.
    const comCustoDaqui = entrada.itens.filter((i) => {
      const atual = ctx.banco.valor<number>('SELECT custo_centavos FROM v_variacoes WHERE variacao_id = ?', [i.variacaoId]);
      const ultima = ctx.banco.um<{ entradaId: number | null; custo: number }>(ULTIMO_CUSTO, [i.variacaoId]);
      return ultima?.entradaId === id && atual === i.custoCentavos;
    });
    try {
      estornarMovimentacoes(ctx, { tipo: 'entrada', id }, `Entrada cancelada: ${motivo}`);
    } catch (erro) {
      if (erro instanceof ErroNegocio && erro.codigo === 'estoque_insuficiente') {
        throw new ErroNegocio(
          `Não dá para cancelar: parte das peças desta entrada já saiu da loja. ${erro.message} Se a quantidade foi lançada errada, corrija em Ajustes.`,
          'estoque_insuficiente',
        );
      }
      throw erro;
    }
    for (const i of comCustoDaqui) {
      const anterior = ctx.banco.um<{ custo: number }>(ULTIMO_CUSTO, [i.variacaoId])?.custo ?? null;
      ctx.banco.executar(
        `UPDATE variacoes SET custo_centavos =
           NULLIF(:custo, (SELECT custo_centavos FROM produtos WHERE id = variacoes.produto_id)) WHERE id = :id`,
        { custo: anterior, id: i.variacaoId },
      );
    }
    ctx.banco.executar(
      "UPDATE contas_pagar SET status = 'cancelada', cancelada_em = ?, motivo_cancelamento = ? WHERE entrada_id = ? AND status = 'aberta'",
      [ctx.agora(), `Entrada nº ${id} cancelada`, id],
    );
    ctx.banco.executar("UPDATE entradas SET status = 'cancelada', cancelada_em = ?, motivo_cancelamento = ? WHERE id = ?", [
      ctx.agora(),
      motivo,
      id,
    ]);
  });
}
