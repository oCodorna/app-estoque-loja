import { somarDias } from '../../../compartilhado/datas';
import { lerConfig } from '../../../principal/nucleo/configuracoes';
import { hoje, type Contexto } from '../../../principal/nucleo/contexto';
import { definicao, type Coluna, type Filtros, type IdRelatorio } from '../contrato';
import { barras, doProduto, linhas, opcao, somar, um, type Corpo } from './base';
import { GRUPOS, nomesDoGrupo, type Grupo } from './vendas';

const doEstoque = (filtros: Filtros) => doProduto(filtros, 'x', 'x.produto_nome');
export const ABAIXO_DO_MINIMO = 'x.ativo AND x.estoque_minimo > 0 AND x.disponivel < x.estoque_minimo';

const SITUACOES: Record<string, string> = {
  com_estoque: 'x.total_da_loja <> 0',
  baixo: ABAIXO_DO_MINIMO,
  zerado: 'x.ativo AND x.total_da_loja <= 0',
  todos: '(x.ativo OR x.total_da_loja <> 0)',
};

const VALOR_CUSTO = 'Quantas peças há, vezes o que cada uma custou na última compra.';
const VALOR_VENDA = 'Quanto a loja receberia vendendo tudo pelo preço de hoje, sem desconto.';

interface SomaEstoque {
  disponivel: number;
  condicional: number;
  total: number;
  valorCusto: number;
  valorVenda: number;
}
const SOMAS = `COALESCE(SUM(x.disponivel), 0) AS disponivel, COALESCE(SUM(x.condicional), 0) AS condicional,
  COALESCE(SUM(x.total_da_loja), 0) AS total, COALESCE(SUM(x.total_da_loja * x.custo_centavos), 0) AS valorCusto,
  COALESCE(SUM(x.total_da_loja * x.preco_centavos), 0) AS valorVenda`;

export function posicao(ctx: Contexto, filtros: Filtros): Corpo {
  const grupo = opcao('estoque-posicao', 'agrupar', filtros);
  const { sql, parametros } = doEstoque(filtros);
  const onde = `FROM v_variacoes x WHERE ${SITUACOES[opcao('estoque-posicao', 'situacao', filtros)] ?? '1 = 0'}${sql}`;
  const total = um<SomaEstoque & { negativas: number; semCusto: number }>(
    ctx,
    `SELECT ${SOMAS}, COALESCE(SUM(x.disponivel < 0), 0) AS negativas,
       COALESCE(SUM(x.custo_centavos = 0 AND x.total_da_loja > 0), 0) AS semCusto ${onde}`,
    parametros,
  );
  const quantidades: Coluna[] = [
    { chave: 'disponivel', titulo: 'Na loja', tipo: 'inteiro', significado: 'Peças que estão na loja e podem ser vendidas agora.' },
    { chave: 'condicional', titulo: 'Em condicional', tipo: 'inteiro', significado: 'Peças da loja que estão com clientes para provar.' },
    { chave: 'total', titulo: 'Total', tipo: 'inteiro', significado: 'Na loja mais em condicional.' },
  ];
  const valores: Coluna[] = [
    { chave: 'valorCusto', titulo: 'Valor a custo', tipo: 'dinheiro', significado: VALOR_CUSTO },
    { chave: 'valorVenda', titulo: 'Valor de venda', tipo: 'dinheiro', significado: VALOR_VENDA },
  ];
  const corpo = {
    resumo: [
      { rotulo: 'Peças da loja', valor: total.total, tipo: 'inteiro', significado: 'Na loja mais as que estão em condicional.' },
      { rotulo: 'Valor a custo', valor: total.valorCusto, tipo: 'dinheiro', significado: VALOR_CUSTO },
      { rotulo: 'Valor de venda', valor: total.valorVenda, tipo: 'dinheiro', significado: VALOR_VENDA },
    ],
    total: { ...total },
    avisos: [
      ...(total.negativas > 0
        ? [`${total.negativas} item(ns) com saldo negativo: saiu mais do que entrou. Confira a contagem e acerte em Ajustes.`]
        : []),
      ...(total.semCusto > 0
        ? [`${total.semCusto} item(ns) com estoque e sem custo cadastrado. O valor a custo aparece menor do que é.`]
        : []),
    ],
  } satisfies Partial<Corpo>;

  if (grupo === 'peca') {
    return {
      ...corpo,
      colunas: [
        { chave: 'nome', titulo: 'Produto', tipo: 'texto' },
        { chave: 'referencia', titulo: 'Referência', tipo: 'texto' },
        { chave: 'cor', titulo: 'Cor', tipo: 'texto' },
        { chave: 'tamanho', titulo: 'Tamanho', tipo: 'texto' },
        ...quantidades,
        { chave: 'minimo', titulo: 'Mínimo', tipo: 'inteiro', significado: 'O menor número de peças que você quer ter. Menos que isso, o programa avisa.' },
        { chave: 'custo', titulo: 'Custo', tipo: 'dinheiro', significado: 'O que a loja pagou por peça na última compra.' },
        { chave: 'preco', titulo: 'Preço', tipo: 'dinheiro', significado: 'Preço que vale hoje, já com a promoção, se houver.' },
        ...valores,
      ],
      linhas: linhas(
        ctx.banco.todos(
          `SELECT x.produto_nome AS nome, x.referencia, x.cor_nome AS cor, x.tamanho_nome AS tamanho, x.disponivel, x.condicional,
             x.total_da_loja AS total, x.estoque_minimo AS minimo, x.custo_centavos AS custo, x.preco_centavos AS preco,
             x.total_da_loja * x.custo_centavos AS valorCusto, x.total_da_loja * x.preco_centavos AS valorVenda
           ${onde} ORDER BY x.produto_nome, x.produto_id, x.cor_nome, x.tamanho_ordem`,
          parametros,
        ),
      ),
    };
  }
  const porProduto = grupo === 'produto';
  const campo = porProduto ? 'x.produto_id' : GRUPOS[grupo as Grupo].campo.replace(/^[pv]\./, 'x.');
  const nome = porProduto ? null : nomesDoGrupo(ctx, grupo as Grupo);
  const lista = ctx.banco
    .todos<SomaEstoque & { grupo: number | null; nome: string; referencia: string | null }>(
      `SELECT ${campo} AS grupo, MIN(x.produto_nome) AS nome, MIN(x.referencia) AS referencia, ${SOMAS} ${onde}
       GROUP BY 1 ORDER BY ${porProduto ? 'nome' : 'valorCusto DESC'}`,
      parametros,
    )
    .map((l) => ({ ...l, nome: nome ? nome(l.grupo) : l.nome }));
  return {
    ...corpo,
    colunas: [
      { chave: 'nome', titulo: porProduto ? 'Produto' : GRUPOS[grupo as Grupo].titulo, tipo: 'texto' },
      ...(porProduto ? [{ chave: 'referencia', titulo: 'Referência', tipo: 'texto' } as const] : []),
      ...quantidades,
      ...valores,
    ],
    linhas: linhas(lista),
    grafico: porProduto
      ? null
      : barras(`Peças por ${GRUPOS[grupo as Grupo].titulo.toLowerCase()}`, lista.map((l) => ({ rotulo: l.nome, valor: l.total })), 'inteiro'),
  };
}

function diasDoFiltro(ctx: Contexto, id: IdRelatorio, filtros: Filtros): number {
  return filtros.dias ?? definicao(id).dias?.padrao ?? lerConfig(ctx, 'estoque.dias_peca_parada');
}

interface Parada {
  nome: string;
  referencia: string | null;
  categoria: string;
  disponivel: number;
  ultimaVenda: string | null;
  ultimaEntrada: string | null;
  dias: number;
  valorCusto: number;
  valorVenda: number;
}

/** O tempo conta da última venda ou da última entrada, a que for mais recente: mercadoria nova não é peça parada. */
export function listarParadas(ctx: Contexto, filtros: Filtros, dias: number, porPeca: boolean): Parada[] {
  const { sql, parametros } = doEstoque(filtros);
  return ctx.banco.todos<Parada>(
    `WITH venda AS MATERIALIZED (
         SELECT vi.variacao_id, MAX(ve.criado_em) AS em FROM venda_itens vi JOIN vendas ve ON ve.id = vi.venda_id
         WHERE ve.status = 'concluida' GROUP BY vi.variacao_id),
       entrada AS MATERIALIZED (
         SELECT m.variacao_id, MAX(m.criado_em) AS em FROM movimentacoes m
         WHERE m.tipo IN ('entrada', 'saldo_inicial')
           AND NOT EXISTS (SELECT 1 FROM movimentacoes e WHERE e.estorno_de_id = m.id) GROUP BY m.variacao_id),
       item AS (
         SELECT MIN(${porPeca ? 'x.descricao' : 'x.produto_nome'}) AS nome, MIN(x.referencia) AS referencia,
           MIN(x.categoria_id) AS categoria_id, SUM(MAX(x.disponivel, 0)) AS disponivel,
           substr(MAX(venda.em), 1, 10) AS ultimaVenda, substr(MAX(entrada.em), 1, 10) AS ultimaEntrada,
           substr(MIN(v.criado_em), 1, 10) AS cadastro,
           SUM(MAX(x.disponivel, 0) * x.custo_centavos) AS valorCusto, SUM(MAX(x.disponivel, 0) * x.preco_centavos) AS valorVenda
         FROM v_variacoes x JOIN variacoes v ON v.id = x.variacao_id
           LEFT JOIN venda ON venda.variacao_id = x.variacao_id LEFT JOIN entrada ON entrada.variacao_id = x.variacao_id
         WHERE 1 = 1${sql} GROUP BY ${porPeca ? 'x.variacao_id' : 'x.produto_id'}
         HAVING SUM(MAX(x.disponivel, 0)) > 0),
       contado AS (
         SELECT item.*, CAST(julianday(:hoje) - julianday(COALESCE(NULLIF(MAX(COALESCE(ultimaVenda, ''), COALESCE(ultimaEntrada, '')), ''),
           cadastro)) AS INTEGER) AS dias FROM item)
     SELECT contado.*, COALESCE(c.nome, 'Sem categoria') AS categoria
     FROM contado LEFT JOIN categorias c ON c.id = contado.categoria_id
     WHERE dias >= :dias ORDER BY dias DESC, valorCusto DESC, contado.nome`,
    { ...parametros, hoje: hoje(ctx), dias },
  );
}

export function pecasParadas(ctx: Contexto, filtros: Filtros): Corpo {
  const dias = diasDoFiltro(ctx, 'pecas-paradas', filtros);
  const lista = listarParadas(ctx, filtros, dias, opcao('pecas-paradas', 'agrupar', filtros) === 'peca');
  const total = {
    disponivel: somar(lista, (l) => l.disponivel),
    valorCusto: somar(lista, (l) => l.valorCusto),
    valorVenda: somar(lista, (l) => l.valorVenda),
  };
  return {
    resumo: [
      { rotulo: 'Itens parados', valor: lista.length, tipo: 'inteiro', significado: `Têm peça na loja e não vendem há ${dias} dias ou mais.` },
      { rotulo: 'Peças paradas', valor: total.disponivel, tipo: 'inteiro', significado: 'Quantas peças desses itens estão na loja.' },
      { rotulo: 'Dinheiro parado', valor: total.valorCusto, tipo: 'dinheiro', significado: 'Quanto a loja pagou por essas peças.' },
    ],
    colunas: [
      { chave: 'nome', titulo: 'Produto', tipo: 'texto' },
      { chave: 'referencia', titulo: 'Referência', tipo: 'texto' },
      { chave: 'categoria', titulo: 'Categoria', tipo: 'texto' },
      {
        chave: 'dias',
        titulo: 'Dias parado',
        tipo: 'inteiro',
        significado: 'Dias desde a última venda. Se chegou mercadoria depois dela, conta da chegada.',
      },
      { chave: 'ultimaVenda', titulo: 'Última venda', tipo: 'dia', significado: 'Vazio quer dizer que nunca vendeu.' },
      { chave: 'ultimaEntrada', titulo: 'Última entrada', tipo: 'dia' },
      { chave: 'disponivel', titulo: 'Peças na loja', tipo: 'inteiro' },
      { chave: 'valorCusto', titulo: 'Valor a custo', tipo: 'dinheiro', significado: VALOR_CUSTO },
      { chave: 'valorVenda', titulo: 'Valor de venda', tipo: 'dinheiro', significado: VALOR_VENDA },
    ],
    linhas: linhas(lista),
    total,
  };
}

interface Furada {
  nome: string;
  referencia: string | null;
  cor: string;
  faltam: string;
  tem: string;
  vendidas: number;
  disponivel: number;
  situacao: string;
}

/** Peças vendidas (menos devolvidas) por variação desde um dia. */
const VENDIDAS = `SELECT r.variacao_id, SUM(r.quantidade) AS pecas FROM v_resultado_itens r
  WHERE r.criado_em >= :desde GROUP BY r.variacao_id`;

export function listarGradeFurada(ctx: Contexto, filtros: Filtros, dias: number): Furada[] {
  const { sql, parametros } = doEstoque(filtros);
  const pecas = ctx.banco.todos<{
    produto_id: number;
    cor_id: number;
    nome: string;
    referencia: string | null;
    cor: string;
    tamanho: string;
    disponivel: number;
    condicional: number;
    vendidas: number;
  }>(
    `WITH vendida AS MATERIALIZED (${VENDIDAS})
     SELECT x.produto_id, x.cor_id, x.produto_nome AS nome, x.referencia, x.cor_nome AS cor, x.tamanho_nome AS tamanho,
       x.disponivel, x.condicional, COALESCE(vendida.pecas, 0) AS vendidas
     FROM v_variacoes x LEFT JOIN vendida ON vendida.variacao_id = x.variacao_id
     WHERE x.ativo${sql} ORDER BY x.produto_id, x.cor_id, x.tamanho_ordem`,
    { ...parametros, desde: somarDias(hoje(ctx), -dias) },
  );
  const grades = new Map<string, typeof pecas>();
  for (const p of pecas) {
    const chave = `${p.produto_id}-${p.cor_id}`;
    const grade = grades.get(chave);
    if (grade) grade.push(p);
    else grades.set(chave, [p]);
  }
  const furadas: Furada[] = [];
  for (const grade of grades.values()) {
    const primeira = grade[0];
    const vendidas = somar(grade, (p) => p.vendidas);
    const faltam = grade.filter((p) => p.disponivel <= 0);
    // Peça de tamanho único não tem grade; ela aparece na sugestão de compra.
    if (!primeira || grade.length < 2 || vendidas <= 0 || faltam.length === 0) continue;
    furadas.push({
      nome: primeira.nome,
      referencia: primeira.referencia,
      cor: primeira.cor,
      faltam: faltam.map((p) => (p.condicional > 0 ? `${p.tamanho} (em condicional)` : p.tamanho)).join(', '),
      tem: grade.filter((p) => p.disponivel > 0).map((p) => `${p.tamanho}: ${p.disponivel}`).join(', '),
      vendidas,
      disponivel: somar(grade, (p) => Math.max(0, p.disponivel)),
      situacao: faltam.length === grade.length ? 'Acabou tudo' : 'Falta tamanho',
    });
  }
  return furadas.sort((a, b) => b.vendidas - a.vendidas || a.nome.localeCompare(b.nome, 'pt-BR'));
}

export function gradeFurada(ctx: Contexto, filtros: Filtros): Corpo {
  const dias = diasDoFiltro(ctx, 'grade-furada', filtros);
  const lista = listarGradeFurada(ctx, filtros, dias);
  return {
    resumo: [
      {
        rotulo: 'Grades furadas',
        valor: lista.length,
        tipo: 'inteiro',
        significado: `Produto e cor que venderam nos últimos ${dias} dias e estão sem algum tamanho na loja.`,
      },
      {
        rotulo: 'Acabaram de vez',
        valor: lista.filter((l) => l.disponivel === 0).length,
        tipo: 'inteiro',
        significado: 'Destes, os que não têm mais nenhum tamanho na loja.',
      },
    ],
    colunas: [
      { chave: 'nome', titulo: 'Produto', tipo: 'texto' },
      { chave: 'referencia', titulo: 'Referência', tipo: 'texto' },
      { chave: 'cor', titulo: 'Cor', tipo: 'texto' },
      { chave: 'faltam', titulo: 'Faltam', tipo: 'texto', significado: 'Tamanhos do cadastro que estão sem nenhuma peça na loja.' },
      { chave: 'tem', titulo: 'Ainda tem', tipo: 'texto', significado: 'Tamanhos que restam e quantas peças de cada um.' },
      { chave: 'vendidas', titulo: 'Vendidas', tipo: 'inteiro', significado: `Peças vendidas nos últimos ${dias} dias, menos as devolvidas.` },
      { chave: 'situacao', titulo: 'Situação', tipo: 'texto' },
    ],
    linhas: linhas(lista),
  };
}

export function reposicao(ctx: Contexto, filtros: Filtros): Corpo {
  const dias = diasDoFiltro(ctx, 'reposicao', filtros);
  const cobrir = filtros.cobrir ?? definicao('reposicao').cobrir?.padrao ?? 30;
  const { sql, parametros } = doEstoque(filtros);
  const lista = ctx.banco
    .todos<{
      nome: string;
      referencia: string | null;
      cor: string;
      tamanho: string;
      fornecedor: string;
      disponivel: number;
      condicional: number;
      minimo: number;
      custo: number;
      vendidas: number;
    }>(
      `WITH vendida AS MATERIALIZED (${VENDIDAS})
       SELECT x.produto_nome AS nome, x.referencia, x.cor_nome AS cor, x.tamanho_nome AS tamanho,
         COALESCE(f.nome, 'Sem fornecedor') AS fornecedor, x.disponivel, x.condicional, x.estoque_minimo AS minimo,
         x.custo_centavos AS custo, MAX(COALESCE(vendida.pecas, 0), 0) AS vendidas
       FROM v_variacoes x LEFT JOIN vendida ON vendida.variacao_id = x.variacao_id
         LEFT JOIN fornecedores f ON f.id = x.fornecedor_id
       WHERE x.ativo AND (vendida.pecas > 0 OR x.disponivel < x.estoque_minimo)${sql}
       ORDER BY x.produto_nome, x.produto_id, x.cor_nome, x.tamanho_ordem`,
      { ...parametros, desde: somarDias(hoje(ctx), -dias) },
    )
    .map((p) => {
      const alvo = Math.max(Math.ceil((p.vendidas * cobrir) / dias), p.minimo);
      const comprar = Math.max(0, alvo - p.disponivel);
      return { ...p, comprar, valor: comprar * p.custo };
    })
    .filter((p) => p.comprar > 0);
  const total = { comprar: somar(lista, (l) => l.comprar), valor: somar(lista, (l) => l.valor), vendidas: somar(lista, (l) => l.vendidas) };
  return {
    resumo: [
      {
        rotulo: 'Peças para comprar',
        valor: total.comprar,
        tipo: 'inteiro',
        significado: `O que falta para a loja vender por ${cobrir} dias no mesmo ritmo dos últimos ${dias} dias.`,
      },
      { rotulo: 'Custo da compra', valor: total.valor, tipo: 'dinheiro', significado: 'Estimativa pelo custo da última compra, sem frete.' },
    ],
    colunas: [
      { chave: 'nome', titulo: 'Produto', tipo: 'texto' },
      { chave: 'referencia', titulo: 'Referência', tipo: 'texto' },
      { chave: 'cor', titulo: 'Cor', tipo: 'texto' },
      { chave: 'tamanho', titulo: 'Tamanho', tipo: 'texto' },
      { chave: 'vendidas', titulo: 'Vendidas', tipo: 'inteiro', significado: `Peças vendidas nos últimos ${dias} dias, menos as devolvidas.` },
      { chave: 'disponivel', titulo: 'Na loja', tipo: 'inteiro', significado: 'Peças na loja agora. As que estão em condicional não contam.' },
      { chave: 'minimo', titulo: 'Mínimo', tipo: 'inteiro', significado: 'O menor número de peças que você quer ter, pelo cadastro.' },
      { chave: 'comprar', titulo: 'Comprar', tipo: 'inteiro', significado: `O que falta para durar ${cobrir} dias, ou para chegar no mínimo.` },
      { chave: 'valor', titulo: 'Custo estimado', tipo: 'dinheiro', significado: 'Comprar vezes o custo da última compra.' },
      { chave: 'fornecedor', titulo: 'Fornecedor', tipo: 'texto' },
    ],
    linhas: linhas(lista),
    total,
    avisos: ['É uma sugestão. Peça que ficou sem estoque vendeu menos do que poderia, e moda que está saindo de estação não precisa ser reposta.'],
  };
}
