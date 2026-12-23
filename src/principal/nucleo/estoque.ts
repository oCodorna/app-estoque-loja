import {
  TIPOS_MOVIMENTACAO,
  type Origem,
  type TipoMovimentacao,
  type TipoOrigem,
} from '../../compartilhado/dominio';
import { lerConfig } from './configuracoes';
import type { Contexto } from './contexto';
import { ErroNegocio } from './erros';

export interface NovaMovimentacao {
  variacaoId: number;
  tipo: TipoMovimentacao;
  /** Sempre positiva: o tipo é que diz se entra ou sai. */
  quantidade: number;
  /** Texto curto que explica a mudança. Em ajuste, uma chave de MOTIVOS_AJUSTE. */
  motivo: string;
  origem: Origem;
  /** Sem informar, usa o custo atual da peça. Em entrada, vira o novo custo da peça. */
  custoUnitarioCentavos?: number;
  observacao?: string | null;
}

export interface Saldo {
  disponivel: number;
  condicional: number;
}

interface Peca extends Saldo {
  descricao: string;
  custo_centavos: number;
}

function buscarPeca(ctx: Contexto, variacaoId: number): Peca {
  const peca = ctx.banco.um<Peca>(
    'SELECT descricao, custo_centavos, disponivel, condicional FROM v_variacoes WHERE variacao_id = ?',
    [variacaoId],
  );
  if (!peca) throw new ErroNegocio('Peça não encontrada.', 'nao_encontrado');
  return peca;
}

function conferirSaldo(ctx: Contexto, peca: Peca, deltaDisponivel: number, deltaCondicional: number): void {
  if (
    deltaDisponivel < 0 &&
    peca.disponivel + deltaDisponivel < 0 &&
    !lerConfig(ctx, 'estoque.permitir_negativo')
  ) {
    throw new ErroNegocio(
      `Estoque insuficiente de "${peca.descricao}": disponível ${peca.disponivel}, pedido ${-deltaDisponivel}.`,
      'estoque_insuficiente',
    );
  }
  if (deltaCondicional < 0 && peca.condicional + deltaCondicional < 0) {
    throw new ErroNegocio(
      `"${peca.descricao}" tem só ${peca.condicional} peça(s) em condicional.`,
      'estoque_insuficiente',
    );
  }
}

/** Única porta para mudar o estoque. O saldo é atualizado pelo banco na mesma transação. */
export function movimentar(ctx: Contexto, m: NovaMovimentacao): number {
  if (!Number.isSafeInteger(m.quantidade) || m.quantidade <= 0) {
    throw new ErroNegocio('A quantidade precisa ser um número inteiro maior que zero.', 'validacao', 'quantidade');
  }
  if (!m.motivo.trim()) throw new ErroNegocio('Informe o motivo.', 'validacao', 'motivo');
  return ctx.banco.transacao(() => {
    const peca = buscarPeca(ctx, m.variacaoId);
    const efeito = TIPOS_MOVIMENTACAO[m.tipo];
    const deltaDisponivel = efeito.disponivel * m.quantidade;
    const deltaCondicional = efeito.condicional * m.quantidade;
    conferirSaldo(ctx, peca, deltaDisponivel, deltaCondicional);
    const { id } = ctx.banco.executar(
      `INSERT INTO movimentacoes (variacao_id, tipo, delta_disponivel, delta_condicional, custo_unitario_centavos,
         motivo, origem_tipo, origem_id, observacao, criado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        m.variacaoId,
        m.tipo,
        deltaDisponivel,
        deltaCondicional,
        m.custoUnitarioCentavos ?? peca.custo_centavos,
        m.motivo.trim(),
        m.origem.tipo,
        m.origem.id,
        m.observacao ?? null,
        ctx.agora(),
      ],
    );
    if ((m.tipo === 'entrada' || m.tipo === 'saldo_inicial') && m.custoUnitarioCentavos !== undefined) {
      // Custo atual = o da última entrada. Igual ao do produto fica nulo, para seguir o cadastro.
      ctx.banco.executar(
        `UPDATE variacoes SET custo_centavos =
           NULLIF(:custo, (SELECT custo_centavos FROM produtos WHERE id = variacoes.produto_id)) WHERE id = :id`,
        { custo: m.custoUnitarioCentavos, id: m.variacaoId },
      );
    }
    return id;
  });
}

/** Desfaz, com lançamentos contrários, tudo que um documento movimentou e ainda não foi estornado. */
export function estornarMovimentacoes(
  ctx: Contexto,
  origem: { tipo: Exclude<TipoOrigem, 'ajuste' | 'importacao'>; id: number },
  motivo: string,
): number {
  return ctx.banco.transacao(() => {
    const originais = ctx.banco.todos<{ id: number }>(
      `SELECT m.id FROM movimentacoes m
       WHERE m.origem_tipo = ? AND m.origem_id = ? AND m.tipo <> 'estorno'
         AND NOT EXISTS (SELECT 1 FROM movimentacoes e WHERE e.estorno_de_id = m.id)
       ORDER BY m.id DESC`,
      [origem.tipo, origem.id],
    );
    for (const { id } of originais) estornarMovimentacao(ctx, id, motivo);
    return originais.length;
  });
}

/** Desfaz uma movimentação só (ajuste lançado errado, por exemplo). */
export function estornarMovimentacao(ctx: Contexto, movimentacaoId: number, motivo: string): number {
  if (!motivo.trim()) throw new ErroNegocio('Informe o motivo.', 'validacao', 'motivo');
  return ctx.banco.transacao(() => {
    const original = ctx.banco.um<{
      variacao_id: number;
      tipo: string;
      delta_disponivel: number;
      delta_condicional: number;
      estornada: number;
    }>(
      `SELECT m.*, EXISTS (SELECT 1 FROM movimentacoes e WHERE e.estorno_de_id = m.id) AS estornada
       FROM movimentacoes m WHERE m.id = ?`,
      [movimentacaoId],
    );
    if (!original) throw new ErroNegocio('Movimentação não encontrada.', 'nao_encontrado');
    if (original.tipo === 'estorno' || original.estornada) {
      throw new ErroNegocio('Esta movimentação já foi estornada.', 'conflito');
    }
    conferirSaldo(
      ctx,
      buscarPeca(ctx, original.variacao_id),
      -original.delta_disponivel,
      -original.delta_condicional,
    );
    return ctx.banco.executar(
      `INSERT INTO movimentacoes (variacao_id, tipo, delta_disponivel, delta_condicional, custo_unitario_centavos,
         motivo, origem_tipo, origem_id, estorno_de_id, criado_em)
       SELECT variacao_id, 'estorno', -delta_disponivel, -delta_condicional, custo_unitario_centavos,
         ?, origem_tipo, origem_id, id, ? FROM movimentacoes WHERE id = ?`,
      [motivo.trim(), ctx.agora(), movimentacaoId],
    ).id;
  });
}

export function obterSaldo(ctx: Contexto, variacaoId: number): Saldo {
  const { disponivel, condicional } = buscarPeca(ctx, variacaoId);
  return { disponivel, condicional };
}

/** Compara o saldo guardado com a soma das movimentações. Lista vazia = tudo certo. */
export function conferirSaldos(ctx: Contexto): { variacaoId: number; guardado: Saldo; somado: Saldo }[] {
  return ctx.banco
    .todos<{ id: number; gd: number; gc: number; sd: number; sc: number }>(
      `SELECT * FROM (
         SELECT v.id, COALESCE(s.disponivel, 0) AS gd, COALESCE(s.condicional, 0) AS gc,
           COALESCE((SELECT SUM(delta_disponivel) FROM movimentacoes WHERE variacao_id = v.id), 0) AS sd,
           COALESCE((SELECT SUM(delta_condicional) FROM movimentacoes WHERE variacao_id = v.id), 0) AS sc
         FROM variacoes v LEFT JOIN saldos s ON s.variacao_id = v.id
       ) WHERE gd <> sd OR gc <> sc`,
    )
    .map((l) => ({
      variacaoId: l.id,
      guardado: { disponivel: l.gd, condicional: l.gc },
      somado: { disponivel: l.sd, condicional: l.sc },
    }));
}
