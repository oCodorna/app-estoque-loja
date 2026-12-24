import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lerConfig } from '../../../principal/nucleo/configuracoes';
import type { Contexto, ContextoOperacao } from '../../../principal/nucleo/contexto';
import { ErroNegocio } from '../../../principal/nucleo/erros';
import type { Peca } from '../../comum/contrato';
import { MAXIMO_ETIQUETAS, type ModeloEtiqueta, type PecaEtiqueta, type PedidoEtiquetas, type PedidoSugestao } from '../contrato';
import { medidasDaPagina, montarHtml, type DadosEtiqueta } from './etiquetas-html';

const DOIS_DIAS_MS = 2 * 24 * 60 * 60 * 1000;

const COLUNAS_MODELO = `id, nome, tipo, largura_mm AS larguraMm, altura_mm AS alturaMm, colunas, linhas,
  margem_esquerda_mm AS margemEsquerdaMm, margem_superior_mm AS margemSuperiorMm,
  espaco_horizontal_mm AS espacoHorizontalMm, espaco_vertical_mm AS espacoVerticalMm`;

export const listarModelos = (ctx: Contexto): ModeloEtiqueta[] =>
  ctx.banco.todos(`SELECT ${COLUNAS_MODELO} FROM etiqueta_modelos ORDER BY tipo DESC, id`);

function lerModelo(ctx: Contexto, id: number): ModeloEtiqueta {
  const modelo = ctx.banco.um<ModeloEtiqueta>(`SELECT ${COLUNAS_MODELO} FROM etiqueta_modelos WHERE id = ?`, [id]);
  if (!modelo) throw new ErroNegocio('Escolha o tipo de etiqueta.', 'nao_encontrado', 'modeloId');
  return modelo;
}

export function salvarModelo(ctx: Contexto, d: Omit<ModeloEtiqueta, 'id'> & { id?: number | null }): number {
  if (ctx.banco.um('SELECT 1 FROM etiqueta_modelos WHERE normalizar(nome) = normalizar(?) AND id <> ?', [d.nome, d.id ?? 0])) {
    throw new ErroNegocio('Já existe uma etiqueta com esse nome.', 'conflito', 'nome');
  }
  const linhas = d.tipo === 'folha' ? d.linhas : 1;
  const largura = d.margemEsquerdaMm + d.colunas * d.larguraMm + (d.colunas - 1) * d.espacoHorizontalMm;
  const altura = d.margemSuperiorMm + linhas * d.alturaMm + (linhas - 1) * d.espacoVerticalMm;
  if (d.tipo === 'folha' && largura > 210.5) {
    throw new ErroNegocio(`As etiquetas somam ${Math.round(largura)} mm de largura e a folha A4 tem 210 mm.`, 'validacao', 'larguraMm');
  }
  if (d.tipo === 'folha' && altura > 297.5) {
    throw new ErroNegocio(`As etiquetas somam ${Math.round(altura)} mm de altura e a folha A4 tem 297 mm.`, 'validacao', 'alturaMm');
  }
  const valores = [d.nome, d.tipo, d.larguraMm, d.alturaMm, d.colunas, linhas, d.margemEsquerdaMm, d.margemSuperiorMm,
    d.espacoHorizontalMm, d.espacoVerticalMm];
  if (d.id == null) {
    return ctx.banco.executar(
      `INSERT INTO etiqueta_modelos (nome, tipo, largura_mm, altura_mm, colunas, linhas, margem_esquerda_mm, margem_superior_mm,
         espaco_horizontal_mm, espaco_vertical_mm) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      valores,
    ).id;
  }
  lerModelo(ctx, d.id);
  ctx.banco.executar(
    `UPDATE etiqueta_modelos SET nome = ?, tipo = ?, largura_mm = ?, altura_mm = ?, colunas = ?, linhas = ?,
       margem_esquerda_mm = ?, margem_superior_mm = ?, espaco_horizontal_mm = ?, espaco_vertical_mm = ? WHERE id = ?`,
    [...valores, d.id],
  );
  return d.id;
}

export function apagarModelo(ctx: Contexto, id: number): void {
  lerModelo(ctx, id);
  if (ctx.banco.valor<number>('SELECT COUNT(*) FROM etiqueta_modelos') === 1) {
    throw new ErroNegocio('Este é o único tipo de etiqueta. Crie outro antes de apagar.', 'conflito');
  }
  ctx.banco.executar('DELETE FROM etiqueta_modelos WHERE id = ?', [id]);
}

/** Sem miniatura: a loja inteira cabe nesta lista, e a etiqueta não usa a foto. */
const COLUNAS_PECA = `v.variacao_id AS variacaoId, v.produto_id AS produtoId, v.codigo_barras AS codigoBarras, v.referencia,
  v.descricao, v.produto_nome AS produtoNome, v.tamanho_id AS tamanhoId, v.tamanho_nome AS tamanhoNome, v.cor_id AS corId,
  v.cor_nome AS corNome, (SELECT hex FROM cores WHERE id = v.cor_id) AS corHex, v.custo_centavos AS custoCentavos, v.preco_centavos AS precoCentavos,
  v.preco_tabela_centavos AS precoTabelaCentavos, v.disponivel, v.condicional,
  NULL AS miniatura`;

export function sugerirEtiquetas(ctx: Contexto, e: PedidoSugestao): PecaEtiqueta[] {
  if (e.todas) {
    const { categoriaId = null, marcaId = null } = e.todas;
    return ctx.banco
      .todos<Peca>(
        `SELECT ${COLUNAS_PECA} FROM v_variacoes v
         WHERE v.ativo AND v.disponivel > 0 AND (? IS NULL OR v.categoria_id = ?) AND (? IS NULL OR v.marca_id = ?)
         ORDER BY v.produto_nome, v.produto_id, v.cor_nome, v.tamanho_ordem`,
        [categoriaId, categoriaId, marcaId, marcaId],
      )
      .map((peca) => ({ peca, quantidade: peca.disponivel }));
  }
  const linhas = e.entradaId
    ? ctx.banco.todos<Peca & { quantidade: number }>(
        `SELECT ${COLUNAS_PECA}, i.quantidade FROM entrada_itens i JOIN v_variacoes v ON v.variacao_id = i.variacao_id
         WHERE i.entrada_id = ? ORDER BY v.produto_nome, v.cor_nome, v.tamanho_ordem`,
        [e.entradaId],
      )
    : ctx.banco.todos<Peca & { quantidade: number }>(
        `SELECT ${COLUNAS_PECA}, MAX(v.disponivel, 0) AS quantidade FROM v_variacoes v
         WHERE v.produto_id = ? AND v.ativo ORDER BY v.cor_nome, v.tamanho_ordem`,
        [e.produtoId ?? 0],
      );
  return linhas.map(({ quantidade, ...peca }) => ({ peca, quantidade }));
}

/** Monta o HTML do pedido. Separado da geração do PDF para dar para testar. */
export function prepararEtiquetas(ctx: Contexto, p: PedidoEtiquetas) {
  const modelo = lerModelo(ctx, p.modeloId);
  const total = p.itens.reduce((s, i) => s + i.quantidade, 0);
  if (total === 0) throw new ErroNegocio('Escolha pelo menos uma peça e quantas etiquetas quer.', 'validacao', 'itens');
  if (total > MAXIMO_ETIQUETAS) {
    throw new ErroNegocio(`São ${total} etiquetas. Faça em partes de até ${MAXIMO_ETIQUETAS}.`, 'validacao', 'itens');
  }
  if (modelo.tipo === 'folha' && p.posicaoInicial > modelo.colunas * modelo.linhas) {
    throw new ErroNegocio(`Esta folha tem só ${modelo.colunas * modelo.linhas} etiquetas.`, 'validacao', 'posicaoInicial');
  }
  const etiquetas = p.itens.flatMap((i): DadosEtiqueta[] => {
    const v = ctx.banco.um<Peca>(`SELECT ${COLUNAS_PECA} FROM v_variacoes v WHERE v.variacao_id = ?`, [i.variacaoId]);
    if (!v) throw new ErroNegocio('Peça não encontrada.', 'nao_encontrado');
    const etiqueta: DadosEtiqueta = {
      codigo: v.codigoBarras,
      produto: v.produtoNome,
      cor: v.corId === 1 ? '' : v.corNome,
      tamanho: v.tamanhoId === 1 ? '' : v.tamanhoNome,
      precoCentavos: v.precoCentavos,
      precoAntesCentavos: v.precoTabelaCentavos > v.precoCentavos ? v.precoTabelaCentavos : null,
    };
    return Array.from({ length: i.quantidade }, () => etiqueta);
  });
  const montado = montarHtml(etiquetas, modelo, {
    mostrarPreco: p.mostrarPreco,
    loja: p.mostrarLoja ? lerConfig(ctx, 'loja.nome') : null,
    posicaoInicial: p.posicaoInicial,
  });
  return { ...montado, pagina: medidasDaPagina(modelo), etiquetas: total };
}

export async function gerarEtiquetas(ctx: ContextoOperacao, p: PedidoEtiquetas) {
  const { html, folhas, pagina, etiquetas } = prepararEtiquetas(ctx, p);
  const dados = await ctx.plataforma.gerarPdf(html, pagina);
  const nome = `etiquetas-${ctx.agora().replace(/\D/g, '')}${p.parte ? `-parte-${p.parte}` : ''}.pdf`;
  if (p.destino === 'salvar') {
    const caminho = await ctx.plataforma.salvarArquivo({
      nomeSugerido: nome,
      filtros: [{ nome: 'PDF', extensoes: ['pdf'] }],
      dados,
    });
    return caminho === null ? null : { caminho, etiquetas, folhas };
  }
  const pasta = join(tmpdir(), 'estoque-loja-etiquetas');
  await mkdir(pasta, { recursive: true });
  await limparAntigos(pasta);
  const caminho = join(pasta, nome);
  await writeFile(caminho, dados);
  await ctx.plataforma.abrirArquivo(caminho);
  return { caminho, etiquetas, folhas };
}

/** Só arrumação da pasta temporária: arquivo que não deu para apagar (aberto no leitor) fica para a próxima. */
async function limparAntigos(pasta: string): Promise<void> {
  for (const nome of await readdir(pasta)) {
    const caminho = join(pasta, nome);
    try {
      if (nome.startsWith('etiquetas-') && Date.now() - (await stat(caminho)).mtimeMs > DOIS_DIAS_MS) await rm(caminho);
    } catch {
      continue;
    }
  }
}
