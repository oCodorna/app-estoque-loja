import type { Banco } from '../banco/driver';
import type { Contexto, ContextoOperacao } from './contexto';

/** Maior lado da miniatura, em pixels. */
export const LADO_MINIATURA = 96;
/** Limite da tabela. Uma foto de 96 px fica bem abaixo; passou disso, algo está errado e a lista fica sem ela. */
const BYTES_MAXIMOS = 20 * 1024;
const PAUSA_MS = 40;

export type Imagens = Contexto & Pick<ContextoOperacao, 'plataforma'>;

/** Faz a miniatura da foto gravada. Foto que não dá para ler fica marcada (nulo), para não ser tentada de novo. */
export function fazerMiniatura(ctx: Imagens, produtoId: number): void {
  const foto = ctx.banco.um<{ dados: Uint8Array }>('SELECT dados FROM produto_fotos WHERE produto_id = ?', [produtoId]);
  if (!foto) return;
  const pequena = ctx.plataforma.reduzirImagem(foto.dados, LADO_MINIATURA);
  ctx.banco.executar(
    `INSERT INTO produto_miniaturas (produto_id, dados) VALUES (?, ?)
     ON CONFLICT (produto_id) DO UPDATE SET dados = excluded.dados`,
    [produtoId, pequena && pequena.length <= BYTES_MAXIMOS ? pequena : null],
  );
}

const FALTAM = `SELECT f.produto_id AS id FROM produto_fotos f
  WHERE NOT EXISTS (SELECT 1 FROM produto_miniaturas m WHERE m.produto_id = f.produto_id)`;

export function lerMiniaturas(ctx: Contexto, ids: readonly number[]): Map<number, string> {
  const linhas = ctx.banco.todos<{ id: number; dados: Uint8Array }>(
    `SELECT produto_id AS id, dados FROM produto_miniaturas
     WHERE dados IS NOT NULL AND produto_id IN (SELECT value FROM json_each(?))`,
    [JSON.stringify(ids)],
  );
  return new Map(linhas.map((l) => [l.id, `data:image/jpeg;base64,${Buffer.from(l.dados).toString('base64')}`]));
}

/** Destes produtos, os que têm foto e ainda não têm miniatura. */
export const semMiniatura = (ctx: Contexto, ids: readonly number[]): number[] =>
  ctx.banco
    .todos<{ id: number }>(`${FALTAM} AND f.produto_id IN (SELECT value FROM json_each(?))`, [JSON.stringify(ids)])
    .map((f) => f.id);

/**
 * Põe a miniatura em cada peça, sem segurar a leitura: a que ainda não existe vem nula e é feita em segundo plano.
 * Sem `plataforma` (serviço chamado por outro serviço), só lê.
 */
export function comMiniatura<T extends { produtoId: number }>(
  ctx: Contexto & Partial<Pick<ContextoOperacao, 'plataforma'>>,
  pecas: readonly T[],
): (T & { miniatura: string | null })[] {
  const ids = [...new Set(pecas.map((p) => p.produtoId))];
  const miniaturas = lerMiniaturas(ctx, ids);
  if (ctx.plataforma && miniaturas.size < ids.length) {
    const faltam = semMiniatura(ctx, ids.filter((id) => !miniaturas.has(id)));
    if (faltam.length > 0) fazerDepois(ctx as Imagens, faltam);
  }
  return pecas.map((p) => ({ ...p, miniatura: miniaturas.get(p.produtoId) ?? null }));
}

/** Produtos pedidos agora, por banco: passam na frente dos outros. A chave existe enquanto o trabalho anda. */
const filas = new WeakMap<Banco, Set<number>>();

/** Faz as que faltam, uma foto de cada vez e com pausa, para o programa continuar respondendo. */
export function fazerDepois(ctx: Imagens, primeiro: readonly number[] = []): void {
  const { banco } = ctx;
  const andando = filas.get(banco);
  if (andando) {
    for (const id of primeiro) andando.add(id);
    return;
  }
  const fila = new Set(primeiro);
  filas.set(banco, fila);
  const proxima = () => {
    try {
      const [pedido] = fila;
      if (pedido !== undefined) fila.delete(pedido);
      const [falta] = pedido === undefined ? [] : semMiniatura(ctx, [pedido]);
      const id = falta ?? ctx.banco.um<{ id: number }>(`${FALTAM} LIMIT 1`)?.id;
      if (id !== undefined) {
        fazerMiniatura(ctx, id);
        setTimeout(proxima, PAUSA_MS).unref();
        return;
      }
    } catch {
      // Dados fechados ou sendo restaurados: para aqui, e a próxima leitura recomeça.
    }
    filas.delete(banco);
  };
  setTimeout(proxima, PAUSA_MS).unref();
}
