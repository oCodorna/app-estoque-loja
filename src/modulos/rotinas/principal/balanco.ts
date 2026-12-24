import { createHash } from 'node:crypto';
import { formatarMomento } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import type { Contexto } from '../../../principal/nucleo/contexto';
import { ErroNegocio } from '../../../principal/nucleo/erros';
import { movimentar, reativandoPecas } from '../../../principal/nucleo/estoque';
import type { ItemLista } from '../../comum/contrato';
import type { Balanco, BalancoResumo, LinhaRevisao, PecaContada, RevisaoBalanco } from '../contrato';
import { documentoPdf, tabelaPdf } from './pdf';

/**
 * Regra do balanço: diferença = contado - saldo disponível no momento da contagem daquela peça. O que mudou antes da
 * primeira leitura não atrapalha. Se o estoque da peça mudar DEPOIS de uma leitura (venda, troca, entrada,
 * condicional), não dá para saber se a que saiu já tinha sido contada: ela fica para contar de novo e não é acertada
 * sem isso. Para a peça ainda não lida vale o começo do balanço: assim "zerar" não tira o que acabou de chegar.
 */
const CONSULTA_RESUMO = `
  SELECT b.id, b.descricao, b.status, b.criado_em AS criadoEm, b.concluido_em AS concluidoEm,
    COALESCE((SELECT SUM(i.quantidade_contada) FROM balanco_itens i WHERE i.balanco_id = b.id), 0) AS pecasContadas
  FROM balancos b`;

export const listarBalancos = (ctx: Contexto): BalancoResumo[] =>
  ctx.banco.todos(`${CONSULTA_RESUMO} ORDER BY b.status <> 'em_andamento', b.id DESC`);

export const listarFiltros = (ctx: Contexto): { categorias: ItemLista[]; marcas: ItemLista[] } => ({
  categorias: ctx.banco.todos('SELECT id, nome FROM categorias WHERE ativo = 1 ORDER BY normalizar(nome)'),
  marcas: ctx.banco.todos('SELECT id, nome FROM marcas WHERE ativo = 1 ORDER BY normalizar(nome)'),
});

function obterResumo(ctx: Contexto, id: number): BalancoResumo {
  const balanco = ctx.banco.um<BalancoResumo>(`${CONSULTA_RESUMO} WHERE b.id = ?`, [id]);
  if (!balanco) throw new ErroNegocio('Balanço não encontrado.', 'nao_encontrado');
  return balanco;
}

function exigirEmAndamento(ctx: Contexto, id: number): BalancoResumo {
  const balanco = obterResumo(ctx, id);
  if (balanco.status !== 'em_andamento') {
    throw new ErroNegocio(
      `Este balanço já foi ${balanco.status === 'concluido' ? 'concluído' : 'cancelado'}.`,
      'conflito',
    );
  }
  return balanco;
}

export function criarBalanco(ctx: Contexto, filtro: { categoriaId?: number | null; marcaId?: number | null }): number {
  return ctx.banco.transacao(() => {
    // Dois balanços abertos poderiam acertar a mesma falta duas vezes.
    if (ctx.banco.um("SELECT 1 FROM balancos WHERE status = 'em_andamento'")) {
      throw new ErroNegocio('Já existe um balanço em andamento. Termine ou cancele esse antes de começar outro.', 'conflito');
    }
    const nome = (tabela: 'categorias' | 'marcas', id: number | null | undefined) => {
      if (!id) return null;
      const achado = ctx.banco.valor<string | undefined>(`SELECT nome FROM ${tabela} WHERE id = ?`, [id]);
      if (achado === undefined) throw new ErroNegocio('Categoria ou marca não encontrada.', 'nao_encontrado');
      return achado;
    };
    const partes = [nome('categorias', filtro.categoriaId), nome('marcas', filtro.marcaId)].filter((p) => p !== null);
    return ctx.banco.executar(
      `INSERT INTO balancos (descricao, categoria_id, marca_id, criado_em, movimentacao_inicial)
       VALUES (?, ?, ?, ?, (SELECT COALESCE(MAX(id), 0) FROM movimentacoes))`,
      [partes.length === 0 ? 'Loja inteira' : partes.join(' · '), filtro.categoriaId ?? null, filtro.marcaId ?? null, ctx.agora()],
    ).id;
  });
}

const NO_FILTRO = `(b.categoria_id IS NULL OR v.categoria_id = b.categoria_id)
  AND (b.marca_id IS NULL OR v.marca_id = b.marca_id)`;
const NAO_CONTADAS = `FROM v_variacoes v JOIN balancos b ON b.id = :id
  WHERE v.disponivel <> 0 AND ${NO_FILTRO}
    AND NOT EXISTS (SELECT 1 FROM balanco_itens i WHERE i.balanco_id = b.id AND i.variacao_id = v.variacao_id)`;

const mudouDepoisDe = (marca: string) =>
  `EXISTS (SELECT 1 FROM movimentacoes m WHERE m.variacao_id = v.variacao_id AND m.delta_disponivel <> 0 AND m.id > ${marca})`;
/** Só em andamento: depois de terminado, a venda de amanhã não muda o que foi conferido. */
const RECONTAR = `(i.recontar OR (b.status = 'em_andamento' AND ${mudouDepoisDe('i.movimentacao_inicial')})) AS recontar`;

const COLUNAS_CONTADA = `i.variacao_id AS variacaoId, v.descricao, v.codigo_barras AS codigoBarras,
  i.quantidade_contada AS quantidade, i.contado_em AS contadoEm, ${RECONTAR}`;
const DE_CONTADAS = `FROM balanco_itens i JOIN v_variacoes v ON v.variacao_id = i.variacao_id
  JOIN balancos b ON b.id = i.balanco_id`;
const paraContada = (l: Omit<PecaContada, 'recontar'> & { recontar: number }): PecaContada => ({
  ...l,
  recontar: l.recontar === 1,
});

export function obterBalanco(ctx: Contexto, id: number): Balanco {
  const resumo = obterResumo(ctx, id);
  const contagens = ctx.banco
    .todos<Omit<PecaContada, 'recontar'> & { recontar: number }>(
      `SELECT ${COLUNAS_CONTADA} ${DE_CONTADAS}
       WHERE i.balanco_id = ? ORDER BY i.contado_em DESC, v.descricao`,
      [id],
    )
    .map(paraContada);
  return {
    ...resumo,
    contagens,
    modelosContados: contagens.length,
    naoContados: ctx.banco.valor<number>(`SELECT COUNT(*) ${NAO_CONTADAS}`, { id }),
  };
}

interface PecaDoBalanco {
  variacaoId: number;
  descricao: string;
  disponivel: number;
  noFiltro: number;
  movimentacao: number;
}

/** Inclui peça desativada: se está na prateleira, precisa ser contada. */
function buscarPeca(ctx: Contexto, balancoId: number, por: 'codigo_barras' | 'variacao_id', valor: string | number): PecaDoBalanco {
  const peca = ctx.banco.um<PecaDoBalanco>(
    `SELECT v.variacao_id AS variacaoId, v.descricao, v.disponivel, (${NO_FILTRO}) AS noFiltro,
       COALESCE((SELECT MAX(m.id) FROM movimentacoes m
         WHERE m.variacao_id = v.variacao_id AND m.delta_disponivel <> 0), 0) AS movimentacao
     FROM v_variacoes v JOIN balancos b ON b.id = ? WHERE v.${por} = ?`,
    [balancoId, valor],
  );
  if (!peca) {
    throw new ErroNegocio(
      por === 'codigo_barras'
        ? `O código ${valor} não está cadastrado. Separe a peça e procure pelo nome.`
        : 'Peça não encontrada.',
      'nao_encontrado',
    );
  }
  if (!peca.noFiltro) {
    throw new ErroNegocio(`"${peca.descricao}" não faz parte deste balanço. A peça não foi contada.`, 'conflito');
  }
  return peca;
}

function obterContada(ctx: Contexto, id: number, variacaoId: number): PecaContada {
  const linha = ctx.banco.um<Omit<PecaContada, 'recontar'> & { recontar: number }>(
    `SELECT ${COLUNAS_CONTADA} ${DE_CONTADAS}
     WHERE i.balanco_id = ? AND i.variacao_id = ?`,
    [id, variacaoId],
  );
  if (!linha) throw new ErroNegocio('Esta peça ainda não foi contada.', 'nao_encontrado');
  return paraContada(linha);
}

export function contarCodigo(ctx: Contexto, id: number, codigo: string): PecaContada {
  return ctx.banco.transacao(() => {
    exigirEmAndamento(ctx, id);
    const peca = buscarPeca(ctx, id, 'codigo_barras', codigo.trim());
    ctx.banco.executar(
      `INSERT INTO balanco_itens (balanco_id, variacao_id, quantidade_contada, saldo_sistema, contado_em, movimentacao_inicial)
       VALUES (:id, :variacao, 1, :saldo, :agora, :movimentacao)
       ON CONFLICT (balanco_id, variacao_id) DO UPDATE SET
         quantidade_contada = quantidade_contada + 1, contado_em = excluded.contado_em,
         recontar = recontar OR movimentacao_inicial <> excluded.movimentacao_inicial`,
      { id, variacao: peca.variacaoId, saldo: peca.disponivel, agora: ctx.agora(), movimentacao: peca.movimentacao },
    );
    return obterContada(ctx, id, peca.variacaoId);
  });
}

export function definirQuantidade(ctx: Contexto, id: number, variacaoId: number, quantidade: number): PecaContada {
  return ctx.banco.transacao(() => {
    exigirEmAndamento(ctx, id);
    const peca = buscarPeca(ctx, id, 'variacao_id', variacaoId);
    ctx.banco.executar(
      `INSERT INTO balanco_itens (balanco_id, variacao_id, quantidade_contada, saldo_sistema, contado_em, movimentacao_inicial)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (balanco_id, variacao_id) DO UPDATE SET quantidade_contada = excluded.quantidade_contada,
         saldo_sistema = excluded.saldo_sistema, contado_em = excluded.contado_em,
         movimentacao_inicial = excluded.movimentacao_inicial, recontar = 0`,
      [id, variacaoId, quantidade, peca.disponivel, ctx.agora(), peca.movimentacao],
    );
    return obterContada(ctx, id, variacaoId);
  });
}

export function apagarContagem(ctx: Contexto, id: number, variacaoId: number): void {
  ctx.banco.transacao(() => {
    exigirEmAndamento(ctx, id);
    ctx.banco.executar('DELETE FROM balanco_itens WHERE balanco_id = ? AND variacao_id = ?', [id, variacaoId]);
  });
}

export function cancelarBalanco(ctx: Contexto, id: number): void {
  ctx.banco.transacao(() => {
    exigirEmAndamento(ctx, id);
    ctx.banco.executar("UPDATE balancos SET status = 'cancelado', concluido_em = ? WHERE id = ?", [ctx.agora(), id]);
  });
}

type LinhaBanco = LinhaRevisao & { recontar: number; situacao: string | null };

/** Em andamento, calcula com os dados de agora; concluído, mostra o que foi aplicado. */
export function revisarBalanco(ctx: Contexto, id: number): RevisaoBalanco {
  const resumo = obterResumo(ctx, id);
  const concluido = resumo.status === 'concluido';
  const colunas = (sistema: string, contada: string) => `v.variacao_id AS variacaoId, v.descricao,
    v.codigo_barras AS codigoBarras, ${sistema} AS sistema, ${contada} AS contada, ${contada} - ${sistema} AS diferenca,
    v.condicional AS emCondicional, v.preco_centavos AS precoCentavos,
    COALESCE((SELECT m.custo_unitario_centavos FROM movimentacoes m WHERE m.origem_tipo = 'balanco' AND m.origem_id = b.id
      AND m.variacao_id = v.variacao_id), v.custo_centavos) AS custoCentavos`;
  const contadas = ctx.banco.todos<LinhaBanco>(
    `SELECT ${colunas('i.saldo_sistema', 'i.quantidade_contada')}, ${RECONTAR}, p.situacao
     ${DE_CONTADAS}
     LEFT JOIN balanco_pendencias p ON p.balanco_id = b.id AND p.variacao_id = i.variacao_id
     WHERE i.balanco_id = ? ORDER BY v.descricao`,
    [id],
  );
  const pendentes = concluido
    ? ctx.banco.todos<LinhaBanco>(
        `SELECT ${colunas('p.saldo_sistema', 'p.quantidade_contada')}, 0 AS recontar, p.situacao
         FROM balanco_pendencias p JOIN v_variacoes v ON v.variacao_id = p.variacao_id JOIN balancos b ON b.id = p.balanco_id
         WHERE p.balanco_id = ? ORDER BY v.descricao`,
        [id],
      )
    : ctx.banco.todos<LinhaBanco>(
        `SELECT ${colunas('v.disponivel', '0')}, 0 AS recontar,
           CASE WHEN b.status = 'em_andamento' AND ${mudouDepoisDe('b.movimentacao_inicial')}
             THEN 'recontar' ELSE 'nao_contada' END AS situacao
         ${NAO_CONTADAS} ORDER BY v.descricao`,
        { id },
      );
  const limpar = ({ recontar: _r, situacao: _s, ...linha }: LinhaBanco): LinhaRevisao => linha;
  const boas = contadas.filter((l) => l.recontar === 0 && l.situacao === null);
  const diferencas = boas.filter((l) => l.diferenca !== 0).map(limpar);
  const recontar = [...contadas.filter((l) => l.recontar === 1), ...pendentes.filter((l) => l.situacao === 'recontar')].map(limpar);
  const naoContadas = pendentes.filter((l) => l.situacao !== 'recontar').map(limpar);
  const zerouNaoContadas = pendentes.some((l) => l.situacao === 'zerada');
  const somar = (linhas: LinhaRevisao[]) => ({
    pecas: linhas.reduce((s, l) => s + Math.abs(l.diferenca), 0),
    custoCentavos: linhas.reduce((s, l) => s + Math.abs(l.diferenca) * l.custoCentavos, 0),
    vendaCentavos: linhas.reduce((s, l) => s + Math.abs(l.diferenca) * l.precoCentavos, 0),
  });
  const aplicadas = [...diferencas, ...(zerouNaoContadas ? naoContadas : [])];
  return {
    ...resumo,
    modelosContados: contadas.length,
    diferencas,
    certas: boas.length - diferencas.length,
    recontar,
    naoContadas,
    zerouNaoContadas,
    sobra: somar(aplicadas.filter((l) => l.diferenca > 0)),
    falta: somar(aplicadas.filter((l) => l.diferenca < 0)),
    conferencia: createHash('sha256')
      .update(JSON.stringify([diferencas, recontar, naoContadas].map((g) => g.map((l) => [l.variacaoId, l.diferenca]))))
      .digest('hex'),
  };
}

export function aplicarBalanco(
  ctx: Contexto,
  dados: { id: number; naoContadas: 'manter' | 'zerar'; conferencia: string },
): { reativados: string[] } {
  // Peça achada de produto desativado: sem reativar, o leitor e a busca não a mostrariam.
  const { reativados } = reativandoPecas(ctx, () => {
    exigirEmAndamento(ctx, dados.id);
    const revisao = revisarBalanco(ctx, dados.id);
    if (revisao.modelosContados === 0) {
      throw new ErroNegocio('Nenhuma peça foi contada ainda. Conte as peças antes de terminar o balanço.', 'validacao');
    }
    if (revisao.conferencia !== dados.conferencia) {
      throw new ErroNegocio(
        'O estoque ou a contagem mudou enquanto esta tela estava aberta. Confira as diferenças de novo.',
        'conflito',
      );
    }
    const acertar = (l: LinhaRevisao) => {
      movimentar(ctx, {
        variacaoId: l.variacaoId,
        tipo: l.diferenca > 0 ? 'balanco_entrada' : 'balanco_saida',
        quantidade: Math.abs(l.diferenca),
        motivo: `Balanço nº ${dados.id}`,
        origem: { tipo: 'balanco', id: dados.id },
      });
    };
    const guardar = (l: LinhaRevisao, situacao: 'nao_contada' | 'zerada' | 'recontar') => {
      ctx.banco.executar(
        `INSERT INTO balanco_pendencias (balanco_id, variacao_id, situacao, quantidade_contada, saldo_sistema)
         VALUES (?, ?, ?, ?, ?)`,
        [dados.id, l.variacaoId, situacao, l.contada, l.sistema],
      );
    };
    revisao.diferencas.forEach(acertar);
    for (const l of revisao.recontar) {
      // Sai de balanco_itens para que lá só fique o que foi conferido de verdade.
      guardar(l, 'recontar');
      apagarContagem(ctx, dados.id, l.variacaoId);
    }
    for (const l of revisao.naoContadas) {
      guardar(l, dados.naoContadas === 'zerar' ? 'zerada' : 'nao_contada');
      if (dados.naoContadas === 'zerar') {
        ctx.banco.executar(
          `INSERT INTO balanco_itens (balanco_id, variacao_id, quantidade_contada, saldo_sistema, contado_em)
           VALUES (?, ?, 0, ?, ?)`,
          [dados.id, l.variacaoId, l.sistema, ctx.agora()],
        );
        acertar(l);
      }
    }
    ctx.banco.executar("UPDATE balancos SET status = 'concluido', concluido_em = ? WHERE id = ?", [ctx.agora(), dados.id]);
  });
  return { reativados };
}

export function htmlRelatorio(ctx: Contexto, id: number): string {
  const r = revisarBalanco(ctx, id);
  const concluido = r.status === 'concluido';
  const sinal = (n: number) => (n > 0 ? `+${n}` : String(n));
  const tabela = (linhas: LinhaRevisao[], comDiferenca: boolean) => {
    // Peça deixada como está não tem diferença a mostrar: só o que o programa diz que existe.
    if (!comDiferenca) {
      return tabelaPdf(
        [{ titulo: 'Peça' }, { titulo: 'Código' }, { titulo: 'Sistema', direita: true }, { titulo: 'Contada', direita: true }],
        linhas.map((l) => [l.descricao, l.codigoBarras, String(l.sistema), l.contada > 0 ? String(l.contada) : '—']),
      );
    }
    return tabelaPdf(
      [
        { titulo: 'Peça' },
        { titulo: 'Código' },
        { titulo: 'Sistema', direita: true },
        { titulo: 'Contada', direita: true },
        { titulo: 'Diferença', direita: true },
        { titulo: 'Valor a custo', direita: true },
      ],
      linhas.map((l) => [
        l.descricao,
        l.codigoBarras,
        String(l.sistema),
        String(l.contada),
        sinal(l.diferenca),
        formatarDinheiro(l.diferenca * l.custoCentavos),
      ]),
    );
  };
  const parte = (titulo: string, linhas: LinhaRevisao[], comDiferenca: boolean, explicacao = '') =>
    linhas.length === 0 ? '' : `<h2>${titulo} (${linhas.length})</h2>${explicacao && `<p>${explicacao}</p>`}${tabela(linhas, comDiferenca)}`;
  const situacao = concluido
    ? `Concluído em ${formatarMomento(r.concluidoEm ?? '')}. O estoque foi acertado.`
    : r.status === 'cancelado'
      ? 'Balanço cancelado. O estoque não foi alterado.'
      : 'Contagem em andamento. O estoque ainda não foi acertado.';
  const explicacaoNaoContadas = !r.zerouNaoContadas
    ? 'O estoque delas não foi mexido.'
    : r.naoContadas.some((l) => l.sistema < 0)
      ? 'O estoque delas foi zerado.'
      : 'Consideradas em falta: o estoque foi zerado.';
  return documentoPdf(
    ctx,
    `Balanço nº ${id}: ${r.descricao}`,
    `<p>Começou em ${formatarMomento(r.criadoEm)}. ${situacao}</p>
     ${tabelaPdf(
       [{ titulo: 'Resumo' }, { titulo: 'Peças', direita: true }, { titulo: 'A custo', direita: true }, { titulo: 'A preço de venda', direita: true }],
       [
         ['Faltando', String(r.falta.pecas), formatarDinheiro(r.falta.custoCentavos), formatarDinheiro(r.falta.vendaCentavos)],
         ['Sobrando', String(r.sobra.pecas), formatarDinheiro(r.sobra.custoCentavos), formatarDinheiro(r.sobra.vendaCentavos)],
       ],
     )}
     <p>Peças contadas: ${r.pecasContadas}. Tamanhos e cores que bateram: ${r.certas}.
       Peças em condicional não entram na contagem.</p>
     ${parte('Diferenças', r.diferencas, true)}
     ${parte('Contar de novo', r.recontar, false, 'O estoque delas mudou durante o balanço (venda, troca, entrada ou condicional). Não foi acertado.')}
     ${parte('Não contadas', r.naoContadas, r.zerouNaoContadas, explicacaoNaoContadas)}`,
  );
}
