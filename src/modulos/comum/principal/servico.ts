import { normalizar } from '../../../compartilhado/texto';
import type { Contexto } from '../../../principal/nucleo/contexto';
import { comMiniatura } from '../../../principal/nucleo/miniaturas';
import type { ClienteResumo, CorLista, ItemLista, Peca, PecaSemMiniatura } from '../contrato';

const COLUNAS_PECA = `
  variacao_id AS variacaoId, produto_id AS produtoId, codigo_barras AS codigoBarras, referencia, descricao,
  produto_nome AS produtoNome, tamanho_id AS tamanhoId, tamanho_nome AS tamanhoNome, cor_id AS corId,
  cor_nome AS corNome, (SELECT hex FROM cores WHERE id = cor_id) AS corHex, custo_centavos AS custoCentavos, preco_centavos AS precoCentavos,
  preco_tabela_centavos AS precoTabelaCentavos, disponivel, condicional`;

/** Uma condição por palavra digitada: "camiseta m azul" acha em qualquer ordem, sem ligar para acento. */
function condicoesDeBusca(texto: string, campo: string): { sql: string; parametros: string[] } {
  const palavras = normalizar(texto).split(' ').filter(Boolean);
  return {
    sql: palavras.map(() => `${campo} LIKE ? ESCAPE '\\'`).join(' AND ') || '1 = 1',
    parametros: palavras.map((p) => `%${p.replace(/[\\%_]/g, '\\$&')}%`),
  };
}

export function pecaPorCodigo(ctx: Contexto, codigo: string): Peca | null {
  const peca = ctx.banco.um<PecaSemMiniatura>(`SELECT ${COLUNAS_PECA} FROM v_variacoes WHERE codigo_barras = ? AND ativo`, [codigo.trim()]);
  return peca ? (comMiniatura(ctx, [peca])[0] ?? null) : null;
}

export function buscarPecas(ctx: Contexto, texto: string, limite = 50): Peca[] {
  const exata = pecaPorCodigo(ctx, texto);
  if (exata) return [exata];
  const { sql, parametros } = condicoesDeBusca(
    texto,
    `normalizar(produto_nome || ' ' || COALESCE(referencia, '') || ' ' || cor_nome || ' ' || tamanho_nome || ' ' || codigo_barras)`,
  );
  const pecas = ctx.banco.todos<PecaSemMiniatura>(
    `SELECT ${COLUNAS_PECA} FROM v_variacoes WHERE ativo AND ${sql}
     ORDER BY produto_nome, cor_nome, tamanho_ordem LIMIT ?`,
    [...parametros, limite],
  );
  return comMiniatura(ctx, pecas);
}

export function buscarClientes(ctx: Contexto, texto: string, limite = 50): ClienteResumo[] {
  const { sql, parametros } = condicoesDeBusca(
    texto,
    `normalizar(c.nome || ' ' || COALESCE(c.telefone, '') || ' ' || COALESCE(c.documento, ''))`,
  );
  return ctx.banco.todos<ClienteResumo>(
    `SELECT c.id, c.nome, c.telefone,
       COALESCE((SELECT SUM(p.aberto_centavos) FROM v_parcelas p WHERE p.cliente_id = c.id), 0) AS dividaCentavos,
       COALESCE((SELECT SUM(k.valor_centavos) FROM creditos_cliente k WHERE k.cliente_id = c.id), 0) AS creditoCentavos
     FROM clientes c WHERE c.ativo = 1 AND ${sql} ORDER BY normalizar(c.nome) LIMIT ?`,
    [...parametros, limite],
  );
}

export const listarVendedores = (ctx: Contexto): ItemLista[] =>
  ctx.banco.todos('SELECT id, nome FROM vendedores WHERE ativo = 1 ORDER BY normalizar(nome)');

export const listarFornecedores = (ctx: Contexto): ItemLista[] =>
  ctx.banco.todos('SELECT id, nome FROM fornecedores WHERE ativo = 1 ORDER BY normalizar(nome)');

export const listarGrade = (ctx: Contexto): { tamanhos: ItemLista[]; cores: CorLista[] } => ({
  tamanhos: ctx.banco.todos('SELECT id, nome FROM tamanhos WHERE ativo = 1 ORDER BY ordem, id'),
  cores: ctx.banco.todos('SELECT id, nome, hex FROM cores WHERE ativo = 1 ORDER BY id'),
});
