import { formatarDia, formatarMomento, somarMeses } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import { FORMAS_PAGAMENTO, type FormaPagamento } from '../../../compartilhado/dominio';
import {
  creditoDoCliente,
  estornarPagamentos,
  exigirCaixaAberto,
  registrarPagamento,
  semFaltarDinheiro,
} from '../../../principal/nucleo/caixa';
import { lerConfig } from '../../../principal/nucleo/configuracoes';
import { hoje, type Contexto } from '../../../principal/nucleo/contexto';
import { baixarParcela, calcularParcelas, criarCrediario, dividaDoCliente, estornarBaixas } from '../../../principal/nucleo/crediario';
import { ErroNegocio } from '../../../principal/nucleo/erros';
import { escaparHtml } from '../../../principal/plataforma';
import { calcularEncargos, diasDeAtraso, distribuirRecebimento } from '../calculos';
import type { Devedor, FichaFiado, NovoRecebimento, ParcelaFiado, RecebimentoFiado } from '../contrato';
import { documentoPdf, tabelaPdf } from './pdf';
import { umaVez } from './pedido';

export function listarDevedores(ctx: Contexto, incluirQuitados: boolean): Devedor[] {
  const dia = hoje(ctx);
  return ctx.banco
    .todos<Omit<Devedor, 'diasAtraso'> & { maisAntigo: string | null }>(
      `SELECT c.id AS clienteId, c.nome, c.telefone, SUM(p.aberto_centavos) AS abertoCentavos,
         SUM(CASE WHEN p.vencimento < :hoje THEN p.aberto_centavos ELSE 0 END) AS atrasadoCentavos,
         MIN(CASE WHEN p.aberto_centavos > 0 THEN p.vencimento END) AS maisAntigo,
         MIN(CASE WHEN p.aberto_centavos > 0 AND p.vencimento >= :hoje THEN p.vencimento END) AS proximoVencimento
       FROM v_parcelas p JOIN clientes c ON c.id = p.cliente_id
       GROUP BY c.id HAVING SUM(p.aberto_centavos) > 0 OR :quitados
       ORDER BY atrasadoCentavos > 0 DESC, maisAntigo IS NULL, maisAntigo, normalizar(c.nome)`,
      { hoje: dia, quitados: incluirQuitados ? 1 : 0 },
    )
    .map(({ maisAntigo, ...d }) => ({ ...d, diasAtraso: maisAntigo ? diasDeAtraso(maisAntigo, dia) : 0 }));
}

/** Parcelas do cliente, da que vence primeiro para a última. */
function parcelasDoCliente(ctx: Contexto, clienteId: number): ParcelaFiado[] {
  const dia = hoje(ctx);
  const taxas = {
    multaPontos: lerConfig(ctx, 'crediario.multa_pontos'),
    jurosMesPontos: lerConfig(ctx, 'crediario.juros_mes_pontos'),
  };
  return ctx.banco
    .todos<Omit<ParcelaFiado, 'diasAtraso' | 'encargosCentavos'> & { ultimoPagamento: string | null }>(
      `SELECT p.parcela_id AS parcelaId, p.crediario_id AS crediarioId, p.venda_id AS vendaId, p.numero,
         (SELECT COUNT(*) FROM crediario_parcelas t WHERE t.crediario_id = p.crediario_id) AS totalParcelas,
         p.vencimento, p.valor_centavos AS valorCentavos, p.aberto_centavos AS abertoCentavos,
         (SELECT r.vencimento_anterior FROM parcela_renegociacoes r WHERE r.parcela_id = p.parcela_id
            ORDER BY r.id LIMIT 1) AS vencimentoOriginal,
         COALESCE((SELECT SUM(b.valor_centavos) FROM parcela_baixas b JOIN recebimentos r ON r.id = b.recebimento_id
            WHERE b.parcela_id = p.parcela_id AND b.tipo = 'recebimento' AND r.status = 'concluido'), 0) AS recebidoCentavos,
         COALESCE((SELECT SUM(b.valor_centavos) FROM parcela_baixas b LEFT JOIN parcela_baixas o ON o.id = b.estorno_de_id
            WHERE b.parcela_id = p.parcela_id AND COALESCE(o.tipo, b.tipo) = 'perda'), 0) AS perdoadoCentavos,
         (SELECT MAX(b.criado_em) FROM parcela_baixas b JOIN recebimentos r ON r.id = b.recebimento_id
            WHERE b.parcela_id = p.parcela_id AND b.tipo = 'recebimento' AND r.status = 'concluido') AS ultimoPagamento
       FROM v_parcelas p WHERE p.cliente_id = ? ORDER BY p.vencimento, p.crediario_id, p.numero`,
      [clienteId],
    )
    .map(({ ultimoPagamento, ...p }) => ({
      ...p,
      diasAtraso: p.abertoCentavos > 0 ? diasDeAtraso(p.vencimento, dia) : 0,
      encargosCentavos: calcularEncargos({ ...p, ultimoPagamento }, dia, taxas),
    }));
}

const nomeDaParcela = (p: { vendaId: number | null; numero: number; totalParcelas: number }) =>
  `${p.vendaId === null ? 'Dívida antiga' : `Venda nº ${p.vendaId}`}, parcela ${p.numero}/${p.totalParcelas}`;

export function obterFicha(ctx: Contexto, clienteId: number): FichaFiado {
  const cliente = ctx.banco.um<{ nome: string; telefone: string | null; limite: number | null }>(
    'SELECT nome, telefone, limite_fiado_centavos AS limite FROM clientes WHERE id = ?',
    [clienteId],
  );
  if (!cliente) throw new ErroNegocio('Cliente não encontrado.', 'nao_encontrado');
  const parcelas = parcelasDoCliente(ctx, clienteId);
  const porId = new Map(parcelas.map((p) => [p.parcelaId, p]));
  return {
    clienteId,
    nome: cliente.nome,
    telefone: cliente.telefone,
    limiteCentavos: cliente.limite,
    creditoCentavos: creditoDoCliente(ctx, clienteId),
    abertoCentavos: parcelas.reduce((s, p) => s + p.abertoCentavos, 0),
    atrasadoCentavos: parcelas.reduce((s, p) => s + (p.diasAtraso > 0 ? p.abertoCentavos : 0), 0),
    parcelas,
    recebimentos: ctx.banco
      .todos<Omit<RecebimentoFiado, 'formas' | 'cancelado'> & { formas: string | null; status: string }>(
        `SELECT r.id, r.criado_em AS criadoEm, r.total_centavos AS totalCentavos, r.juros_centavos AS jurosCentavos,
           r.status, r.motivo_cancelamento AS motivoCancelamento,
           COALESCE((SELECT SUM(b.valor_centavos) FROM parcela_baixas b
              WHERE b.recebimento_id = r.id AND b.tipo = 'desconto'), 0) AS descontoCentavos,
           (SELECT GROUP_CONCAT(DISTINCT g.forma) FROM pagamentos g
              WHERE g.recebimento_id = r.id AND g.estorno_de_id IS NULL) AS formas
         FROM recebimentos r WHERE r.cliente_id = ? ORDER BY r.id DESC`,
        [clienteId],
      )
      .map(({ status, formas, ...r }) => ({
        ...r,
        formas: (formas?.split(',') ?? []) as FormaPagamento[],
        cancelado: status === 'cancelado',
      })),
    renegociacoes: ctx.banco
      .todos<{ id: number; criadoEm: string; parcelaId: number; de: string; para: string; motivo: string | null }>(
        `SELECT n.id, n.criado_em AS criadoEm, n.parcela_id AS parcelaId, n.vencimento_anterior AS de,
           n.vencimento_novo AS para, n.motivo
         FROM parcela_renegociacoes n JOIN v_parcelas p ON p.parcela_id = n.parcela_id
         WHERE p.cliente_id = ? ORDER BY n.id DESC`,
        [clienteId],
      )
      .map(({ parcelaId, ...n }) => {
        const p = porId.get(parcelaId);
        return { ...n, parcela: p ? nomeDaParcela(p) : '' };
      }),
  };
}

/** As parcelas pedidas, em ordem de vencimento. Recusa parcela de outro cliente ou já quitada. */
function parcelasAbertas(ctx: Contexto, clienteId: number, ids: readonly number[]): ParcelaFiado[] {
  const pedidas = new Set(ids);
  if (pedidas.size === 0) throw new ErroNegocio('Escolha pelo menos uma parcela.', 'validacao', 'parcelaIds');
  const achadas = parcelasDoCliente(ctx, clienteId).filter((p) => pedidas.has(p.parcelaId));
  if (achadas.length !== pedidas.size) throw new ErroNegocio('Parcela não encontrada para este cliente.', 'nao_encontrado');
  if (achadas.some((p) => p.abertoCentavos <= 0)) {
    throw new ErroNegocio('Uma das parcelas já está quitada. Confira a ficha e escolha de novo.', 'conflito', 'parcelaIds');
  }
  return achadas;
}

export function receberFiado(ctx: Contexto, dados: NovoRecebimento): { recebimentoId: number; trocoCentavos: number } {
  return umaVez(ctx, 'fiado.receber', dados, () => {
    const caixa = exigirCaixaAberto(ctx);
    const parcelas = parcelasAbertas(ctx, dados.clienteId, dados.parcelaIds);
    const juros = dados.jurosCentavos ?? 0;
    const desconto = dados.descontoCentavos ?? 0;
    if (dados.pagamentos.length === 0 || dados.pagamentos.some((p) => p.valorCentavos <= 0)) {
      throw new ErroNegocio('Informe quanto o cliente está pagando.', 'validacao', 'pagamentos');
    }
    if (dados.pagamentos.some((p) => p.forma === 'crediario' || p.forma === 'troca')) {
      throw new ErroNegocio('Escolha outra forma: fiado não se paga com fiado nem com troca.', 'validacao', 'pagamentos');
    }
    const pago = dados.pagamentos.reduce((s, p) => s + p.valorCentavos, 0);
    const principal = pago - juros;
    const aberto = parcelas.reduce((s, p) => s + p.abertoCentavos, 0);
    if (principal <= 0) {
      throw new ErroNegocio('O valor pago precisa ser maior que a multa e os juros.', 'validacao', 'pagamentos');
    }
    if (desconto > aberto) {
      throw new ErroNegocio('O desconto é maior que a dívida escolhida.', 'validacao', 'descontoCentavos');
    }
    if (principal + desconto > aberto) {
      throw new ErroNegocio(
        `O valor passa da dívida escolhida. O máximo a receber é ${formatarDinheiro(aberto - desconto + juros)}.`,
        'validacao',
        'pagamentos',
      );
    }
    const recebimentoId = ctx.banco.executar(
      `INSERT INTO recebimentos (cliente_id, caixa_id, juros_centavos, total_centavos, observacao, criado_em)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [dados.clienteId, caixa.id, juros, pago, dados.observacao ?? null, ctx.agora()],
    ).id;
    for (const parte of distribuirRecebimento(parcelas, principal, desconto)) {
      const { parcelaId } = parte;
      if (parte.pagoCentavos > 0) {
        baixarParcela(ctx, { parcelaId, tipo: 'recebimento', valorCentavos: parte.pagoCentavos, recebimentoId });
      }
      if (parte.descontoCentavos > 0) {
        baixarParcela(ctx, { parcelaId, tipo: 'desconto', valorCentavos: parte.descontoCentavos, recebimentoId });
      }
    }
    for (const p of dados.pagamentos) {
      registrarPagamento(ctx, { ...p, documento: { tipo: 'recebimento', id: recebimentoId }, clienteId: dados.clienteId });
    }
    const troco = dados.pagamentos.reduce((s, p) => s + (p.entregueCentavos ?? p.valorCentavos) - p.valorCentavos, 0);
    return { recebimentoId, trocoCentavos: troco };
  });
}

export function estornarRecebimento(ctx: Contexto, recebimentoId: number, motivo: string): void {
  semFaltarDinheiro(ctx, () => {
    const recebimento = ctx.banco.um<{ cliente_id: number; status: string }>(
      'SELECT cliente_id, status FROM recebimentos WHERE id = ?',
      [recebimentoId],
    );
    if (!recebimento) throw new ErroNegocio('Recebimento não encontrado.', 'nao_encontrado');
    if (recebimento.status === 'cancelado') throw new ErroNegocio('Este recebimento já foi desfeito.', 'conflito');
    // A venda cancelada já acertou com o cliente o que ele tinha pago: reabrir a parcela criaria dívida sem venda.
    const vendaCancelada = ctx.banco.um(
      `SELECT 1 FROM parcela_baixas b JOIN v_parcelas p ON p.parcela_id = b.parcela_id JOIN vendas v ON v.id = p.venda_id
       WHERE b.recebimento_id = ? AND v.status = 'cancelada'`,
      [recebimentoId],
    );
    if (vendaCancelada) {
      throw new ErroNegocio('A venda desta parcela foi cancelada, então o recebimento não pode mais ser desfeito.', 'conflito');
    }
    // Peça já devolvida com dinheiro, crédito ou troca: reabrir a parcela cobraria de novo o que o cliente devolveu.
    // Segue as trocas, porque a peça que saiu nelas também pode ter voltado. Só não atrapalha a devolução que baixou a
    // dívida no valor inteiro: a parte que tinha sido desconto ou perdão não baixou nada e voltaria a ser cobrada.
    const devolucao = ctx.banco.um<{ id: number }>(
      `WITH RECURSIVE ligadas (venda_id) AS (
         SELECT p.venda_id FROM parcela_baixas b JOIN v_parcelas p ON p.parcela_id = b.parcela_id
           WHERE b.recebimento_id = :id AND p.venda_id IS NOT NULL
         UNION
         SELECT d.venda_nova_id FROM devolucoes d JOIN ligadas l ON l.venda_id = d.venda_id
           WHERE d.status = 'concluida' AND d.venda_nova_id IS NOT NULL
       )
       SELECT d.id FROM devolucoes d JOIN ligadas l ON l.venda_id = d.venda_id
       WHERE d.status = 'concluida' AND d.total_centavos > COALESCE((SELECT SUM(b.valor_centavos) FROM parcela_baixas b
           WHERE b.devolucao_id = d.id AND b.tipo = 'devolucao'), 0)
         AND d.criado_em >= (SELECT criado_em FROM recebimentos WHERE id = :id)
       ORDER BY d.id DESC LIMIT 1`,
      { id: recebimentoId },
    );
    if (devolucao) {
      throw new ErroNegocio(
        `Depois deste recebimento houve a troca ou devolução nº ${devolucao.id}, que já acertou esse valor com o cliente. Para desfazer o recebimento, cancele antes a troca ou devolução.`,
        'conflito',
      );
    }
    ctx.banco.executar(
      "UPDATE recebimentos SET status = 'cancelado', cancelado_em = ?, motivo_cancelamento = ? WHERE id = ?",
      [ctx.agora(), motivo, recebimentoId],
    );
    estornarBaixas(ctx, { recebimentoId });
    estornarPagamentos(ctx, { tipo: 'recebimento', id: recebimentoId }, recebimento.cliente_id);
  });
}

export function renegociar(
  ctx: Contexto,
  dados: { pedido: string; clienteId: number; parcelaIds: number[]; primeiroVencimento: string; motivo?: string | null },
): null {
  return umaVez(ctx, 'fiado.renegociar', dados, () => {
    if (dados.primeiroVencimento < hoje(ctx)) {
      throw new ErroNegocio('O novo vencimento precisa ser de hoje em diante.', 'validacao', 'primeiroVencimento');
    }
    parcelasAbertas(ctx, dados.clienteId, dados.parcelaIds).forEach((p, i) => {
      const novo = somarMeses(dados.primeiroVencimento, i);
      if (novo === p.vencimento) return;
      ctx.banco.executar(
        `INSERT INTO parcela_renegociacoes (parcela_id, vencimento_anterior, vencimento_novo, motivo, criado_em)
         VALUES (?, ?, ?, ?, ?)`,
        [p.parcelaId, p.vencimento, novo, dados.motivo ?? null, ctx.agora()],
      );
      ctx.banco.executar('UPDATE crediario_parcelas SET vencimento = ? WHERE id = ?', [novo, p.parcelaId]);
    });
    return null;
  });
}

export function perdoarParcelas(ctx: Contexto, dados: { clienteId: number; parcelaIds: number[]; motivo: string }): void {
  ctx.banco.transacao(() => {
    for (const p of parcelasAbertas(ctx, dados.clienteId, dados.parcelaIds)) {
      baixarParcela(ctx, {
        parcelaId: p.parcelaId,
        tipo: 'perda',
        valorCentavos: p.abertoCentavos,
        observacao: dados.motivo,
      });
    }
  });
}

export function lancarDividaAntiga(
  ctx: Contexto,
  dados: {
    pedido: string;
    clienteId: number;
    valorCentavos: number;
    parcelas: number;
    primeiroVencimento: string;
    observacao?: string | null;
  },
): number {
  return umaVez(ctx, 'fiado.lancarDivida', dados, () => {
    if (dados.parcelas > dados.valorCentavos) {
      throw new ErroNegocio('São parcelas demais para esse valor.', 'validacao', 'parcelas');
    }
    // Vencimento no passado é aceito: dívida do caderno muitas vezes já está atrasada.
    return criarCrediario(ctx, {
      clienteId: dados.clienteId,
      parcelas: calcularParcelas(dados.valorCentavos, dados.parcelas, dados.primeiroVencimento),
      observacao: dados.observacao ?? null,
    });
  });
}

export function htmlRecibo(ctx: Contexto, recebimentoId: number): { html: string; nome: string } {
  const r = ctx.banco.um<{ cliente_id: number; status: string; juros: number; total: number; criado_em: string }>(
    `SELECT cliente_id, status, juros_centavos AS juros, total_centavos AS total, criado_em
     FROM recebimentos WHERE id = ?`,
    [recebimentoId],
  );
  if (!r) throw new ErroNegocio('Recebimento não encontrado.', 'nao_encontrado');
  if (r.status === 'cancelado') throw new ErroNegocio('Este recebimento foi desfeito e não tem recibo.', 'conflito');
  const ficha = obterFicha(ctx, r.cliente_id);
  const baixas = ctx.banco.todos<{ parcela_id: number; pago: number; desconto: number }>(
    `SELECT parcela_id, SUM(CASE WHEN tipo = 'recebimento' THEN valor_centavos ELSE 0 END) AS pago,
       SUM(CASE WHEN tipo = 'desconto' THEN valor_centavos ELSE 0 END) AS desconto
     FROM parcela_baixas WHERE recebimento_id = ? GROUP BY parcela_id ORDER BY MIN(id)`,
    [recebimentoId],
  );
  const formas = ctx.banco.todos<{ forma: FormaPagamento; valor: number }>(
    `SELECT forma, valor_centavos AS valor FROM pagamentos WHERE recebimento_id = ? AND estorno_de_id IS NULL ORDER BY id`,
    [recebimentoId],
  );
  const linhas = baixas.map((b) => {
    const p = ficha.parcelas.find((x) => x.parcelaId === b.parcela_id);
    return [
      p ? nomeDaParcela(p) : '',
      p ? formatarDia(p.vencimento) : '',
      formatarDinheiro(b.pago),
      b.desconto > 0 ? formatarDinheiro(b.desconto) : '',
    ];
  });
  const html = documentoPdf(
    ctx,
    `Recibo nº ${recebimentoId}`,
    `<p>Recebemos de <strong>${escaparHtml(ficha.nome)}</strong> o valor de
       <strong>${formatarDinheiro(r.total)}</strong> em ${formatarMomento(r.criado_em)}.</p>
     ${tabelaPdf(
       [{ titulo: 'Referente a' }, { titulo: 'Vencimento' }, { titulo: 'Pago', direita: true }, { titulo: 'Desconto', direita: true }],
       linhas,
     )}
     ${r.juros > 0 ? `<p>Multa e juros: ${formatarDinheiro(r.juros)}</p>` : ''}
     <p>Forma de pagamento: ${escaparHtml(
       formas.map((f) => `${FORMAS_PAGAMENTO[f.forma].rotulo} ${formatarDinheiro(f.valor)}`).join(' + '),
     )}</p>
     <p><strong>Ainda em aberto hoje: ${formatarDinheiro(dividaDoCliente(ctx, r.cliente_id))}</strong></p>
     <p>${escaparHtml(lerConfig(ctx, 'loja.mensagem_comprovante'))}</p>
     <div class="assinatura">${escaparHtml(lerConfig(ctx, 'loja.nome'))}</div>`,
  );
  return { html, nome: `Recibo ${recebimentoId} ${ficha.nome}` };
}

const CSS_CARNE = `
  .via { display: grid; grid-template-columns: 1fr 2fr; gap: 14px; border: 1px solid #111; padding: 10px;
    margin: 0 2px 10px 0; break-inside: avoid; }
  .via > div + div { border-left: 1px dashed #111; padding-left: 14px; }
  .via strong { font-size: 13pt; }
`;

/** Uma via por parcela em aberto: canhoto da loja à esquerda, parte do cliente à direita. */
export function htmlCarne(ctx: Contexto, crediarioId: number): { html: string; nome: string } {
  const clienteId = ctx.banco.valor<number | undefined>('SELECT cliente_id FROM crediarios WHERE id = ?', [crediarioId]);
  if (clienteId === undefined) throw new ErroNegocio('Dívida não encontrada.', 'nao_encontrado');
  const ficha = obterFicha(ctx, clienteId);
  const abertas = ficha.parcelas.filter((p) => p.crediarioId === crediarioId && p.abertoCentavos > 0);
  if (abertas.length === 0) throw new ErroNegocio('Todas as parcelas já estão quitadas. Não há carnê para imprimir.', 'conflito');
  const loja = escaparHtml(lerConfig(ctx, 'loja.nome'));
  const cliente = escaparHtml(ficha.nome);
  const vias = abertas.map((p) => {
    const dados = `<p>${nomeDaParcela(p)}</p><p>Vencimento: <strong>${formatarDia(p.vencimento)}</strong></p>
      <p>Valor: <strong>${formatarDinheiro(p.abertoCentavos)}</strong></p>`;
    return `<div class="via"><div><p>${cliente}</p>${dados}<p>Pago em ___/___/______</p></div>
      <div><p><strong>${loja}</strong></p><p>Cliente: ${cliente}</p>${dados}
      <p>Pago em ___/___/______ &nbsp; Visto: ____________________</p></div></div>`;
  });
  return { html: documentoPdf(ctx, `Carnê de ${ficha.nome}`, vias.join(''), CSS_CARNE), nome: `Carnê ${ficha.nome}` };
}
