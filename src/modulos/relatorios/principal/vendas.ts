import { lerData, somarDias } from '../../../compartilhado/datas';
import { FORMAS_PAGAMENTO, type FormaPagamento } from '../../../compartilhado/dominio';
import { hoje, type Contexto } from '../../../principal/nucleo/contexto';
import type { Coluna, Filtros, Grafico, Linha, NumeroResumo } from '../contrato';
import {
  COLUNAS_SOMA,
  SIGNIFICADO,
  VALOR_NOVO,
  VENDEDOR_DA_LINHA,
  barras,
  contarVendas,
  deVendas,
  doProduto,
  filtraProduto,
  fracao,
  limites,
  linhas,
  opcao,
  segundaFeira,
  somar,
  somarVendas,
  ticket,
  totalizar,
  type ContaVendas,
  type Corpo,
  type Periodo,
  type SomaVendas,
} from './base';

const DIAS_DA_SEMANA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
/** Mais que isto num gráfico de colunas não dá para ler. */
const MAXIMO_COLUNAS = 62;

export const diaCurto = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
export const nomeDoMes = (mes: string) => `${MESES[Number(mes.slice(5, 7)) - 1] ?? ''}/${mes.slice(0, 4)}`;

/** Números que abrem os relatórios de venda. Com filtro de produto, número de vendas e ticket não fazem sentido. */
function resumoDeVendas(ctx: Contexto, filtros: Filtros, periodo: Periodo, soma: SomaVendas): NumeroResumo[] {
  const base: NumeroResumo[] = [
    { rotulo: 'Vendas', valor: soma.receita, tipo: 'dinheiro', significado: SIGNIFICADO.vendas },
    { rotulo: 'Peças vendidas', valor: soma.pecas, tipo: 'inteiro', significado: SIGNIFICADO.pecas },
  ];
  if (filtraProduto(filtros)) return base;
  const conta = contarVendas(ctx, periodo, filtros.vendedorId);
  return [
    ...base,
    { rotulo: 'Número de vendas', valor: conta.numero, tipo: 'inteiro', significado: SIGNIFICADO.numero },
    { rotulo: 'Ticket médio', valor: ticket(conta), tipo: 'dinheiro', significado: SIGNIFICADO.ticket },
  ];
}

interface SomaDia extends SomaVendas {
  numero: number;
  novo: number;
}
const SOMA_VAZIA: SomaDia = { ...totalizar([]), numero: 0, novo: 0 };

/** Um valor por dia do período, até hoje, com zero nos dias sem venda. */
export function vendasPorDia(ctx: Contexto, filtros: Filtros, periodo: Periodo): Map<string, SomaDia> {
  const dias = new Map<string, SomaDia>();
  const origem = deVendas(filtros, periodo);
  const lidos = ctx.banco.todos<{ dia: string } & SomaVendas>(
    `SELECT substr(r.criado_em, 1, 10) AS dia, ${COLUNAS_SOMA} ${origem.sql} GROUP BY dia ORDER BY dia`,
    origem.parametros,
  );
  const contas = ctx.banco.todos<{ dia: string; numero: number; novo: number }>(
    `SELECT dia, SUM(novo > 0) AS numero, SUM(novo) AS novo FROM (
       SELECT substr(ve.criado_em, 1, 10) AS dia, ${VALOR_NOVO} AS novo FROM vendas ve
       WHERE ve.status = 'concluida' AND ve.criado_em BETWEEN :de AND :ate
         ${filtros.vendedorId === undefined ? '' : 'AND ve.vendedor_id = :vendedorId'}) GROUP BY dia`,
    { ...limites(periodo), ...(filtros.vendedorId === undefined ? {} : { vendedorId: filtros.vendedorId }) },
  );
  if (lidos.length === 0 && contas.length === 0) return dias;
  // Período escolhido muito para trás começa na primeira venda, não em anos de zeros.
  const primeiro = [lidos[0]?.dia, ...contas.map((c) => c.dia)].filter((d) => d !== undefined).sort()[0] ?? periodo.inicio;
  const inicio = somarDias(periodo.inicio, 366) < primeiro ? primeiro : periodo.inicio;
  const fim = periodo.fim < hoje(ctx) ? periodo.fim : hoje(ctx);
  for (let d = inicio; d <= fim; d = somarDias(d, 1)) dias.set(d, { ...SOMA_VAZIA });
  for (const l of lidos) {
    const { dia, ...soma } = l;
    dias.set(dia, { ...SOMA_VAZIA, ...soma });
  }
  for (const c of contas) dias.set(c.dia, { ...(dias.get(c.dia) ?? SOMA_VAZIA), numero: c.numero, novo: c.novo });
  return dias;
}

type Passo = 'dia' | 'semana' | 'mes';
function agrupar(dias: Map<string, SomaDia>, passo: Passo): Map<string, SomaDia & { fim: string; inicio: string }> {
  const grupos = new Map<string, SomaDia & { fim: string; inicio: string }>();
  for (const [dia, soma] of dias) {
    const chave = passo === 'dia' ? dia : passo === 'semana' ? segundaFeira(dia) : dia.slice(0, 7);
    const g = grupos.get(chave);
    if (!g) {
      grupos.set(chave, { ...soma, inicio: dia, fim: dia });
      continue;
    }
    g.fim = dia;
    for (const campo of Object.keys(SOMA_VAZIA) as (keyof SomaDia)[]) g[campo] += soma[campo];
  }
  return grupos;
}

function graficoDoTempo(dias: Map<string, SomaDia>, passo: Passo): Grafico | null {
  const ordem: Passo[] = ['dia', 'semana', 'mes'];
  for (const p of ordem.slice(ordem.indexOf(passo))) {
    const grupos = agrupar(dias, p);
    if (grupos.size > MAXIMO_COLUNAS && p !== 'mes') continue;
    if (grupos.size < 2) return null;
    return {
      titulo: { dia: 'Vendas por dia', semana: 'Vendas por semana', mes: 'Vendas por mês' }[p],
      forma: 'colunas',
      tipo: 'dinheiro',
      pontos: [...grupos].map(([chave, g]) => ({ rotulo: p === 'mes' ? nomeDoMes(chave) : diaCurto(g.inicio), valor: g.receita })),
    };
  }
  return null;
}

export function vendasPeriodo(ctx: Contexto, filtros: Filtros, periodo: Periodo): Corpo {
  const passo = opcao('vendas-periodo', 'agrupar', filtros) as Passo;
  const dias = vendasPorDia(ctx, filtros, periodo);
  const porVenda = !filtraProduto(filtros);
  const tempo: Coluna[] =
    passo === 'dia'
      ? [
          { chave: 'inicio', titulo: 'Dia', tipo: 'dia' },
          { chave: 'semana', titulo: 'Dia da semana', tipo: 'texto' },
        ]
      : passo === 'semana'
        ? [
            { chave: 'inicio', titulo: 'De', tipo: 'dia' },
            { chave: 'fim', titulo: 'Até', tipo: 'dia' },
          ]
        : [{ chave: 'mes', titulo: 'Mês', tipo: 'texto' }];
  const lista = [...agrupar(dias, passo)].map(([chave, g]) => ({
    ...g,
    mes: nomeDoMes(chave),
    semana: DIAS_DA_SEMANA[lerData(g.inicio).getDay()] ?? '',
    ticket: ticket(g),
  }));
  const soma = totalizar(lista);
  const conta = { numero: somar(lista, (l) => l.numero), novo: somar(lista, (l) => l.novo) };
  return {
    resumo: resumoDeVendas(ctx, filtros, periodo, soma),
    colunas: [
      ...tempo,
      ...(porVenda ? [{ chave: 'numero', titulo: 'Nº de vendas', tipo: 'inteiro', significado: SIGNIFICADO.numero } as const] : []),
      { chave: 'pecas', titulo: 'Peças', tipo: 'inteiro', significado: SIGNIFICADO.pecas },
      { chave: 'vendido', titulo: 'Vendido', tipo: 'dinheiro', significado: 'Total das vendas, já com os descontos.' },
      {
        chave: 'devolvido',
        titulo: 'Devolvido',
        tipo: 'dinheiro',
        significado: 'Valor das peças que voltaram em troca ou devolução, no dia em que voltaram.',
      },
      { chave: 'receita', titulo: 'Vendas', tipo: 'dinheiro', significado: 'Vendido menos devolvido. É o que a loja vendeu de fato.' },
      ...(porVenda ? [{ chave: 'ticket', titulo: 'Ticket médio', tipo: 'dinheiro', significado: SIGNIFICADO.ticket } as const] : []),
    ],
    linhas: linhas(lista),
    total: { ...soma, numero: conta.numero, ticket: ticket(conta) },
    grafico: graficoDoTempo(dias, passo),
  };
}

/** Tabelas de onde sai o nome de cada grupo. Nome de tabela nunca vem da tela. */
export const GRUPOS = {
  categoria: { campo: 'p.categoria_id', tabela: 'categorias', titulo: 'Categoria', vazio: 'Sem categoria' },
  marca: { campo: 'p.marca_id', tabela: 'marcas', titulo: 'Marca', vazio: 'Sem marca' },
  colecao: { campo: 'p.colecao_id', tabela: 'colecoes', titulo: 'Coleção', vazio: 'Sem coleção' },
  tamanho: { campo: 'v.tamanho_id', tabela: 'tamanhos', titulo: 'Tamanho', vazio: '' },
  cor: { campo: 'v.cor_id', tabela: 'cores', titulo: 'Cor', vazio: '' },
  fornecedor: { campo: 'p.fornecedor_id', tabela: 'fornecedores', titulo: 'Fornecedor', vazio: 'Sem fornecedor' },
  vendedor: { campo: VENDEDOR_DA_LINHA, tabela: 'vendedores', titulo: 'Vendedor', vazio: 'Sem vendedor' },
} as const;
export type Grupo = keyof typeof GRUPOS;

export function nomesDoGrupo(ctx: Contexto, grupo: Grupo): (id: number | null) => string {
  const { tabela, vazio } = GRUPOS[grupo];
  const nomes = new Map(ctx.banco.todos<{ id: number; nome: string }>(`SELECT id, nome FROM ${tabela}`).map((l) => [l.id, l.nome]));
  return (id) => (id === null ? vazio : (nomes.get(id) ?? vazio));
}

export interface LinhaGrupo extends SomaVendas {
  grupo: number | null;
  nome: string;
}
export function vendasPorGrupo(ctx: Contexto, filtros: Filtros, periodo: Periodo, grupo: Grupo): LinhaGrupo[] {
  const origem = deVendas(filtros, periodo);
  const nome = nomesDoGrupo(ctx, grupo);
  return ctx.banco
    .todos<SomaVendas & { grupo: number | null }>(
      `SELECT ${GRUPOS[grupo].campo} AS grupo, ${COLUNAS_SOMA} ${origem.sql} GROUP BY 1 ORDER BY receita DESC`,
      origem.parametros,
    )
    .map((l) => ({ ...l, nome: nome(l.grupo) }));
}

export function vendasPor(ctx: Contexto, filtros: Filtros, periodo: Periodo): Corpo {
  const grupo = opcao('vendas-por', 'agrupar', filtros) as Grupo;
  const grupos = vendasPorGrupo(ctx, filtros, periodo, grupo);
  const soma = totalizar(grupos);
  const porVenda = grupo === 'vendedor' && !filtraProduto(filtros);
  const contas = porVenda ? contasPorVendedor(ctx, periodo) : null;
  const lista = grupos.map((g) => {
    const conta = contas && (contas.get(g.grupo) ?? { numero: 0, novo: 0 });
    return {
      ...g,
      parte: fracao(g.receita, soma.receita),
      medio: g.pecas > 0 ? Math.round(g.receita / g.pecas) : null,
      numero: conta?.numero ?? null,
      ticket: conta && ticket(conta),
    };
  });
  const conta = porVenda ? contarVendas(ctx, periodo, filtros.vendedorId) : null;
  return {
    resumo: resumoDeVendas(ctx, filtros, periodo, soma),
    colunas: [
      { chave: 'nome', titulo: GRUPOS[grupo].titulo, tipo: 'texto' },
      ...(porVenda ? [{ chave: 'numero', titulo: 'Nº de vendas', tipo: 'inteiro', significado: SIGNIFICADO.numero } as const] : []),
      { chave: 'pecas', titulo: 'Peças', tipo: 'inteiro', significado: SIGNIFICADO.pecas },
      { chave: 'receita', titulo: 'Vendas', tipo: 'dinheiro', significado: SIGNIFICADO.vendas },
      { chave: 'parte', titulo: 'Parte do total', tipo: 'percentual', significado: SIGNIFICADO.parte },
      porVenda
        ? { chave: 'ticket', titulo: 'Ticket médio', tipo: 'dinheiro', significado: SIGNIFICADO.ticket }
        : { chave: 'medio', titulo: 'Preço médio', tipo: 'dinheiro', significado: 'Vendas divididas pelo número de peças.' },
    ],
    linhas: linhas(lista),
    total: {
      pecas: soma.pecas,
      receita: soma.receita,
      parte: fracao(soma.receita, soma.receita),
      medio: soma.pecas > 0 ? Math.round(soma.receita / soma.pecas) : null,
      numero: conta?.numero ?? null,
      ticket: conta && ticket(conta),
    },
    grafico: barras(
      `Vendas por ${GRUPOS[grupo].titulo.toLowerCase()}`,
      lista.map((l) => ({ rotulo: l.nome, valor: l.receita })),
    ),
    avisos:
      grupo === 'vendedor'
        ? ['Peça devolvida desconta do vendedor que fez a venda, no dia em que ela voltou.']
        : [],
  };
}

function contasPorVendedor(ctx: Contexto, periodo: Periodo): Map<number | null, ContaVendas> {
  const lidas = ctx.banco.todos<ContaVendas & { vendedor: number | null }>(
    `SELECT vendedor, SUM(novo > 0) AS numero, SUM(novo) AS novo FROM (
       SELECT ve.vendedor_id AS vendedor, ${VALOR_NOVO} AS novo FROM vendas ve
       WHERE ve.status = 'concluida' AND ve.criado_em BETWEEN :de AND :ate) GROUP BY vendedor`,
    limites(periodo),
  );
  return new Map(lidas.map((l) => [l.vendedor, l]));
}

/**
 * Soma igual à dos outros relatórios: vendas válidas por forma, menos as devoluções pela forma em que o valor
 * voltou. Na troca, "Valor da troca" entra na venda nova e sai na devolução: fica zero, sem contar em dobro.
 */
export function vendasFormas(ctx: Contexto, filtros: Filtros, periodo: Periodo): Corpo {
  const vendedor = filtros.vendedorId;
  const parametros = { ...limites(periodo), ...(vendedor === undefined ? {} : { vendedorId: vendedor }) };
  const daVenda = `ve.status = 'concluida' AND ve.criado_em BETWEEN :de AND :ate${vendedor === undefined ? '' : ' AND ve.vendedor_id = :vendedorId'}`;
  const daDevolucao = `d.status = 'concluida' AND d.criado_em BETWEEN :de AND :ate${
    vendedor === undefined
      ? ''
      : ' AND COALESCE((SELECT o.vendedor_id FROM vendas o WHERE o.id = d.venda_id), d.vendedor_id) = :vendedorId'
  }`;
  const formas = new Map<FormaPagamento | 'sem_forma', { numero: number; recebido: number; devolvido: number }>();
  const da = (forma: FormaPagamento | 'sem_forma') => {
    let f = formas.get(forma);
    if (!f) formas.set(forma, (f = { numero: 0, recebido: 0, devolvido: 0 }));
    return f;
  };
  for (const l of ctx.banco.todos<{ forma: FormaPagamento; numero: number; valor: number }>(
    `SELECT pg.forma, COUNT(DISTINCT ve.id) AS numero, SUM(pg.valor_centavos) AS valor
     FROM vendas ve JOIN pagamentos pg ON pg.venda_id = ve.id WHERE ${daVenda} GROUP BY pg.forma`,
    parametros,
  )) {
    Object.assign(da(l.forma), { numero: l.numero, recebido: l.valor });
  }
  const devolucoes = ctx.banco.um<{ troca: number; credito: number; fiado: number; reembolso: number }>(
    `SELECT COALESCE(SUM(abatido_venda_centavos), 0) AS troca, COALESCE(SUM(credito_centavos), 0) AS credito,
       COALESCE(SUM(abatido_fiado_centavos), 0) AS fiado, COALESCE(SUM(reembolsado_centavos), 0) AS reembolso
     FROM devolucoes d WHERE ${daDevolucao}`,
    parametros,
  ) ?? { troca: 0, credito: 0, fiado: 0, reembolso: 0 };
  if (devolucoes.troca) da('troca').devolvido += devolucoes.troca;
  if (devolucoes.credito) da('credito_loja').devolvido += devolucoes.credito;
  if (devolucoes.fiado) da('crediario').devolvido += devolucoes.fiado;
  let semForma = devolucoes.reembolso;
  for (const l of ctx.banco.todos<{ forma: FormaPagamento; valor: number }>(
    `SELECT pg.forma, -SUM(pg.valor_centavos) AS valor FROM devolucoes d JOIN pagamentos pg ON pg.devolucao_id = d.id
     WHERE ${daDevolucao} GROUP BY pg.forma`,
    parametros,
  )) {
    if (!FORMAS_PAGAMENTO[l.forma].noCaixa) continue; // crédito, fiado e troca já vieram da própria devolução
    da(l.forma).devolvido += l.valor;
    semForma -= l.valor;
  }
  if (semForma !== 0) da('sem_forma').devolvido += semForma;

  const soma = somarVendas(ctx, { vendedorId: vendedor }, periodo);
  const lista = [...formas]
    .map(([forma, f]) => ({
      ...f,
      nome: forma === 'sem_forma' ? 'Devolvido sem forma anotada' : FORMAS_PAGAMENTO[forma].rotulo,
      liquido: f.recebido - f.devolvido,
      parte: fracao(f.recebido - f.devolvido, soma.receita),
    }))
    .sort((a, b) => b.liquido - a.liquido);
  const variasFormas = ctx.banco.valor<number>(
    `SELECT COUNT(*) FROM (SELECT ve.id FROM vendas ve JOIN pagamentos pg ON pg.venda_id = ve.id
       WHERE ${daVenda} GROUP BY ve.id HAVING COUNT(DISTINCT pg.forma) > 1)`,
    parametros,
  );
  const resumo = resumoDeVendas(ctx, { vendedorId: vendedor }, periodo, soma);
  return {
    resumo: [
      ...resumo,
      {
        rotulo: 'Pagas em mais de uma forma',
        valor: variasFormas,
        tipo: 'inteiro',
        significado: 'Vendas em que o cliente dividiu o pagamento. Cada parte entra só na sua forma.',
      },
    ],
    colunas: [
      { chave: 'nome', titulo: 'Forma de pagamento', tipo: 'texto' },
      {
        chave: 'numero',
        titulo: 'Usada em (vendas)',
        tipo: 'inteiro',
        significado: 'Em quantas vendas a forma apareceu. Venda paga em duas formas aparece nas duas linhas.',
      },
      { chave: 'recebido', titulo: 'Nas vendas', tipo: 'dinheiro', significado: 'Quanto das vendas foi pago nesta forma.' },
      { chave: 'devolvido', titulo: 'Devolvido', tipo: 'dinheiro', significado: 'Quanto voltou para o cliente nesta forma, em troca ou devolução.' },
      { chave: 'liquido', titulo: 'Ficou', tipo: 'dinheiro', significado: 'Nas vendas menos devolvido. A soma é igual ao total de vendas.' },
      { chave: 'parte', titulo: 'Parte do total', tipo: 'percentual', significado: SIGNIFICADO.parte },
    ],
    linhas: linhas(lista),
    total: {
      recebido: somar(lista, (l) => l.recebido),
      devolvido: somar(lista, (l) => l.devolvido),
      liquido: somar(lista, (l) => l.liquido),
      parte: fracao(somar(lista, (l) => l.liquido), soma.receita),
    },
    grafico: barras('Vendas por forma de pagamento', lista.map((l) => ({ rotulo: l.nome, valor: l.liquido }))),
    avisos: ['Pagamento de fiado antigo não aparece aqui: a venda já contou no dia em que foi feita. Veja em Caixas.'],
  };
}

interface LinhaProduto extends SomaVendas {
  id: number;
  nome: string;
  referencia: string | null;
  categoria: string;
  estoque: number;
}

/** Soma por produto ou por peça. Com incluirParados, entram também os que têm estoque e não venderam. */
export function vendasPorProduto(
  ctx: Contexto,
  filtros: Filtros,
  periodo: Periodo,
  opcoes: { porPeca?: boolean; incluirParados?: boolean } = {},
): LinhaProduto[] {
  const chave = opcoes.porPeca ? 'variacao_id' : 'produto_id';
  const origem = deVendas(filtros, periodo);
  const produto = doProduto(filtros, 'x', 'x.produto_nome');
  return ctx.banco.todos<LinhaProduto>(
    `WITH soma AS (SELECT ${opcoes.porPeca ? 'v.id' : 'p.id'} AS id, ${COLUNAS_SOMA} ${origem.sql} GROUP BY 1),
       peca AS (SELECT x.${chave} AS id, MIN(${opcoes.porPeca ? 'x.descricao' : 'x.produto_nome'}) AS nome,
           MIN(x.referencia) AS referencia, MIN(x.categoria_id) AS categoria_id, SUM(x.total_da_loja) AS estoque
         FROM v_variacoes x WHERE 1 = 1${produto.sql} GROUP BY 1)
     SELECT peca.id, peca.nome, peca.referencia, COALESCE(c.nome, 'Sem categoria') AS categoria, peca.estoque,
       COALESCE(s.receita, 0) AS receita, COALESCE(s.custo, 0) AS custo, COALESCE(s.pecas, 0) AS pecas,
       COALESCE(s.vendido, 0) AS vendido, COALESCE(s.devolvido, 0) AS devolvido, COALESCE(s.semCusto, 0) AS semCusto
     FROM peca LEFT JOIN soma s ON s.id = peca.id LEFT JOIN categorias c ON c.id = peca.categoria_id
     WHERE s.id IS NOT NULL${opcoes.incluirParados ? ' OR peca.estoque > 0' : ''}
     ORDER BY receita DESC, peca.nome`,
    { ...origem.parametros, ...produto.parametros },
  );
}

const COLUNAS_PRODUTO: Coluna[] = [
  { chave: 'nome', titulo: 'Produto', tipo: 'texto' },
  { chave: 'referencia', titulo: 'Referência', tipo: 'texto' },
  { chave: 'categoria', titulo: 'Categoria', tipo: 'texto' },
];
export const colunasDoProduto = () => COLUNAS_PRODUTO;

export function maisVendidos(ctx: Contexto, filtros: Filtros, periodo: Periodo): Corpo {
  const menos = opcao('mais-vendidos', 'situacao', filtros) === 'menos';
  const porPeca = opcao('mais-vendidos', 'agrupar', filtros) === 'peca';
  const produtos = vendasPorProduto(ctx, filtros, periodo, { porPeca, incluirParados: menos });
  const soma = totalizar(produtos);
  const lista = produtos
    .sort((a, b) => (menos ? a.pecas - b.pecas || a.receita - b.receita : b.pecas - a.pecas || b.receita - a.receita))
    .map((l, i) => ({ ...l, lugar: i + 1, parte: fracao(l.receita, soma.receita) }));
  return {
    resumo: [
      ...resumoDeVendas(ctx, filtros, periodo, soma).slice(0, 2),
      menos
        ? {
            rotulo: 'Não venderam nada',
            valor: lista.filter((l) => l.pecas <= 0).length,
            tipo: 'inteiro',
            significado: 'Têm estoque na loja e nenhuma peça vendida no período.',
          }
        : {
            rotulo: 'Itens diferentes vendidos',
            valor: lista.filter((l) => l.pecas > 0).length,
            tipo: 'inteiro',
            significado: 'Quantos itens da lista tiveram pelo menos uma peça vendida.',
          },
    ],
    colunas: [
      { chave: 'lugar', titulo: 'Lugar', tipo: 'inteiro' },
      ...COLUNAS_PRODUTO,
      { chave: 'pecas', titulo: 'Peças', tipo: 'inteiro', significado: SIGNIFICADO.pecas },
      { chave: 'receita', titulo: 'Vendas', tipo: 'dinheiro', significado: SIGNIFICADO.vendas },
      { chave: 'parte', titulo: 'Parte do total', tipo: 'percentual', significado: SIGNIFICADO.parte },
      { chave: 'estoque', titulo: 'Estoque hoje', tipo: 'inteiro', significado: 'Peças da loja agora, contando as que estão em condicional.' },
    ],
    linhas: linhas(lista),
    total: { pecas: soma.pecas, receita: soma.receita, parte: fracao(soma.receita, soma.receita), estoque: somar(lista, (l) => l.estoque) },
    grafico: menos
      ? null
      : barrasDosPrimeiros('Mais vendidos (peças)', lista.map((l) => ({ rotulo: l.nome, valor: l.pecas }))),
  };
}

/** Só os primeiros, sem "Outros": numa lista de produtos, "Outros" esconderia todos. */
function barrasDosPrimeiros(titulo: string, itens: { rotulo: string; valor: number }[]): Grafico | null {
  const pontos = itens.filter((i) => i.valor > 0).slice(0, 8);
  return pontos.length < 2 ? null : { titulo, forma: 'barras', tipo: 'inteiro', pontos };
}

const LIMITE_A = 0.8;
const LIMITE_B = 0.95;
export function curvaAbc(ctx: Contexto, filtros: Filtros, periodo: Periodo): Corpo {
  const produtos = vendasPorProduto(ctx, filtros, periodo);
  const positivo = somar(produtos, (p) => Math.max(0, p.receita));
  let acumulado = 0;
  const lista = produtos.map((p) => {
    // A classe olha o que veio antes: o produto que cruza os 80% ainda é A.
    const antes = positivo > 0 ? acumulado / positivo : 1;
    acumulado += Math.max(0, p.receita);
    const classe = p.receita <= 0 ? 'C' : antes < LIMITE_A ? 'A' : antes < LIMITE_B ? 'B' : 'C';
    return { ...p, classe, parte: fracao(Math.max(0, p.receita), positivo), acumulado: fracao(acumulado, positivo) };
  });
  const da = (classe: string) => lista.filter((l) => l.classe === classe);
  const cartao = (classe: string, frase: string): NumeroResumo => ({
    rotulo: `Produtos ${classe}`,
    valor: da(classe).length,
    tipo: 'inteiro',
    significado: `${frase} Trazem ${Math.round(100 * somar(da(classe), (l) => l.parte ?? 0))}% do dinheiro.`,
  });
  const linhasDaLista: Linha[] = linhas(lista);
  return {
    resumo: [
      cartao('A', 'Os mais importantes: não deixe faltar.'),
      cartao('B', 'Vendem razoável: compre com calma.'),
      cartao('C', 'Trazem pouco: evite comprar muito e pense em remarcar.'),
    ],
    colunas: [
      { chave: 'classe', titulo: 'Grupo', tipo: 'texto', significado: 'A: juntos somam cerca de 80% das vendas. B: os 15% seguintes. C: os 5% finais.' },
      ...COLUNAS_PRODUTO,
      { chave: 'pecas', titulo: 'Peças', tipo: 'inteiro', significado: SIGNIFICADO.pecas },
      { chave: 'receita', titulo: 'Vendas', tipo: 'dinheiro', significado: SIGNIFICADO.vendas },
      { chave: 'parte', titulo: 'Parte do total', tipo: 'percentual', significado: SIGNIFICADO.parte },
      { chave: 'acumulado', titulo: 'Somando até aqui', tipo: 'percentual', significado: 'Parte do total que este produto e os de cima trazem juntos.' },
    ],
    linhas: linhasDaLista,
    total: { pecas: somar(lista, (l) => l.pecas), receita: somar(lista, (l) => l.receita) },
  };
}
