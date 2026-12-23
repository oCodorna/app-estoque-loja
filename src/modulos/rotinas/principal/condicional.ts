import { formatarDia, formatarMomento } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import { hoje, type Contexto } from '../../../principal/nucleo/contexto';
import { ErroNegocio } from '../../../principal/nucleo/erros';
import { movimentar, reativandoPecas } from '../../../principal/nucleo/estoque';
import { conferirParcelasDoFiado, exigirVendedor, registrarVenda } from '../../../principal/nucleo/vendas';
import { escaparHtml } from '../../../principal/plataforma';
import { diasDeAtraso } from '../calculos';
import type {
  AcertoCondicional,
  Condicional,
  CondicionalItem,
  CondicionalResumo,
  NovaCondicional,
  ResultadoAcerto,
} from '../contrato';
import { documentoPdf, tabelaPdf } from './pdf';
import { umaVez } from './pedido';

const PENDENTE = '(i.quantidade - i.quantidade_devolvida - i.quantidade_vendida)';
const MAXIMO_ENCERRADAS = 1000;

const CONSULTA_RESUMO = `
  SELECT c.id, cl.nome AS clienteNome, cl.telefone, c.status, c.criado_em AS criadoEm,
    c.retorno_previsto AS retornoPrevisto, COALESCE(SUM(i.quantidade), 0) AS pecas,
    COALESCE(SUM(${PENDENTE}), 0) AS pecasPendentes,
    COALESCE(SUM(${PENDENTE} * i.preco_unitario_centavos), 0) AS valorPendenteCentavos
  FROM condicionais c JOIN clientes cl ON cl.id = c.cliente_id
  LEFT JOIN condicional_itens i ON i.condicional_id = c.id`;

const comAtraso = (ctx: Contexto, c: Omit<CondicionalResumo, 'diasAtraso'>): CondicionalResumo => ({
  ...c,
  diasAtraso: c.status === 'aberta' ? diasDeAtraso(c.retornoPrevisto, hoje(ctx)) : 0,
});

/** Abertas primeiro, começando pela que vence (ou venceu) antes. */
export function listarCondicionais(ctx: Contexto, situacao: 'abertas' | 'todas'): CondicionalResumo[] {
  return ctx.banco
    .todos<Omit<CondicionalResumo, 'diasAtraso'>>(
      `${CONSULTA_RESUMO} WHERE c.status = 'aberta' OR ? GROUP BY c.id
       ORDER BY c.status <> 'aberta', CASE WHEN c.status = 'aberta' THEN c.retorno_previsto END, c.id DESC
       LIMIT ${MAXIMO_ENCERRADAS}`,
      [situacao === 'todas' ? 1 : 0],
    )
    .map((c) => comAtraso(ctx, c));
}

export function obterCondicional(ctx: Contexto, id: number): Condicional {
  const resumo = ctx.banco.um<Omit<CondicionalResumo, 'diasAtraso'>>(`${CONSULTA_RESUMO} WHERE c.id = ? GROUP BY c.id`, [
    id,
  ]);
  const extra = ctx.banco.um<
    Pick<Condicional, 'clienteId' | 'vendedorId' | 'vendedorNome' | 'observacao' | 'encerradaEm'>
  >(
    `SELECT c.cliente_id AS clienteId, c.vendedor_id AS vendedorId, v.nome AS vendedorNome, c.observacao,
       c.encerrada_em AS encerradaEm
     FROM condicionais c LEFT JOIN vendedores v ON v.id = c.vendedor_id WHERE c.id = ?`,
    [id],
  );
  if (!resumo || !extra) throw new ErroNegocio('Condicional não encontrada.', 'nao_encontrado');
  return {
    ...comAtraso(ctx, resumo),
    ...extra,
    itens: ctx.banco.todos<CondicionalItem>(
      `SELECT i.id, i.variacao_id AS variacaoId, v.descricao, v.codigo_barras AS codigoBarras, i.quantidade,
         i.quantidade_devolvida AS devolvida, i.quantidade_vendida AS vendida, ${PENDENTE} AS pendente,
         i.preco_unitario_centavos AS precoCentavos
       FROM condicional_itens i JOIN v_variacoes v ON v.variacao_id = i.variacao_id
       WHERE i.condicional_id = ? ORDER BY i.id`,
      [id],
    ),
    vendas: ctx.banco
      .todos<{ id: number; criadoEm: string; totalCentavos: number; status: string }>(
        `SELECT id, criado_em AS criadoEm, total_centavos AS totalCentavos, status
         FROM vendas WHERE condicional_id = ? ORDER BY id`,
        [id],
      )
      .map(({ status, ...v }) => ({ ...v, cancelada: status === 'cancelada' })),
  };
}

function exigirAberta(ctx: Contexto, id: number): Condicional {
  const condicional = obterCondicional(ctx, id);
  if (condicional.status !== 'aberta') {
    throw new ErroNegocio(
      `Esta condicional já foi ${condicional.status === 'encerrada' ? 'encerrada' : 'cancelada'}.`,
      'conflito',
    );
  }
  return condicional;
}

function exigirPrazoFuturo(ctx: Contexto, dia: string, campo: string): void {
  if (dia < hoje(ctx)) throw new ErroNegocio('O prazo de volta precisa ser de hoje em diante.', 'validacao', campo);
}

export function criarCondicional(ctx: Contexto, dados: NovaCondicional): number {
  return umaVez(ctx, 'condicional.criar', dados.pedido, () => {
    if (dados.itens.length === 0) throw new ErroNegocio('Inclua pelo menos uma peça.', 'validacao', 'itens');
    exigirPrazoFuturo(ctx, dados.retornoPrevisto, 'retornoPrevisto');
    if (!ctx.banco.um('SELECT 1 FROM clientes WHERE id = ? AND ativo = 1', [dados.clienteId])) {
      throw new ErroNegocio('Escolha o cliente que vai levar as peças.', 'validacao', 'clienteId');
    }
    // A venda do acerto sai no nome deste vendedor.
    exigirVendedor(ctx, dados.vendedorId);
    const quantidades = new Map<number, number>();
    for (const i of dados.itens) quantidades.set(i.variacaoId, (quantidades.get(i.variacaoId) ?? 0) + i.quantidade);
    const { id } = ctx.banco.executar(
      `INSERT INTO condicionais (cliente_id, vendedor_id, retorno_previsto, observacao, criado_em)
       VALUES (?, ?, ?, ?, ?)`,
      [dados.clienteId, dados.vendedorId ?? null, dados.retornoPrevisto, dados.observacao ?? null, ctx.agora()],
    );
    for (const [variacaoId, quantidade] of quantidades) {
      const preco = ctx.banco.valor<number | undefined>('SELECT preco_centavos FROM v_variacoes WHERE variacao_id = ?', [
        variacaoId,
      ]);
      if (preco === undefined) throw new ErroNegocio('Peça não encontrada.', 'nao_encontrado');
      // O preço fica combinado na saída: se a loja remarcar depois, vale o que o cliente viu.
      ctx.banco.executar(
        `INSERT INTO condicional_itens (condicional_id, variacao_id, quantidade, preco_unitario_centavos)
         VALUES (?, ?, ?, ?)`,
        [id, variacaoId, quantidade, preco],
      );
      movimentar(ctx, {
        variacaoId,
        tipo: 'condicional_saida',
        quantidade,
        motivo: `Condicional nº ${id}`,
        origem: { tipo: 'condicional', id },
      });
    }
    return id;
  });
}

function devolver(ctx: Contexto, condicionalId: number, item: CondicionalItem, quantidade: number, motivo: string): void {
  const { alteradas } = ctx.banco.executar(
    `UPDATE condicional_itens AS i SET quantidade_devolvida = quantidade_devolvida + :qtd
     WHERE i.id = :item AND i.condicional_id = :condicional AND ${PENDENTE} >= :qtd`,
    { qtd: quantidade, item: item.id, condicional: condicionalId },
  );
  if (alteradas === 0) {
    throw new ErroNegocio(`"${item.descricao}" não tem ${quantidade} peça(s) com o cliente.`, 'conflito', 'itens');
  }
  movimentar(ctx, {
    variacaoId: item.variacaoId,
    tipo: 'condicional_retorno',
    quantidade,
    motivo,
    origem: { tipo: 'condicional', id: condicionalId },
  });
}

export function acertarCondicional(ctx: Contexto, dados: AcertoCondicional): ResultadoAcerto {
  return umaVez(ctx, 'condicional.acertar', dados.pedido, () => {
    const condicional = exigirAberta(ctx, dados.id);
    const linhas = dados.itens
      .filter((i) => i.devolver > 0 || i.vender > 0)
      .map((i) => {
        const item = condicional.itens.find((c) => c.id === i.itemId);
        if (!item) throw new ErroNegocio('Esta peça não é desta condicional.', 'nao_encontrado', 'itens');
        if (i.devolver + i.vender > item.pendente) {
          throw new ErroNegocio(
            `"${item.descricao}": o cliente está com ${item.pendente} e foram informadas ${i.devolver + i.vender}.`,
            'validacao',
            'itens',
          );
        }
        return { ...i, item };
      });
    if (linhas.length === 0) {
      throw new ErroNegocio('Diga o que voltou e o que o cliente comprou.', 'validacao', 'itens');
    }
    const { reativados } = reativandoPecas(ctx, () => {
      for (const l of linhas) {
        if (l.devolver > 0) devolver(ctx, dados.id, l.item, l.devolver, `Retorno da condicional nº ${dados.id}`);
      }
    });

    const vendidas = linhas.filter((l) => l.vender > 0);
    if (vendidas.length === 0 && dados.pagamentos.length > 0) {
      throw new ErroNegocio('Não há peça vendida para receber pagamento.', 'validacao', 'pagamentos');
    }
    if (dados.pagamentos.some((p) => p.forma === 'troca')) {
      throw new ErroNegocio('Troca é feita na tela de trocas e devoluções.', 'validacao', 'pagamentos');
    }
    if (dados.fiado) {
      const noFiado = dados.pagamentos.filter((p) => p.forma === 'crediario').reduce((t, p) => t + p.valorCentavos, 0);
      if (noFiado > 0) conferirParcelasDoFiado(ctx, noFiado, dados.fiado);
    }
    const venda =
      vendidas.length === 0
        ? null
        : registrarVenda(ctx, {
            clienteId: condicional.clienteId,
            vendedorId: condicional.vendedorId,
            condicionalId: dados.id,
            itens: vendidas.map((l) => ({
              variacaoId: l.item.variacaoId,
              quantidade: l.vender,
              precoUnitarioCentavos: l.item.precoCentavos,
              condicionalItemId: l.item.id,
            })),
            descontoCentavos: dados.descontoCentavos ?? 0,
            pagamentos: dados.pagamentos,
            ...(dados.fiado ? { fiado: dados.fiado } : {}),
          });

    const encerrada = encerrarSeVazia(ctx, dados.id);
    if (!encerrada && dados.novoRetorno) mudarPrazo(ctx, dados.id, dados.novoRetorno);
    return {
      vendaId: venda?.vendaId ?? null,
      totalCentavos: venda?.totalCentavos ?? 0,
      trocoCentavos: venda?.trocoCentavos ?? 0,
      encerrada,
      reativados,
    };
  });
}

function encerrarSeVazia(ctx: Contexto, id: number): boolean {
  return (
    ctx.banco.executar(
      `UPDATE condicionais SET status = 'encerrada', encerrada_em = ?
       WHERE id = ? AND status = 'aberta'
         AND NOT EXISTS (SELECT 1 FROM condicional_itens i WHERE i.condicional_id = condicionais.id AND ${PENDENTE} > 0)`,
      [ctx.agora(), id],
    ).alteradas > 0
  );
}

export function mudarPrazo(ctx: Contexto, id: number, retornoPrevisto: string): void {
  exigirAberta(ctx, id);
  exigirPrazoFuturo(ctx, retornoPrevisto, 'retornoPrevisto');
  ctx.banco.executar('UPDATE condicionais SET retorno_previsto = ? WHERE id = ?', [retornoPrevisto, id]);
}

export function cancelarCondicional(ctx: Contexto, id: number): { reativados: string[] } {
  const { reativados } = reativandoPecas(ctx, () => {
    const condicional = exigirAberta(ctx, id);
    if (condicional.itens.some((i) => i.vendida > 0)) {
      throw new ErroNegocio(
        'Já houve venda nesta condicional, então ela não pode ser cancelada. Faça o acerto das peças que voltaram.',
        'conflito',
      );
    }
    for (const item of condicional.itens) {
      if (item.pendente > 0) devolver(ctx, id, item, item.pendente, `Cancelamento da condicional nº ${id}`);
    }
    ctx.banco.executar("UPDATE condicionais SET status = 'cancelada', encerrada_em = ? WHERE id = ?", [ctx.agora(), id]);
  });
  return { reativados };
}

export function htmlComprovante(ctx: Contexto, id: number): string {
  const c = obterCondicional(ctx, id);
  if (c.status === 'cancelada') throw new ErroNegocio('Esta condicional foi cancelada.', 'conflito');
  const itens = c.itens.filter((i) => i.quantidade > 0);
  const total = itens.reduce((s, i) => s + i.quantidade * i.precoCentavos, 0);
  const jaAcertou = itens.some((i) => i.devolvida + i.vendida > 0);
  const colunas = [
    { titulo: 'Peça' },
    { titulo: 'Código' },
    { titulo: 'Levou', direita: true },
    ...(jaAcertou ? [{ titulo: 'Voltou', direita: true }, { titulo: 'Comprou', direita: true }] : []),
    { titulo: 'Preço', direita: true },
    { titulo: 'Total', direita: true },
  ];
  const linhas = itens.map((i) => [
    i.descricao,
    i.codigoBarras,
    String(i.quantidade),
    ...(jaAcertou ? [String(i.devolvida), String(i.vendida)] : []),
    formatarDinheiro(i.precoCentavos),
    formatarDinheiro(i.quantidade * i.precoCentavos),
  ]);
  const rodape = ['Total', '', String(c.pecas), ...(jaAcertou ? ['', ''] : []), '', formatarDinheiro(total)];
  return documentoPdf(
    ctx,
    `Condicional nº ${id}`,
    `<p><strong>Cliente:</strong> ${escaparHtml(c.clienteNome)}${c.telefone ? ` · ${escaparHtml(c.telefone)}` : ''}</p>
     <p><strong>Saída:</strong> ${formatarMomento(c.criadoEm)} · <strong>Devolver até:</strong> ${formatarDia(c.retornoPrevisto)}</p>
     ${c.vendedorNome ? `<p><strong>Atendimento:</strong> ${escaparHtml(c.vendedorNome)}</p>` : ''}
     ${tabelaPdf(colunas, linhas, rodape)}
     ${c.observacao ? `<p><strong>Observação:</strong> ${escaparHtml(c.observacao)}</p>` : ''}
     <p>Recebi as peças acima para provar em casa. Vou devolver sem uso e com etiqueta até a data combinada.
     O que eu não devolver será cobrado pelo preço desta lista.</p>
     <div class="assinatura">${escaparHtml(c.clienteNome)}</div>`,
  );
}
