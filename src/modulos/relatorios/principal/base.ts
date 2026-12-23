/** Peças comuns aos relatórios: período, filtros e a soma das vendas. */
import { lerData, somarDias, somarMeses } from '../../../compartilhado/datas';
import type { Parametros } from '../../../principal/banco/driver';
import { hoje, type Contexto } from '../../../principal/nucleo/contexto';
import { ErroNegocio } from '../../../principal/nucleo/erros';
import { definicao, type Coluna, type Filtros, type Grafico, type IdRelatorio, type Linha, type NumeroResumo, type Valor } from '../contrato';

export interface Periodo {
  inicio: string;
  fim: string;
}

/** O que cada relatório calcula. O resto (título, filtros, data) é igual para todos e entra em gerar.ts. */
export interface Corpo {
  resumo: NumeroResumo[];
  colunas: Coluna[];
  linhas: Linha[];
  total?: Record<string, Valor> | null;
  grafico?: Grafico | null;
  avisos?: string[];
}

export const segundaFeira = (dia: string) => somarDias(dia, -((lerData(dia).getDay() + 6) % 7));

/** Semana de segunda a domingo; mês inteiro, mesmo que ainda não tenha acabado. */
export function calcularPeriodo(ctx: Contexto, filtros: Filtros): Periodo {
  const dia = hoje(ctx);
  const primeiroDoMes = `${dia.slice(0, 7)}-01`;
  switch (filtros.periodo ?? 'mes') {
    case 'hoje':
      return { inicio: dia, fim: dia };
    case 'semana': {
      const inicio = segundaFeira(dia);
      return { inicio, fim: somarDias(inicio, 6) };
    }
    case 'mes':
      return { inicio: primeiroDoMes, fim: somarDias(somarMeses(primeiroDoMes, 1), -1) };
    case 'mes_passado':
      return { inicio: somarMeses(primeiroDoMes, -1), fim: somarDias(primeiroDoMes, -1) };
    case 'escolher': {
      if (!filtros.inicio) throw new ErroNegocio('Escolha a data de início.', 'validacao', 'inicio');
      if (!filtros.fim) throw new ErroNegocio('Escolha a data final.', 'validacao', 'fim');
      if (filtros.fim < filtros.inicio) {
        throw new ErroNegocio('A data final precisa ser igual ou depois da data de início.', 'validacao', 'fim');
      }
      return { inicio: filtros.inicio, fim: filtros.fim };
    }
  }
}

/** Opção escolhida no filtro; sem escolha, a primeira do catálogo. */
export function opcao(id: IdRelatorio, qual: 'agrupar' | 'situacao', filtros: Filtros): string {
  const opcoes = definicao(id)[qual] ?? [];
  const pedida = filtros[qual];
  if (pedida !== undefined && !opcoes.some((o) => o.valor === pedida)) {
    throw new ErroNegocio('Este filtro não existe neste relatório.', 'validacao', qual);
  }
  return pedida ?? opcoes[0]?.valor ?? '';
}

type Nomeados = Record<string, string | number>;
export interface Condicoes {
  /** Começa com " AND " quando não é vazio. */
  sql: string;
  parametros: Nomeados;
}

const texto = (busca: string) => `%${busca.trim().replace(/[\\%_]/g, '\\$&')}%`;
/** Condição de busca que ignora acento e maiúscula. */
export function buscar(campo: string, busca: string | undefined): Condicoes {
  return busca?.trim()
    ? { sql: ` AND normalizar(${campo}) LIKE normalizar(:busca) ESCAPE '\\'`, parametros: { busca: texto(busca) } }
    : { sql: '', parametros: {} };
}

/** Filtros que são do produto. "p" é o apelido da tabela produtos (ou de v_variacoes) na consulta. */
export function doProduto(filtros: Filtros, p = 'p', nome = `${p}.nome`): Condicoes {
  const parametros: Nomeados = {};
  let sql = '';
  for (const [campo, coluna] of [
    ['categoriaId', 'categoria_id'],
    ['marcaId', 'marca_id'],
    ['colecaoId', 'colecao_id'],
    ['fornecedorId', 'fornecedor_id'],
  ] as const) {
    const valor = filtros[campo];
    if (valor === undefined) continue;
    sql += ` AND ${p}.${coluna} = :${campo}`;
    parametros[campo] = valor;
  }
  const busca = buscar(`${nome} || ' ' || COALESCE(${p}.referencia, '')`, filtros.busca);
  return { sql: sql + busca.sql, parametros: { ...parametros, ...busca.parametros } };
}

/** O filtro escolhe só parte das peças de cada venda? Então ticket médio e número de vendas não se aplicam. */
export const filtraProduto = (f: Filtros) =>
  f.categoriaId !== undefined || f.marcaId !== undefined || f.colecaoId !== undefined || !!f.busca?.trim();

/** Momentos do período, para comparar com criado_em usando o índice de data. */
export const limites = (p: Periodo) => ({ de: `${p.inicio} 00:00:00`, ate: `${p.fim} 23:59:59` });

/**
 * Vendedor da linha de v_resultado_itens (r). Peça devolvida desconta de quem vendeu, não de quem recebeu a devolução.
 */
export const VENDEDOR_DA_LINHA = `CASE WHEN r.tipo = 'venda' THEN r.vendedor_id ELSE COALESCE(
  (SELECT o.vendedor_id FROM devolucoes d JOIN vendas o ON o.id = d.venda_id WHERE d.id = r.documento_id), r.vendedor_id) END`;

/** De onde sai toda soma de vendas: v_resultado_itens com o produto, no período e com os filtros. */
export function deVendas(filtros: Filtros, periodo: Periodo): Condicoes {
  const produto = doProduto(filtros);
  const vendedor = filtros.vendedorId === undefined ? '' : ` AND ${VENDEDOR_DA_LINHA} = :vendedorId`;
  return {
    sql: `FROM v_resultado_itens r JOIN variacoes v ON v.id = r.variacao_id JOIN produtos p ON p.id = v.produto_id
      WHERE r.criado_em BETWEEN :de AND :ate${produto.sql}${vendedor}`,
    parametros: {
      ...limites(periodo),
      ...produto.parametros,
      ...(filtros.vendedorId === undefined ? {} : { vendedorId: filtros.vendedorId }),
    },
  };
}

export interface SomaVendas {
  /** Vendas menos devoluções, já com todos os descontos. */
  receita: number;
  custo: number;
  pecas: number;
  vendido: number;
  devolvido: number;
  /** Peças que saíram sem custo cadastrado. */
  semCusto: number;
}

export const COLUNAS_SOMA = `COALESCE(SUM(r.receita_centavos), 0) AS receita, COALESCE(SUM(r.custo_centavos), 0) AS custo,
  COALESCE(SUM(r.quantidade), 0) AS pecas,
  COALESCE(SUM(CASE WHEN r.tipo = 'venda' THEN r.receita_centavos END), 0) AS vendido,
  COALESCE(-SUM(CASE WHEN r.tipo = 'devolucao' THEN r.receita_centavos END), 0) AS devolvido,
  COALESCE(SUM(CASE WHEN r.custo_centavos = 0 THEN r.quantidade END), 0) AS semCusto`;

export function somarVendas(ctx: Contexto, filtros: Filtros, periodo: Periodo): SomaVendas {
  const origem = deVendas(filtros, periodo);
  return um<SomaVendas>(ctx, `SELECT ${COLUNAS_SOMA} ${origem.sql}`, origem.parametros);
}

/** Soma linhas já agrupadas, para não ler as mesmas vendas duas vezes no banco. */
export function totalizar(lista: readonly SomaVendas[]): SomaVendas {
  const total: SomaVendas = { receita: 0, custo: 0, pecas: 0, vendido: 0, devolvido: 0, semCusto: 0 };
  for (const l of lista) for (const campo of Object.keys(total) as (keyof SomaVendas)[]) total[campo] += l[campo];
  return total;
}

/**
 * Número de vendas e ticket médio. Na troca, só a diferença paga é dinheiro novo: a parte coberta pelas peças
 * devolvidas já tinha contado na primeira venda. Troca sem diferença a pagar não é uma venda nova.
 */
export const VALOR_NOVO = `(ve.total_centavos - COALESCE(
  (SELECT SUM(pg.valor_centavos) FROM pagamentos pg WHERE pg.venda_id = ve.id AND pg.forma = 'troca'), 0))`;

export interface ContaVendas {
  numero: number;
  novo: number;
}
export function contarVendas(ctx: Contexto, periodo: Periodo, vendedorId?: number): ContaVendas {
  return um<ContaVendas>(
    ctx,
    `SELECT COALESCE(SUM(novo > 0), 0) AS numero, COALESCE(SUM(novo), 0) AS novo FROM (
       SELECT ${VALOR_NOVO} AS novo FROM vendas ve
       WHERE ve.status = 'concluida' AND ve.criado_em BETWEEN :de AND :ate
         ${vendedorId === undefined ? '' : 'AND ve.vendedor_id = :vendedorId'})`,
    { ...limites(periodo), ...(vendedorId === undefined ? {} : { vendedorId }) },
  );
}

export const ticket = (c: ContaVendas): number | null => (c.numero > 0 ? Math.round(c.novo / c.numero) : null);
/** Fração de 0 a 1, ou null quando não há com o que comparar. */
export const fracao = (parte: number, todo: number): number | null => (todo > 0 ? parte / todo : null);

export function um<T>(ctx: Contexto, sql: string, parametros?: Parametros): T {
  const linha = ctx.banco.um<T>(sql, parametros);
  if (linha === undefined) throw new Error('A consulta deveria devolver uma linha.');
  return linha;
}

export const somar = <T>(lista: readonly T[], valor: (item: T) => number) => lista.reduce((s, i) => s + valor(i), 0);

export const linhas = (lista: readonly object[]): Linha[] =>
  lista.map((l) => ({ valores: l as Record<string, Valor> }));

/** Barras com os maiores; o resto vira "Outros", para o gráfico continuar legível. */
export function barras(titulo: string, itens: readonly { rotulo: string; valor: number }[], tipo: Grafico['tipo'] = 'dinheiro'): Grafico | null {
  const ordem = itens.filter((i) => i.valor > 0).sort((a, b) => b.valor - a.valor);
  if (ordem.length < 2) return null;
  const pontos = ordem.slice(0, ordem.length > 8 ? 7 : 8);
  const resto = ordem.slice(pontos.length);
  if (resto.length > 0) pontos.push({ rotulo: `Outros (${resto.length})`, valor: somar(resto, (i) => i.valor) });
  return { titulo, forma: 'barras', tipo, pontos };
}

export const SIGNIFICADO = {
  vendas: 'O que foi vendido, já com os descontos e tirando o que foi devolvido ou trocado. Venda cancelada não entra.',
  pecas: 'Peças vendidas menos as devolvidas.',
  custo: 'Quanto a loja pagou pelas peças vendidas.',
  lucro: 'Vendas menos o custo das peças. Ainda falta tirar aluguel, luz e as outras despesas.',
  margem: 'De cada R$ 100 vendidos, quanto sobra depois de pagar a peça.',
  ticket: 'Quanto cada cliente gasta, em média, por compra. Na troca, só conta a diferença paga.',
  numero: 'Compras feitas pelos clientes. Troca sem diferença a pagar não conta como venda nova.',
  parte: 'Quanto esta linha representa do total vendido.',
} as const;

export const avisoSemCusto = (pecas: number): string[] =>
  pecas > 0
    ? [`${pecas} ${pecas === 1 ? 'peça foi vendida' : 'peças foram vendidas'} sem custo cadastrado. Por isso o lucro aparece maior do que é. Preencha o custo em Produtos.`]
    : [];
