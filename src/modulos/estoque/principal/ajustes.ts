import type { Contexto } from '../../../principal/nucleo/contexto';
import { ErroNegocio } from '../../../principal/nucleo/erros';
import { estornarMovimentacao, movimentar, reativandoPecas } from '../../../principal/nucleo/estoque';
import { MOTIVOS_SO_SAIDA, type AjusteLinha, type NovoAjuste } from '../contrato';
import { rotuloMotivo } from './produtos';

export function registrarAjuste(ctx: Contexto, a: NovoAjuste): number {
  if (a.sentido === 'entrada' && MOTIVOS_SO_SAIDA.includes(a.motivo)) {
    throw new ErroNegocio(`"${rotuloMotivo(a.motivo)}" só pode tirar peça do estoque.`, 'validacao', 'motivo');
  }
  if (a.motivo === 'outro' && !a.observacao) {
    throw new ErroNegocio('Escreva o que aconteceu, para dar para entender depois.', 'validacao', 'observacao');
  }
  if (a.itens.length === 0) throw new ErroNegocio('Escolha pelo menos uma peça.', 'validacao', 'itens');
  return ctx.banco.transacao(() => {
    for (const i of a.itens) {
      movimentar(ctx, {
        variacaoId: i.variacaoId,
        tipo: a.sentido === 'entrada' ? 'ajuste_entrada' : 'ajuste_saida',
        quantidade: i.quantidade,
        motivo: a.motivo,
        origem: { tipo: 'ajuste', id: null },
        observacao: a.observacao ?? null,
      });
    }
    return a.itens.reduce((s, i) => s + i.quantidade, 0);
  });
}

export function listarAjustes(ctx: Contexto, de: string, ate: string): AjusteLinha[] {
  return ctx.banco
    .todos<Omit<AjusteLinha, 'desfeito'> & { desfeito: number }>(
      `SELECT m.id, m.criado_em AS criadoEm, v.descricao, m.delta_disponivel AS quantidade, m.motivo, m.observacao,
         m.delta_disponivel * m.custo_unitario_centavos AS custoTotalCentavos,
         EXISTS (SELECT 1 FROM movimentacoes e WHERE e.estorno_de_id = m.id) AS desfeito
       FROM movimentacoes m JOIN v_variacoes v ON v.variacao_id = m.variacao_id
       WHERE m.origem_tipo = 'ajuste' AND m.tipo IN ('ajuste_entrada', 'ajuste_saida')
         AND m.criado_em >= ? AND m.criado_em <= ? || ' 23:59:59'
       ORDER BY m.id DESC`,
      [de, ate],
    )
    .map((l) => ({ ...l, motivo: rotuloMotivo(l.motivo), desfeito: l.desfeito === 1 }));
}

export function desfazerAjuste(ctx: Contexto, id: number, motivo: string): { reativados: string[] } {
  const ajuste = ctx.banco.um(
    "SELECT 1 FROM movimentacoes WHERE id = ? AND origem_tipo = 'ajuste' AND tipo IN ('ajuste_entrada', 'ajuste_saida')",
    [id],
  );
  if (!ajuste) throw new ErroNegocio('Ajuste não encontrado.', 'nao_encontrado');
  const { reativados } = reativandoPecas(ctx, () => estornarMovimentacao(ctx, id, motivo));
  return { reativados };
}
