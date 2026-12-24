import type { Banco } from '../../../principal/banco/driver';
import type { Contexto, ContextoOperacao } from '../../../principal/nucleo/contexto';
import type { FiltroProdutos, ProdutoLinha } from '../contrato';
import { lerMiniaturas, listarProdutos } from './produtos';

/** Maior lado da miniatura, em pixels. */
export const LADO_MINIATURA = 96;
/** Limite da tabela. Uma foto de 96 px fica bem abaixo; passou disso, algo está errado e a lista fica sem ela. */
const BYTES_MAXIMOS = 20 * 1024;
/** Quanto a lista pode esperar pelas miniaturas que faltam. O resto é feito aos poucos, depois da resposta. */
const ESPERA_DA_LISTA_MS = 150;
const PAUSA_MS = 40;

type Imagens = Contexto & Pick<ContextoOperacao, 'plataforma'>;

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

/**
 * A lista com as miniaturas. As fotos gravadas antes de existir miniatura (atualização do programa, cópia antiga
 * restaurada) são reduzidas aqui: primeiro as desta página, até o limite de espera; as outras em segundo plano. O que não
 * deu tempo vem nulo e aparece na próxima leitura.
 */
export function listarComMiniaturas(ctx: Imagens, filtro: FiltroProdutos): ProdutoLinha[] {
  const linhas = listarProdutos(ctx, filtro);
  if (filtro.limite === undefined) return linhas;
  const semMiniatura = linhas.filter((l) => l.miniatura === null).map((l) => l.id);
  const faltam = ctx.banco.todos<{ id: number }>(`${FALTAM} AND f.produto_id IN (SELECT value FROM json_each(?))`, [JSON.stringify(semMiniatura)]);
  if (faltam.length === 0) return linhas;
  const limite = performance.now() + ESPERA_DA_LISTA_MS;
  const feitas: number[] = [];
  ctx.banco.transacao(() => {
    for (const { id } of faltam) {
      if (performance.now() > limite) break;
      fazerMiniatura(ctx, id);
      feitas.push(id);
    }
  });
  fazerAsOutras(ctx);
  const novas = lerMiniaturas(ctx, feitas);
  return linhas.map((l) => ({ ...l, miniatura: l.miniatura ?? novas.get(l.id) ?? null }));
}

const trabalhando = new WeakSet<Banco>();

/** Uma foto de cada vez, com pausa, para o programa continuar respondendo. */
function fazerAsOutras(ctx: Imagens): void {
  const { banco } = ctx;
  if (trabalhando.has(banco)) return;
  trabalhando.add(banco);
  const proxima = () => {
    try {
      const falta = ctx.banco.um<{ id: number }>(`${FALTAM} LIMIT 1`);
      if (falta) {
        fazerMiniatura(ctx, falta.id);
        setTimeout(proxima, PAUSA_MS).unref();
        return;
      }
    } catch {
      // Dados fechados ou sendo restaurados: para aqui, e a próxima lista recomeça.
    }
    trabalhando.delete(banco);
  };
  setTimeout(proxima, PAUSA_MS).unref();
}
