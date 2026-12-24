import { somarDias } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import { FORMAS_PAGAMENTO, type FormaPagamento } from '../../../compartilhado/dominio';
import { hoje, type Contexto } from '../../../principal/nucleo/contexto';
import type { Coluna, Filtros, Linha } from '../contrato';
import {
  SIGNIFICADO,
  avisoSemCusto,
  barras,
  buscar,
  fracao,
  limites,
  linhas,
  opcao,
  somar,
  somarVendas,
  totalizar,
  um,
  type Corpo,
  type Periodo,
  type SomaVendas,
} from './base';
import { GRUPOS, colunasDoProduto, vendasPorGrupo, vendasPorProduto, type Grupo } from './vendas';

const CARTOES_LUCRO = (s: SomaVendas) =>
  [
    { rotulo: 'Vendas', valor: s.receita, tipo: 'dinheiro', significado: SIGNIFICADO.vendas },
    { rotulo: 'Custo das peças', valor: s.custo, tipo: 'dinheiro', significado: SIGNIFICADO.custo },
    { rotulo: 'Lucro bruto', valor: s.receita - s.custo, tipo: 'dinheiro', significado: SIGNIFICADO.lucro },
    { rotulo: 'Margem', valor: fracao(s.receita - s.custo, s.receita), tipo: 'percentual', significado: SIGNIFICADO.margem },
  ] as const;

export function lucro(ctx: Contexto, filtros: Filtros, periodo: Periodo): Corpo {
  const grupo = opcao('lucro', 'agrupar', filtros);
  const porProduto = grupo === 'produto';
  const origem: (SomaVendas & { nome: string })[] = porProduto
    ? vendasPorProduto(ctx, filtros, periodo)
    : vendasPorGrupo(ctx, filtros, periodo, grupo as Grupo);
  const soma = totalizar(origem);
  const lista = origem
    .map((l) => ({ ...l, lucro: l.receita - l.custo, margem: fracao(l.receita - l.custo, l.receita) }))
    .sort((a, b) => b.lucro - a.lucro);
  return {
    resumo: [...CARTOES_LUCRO(soma)],
    colunas: [
      ...(porProduto ? colunasDoProduto() : [{ chave: 'nome', titulo: GRUPOS[grupo as Grupo].titulo, tipo: 'texto' } as Coluna]),
      { chave: 'pecas', titulo: 'Peças', tipo: 'inteiro', significado: SIGNIFICADO.pecas },
      { chave: 'receita', titulo: 'Vendas', tipo: 'dinheiro', significado: SIGNIFICADO.vendas },
      { chave: 'custo', titulo: 'Custo', tipo: 'dinheiro', significado: SIGNIFICADO.custo },
      { chave: 'lucro', titulo: 'Lucro bruto', tipo: 'dinheiro', significado: SIGNIFICADO.lucro },
      { chave: 'margem', titulo: 'Margem', tipo: 'percentual', significado: SIGNIFICADO.margem },
    ],
    linhas: linhas(lista),
    total: {
      pecas: soma.pecas,
      receita: soma.receita,
      custo: soma.custo,
      lucro: soma.receita - soma.custo,
      margem: fracao(soma.receita - soma.custo, soma.receita),
    },
    grafico: porProduto
      ? null
      : barras(`Lucro bruto por ${GRUPOS[grupo as Grupo].titulo.toLowerCase()}`, lista.map((l) => ({ rotulo: l.nome, valor: l.lucro }))),
    avisos: avisoSemCusto(soma.semCusto),
  };
}

/** Conta de mercadoria fica fora das despesas: o custo já entrou em cada peça vendida. 1 = categoria "Mercadoria". */
const E_MERCADORIA = '(cp.entrada_id IS NOT NULL OR cp.categoria_despesa_id IS 1)';
const VALOR_CONTA = '(cp.valor_centavos + cp.juros_centavos - cp.desconto_centavos)';
/** O que falta pagar: conta paga em parte já saiu em parte do caixa. O pagamento é gravado negativo. */
const FALTA_PAGAR = `(${VALOR_CONTA} + COALESCE((SELECT SUM(pg.valor_centavos) FROM pagamentos pg WHERE pg.conta_pagar_id = cp.id), 0))`;

export function resultado(ctx: Contexto, _filtros: Filtros, periodo: Periodo): Corpo {
  const soma = somarVendas(ctx, {}, periodo);
  const dias = { inicio: periodo.inicio, fim: periodo.fim };
  const despesas = ctx.banco.todos<{ nome: string; valor: number; aberto: number }>(
    `SELECT COALESCE(cd.nome, 'Sem categoria') AS nome, SUM(${VALOR_CONTA}) AS valor,
       SUM(CASE WHEN cp.status = 'aberta' THEN ${VALOR_CONTA} ELSE 0 END) AS aberto
     FROM contas_pagar cp LEFT JOIN categorias_despesa cd ON cd.id = cp.categoria_despesa_id
     WHERE cp.status <> 'cancelada' AND cp.vencimento BETWEEN :inicio AND :fim AND NOT ${E_MERCADORIA}
     GROUP BY cp.categoria_despesa_id ORDER BY valor DESC`,
    dias,
  );
  const compras = ctx.banco.valor<number>(
    `SELECT COALESCE(SUM(${VALOR_CONTA}), 0) FROM contas_pagar cp
     WHERE cp.status <> 'cancelada' AND cp.vencimento BETWEEN :inicio AND :fim AND ${E_MERCADORIA}`,
    dias,
  );
  const outros = um<{ descontos: number; juros: number; perdaFiado: number; perdaEstoque: number }>(
    ctx,
    `SELECT
       (SELECT COALESCE(SUM(vi.desconto_centavos + vi.desconto_rateado_centavos), 0) FROM vendas ve
          JOIN venda_itens vi ON vi.venda_id = ve.id
          WHERE ve.status = 'concluida' AND ve.criado_em BETWEEN :de AND :ate) AS descontos,
       (SELECT COALESCE(SUM(juros_centavos), 0) FROM recebimentos
          WHERE status = 'concluido' AND criado_em BETWEEN :de AND :ate) AS juros,
       (SELECT COALESCE(SUM(b.valor_centavos), 0) FROM parcela_baixas b
          WHERE b.tipo IN ('desconto', 'perda') AND b.criado_em BETWEEN :de AND :ate
            AND NOT EXISTS (SELECT 1 FROM parcela_baixas e WHERE e.estorno_de_id = b.id)) AS perdaFiado,
       (SELECT COALESCE(SUM(-m.delta_disponivel * m.custo_unitario_centavos), 0) FROM movimentacoes m
          WHERE m.tipo IN ('ajuste_saida', 'balanco_saida', 'ajuste_entrada', 'balanco_entrada')
            AND m.criado_em BETWEEN :de AND :ate
            AND NOT EXISTS (SELECT 1 FROM movimentacoes e WHERE e.estorno_de_id = m.id)) AS perdaEstoque`,
    limites(periodo),
  );
  const bruto = soma.receita - soma.custo;
  const totalDespesas = somar(despesas, (d) => d.valor);
  const final = bruto - totalDespesas;
  const aberto = somar(despesas, (d) => d.aberto);
  const linha = (nome: string, valor: number, estilo?: Linha['estilo']): Linha => ({
    valores: { nome, valor, parte: estilo === 'informativo' ? null : fracao(valor, soma.receita) },
    ...(estilo ? { estilo } : {}),
  });
  const informativas = [
    linha('Fora da conta: descontos dados nas vendas (já tirados acima)', outros.descontos, 'informativo'),
    linha('Fora da conta: boletos de mercadoria que vencem no período', compras, 'informativo'),
    linha('Fora da conta: peças perdidas em ajustes e balanço, a custo', outros.perdaEstoque, 'informativo'),
    linha('Fora da conta: juros recebidos do fiado', outros.juros, 'informativo'),
    linha('Fora da conta: fiado perdoado ou com desconto', outros.perdaFiado, 'informativo'),
  ].filter((l) => l.valores.valor !== 0);
  return {
    resumo: [
      { rotulo: 'Vendas', valor: soma.receita, tipo: 'dinheiro', significado: SIGNIFICADO.vendas },
      { rotulo: 'Lucro bruto', valor: bruto, tipo: 'dinheiro', significado: SIGNIFICADO.lucro },
      { rotulo: 'Despesas', valor: totalDespesas, tipo: 'dinheiro', significado: 'Contas da loja que vencem no período, pagas ou não. Boleto de mercadoria não entra.' },
      { rotulo: 'Resultado', valor: final, tipo: 'dinheiro', significado: 'Lucro bruto menos as despesas. Negativo quer dizer prejuízo.' },
    ],
    colunas: [
      { chave: 'nome', titulo: 'Conta', tipo: 'texto' },
      { chave: 'valor', titulo: 'Valor', tipo: 'dinheiro' },
      { chave: 'parte', titulo: 'Parte das vendas', tipo: 'percentual', significado: 'De cada R$ 100 vendidos, quanto esta linha representa.' },
    ],
    linhas: [
      linha('Vendido, já com os descontos', soma.vendido),
      linha('Menos: trocas e devoluções', -soma.devolvido),
      linha('Vendas', soma.receita, 'subtotal'),
      linha('Menos: custo das peças vendidas', -soma.custo),
      linha('Lucro bruto', bruto, 'subtotal'),
      ...despesas.map((d) => linha(`Menos: ${d.nome}`, -d.valor)),
      linha('Resultado', final, 'subtotal'),
      ...informativas,
    ],
    avisos: [
      'Boleto de mercadoria não é despesa aqui: o custo da peça já foi tirado quando ela foi vendida. Contar os dois tiraria o mesmo dinheiro duas vezes.',
      ...(aberto > 0 ? ['Há despesas do período que ainda não foram pagas. Elas já estão na conta.'] : []),
      ...avisoSemCusto(soma.semCusto),
    ],
  };
}

export function caixas(ctx: Contexto, _filtros: Filtros, periodo: Periodo): Corpo {
  // A coluna sai do documento do pagamento, então o estorno desconta de onde o valor tinha entrado.
  const lista = ctx.banco.todos<{
    id: number;
    abertoEm: string;
    fechadoEm: string | null;
    inicial: number;
    vendas: number;
    fiado: number;
    devolucoes: number;
    contas: number;
    retiradas: number;
    esperado: number;
    contado: number | null;
  }>(
    `SELECT c.id, c.aberto_em AS abertoEm, c.fechado_em AS fechadoEm, c.saldo_inicial_centavos AS inicial,
       COALESCE(SUM(CASE WHEN pg.venda_id IS NOT NULL THEN l.valor_centavos END), 0) AS vendas,
       COALESCE(SUM(CASE WHEN pg.recebimento_id IS NOT NULL THEN l.valor_centavos END), 0) AS fiado,
       COALESCE(SUM(CASE WHEN pg.devolucao_id IS NOT NULL THEN l.valor_centavos END), 0) AS devolucoes,
       COALESCE(SUM(CASE WHEN pg.conta_pagar_id IS NOT NULL THEN l.valor_centavos END), 0) AS contas,
       COALESCE(SUM(CASE WHEN l.id IS NOT NULL AND pg.id IS NULL THEN l.valor_centavos END), 0) AS retiradas,
       c.saldo_inicial_centavos + COALESCE(SUM(l.valor_centavos), 0) AS esperado,
       (SELECT SUM(contado_centavos) FROM caixa_conferencias WHERE caixa_id = c.id) AS contado
     FROM caixas c LEFT JOIN caixa_lancamentos l ON l.caixa_id = c.id LEFT JOIN pagamentos pg ON pg.id = l.pagamento_id
     WHERE c.aberto_em BETWEEN :de AND :ate GROUP BY c.id ORDER BY c.id DESC`,
    limites(periodo),
  );
  // Forma por forma: somando, o que falta no dinheiro e sobra no Pix se anula, e o caixa pareceria ter batido.
  const naoBateram = ctx.banco.todos<{ caixaId: number; forma: FormaPagamento; centavos: number }>(
    `SELECT f.caixa_id AS caixaId, f.forma, f.contado_centavos - f.esperado_centavos AS centavos
     FROM caixa_conferencias f JOIN caixas c ON c.id = f.caixa_id
     WHERE c.aberto_em BETWEEN :de AND :ate AND f.contado_centavos <> f.esperado_centavos`,
    limites(periodo),
  );
  const ordem = Object.keys(FORMAS_PAGAMENTO);
  const diferenca = (caixaId: number) =>
    naoBateram
      .filter((d) => d.caixaId === caixaId)
      .sort((a, b) => ordem.indexOf(a.forma) - ordem.indexOf(b.forma))
      .map((d) => `${FORMAS_PAGAMENTO[d.forma].rotulo}: ${d.centavos < 0 ? 'faltam' : 'sobram'} ${formatarDinheiro(Math.abs(d.centavos))}`)
      .join('\n') || 'Bateu';
  const campos = ['vendas', 'fiado', 'devolucoes', 'contas', 'retiradas'] as const;
  const total = Object.fromEntries(campos.map((c) => [c, somar(lista, (l) => l[c])])) as Record<(typeof campos)[number], number>;
  return {
    resumo: [
      { rotulo: 'Vendas recebidas', valor: total.vendas, tipo: 'dinheiro', significado: 'Dinheiro, Pix e cartão das vendas, menos as canceladas. Venda no fiado não entra aqui.' },
      { rotulo: 'Fiado recebido', valor: total.fiado, tipo: 'dinheiro', significado: 'O que os clientes pagaram de compras antigas no fiado, com juros.' },
      { rotulo: 'Faltou na contagem', valor: somar(naoBateram, (d) => Math.max(0, -d.centavos)), tipo: 'dinheiro', significado: 'O que faltou nos caixas fechados, somando cada forma de pagamento. O que sobrou não é descontado daqui.' },
      { rotulo: 'Sobrou na contagem', valor: somar(naoBateram, (d) => Math.max(0, d.centavos)), tipo: 'dinheiro', significado: 'O que sobrou nos caixas fechados, somando cada forma de pagamento.' },
    ],
    colunas: [
      { chave: 'id', titulo: 'Caixa nº', tipo: 'inteiro' },
      { chave: 'abertoEm', titulo: 'Abertura', tipo: 'momento' },
      { chave: 'fechadoEm', titulo: 'Fechamento', tipo: 'momento', significado: 'Vazio quer dizer que o caixa ainda está aberto.' },
      { chave: 'esperado', titulo: 'Esperado', tipo: 'dinheiro', significado: 'Troco inicial mais tudo que entrou, menos tudo que saiu.' },
      { chave: 'contado', titulo: 'Contado', tipo: 'dinheiro', significado: 'O que foi contado no fechamento, somando todas as formas.' },
      { chave: 'diferenca', titulo: 'Diferença', tipo: 'texto', significado: 'Cada forma de pagamento em que o contado não foi igual ao esperado.' },
      { chave: 'inicial', titulo: 'Troco inicial', tipo: 'dinheiro', significado: 'Dinheiro que já estava na gaveta ao abrir.' },
      { chave: 'vendas', titulo: 'Vendas', tipo: 'dinheiro', significado: 'Recebido nas vendas, em todas as formas, menos os cancelamentos.' },
      { chave: 'fiado', titulo: 'Fiado recebido', tipo: 'dinheiro', significado: 'Pagamento de compras antigas no fiado.' },
      { chave: 'devolucoes', titulo: 'Devoluções', tipo: 'dinheiro', significado: 'Dinheiro devolvido a clientes.' },
      { chave: 'contas', titulo: 'Contas pagas', tipo: 'dinheiro', significado: 'Contas pagas com o dinheiro do caixa.' },
      { chave: 'retiradas', titulo: 'Retiradas e reforços', tipo: 'dinheiro', significado: 'Sangrias (saem) e suprimentos (entram).' },
    ],
    linhas: linhas(lista.map((c) => ({ ...c, diferenca: c.fechadoEm === null ? null : diferenca(c.id) }))),
    total,
  };
}

export function resumoFiado(ctx: Contexto) {
  return um<{ aberto: number; atrasado: number; clientesAtrasados: number }>(
    ctx,
    `SELECT COALESCE(SUM(aberto_centavos), 0) AS aberto,
       COALESCE(SUM(CASE WHEN vencimento < :hoje THEN aberto_centavos END), 0) AS atrasado,
       COUNT(DISTINCT CASE WHEN vencimento < :hoje THEN cliente_id END) AS clientesAtrasados
     FROM v_parcelas WHERE aberto_centavos > 0`,
    { hoje: hoje(ctx) },
  );
}

export function fiado(ctx: Contexto, filtros: Filtros): Corpo {
  const soAtrasado = opcao('fiado', 'situacao', filtros) === 'atrasado';
  const porCliente = opcao('fiado', 'agrupar', filtros) === 'cliente';
  const busca = buscar('c.nome', filtros.busca);
  const parametros = { ...busca.parametros, hoje: hoje(ctx) };
  const parcelas = ctx.banco.todos<{
    clienteId: number;
    cliente: string;
    telefone: string | null;
    venda: number | null;
    numero: number;
    vencimento: string;
    valor: number;
    pago: number;
    falta: number;
    dias: number;
  }>(
    `SELECT c.id AS clienteId, c.nome AS cliente, c.telefone, p.venda_id AS venda, p.numero, p.vencimento, p.valor_centavos AS valor,
       p.baixado_centavos AS pago, p.aberto_centavos AS falta,
       MAX(0, CAST(julianday(:hoje) - julianday(p.vencimento) AS INTEGER)) AS dias
     FROM v_parcelas p JOIN clientes c ON c.id = p.cliente_id
     WHERE p.aberto_centavos > 0${soAtrasado ? ' AND p.vencimento < :hoje' : ''}${busca.sql}
     ORDER BY p.vencimento, c.nome, p.numero`,
    parametros,
  );
  const atrasado = (p: (typeof parcelas)[number]) => (p.dias > 0 ? p.falta : 0);
  const clientes = new Map<number, { cliente: string; telefone: string | null; parcelas: number; falta: number; atrasado: number; dias: number; proximo: string | null }>();
  for (const p of parcelas) {
    const c = clientes.get(p.clienteId) ?? { cliente: p.cliente, telefone: p.telefone, parcelas: 0, falta: 0, atrasado: 0, dias: 0, proximo: null };
    c.parcelas += 1;
    c.falta += p.falta;
    c.atrasado += atrasado(p);
    c.dias = Math.max(c.dias, p.dias);
    if (p.dias === 0) c.proximo ??= p.vencimento; // já vem em ordem de vencimento
    clientes.set(p.clienteId, c);
  }
  const total = { falta: somar(parcelas, (p) => p.falta), atrasado: somar(parcelas, atrasado), parcelas: parcelas.length };
  const pessoa: Coluna[] = [
    { chave: 'cliente', titulo: 'Cliente', tipo: 'texto' },
    { chave: 'telefone', titulo: 'Telefone', tipo: 'texto' },
  ];
  return {
    resumo: [
      { rotulo: 'Falta receber', valor: total.falta, tipo: 'dinheiro', significado: 'O que os clientes desta lista ainda devem, vencido ou não.' },
      { rotulo: 'Atrasado', valor: total.atrasado, tipo: 'dinheiro', significado: 'Parcelas que venceram antes de hoje e não foram pagas.' },
      { rotulo: 'Clientes', valor: clientes.size, tipo: 'inteiro', significado: 'Quantas pessoas estão nesta lista.' },
    ],
    colunas: porCliente
      ? [
          ...pessoa,
          { chave: 'parcelas', titulo: 'Parcelas', tipo: 'inteiro', significado: 'Parcelas que ainda não foram pagas por completo.' },
          { chave: 'falta', titulo: 'Falta pagar', tipo: 'dinheiro', significado: 'Tudo que o cliente ainda deve.' },
          { chave: 'atrasado', titulo: 'Atrasado', tipo: 'dinheiro', significado: 'A parte que já venceu.' },
          { chave: 'dias', titulo: 'Dias de atraso', tipo: 'inteiro', significado: 'Dias desde o vencimento da parcela mais antiga.' },
          { chave: 'proximo', titulo: 'Próximo vencimento', tipo: 'dia' },
        ]
      : [
          ...pessoa,
          { chave: 'venda', titulo: 'Venda nº', tipo: 'inteiro', significado: 'Vazio quer dizer dívida antiga, trazida do caderno.' },
          { chave: 'numero', titulo: 'Parcela', tipo: 'inteiro' },
          { chave: 'vencimento', titulo: 'Vencimento', tipo: 'dia' },
          { chave: 'valor', titulo: 'Valor', tipo: 'dinheiro' },
          { chave: 'pago', titulo: 'Já pago', tipo: 'dinheiro', significado: 'Pagamentos, descontos e peças devolvidas desta parcela.' },
          { chave: 'falta', titulo: 'Falta pagar', tipo: 'dinheiro', significado: 'Valor da parcela menos o já pago.' },
          { chave: 'dias', titulo: 'Dias de atraso', tipo: 'inteiro', significado: 'Dias desde o vencimento. Zero quer dizer em dia.' },
        ],
    linhas: linhas(porCliente ? [...clientes.values()].sort((a, b) => b.atrasado - a.atrasado || b.falta - a.falta) : parcelas),
    total: porCliente
      ? total
      : { valor: somar(parcelas, (p) => p.valor), pago: somar(parcelas, (p) => p.pago), falta: total.falta },
  };
}

/** Hoje e mais 6 dias: o mesmo "Próximos 7 dias" de Contas a pagar. */
const ULTIMO_DIA_PROXIMAS = 6;
export function resumoContas(ctx: Contexto) {
  return um<{ vencidas: number; valorVencido: number; proximas: number; valorProximo: number }>(
    ctx,
    `SELECT COALESCE(SUM(cp.vencimento < :hoje), 0) AS vencidas,
       COALESCE(SUM(CASE WHEN cp.vencimento < :hoje THEN ${FALTA_PAGAR} END), 0) AS valorVencido,
       COALESCE(SUM(cp.vencimento >= :hoje), 0) AS proximas,
       COALESCE(SUM(CASE WHEN cp.vencimento >= :hoje THEN ${FALTA_PAGAR} END), 0) AS valorProximo
     FROM contas_pagar cp WHERE cp.status = 'aberta' AND cp.vencimento <= :limite`,
    { hoje: hoje(ctx), limite: somarDias(hoje(ctx), ULTIMO_DIA_PROXIMAS) },
  );
}

export function contas(ctx: Contexto, filtros: Filtros, periodo: Periodo): Corpo {
  const situacao = opcao('contas', 'situacao', filtros);
  const pagas = situacao === 'pagas';
  const busca = buscar("cp.descricao || ' ' || COALESCE(f.nome, '')", filtros.busca);
  const onde =
    {
      aberto: "cp.status = 'aberta'",
      semana: "cp.status = 'aberta' AND cp.vencimento <= :limite",
      atrasado: "cp.status = 'aberta' AND cp.vencimento < :hoje",
      pagas: "cp.status = 'paga' AND cp.paga_em BETWEEN :de AND :ate",
    }[situacao] ?? '1 = 0';
  const lista = ctx.banco.todos<{ valor: number; vencimento: string; dias: number }>(
    `SELECT cp.descricao || CASE WHEN cp.total_parcelas > 1 THEN ' (' || cp.parcela || ' de ' || cp.total_parcelas || ')' ELSE '' END AS descricao,
       f.nome AS fornecedor, cd.nome AS categoria, cp.vencimento, substr(cp.paga_em, 1, 10) AS pagaEm,
       ${pagas ? VALOR_CONTA : FALTA_PAGAR} AS valor,
       CASE WHEN cp.status = 'aberta' THEN MAX(0, CAST(julianday(:hoje) - julianday(cp.vencimento) AS INTEGER)) ELSE 0 END AS dias
     FROM contas_pagar cp LEFT JOIN fornecedores f ON f.id = cp.fornecedor_id
       LEFT JOIN categorias_despesa cd ON cd.id = cp.categoria_despesa_id
     WHERE ${onde}${busca.sql} ORDER BY cp.vencimento, cp.id`,
    { ...limites(periodo), ...busca.parametros, hoje: hoje(ctx), limite: somarDias(hoje(ctx), ULTIMO_DIA_PROXIMAS) },
  );
  const total = somar(lista, (l) => l.valor);
  return {
    resumo: [
      {
        rotulo: pagas ? 'Total pago' : 'Total a pagar',
        valor: total,
        tipo: 'dinheiro',
        significado: pagas ? 'Soma das contas desta lista, com juros e descontos.' : 'O que falta pagar das contas desta lista.',
      },
      ...(pagas
        ? []
        : ([
            {
              rotulo: 'Vencido',
              valor: somar(lista.filter((l) => l.dias > 0), (l) => l.valor),
              tipo: 'dinheiro',
              significado: 'Contas que venceram antes de hoje e não foram pagas.',
            },
          ] as const)),
      { rotulo: 'Contas', valor: lista.length, tipo: 'inteiro', significado: 'Quantas contas estão nesta lista.' },
    ],
    colunas: [
      { chave: 'vencimento', titulo: 'Vencimento', tipo: 'dia' },
      { chave: 'descricao', titulo: 'Conta', tipo: 'texto' },
      { chave: 'fornecedor', titulo: 'Fornecedor', tipo: 'texto' },
      { chave: 'categoria', titulo: 'Tipo de despesa', tipo: 'texto' },
      pagas
        ? { chave: 'pagaEm', titulo: 'Paga em', tipo: 'dia' }
        : { chave: 'dias', titulo: 'Dias de atraso', tipo: 'inteiro', significado: 'Zero quer dizer que ainda não venceu.' },
      pagas
        ? { chave: 'valor', titulo: 'Valor', tipo: 'dinheiro', significado: 'Valor da conta, com juros e desconto, se houver.' }
        : { chave: 'valor', titulo: 'Falta pagar', tipo: 'dinheiro', significado: 'Valor da conta, menos o que já foi pago dela.' },
    ],
    linhas: linhas(lista),
    total: { valor: total },
  };
}

export const condicionaisAtrasadas = (ctx: Contexto) =>
  ctx.banco.valor<number>("SELECT COUNT(*) FROM condicionais WHERE status = 'aberta' AND retorno_previsto < ?", [hoje(ctx)]);

export function condicionais(ctx: Contexto, filtros: Filtros): Corpo {
  const soAtrasadas = opcao('condicionais', 'situacao', filtros) === 'atrasado';
  const busca = buscar('c.nome', filtros.busca);
  const lista = ctx.banco.todos<{ pecas: number; valor: number; dias: number }>(
    `SELECT k.id, c.nome AS cliente, c.telefone, substr(k.criado_em, 1, 10) AS saida, substr(k.retorno_previsto, 1, 10) AS retorno,
       MAX(0, CAST(julianday(:hoje) - julianday(substr(k.retorno_previsto, 1, 10)) AS INTEGER)) AS dias,
       COALESCE((SELECT SUM(i.quantidade - i.quantidade_devolvida - i.quantidade_vendida) FROM condicional_itens i
         WHERE i.condicional_id = k.id), 0) AS pecas,
       COALESCE((SELECT SUM((i.quantidade - i.quantidade_devolvida - i.quantidade_vendida) * i.preco_unitario_centavos)
         FROM condicional_itens i WHERE i.condicional_id = k.id), 0) AS valor
     FROM condicionais k JOIN clientes c ON c.id = k.cliente_id
     WHERE k.status = 'aberta'${soAtrasadas ? ' AND k.retorno_previsto < :hoje' : ''}${busca.sql}
     ORDER BY k.retorno_previsto, k.id`,
    { ...busca.parametros, hoje: hoje(ctx) },
  );
  const total = { pecas: somar(lista, (l) => l.pecas), valor: somar(lista, (l) => l.valor) };
  return {
    resumo: [
      { rotulo: 'Condicionais', valor: lista.length, tipo: 'inteiro', significado: 'Quantas estão abertas, esperando o cliente voltar.' },
      { rotulo: 'Peças com clientes', valor: total.pecas, tipo: 'inteiro', significado: 'Ainda são da loja: não voltaram nem foram vendidas.' },
      { rotulo: 'Valor das peças', valor: total.valor, tipo: 'dinheiro', significado: 'Pelo preço combinado na saída.' },
      { rotulo: 'Atrasadas', valor: lista.filter((l) => l.dias > 0).length, tipo: 'inteiro', significado: 'Passaram do dia combinado para voltar.' },
    ],
    colunas: [
      { chave: 'id', titulo: 'Nº', tipo: 'inteiro' },
      { chave: 'cliente', titulo: 'Cliente', tipo: 'texto' },
      { chave: 'telefone', titulo: 'Telefone', tipo: 'texto' },
      { chave: 'saida', titulo: 'Saída', tipo: 'dia' },
      { chave: 'retorno', titulo: 'Deveria voltar', tipo: 'dia' },
      { chave: 'dias', titulo: 'Dias de atraso', tipo: 'inteiro', significado: 'Zero quer dizer que ainda está no prazo.' },
      { chave: 'pecas', titulo: 'Peças', tipo: 'inteiro', significado: 'Peças que ainda estão com o cliente.' },
      { chave: 'valor', titulo: 'Valor', tipo: 'dinheiro', significado: 'Preço das peças que ainda estão com o cliente.' },
    ],
    linhas: linhas(lista),
    total,
  };
}
