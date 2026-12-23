import { hoje, type Contexto } from '../../../principal/nucleo/contexto';
import { ErroNegocio } from '../../../principal/nucleo/erros';
import type { VendedorLista } from '../contrato';

export function listarVendedores(ctx: Contexto, incluirInativos: boolean): VendedorLista[] {
  return ctx.banco
    .todos<Omit<VendedorLista, 'ativo'> & { ativo: number }>(
      `SELECT ve.id, ve.nome, ve.telefone, ve.comissao_pontos AS comissaoPontos, ve.ativo,
         (SELECT COUNT(*) FROM vendas v WHERE v.vendedor_id = ve.id AND v.status = 'concluida' AND v.criado_em >= :mes)
           AS vendasNoMes,
         COALESCE((SELECT SUM(r.receita_centavos) FROM v_resultado_itens r
           WHERE r.vendedor_id = ve.id AND r.criado_em >= :mes), 0) AS vendidoNoMesCentavos
       FROM vendedores ve WHERE ve.ativo = 1 OR :todos ORDER BY normalizar(ve.nome)`,
      { mes: `${hoje(ctx).slice(0, 7)}-01`, todos: incluirInativos ? 1 : 0 },
    )
    .map((v) => ({ ...v, ativo: v.ativo === 1 }));
}

export function salvarVendedor(
  ctx: Contexto,
  dados: { id?: number | null; nome: string; telefone?: string | null; comissaoPontos: number },
): number {
  const repetido = ctx.banco.um<{ ativo: number }>(
    'SELECT ativo FROM vendedores WHERE normalizar(nome) = normalizar(?) AND id <> ?',
    [dados.nome, dados.id ?? 0],
  );
  if (repetido) {
    throw new ErroNegocio(
      repetido.ativo
        ? 'Já existe um vendedor com esse nome.'
        : 'Já existe um vendedor inativo com esse nome. Marque "Mostrar inativos" e reative.',
      'conflito',
      'nome',
    );
  }
  if (!dados.id) {
    return ctx.banco.executar('INSERT INTO vendedores (nome, telefone, comissao_pontos, criado_em) VALUES (?, ?, ?, ?)', [
      dados.nome,
      dados.telefone ?? null,
      dados.comissaoPontos,
      ctx.agora(),
    ]).id;
  }
  const { alteradas } = ctx.banco.executar('UPDATE vendedores SET nome = ?, telefone = ?, comissao_pontos = ? WHERE id = ?', [
    dados.nome,
    dados.telefone ?? null,
    dados.comissaoPontos,
    dados.id,
  ]);
  if (alteradas === 0) throw new ErroNegocio('Vendedor não encontrado.', 'nao_encontrado');
  return dados.id;
}

export function definirVendedorAtivo(ctx: Contexto, id: number, ativo: boolean): void {
  const { alteradas } = ctx.banco.executar('UPDATE vendedores SET ativo = ? WHERE id = ?', [ativo ? 1 : 0, id]);
  if (alteradas === 0) throw new ErroNegocio('Vendedor não encontrado.', 'nao_encontrado');
}
