import { gerarEan13Interno } from '../../../compartilhado/codigo-barras';
import { MOTIVOS_AJUSTE } from '../../../compartilhado/dominio';
import { normalizar } from '../../../compartilhado/texto';
import type { Contexto } from '../../../principal/nucleo/contexto';
import { ErroNegocio } from '../../../principal/nucleo/erros';
import { fazerDepois, fazerMiniatura, lerMiniaturas, semMiniatura, type Imagens } from '../../../principal/nucleo/miniaturas';
import type {
  FiltroProdutos,
  LinhaHistorico,
  Opcoes,
  OpcaoLista,
  OrdemProdutos,
  ProdutoCompleto,
  ProdutoLinha,
  ProdutoParaSalvar,
  SituacaoEstoque,
  TotaisProdutos,
  VariacaoCompleta,
  VariacaoParaSalvar,
} from '../contrato';

/** Quanto a lista pode esperar pelas miniaturas que faltam. O resto é feito aos poucos, depois da resposta. */
const ESPERA_DA_LISTA_MS = 150;
const TAMANHO_MAXIMO_FOTO = 300 * 1024;
const comAtivo = <T extends { ativo: number }>(linha: T) => ({ ...linha, ativo: linha.ativo === 1 });

export function listarOpcoes(ctx: Contexto): Opcoes {
  const lista = (tabela: 'categorias' | 'marcas' | 'colecoes' | 'fornecedores'): OpcaoLista[] =>
    ctx.banco
      .todos<{ id: number; nome: string; ativo: number }>(`SELECT id, nome, ativo FROM ${tabela} ORDER BY normalizar(nome)`)
      .map(comAtivo);
  return {
    categorias: lista('categorias'),
    marcas: lista('marcas'),
    colecoes: lista('colecoes'),
    fornecedores: lista('fornecedores'),
    tamanhos: ctx.banco
      .todos<{ id: number; nome: string; ativo: number }>('SELECT id, nome, ativo FROM tamanhos ORDER BY ordem, id')
      .map(comAtivo),
    cores: ctx.banco
      .todos<{ id: number; nome: string; hex: string | null; ativo: number }>('SELECT id, nome, hex, ativo FROM cores ORDER BY id')
      .map(comAtivo),
  };
}

// ===== Consulta =====
const SITUACAO_SQL: Record<SituacaoEstoque, string> = {
  todas: '1 = 1',
  com_estoque: 'SUM(v.disponivel) > 0',
  zeradas: 'SUM(v.disponivel) <= 0',
  abaixo_minimo: 'SUM(v.disponivel < v.estoque_minimo) > 0',
  em_condicional: 'SUM(v.condicional) > 0',
};

function filtroDeTexto(ctx: Contexto, texto: string): { sql: string[]; parametros: string[] } {
  const codigo = texto.trim();
  if (codigo === '') return { sql: [], parametros: [] };
  if (ctx.banco.um('SELECT 1 FROM variacoes WHERE codigo_barras = ?', [codigo])) {
    return { sql: ['v.codigo_barras = ?'], parametros: [codigo] };
  }
  const palavras = normalizar(texto).split(' ').filter(Boolean);
  return {
    sql: palavras.map(
      () =>
        `normalizar(v.produto_nome || ' ' || COALESCE(v.referencia, '') || ' ' || v.cor_nome || ' ' || v.tamanho_nome
          || ' ' || v.codigo_barras || ' ' || COALESCE(ma.nome, '')) LIKE ? ESCAPE '\\'`,
    ),
    parametros: palavras.map((p) => `%${p.replace(/[\\%_]/g, '\\$&')}%`),
  };
}

const ORIGEM = `v_variacoes v
  JOIN variacoes va ON va.id = v.variacao_id
  JOIN produtos p ON p.id = v.produto_id
  LEFT JOIN marcas ma ON ma.id = p.marca_id`;

function condicoes(ctx: Contexto, filtro: FiltroProdutos): { onde: string; valores: (string | number)[]; situacao: string } {
  const { sql: onde, parametros } = filtroDeTexto(ctx, filtro.texto ?? '');
  const valores: (string | number)[] = [...parametros];
  onde.push('va.ativo = 1');
  if (!filtro.incluirInativos) onde.push('p.ativo = 1');
  const campos = [
    ['v.categoria_id', filtro.categoriaId],
    ['v.marca_id', filtro.marcaId],
    ['v.colecao_id', filtro.colecaoId],
    ['v.fornecedor_id', filtro.fornecedorId],
    ['v.tamanho_id', filtro.tamanhoId],
    ['v.cor_id', filtro.corId],
  ] as const;
  for (const [coluna, valor] of campos) {
    if (valor == null) continue;
    onde.push(`${coluna} = ?`);
    valores.push(valor);
  }
  return { onde: onde.join(' AND '), valores, situacao: SITUACAO_SQL[filtro.situacao ?? 'todas'] };
}

const ORDEM_SQL: Record<OrdemProdutos, string> = {
  nome: 'normalizar(p.nome)',
  referencia: 'normalizar(p.referencia)',
  categoria: 'normalizar(ca.nome)',
  marca: 'normalizar(ma.nome)',
  preco: 'MIN(v.preco_centavos)',
  disponivel: 'SUM(v.disponivel)',
  condicional: 'SUM(v.condicional)',
  abaixoMinimo: 'SUM(v.disponivel < v.estoque_minimo)',
};

/** Quem não tem o dado (sem marca, sem referência) fica no fim nos dois sentidos. Empate: por nome e, por último, pelo id. */
function ordenacao({ ordem = 'nome', sentido = 'crescente' }: FiltroProdutos): string {
  const coluna = ORDEM_SQL[ordem];
  return `${coluna} IS NULL, ${coluna} ${sentido === 'decrescente' ? 'DESC' : 'ASC'}, normalizar(p.nome), p.id`;
}

type LinhaGravada = Omit<ProdutoLinha, 'emPromocao' | 'ativo' | 'miniatura' | 'miniaturaPendente' | 'cores' | 'tamanhos'> & { emPromocao: number; ativo: number; pecas: string };

/** Miniatura que falta vem nula: quem a faz é listarComMiniaturas(). */
export function listarProdutos(ctx: Contexto, filtro: FiltroProdutos): ProdutoLinha[] {
  const { onde, valores, situacao } = condicoes(ctx, filtro);
  const linhas = ctx.banco.todos<LinhaGravada>(
    `SELECT p.id, p.nome, p.referencia, ca.nome AS categoria, ma.nome AS marca, co.nome AS colecao, fo.nome AS fornecedor,
       MIN(v.preco_centavos) AS precoMinCentavos, MAX(v.preco_centavos) AS precoMaxCentavos,
       p.preco_centavos AS precoTabelaCentavos, p.preco_promocional_centavos IS NOT NULL AS emPromocao,
       COUNT(*) AS variacoes, SUM(v.disponivel) AS disponivel, SUM(v.condicional) AS condicional,
       SUM(v.disponivel < v.estoque_minimo) AS abaixoMinimo, p.ativo, json_group_array(v.variacao_id) AS pecas
     FROM ${ORIGEM}
     LEFT JOIN categorias ca ON ca.id = p.categoria_id
     LEFT JOIN colecoes co ON co.id = p.colecao_id
     LEFT JOIN fornecedores fo ON fo.id = p.fornecedor_id
     WHERE ${onde}
     GROUP BY p.id HAVING ${situacao}
     ORDER BY ${ordenacao(filtro)} LIMIT ? OFFSET ?`,
    [...valores, filtro.limite ?? -1, filtro.inicio ?? 0],
  );
  const ids = linhas.map((l) => l.id);
  const grades = lerGrades(ctx, linhas.flatMap((l) => JSON.parse(l.pecas) as number[]));
  // A loja inteira de uma vez daria megabytes de imagem.
  const miniaturas = lerMiniaturas(ctx, filtro.limite === undefined ? [] : ids);
  return linhas.map(({ pecas: _pecas, ...p }) => ({
    ...p,
    emPromocao: p.emPromocao === 1,
    ativo: p.ativo === 1,
    miniatura: miniaturas.get(p.id) ?? null,
    miniaturaPendente: false,
    ...(grades.get(p.id) ?? { cores: [], tamanhos: [] }),
  }));
}

/**
 * A lista com as miniaturas. As fotos gravadas antes de existir miniatura (atualização do programa, cópia antiga
 * restaurada) são reduzidas aqui: primeiro as desta página, até o limite de espera; as outras em segundo plano. O que não
 * deu tempo vem nulo, com `miniaturaPendente`, e aparece na próxima leitura.
 */
export function listarComMiniaturas(ctx: Imagens, filtro: FiltroProdutos): ProdutoLinha[] {
  const linhas = listarProdutos(ctx, filtro);
  if (filtro.limite === undefined) return linhas;
  const faltam = semMiniatura(ctx, linhas.filter((l) => l.miniatura === null).map((l) => l.id));
  if (faltam.length === 0) return linhas;
  const limite = performance.now() + ESPERA_DA_LISTA_MS;
  const feitas: number[] = [];
  ctx.banco.transacao(() => {
    for (const id of faltam) {
      if (performance.now() > limite) break;
      fazerMiniatura(ctx, id);
      feitas.push(id);
    }
  });
  fazerDepois(ctx, faltam);
  const novas = lerMiniaturas(ctx, feitas);
  const pendentes = new Set(faltam.slice(feitas.length));
  return linhas.map((l) => ({ ...l, miniatura: l.miniatura ?? novas.get(l.id) ?? null, miniaturaPendente: pendentes.has(l.id) }));
}

/** Cores e tamanhos de cada produto, só com as variações que a lista contou. */
function lerGrades(ctx: Contexto, variacaoIds: readonly number[]) {
  const celulas = ctx.banco.todos<{
    produtoId: number; corId: number; corNome: string; hex: string | null; tamanhoId: number; tamanhoNome: string;
    saldo: number; minimo: number;
  }>(
    `SELECT v.produto_id AS produtoId, v.cor_id AS corId, v.cor_nome AS corNome, c.hex, v.tamanho_id AS tamanhoId,
       v.tamanho_nome AS tamanhoNome, v.disponivel AS saldo, v.estoque_minimo AS minimo
     FROM v_variacoes v JOIN cores c ON c.id = v.cor_id
     WHERE v.variacao_id IN (SELECT value FROM json_each(?))
     ORDER BY v.tamanho_ordem, v.tamanho_id, v.cor_id`,
    [JSON.stringify(variacaoIds)],
  );
  const grades = new Map<number, Pick<ProdutoLinha, 'cores' | 'tamanhos'>>();
  for (const v of celulas) {
    let grade = grades.get(v.produtoId);
    if (!grade) grades.set(v.produtoId, (grade = { cores: [], tamanhos: [] }));
    if (!grade.cores.some((c) => c.id === v.corId)) grade.cores.push({ id: v.corId, nome: v.corNome, hex: v.hex });
    let tamanho = grade.tamanhos.at(-1);
    if (tamanho?.id !== v.tamanhoId) {
      tamanho = { id: v.tamanhoId, nome: v.tamanhoNome, saldo: 0, minimo: 0, faltaEmAlgumaCor: false };
      grade.tamanhos.push(tamanho);
    }
    tamanho.saldo += v.saldo;
    tamanho.minimo += v.minimo;
    if (v.saldo < v.minimo) tamanho.faltaEmAlgumaCor = true;
  }
  for (const g of grades.values()) g.cores.sort((a, b) => a.id - b.id);
  return grades;
}

export function totaisDosProdutos(ctx: Contexto, filtro: FiltroProdutos): TotaisProdutos {
  const { onde, valores, situacao } = condicoes(ctx, filtro);
  return (
    ctx.banco.um<TotaisProdutos>(
      `SELECT COUNT(*) AS produtos, COALESCE(SUM(disponivel), 0) AS disponivel, COALESCE(SUM(condicional), 0) AS condicional
       FROM (SELECT SUM(v.disponivel) AS disponivel, SUM(v.condicional) AS condicional FROM ${ORIGEM}
             WHERE ${onde} GROUP BY p.id HAVING ${situacao})`,
      valores,
    ) ?? { produtos: 0, disponivel: 0, condicional: 0 }
  );
}

function lerFoto(ctx: Contexto, produtoId: number): string | null {
  const foto = ctx.banco.um<{ tipo: string; dados: Uint8Array }>('SELECT tipo, dados FROM produto_fotos WHERE produto_id = ?', [
    produtoId,
  ]);
  return foto ? `data:${foto.tipo};base64,${Buffer.from(foto.dados).toString('base64')}` : null;
}

function lerVariacoes(ctx: Contexto, produtoId: number): VariacaoCompleta[] {
  return ctx.banco
    .todos<Omit<VariacaoCompleta, 'ativo'> & { ativo: number }>(
      `SELECT va.id, v.tamanho_id AS tamanhoId, v.tamanho_nome AS tamanhoNome, v.cor_id AS corId, v.cor_nome AS corNome,
         c.hex AS corHex, v.codigo_barras AS codigoBarras, va.preco_centavos AS precoCentavos,
         va.estoque_minimo AS estoqueMinimo, v.preco_centavos AS precoAtualCentavos, v.custo_centavos AS custoAtualCentavos,
         v.disponivel, v.condicional, va.ativo
       FROM v_variacoes v JOIN variacoes va ON va.id = v.variacao_id JOIN cores c ON c.id = v.cor_id
       WHERE v.produto_id = ? ORDER BY v.cor_id, v.tamanho_ordem, v.tamanho_id`,
      [produtoId],
    )
    .map(comAtivo);
}

type ProdutoGravado = Omit<ProdutoCompleto, 'ativo' | 'foto' | 'variacoes' | 'custosDiferentes'> & { ativo: number };

export function lerProduto(ctx: Contexto, id: number): ProdutoCompleto {
  const p = ctx.banco.um<ProdutoGravado>(
    `SELECT id, nome, referencia, descricao, categoria_id AS categoriaId, marca_id AS marcaId, colecao_id AS colecaoId,
       fornecedor_id AS fornecedorId, custo_centavos AS custoCentavos, preco_centavos AS precoCentavos,
       preco_promocional_centavos AS precoPromocionalCentavos, estoque_minimo AS estoqueMinimo, ativo
     FROM produtos WHERE id = ?`,
    [id],
  );
  if (!p) throw new ErroNegocio('Produto não encontrado.', 'nao_encontrado');
  const variacoes = lerVariacoes(ctx, id);
  const custos = new Set(variacoes.filter((v) => v.ativo).map((v) => v.custoAtualCentavos));
  const [unico] = custos;
  return {
    ...p,
    // A entrada grava o custo novo na variação; se a grade toda tem o mesmo, é ele que a pessoa espera ver.
    custoCentavos: custos.size === 1 && unico !== undefined ? unico : p.custoCentavos,
    custosDiferentes: custos.size > 1,
    ativo: p.ativo === 1,
    foto: lerFoto(ctx, id),
    variacoes,
  };
}

// ===== Gravação =====
/** Primeiro código interno livre. Parte do próximo id, então quase sempre acerta de primeira. */
function gerarCodigo(ctx: Contexto): string {
  let sequencia = ctx.banco.valor<number>('SELECT COALESCE(MAX(id), 0) + 1 FROM variacoes');
  for (;;) {
    const codigo = gerarEan13Interno(sequencia);
    if (!ctx.banco.um('SELECT 1 FROM variacoes WHERE codigo_barras = ?', [codigo])) return codigo;
    sequencia += 1;
  }
}

export function criarVariacao(ctx: Contexto, produtoId: number, v: VariacaoParaSalvar): number {
  return ctx.banco.executar(
    `INSERT INTO variacoes (produto_id, tamanho_id, cor_id, codigo_barras, preco_centavos, estoque_minimo, criado_em)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      produtoId,
      v.tamanhoId,
      v.corId,
      v.codigoBarras || gerarCodigo(ctx),
      v.precoCentavos ?? null,
      v.estoqueMinimo ?? null,
      ctx.agora(),
    ],
  ).id;
}

/** Só o cabeçalho do produto, sem a grade. */
export function criarProduto(ctx: Contexto, d: Omit<ProdutoParaSalvar, 'id' | 'variacoes' | 'foto'>): number {
  return ctx.banco.executar(
    `INSERT INTO produtos (referencia, nome, descricao, categoria_id, marca_id, colecao_id, fornecedor_id, custo_centavos,
       preco_centavos, preco_promocional_centavos, estoque_minimo, criado_em, atualizado_em)
     VALUES (:referencia, :nome, :descricao, :categoria, :marca, :colecao, :fornecedor, :custo, :preco, :promocional,
       :minimo, :agora, :agora)`,
    parametrosDoProduto(ctx, d),
  ).id;
}

const parametrosDoProduto = (ctx: Contexto, d: Omit<ProdutoParaSalvar, 'id' | 'variacoes' | 'foto'>) => ({
  referencia: d.referencia ?? null,
  nome: d.nome,
  descricao: d.descricao ?? null,
  categoria: d.categoriaId ?? null,
  marca: d.marcaId ?? null,
  colecao: d.colecaoId ?? null,
  fornecedor: d.fornecedorId ?? null,
  custo: d.custoCentavos,
  preco: d.precoCentavos,
  promocional: d.precoPromocionalCentavos ?? null,
  minimo: d.estoqueMinimo,
  agora: ctx.agora(),
});

const celula = (v: { corId: number; tamanhoId: number }) => `${v.corId}:${v.tamanhoId}`;

function conferirDados(ctx: Contexto, d: ProdutoParaSalvar, existentes: Map<string, VariacaoCompleta>): void {
  if (d.precoPromocionalCentavos != null && d.precoPromocionalCentavos >= d.precoCentavos) {
    throw new ErroNegocio('O preço de promoção precisa ser menor que o preço de venda.', 'validacao', 'precoPromocionalCentavos');
  }
  if (d.referencia) {
    const dono = ctx.banco.um<{ nome: string }>('SELECT nome FROM produtos WHERE referencia = ? AND id <> ?', [
      d.referencia,
      d.id ?? 0,
    ]);
    if (dono) throw new ErroNegocio(`Esta referência já é do produto "${dono.nome}".`, 'conflito', 'referencia');
  }
  if (d.variacoes.length === 0) {
    throw new ErroNegocio('Marque pelo menos um tamanho e uma cor na grade.', 'validacao', 'variacoes');
  }
  if (new Set(d.variacoes.map(celula)).size !== d.variacoes.length) {
    throw new ErroNegocio('A grade tem o mesmo tamanho e cor duas vezes.', 'validacao', 'variacoes');
  }
  const usados = new Map<string, string>();
  const nossas = new Set(d.variacoes.map((v) => existentes.get(celula(v))?.id));
  for (const v of d.variacoes) {
    const codigo = v.codigoBarras || existentes.get(celula(v))?.codigoBarras;
    if (!codigo) continue;
    if (usados.has(codigo)) {
      throw new ErroNegocio(`O código ${codigo} está em duas peças da grade.`, 'conflito', `codigo:${celula(v)}`);
    }
    usados.set(codigo, celula(v));
    const dono = ctx.banco.um<{ variacao_id: number; descricao: string }>(
      'SELECT variacao_id, descricao FROM v_variacoes WHERE codigo_barras = ?',
      [codigo],
    );
    if (dono && !nossas.has(dono.variacao_id)) {
      throw new ErroNegocio(`O código ${codigo} já é da peça "${dono.descricao}".`, 'conflito', `codigo:${celula(v)}`);
    }
  }
}

function gravarFoto(ctx: Contexto, produtoId: number, foto: string | null): void {
  if (foto === null) {
    ctx.banco.executar('DELETE FROM produto_fotos WHERE produto_id = ?', [produtoId]);
    return;
  }
  const partes = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(foto);
  const dados = Buffer.from(partes?.[2] ?? '', 'base64');
  if (!partes?.[1] || dados.length === 0) throw new ErroNegocio('Esta foto não pôde ser lida. Escolha outra.', 'validacao', 'foto');
  if (dados.length > TAMANHO_MAXIMO_FOTO) throw new ErroNegocio('A foto ficou grande demais. Escolha outra.', 'validacao', 'foto');
  ctx.banco.executar(
    `INSERT INTO produto_fotos (produto_id, tipo, dados) VALUES (?, ?, ?)
     ON CONFLICT (produto_id) DO UPDATE SET tipo = excluded.tipo, dados = excluded.dados`,
    [produtoId, partes[1], dados],
  );
}

function pecasDaVariacao(v: { disponivel: number; condicional: number }): string {
  const partes = [];
  if (v.disponivel !== 0) partes.push(`${v.disponivel} em estoque`);
  if (v.condicional !== 0) partes.push(`${v.condicional} em condicional`);
  return partes.join(' e ');
}

/** `custo`: o que a tela mostra para a grade toda; nulo se cada tamanho tem o seu. */
function gravarVariacoes(
  ctx: Contexto,
  produtoId: number,
  novas: VariacaoParaSalvar[],
  existentes: Map<string, VariacaoCompleta>,
  custo: number | null,
) {
  const usarCusto = (id: number) => {
    if (custo === null) return;
    ctx.banco.executar(
      'UPDATE variacoes SET custo_centavos = NULLIF(?, (SELECT custo_centavos FROM produtos WHERE id = produto_id)) WHERE id = ?',
      [custo, id],
    );
  };
  const pedidas = new Set(novas.map(celula));
  for (const [chave, v] of existentes) {
    if (pedidas.has(chave) || !v.ativo) continue;
    if (v.disponivel !== 0 || v.condicional !== 0) {
      throw new ErroNegocio(
        `Não dá para tirar "${v.corNome} ${v.tamanhoNome}" da grade: ainda tem ${pecasDaVariacao(v)}. Zere em Ajustes antes.`,
        'conflito',
        'variacoes',
      );
    }
    ctx.banco.executar('UPDATE variacoes SET ativo = 0 WHERE id = ?', [v.id]);
  }
  // Solta os códigos que vão mudar antes de gravar, para dar para trocar o código entre duas peças.
  for (const v of novas) {
    const atual = existentes.get(celula(v));
    if (atual && v.codigoBarras && v.codigoBarras !== atual.codigoBarras) {
      ctx.banco.executar('UPDATE variacoes SET codigo_barras = ? WHERE id = ?', [`trocando ${atual.id}`, atual.id]);
    }
  }
  for (const v of novas) {
    const atual = existentes.get(celula(v));
    if (!atual) {
      usarCusto(criarVariacao(ctx, produtoId, v));
      continue;
    }
    ctx.banco.executar('UPDATE variacoes SET codigo_barras = ?, preco_centavos = ?, estoque_minimo = ?, ativo = 1 WHERE id = ?', [
      v.codigoBarras || atual.codigoBarras,
      v.precoCentavos ?? null,
      v.estoqueMinimo ?? null,
      atual.id,
    ]);
    if (!atual.ativo) usarCusto(atual.id);
  }
}

export function salvarProduto(ctx: Contexto, d: ProdutoParaSalvar): number {
  return ctx.banco.transacao(() => {
    const antes = d.id == null ? null : lerProduto(ctx, d.id);
    const existentes = new Map((antes?.variacoes ?? []).map((v) => [celula(v), v]));
    conferirDados(ctx, d, existentes);
    let id: number;
    if (antes) {
      id = antes.id;
      const mudouCusto = d.custoCentavos !== antes.custoCentavos;
      const { custo, ...resto } = parametrosDoProduto(ctx, d);
      ctx.banco.executar(
        `UPDATE produtos SET referencia = :referencia, nome = :nome, descricao = :descricao, categoria_id = :categoria,
           marca_id = :marca, colecao_id = :colecao, fornecedor_id = :fornecedor, preco_centavos = :preco,
           preco_promocional_centavos = :promocional, estoque_minimo = :minimo, atualizado_em = :agora WHERE id = :id`,
        { ...resto, id },
      );
      if (mudouCusto) {
        // O custo digitado aqui passa a valer para toda a grade.
        ctx.banco.executar('UPDATE produtos SET custo_centavos = ? WHERE id = ?', [custo, id]);
        ctx.banco.executar('UPDATE variacoes SET custo_centavos = NULL WHERE produto_id = ?', [id]);
      }
    } else {
      id = criarProduto(ctx, d);
    }
    gravarVariacoes(ctx, id, d.variacoes, existentes, antes?.custosDiferentes ? null : d.custoCentavos);
    if (d.foto !== undefined) gravarFoto(ctx, id, d.foto);
    return id;
  });
}

export function definirProdutoAtivo(ctx: Contexto, id: number, ativo: boolean): void {
  const produto = lerProduto(ctx, id);
  if (!ativo) {
    const disponivel = produto.variacoes.reduce((s, v) => s + v.disponivel, 0);
    const condicional = produto.variacoes.reduce((s, v) => s + v.condicional, 0);
    if (produto.variacoes.some((v) => v.disponivel !== 0 || v.condicional !== 0)) {
      throw new ErroNegocio(
        `"${produto.nome}" ainda tem ${pecasDaVariacao({ disponivel, condicional }) || 'saldo a acertar na grade'}. Venda ou zere em Ajustes antes de desativar.`,
        'conflito',
      );
    }
  }
  ctx.banco.executar('UPDATE produtos SET ativo = ?, atualizado_em = ? WHERE id = ?', [ativo ? 1 : 0, ctx.agora(), id]);
}

// ===== Histórico =====
export function rotuloMotivo(motivo: string): string {
  return (MOTIVOS_AJUSTE as Record<string, string>)[motivo] ?? motivo;
}

const NOME_ORIGEM: Record<LinhaHistorico['origemTipo'], string> = {
  entrada: 'Entrada',
  venda: 'Venda',
  devolucao: 'Devolução',
  condicional: 'Condicional',
  balanco: 'Balanço',
  ajuste: 'Ajuste manual',
  importacao: 'Planilha importada',
};

export function lerHistorico(
  ctx: Contexto,
  e: { produtoId: number; variacaoId?: number | null; limite: number },
): { linhas: LinhaHistorico[]; total: number } {
  const alvo = e.variacaoId ?? null;
  const total = ctx.banco.valor<number>(
    `SELECT COUNT(*) FROM movimentacoes m JOIN variacoes v ON v.id = m.variacao_id
     WHERE v.produto_id = :produto AND (:variacao IS NULL OR v.id = :variacao)`,
    { produto: e.produtoId, variacao: alvo },
  );
  const linhas = ctx.banco
    .todos<Omit<LinhaHistorico, 'origem' | 'estornada'> & { com: string | null; estornada: number }>(
      `SELECT * FROM (
         SELECT m.id, m.criado_em AS criadoEm, m.variacao_id AS variacaoId, c.nome || ' ' || t.nome AS variacao, m.tipo,
           m.delta_disponivel AS deltaDisponivel, m.delta_condicional AS deltaCondicional,
           SUM(m.delta_disponivel) OVER (PARTITION BY m.variacao_id ORDER BY m.id) AS saldoDepois,
           m.motivo, m.observacao, m.origem_tipo AS origemTipo, m.origem_id AS origemId,
           CASE m.origem_tipo
             WHEN 'entrada' THEN (SELECT f.nome FROM entradas x JOIN fornecedores f ON f.id = x.fornecedor_id WHERE x.id = m.origem_id)
             WHEN 'venda' THEN (SELECT k.nome FROM vendas x JOIN clientes k ON k.id = x.cliente_id WHERE x.id = m.origem_id)
             WHEN 'devolucao' THEN (SELECT k.nome FROM devolucoes x JOIN clientes k ON k.id = x.cliente_id WHERE x.id = m.origem_id)
             WHEN 'condicional' THEN (SELECT k.nome FROM condicionais x JOIN clientes k ON k.id = x.cliente_id WHERE x.id = m.origem_id)
             WHEN 'balanco' THEN (SELECT x.descricao FROM balancos x WHERE x.id = m.origem_id)
           END AS com,
           EXISTS (SELECT 1 FROM movimentacoes e WHERE e.estorno_de_id = m.id) AS estornada
         FROM movimentacoes m
         JOIN variacoes v ON v.id = m.variacao_id
         JOIN tamanhos t ON t.id = v.tamanho_id
         JOIN cores c ON c.id = v.cor_id
         WHERE v.produto_id = :produto AND (:variacao IS NULL OR v.id = :variacao)
       ) ORDER BY id DESC LIMIT :limite`,
      { produto: e.produtoId, variacao: alvo, limite: e.limite },
    )
    .map(({ com, ...l }) => ({
      ...l,
      motivo: rotuloMotivo(l.motivo),
      estornada: l.estornada === 1,
      origem: `${NOME_ORIGEM[l.origemTipo]}${l.origemId === null ? '' : ` nº ${l.origemId}`}${com ? ` (${com})` : ''}`,
    }));
  return { linhas, total };
}
