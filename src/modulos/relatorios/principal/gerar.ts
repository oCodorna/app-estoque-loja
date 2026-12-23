import { hoje, type Contexto } from '../../../principal/nucleo/contexto';
import { lerConfig } from '../../../principal/nucleo/configuracoes';
import { ErroNegocio } from '../../../principal/nucleo/erros';
import {
  ROTULO_FILTRO,
  definicao,
  usaPeriodo,
  type DefinicaoRelatorio,
  type FiltroLista,
  type Filtros,
  type IdRelatorio,
  type ListasFiltro,
  type Relatorio,
} from '../contrato';
import { calcularPeriodo, opcao, type Corpo, type Periodo } from './base';
import { caixas, condicionais, contas, fiado, lucro, resultado } from './dinheiro';
import { gradeFurada, pecasParadas, posicao, reposicao } from './estoque';
import { curvaAbc, maisVendidos, vendasFormas, vendasPeriodo, vendasPor } from './vendas';

const CALCULOS: Record<IdRelatorio, (ctx: Contexto, filtros: Filtros, periodo: Periodo) => Corpo> = {
  'vendas-periodo': vendasPeriodo,
  'vendas-por': vendasPor,
  'vendas-formas': vendasFormas,
  'mais-vendidos': maisVendidos,
  'curva-abc': curvaAbc,
  'estoque-posicao': posicao,
  'pecas-paradas': pecasParadas,
  'grade-furada': gradeFurada,
  reposicao,
  resultado,
  lucro,
  caixas,
  fiado,
  contas,
  condicionais,
};

const TABELAS: Record<FiltroLista, string> = {
  categoriaId: 'categorias',
  marcaId: 'marcas',
  colecaoId: 'colecoes',
  fornecedorId: 'fornecedores',
  vendedorId: 'vendedores',
};

export function listarFiltros(ctx: Contexto): ListasFiltro {
  const ler = (tabela: string) =>
    ctx.banco
      .todos<{ id: number; nome: string; ativo: number }>(`SELECT id, nome, ativo FROM ${tabela} ORDER BY ativo DESC, normalizar(nome)`)
      .map((l) => ({ id: l.id, nome: l.ativo ? l.nome : `${l.nome} (inativo)` }));
  return Object.fromEntries(Object.entries(TABELAS).map(([campo, tabela]) => [campo, ler(tabela)])) as unknown as ListasFiltro;
}

/** Fica só com o que o relatório usa: filtro que não aparece na tela não pode mudar o número. */
function aceitos(id: IdRelatorio, def: DefinicaoRelatorio, f: Filtros): Filtros {
  const limpo: Filtros = {};
  if (def.agrupar) limpo.agrupar = opcao(id, 'agrupar', f);
  if (def.situacao) limpo.situacao = opcao(id, 'situacao', f);
  if (usaPeriodo(id, { ...f, ...limpo })) Object.assign(limpo, { periodo: f.periodo, inicio: f.inicio, fim: f.fim });
  if (def.dias && f.dias !== undefined) limpo.dias = f.dias;
  if (def.cobrir && f.cobrir !== undefined) limpo.cobrir = f.cobrir;
  if (def.busca && f.busca?.trim()) limpo.busca = f.busca.trim();
  for (const campo of def.listas ?? []) if (f[campo] !== undefined) limpo[campo] = f[campo];
  return limpo;
}

function descreverFiltros(ctx: Contexto, def: DefinicaoRelatorio, f: Filtros): Relatorio['filtros'] {
  const lista: Relatorio['filtros'] = [];
  const rotulo = (opcoes: DefinicaoRelatorio['agrupar'], valor: string | undefined) =>
    opcoes?.find((o) => o.valor === valor)?.rotulo;
  const agrupar = rotulo(def.agrupar, f.agrupar);
  const situacao = rotulo(def.situacao, f.situacao);
  if (agrupar) lista.push({ rotulo: 'Separado por', valor: agrupar });
  if (situacao) lista.push({ rotulo: 'Mostrar', valor: situacao });
  if (def.dias) {
    lista.push({ rotulo: def.dias.rotulo, valor: String(f.dias ?? def.dias.padrao ?? lerConfig(ctx, 'estoque.dias_peca_parada')) });
  }
  if (def.cobrir) lista.push({ rotulo: def.cobrir.rotulo, valor: String(f.cobrir ?? def.cobrir.padrao) });
  for (const campo of def.listas ?? []) {
    const id = f[campo];
    if (id === undefined) continue;
    const nome = ctx.banco.valor<string | undefined>(`SELECT nome FROM ${TABELAS[campo]} WHERE id = ?`, [id]);
    if (nome === undefined) {
      throw new ErroNegocio(`${ROTULO_FILTRO[campo]} não encontrada no cadastro. Escolha outra opção no filtro.`, 'nao_encontrado', campo);
    }
    lista.push({ rotulo: ROTULO_FILTRO[campo], valor: nome });
  }
  if (f.busca) lista.push({ rotulo: 'Busca', valor: f.busca });
  return lista;
}

export function gerarRelatorio(ctx: Contexto, id: IdRelatorio, filtros: Filtros = {}): Relatorio {
  const def = definicao(id);
  const usados = aceitos(id, def, filtros);
  const comPeriodo = usaPeriodo(id, usados);
  const periodo = comPeriodo ? calcularPeriodo(ctx, usados) : { inicio: hoje(ctx), fim: hoje(ctx) };
  const descritos = descreverFiltros(ctx, def, usados);
  const corpo = CALCULOS[id](ctx, usados, periodo);
  return {
    id,
    titulo: def.titulo,
    descricao: def.descricao,
    geradoEm: ctx.agora(),
    periodo: comPeriodo ? periodo : null,
    filtros: descritos,
    resumo: corpo.resumo,
    colunas: corpo.colunas,
    linhas: corpo.linhas.map((l) => ({ ...l, valores: soColunas(corpo, l.valores) })),
    total: corpo.total ? soColunas(corpo, corpo.total) : null,
    grafico: corpo.grafico ?? null,
    avisos: corpo.avisos ?? [],
  };
}

/** Só o que tem coluna vai para a tela e para os arquivos. */
function soColunas(corpo: Corpo, valores: NonNullable<Relatorio['total']>): NonNullable<Relatorio['total']> {
  return Object.fromEntries(corpo.colunas.filter((c) => c.chave in valores).map((c) => [c.chave, valores[c.chave] ?? null]));
}
