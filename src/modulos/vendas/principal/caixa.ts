import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import { somarDias } from '../../../compartilhado/datas';
import { FORMAS_PAGAMENTO, type FormaPagamento } from '../../../compartilhado/dominio';
import { caixaAberto, esperadoNoCaixa, exigirCaixaAberto, fecharCaixa } from '../../../principal/nucleo/caixa';
import { hoje, type Contexto } from '../../../principal/nucleo/contexto';
import { ErroNegocio } from '../../../principal/nucleo/erros';
import type { CaixaDetalhe, CaixaResumo, Confirmacao, FormaDoCaixa, SituacaoCaixa } from '../contrato';
import { exigirConfirmacao } from './regras';

const ORDEM = Object.keys(FORMAS_PAGAMENTO) as FormaPagamento[];

const COLUNAS = `
  k.id, k.aberto_em AS abertoEm, k.fechado_em AS fechadoEm, k.saldo_inicial_centavos AS trocoInicialCentavos,
  COALESCE((SELECT SUM(l.valor_centavos) FROM caixa_lancamentos l
    WHERE l.caixa_id = k.id AND l.tipo NOT IN ('sangria', 'suprimento')), 0) AS movimentoCentavos,
  CASE WHEN k.status = 'fechado' THEN COALESCE((SELECT SUM(f.contado_centavos - f.esperado_centavos)
    FROM caixa_conferencias f WHERE f.caixa_id = k.id), 0) END AS diferencaCentavos`;

export function listarCaixas(ctx: Contexto, de: string, ate: string): CaixaResumo[] {
  const periodo = [de, somarDias(ate, 1)];
  const diferencas = ctx.banco.todos<{ caixaId: number; forma: FormaPagamento; centavos: number }>(
    `SELECT f.caixa_id AS caixaId, f.forma, f.contado_centavos - f.esperado_centavos AS centavos
     FROM caixa_conferencias f JOIN caixas k ON k.id = f.caixa_id
     WHERE k.aberto_em >= ? AND k.aberto_em < ? AND f.contado_centavos <> f.esperado_centavos`,
    periodo,
  );
  return ctx.banco
    .todos<Omit<CaixaResumo, 'diferencas'>>(
      `SELECT ${COLUNAS} FROM caixas k WHERE k.aberto_em >= ? AND k.aberto_em < ? ORDER BY k.id DESC`,
      periodo,
    )
    .map((c) => ({
      ...c,
      diferencas: diferencas
        .filter((d) => d.caixaId === c.id)
        .map(({ forma, centavos }) => ({ forma, centavos }))
        .sort((a, b) => ORDEM.indexOf(a.forma) - ORDEM.indexOf(b.forma)),
    }));
}

export function obterCaixa(ctx: Contexto, caixaId: number): CaixaDetalhe {
  const caixa = ctx.banco.um<Omit<CaixaResumo, 'diferencas'> & { observacao: string | null }>(
    `SELECT ${COLUNAS}, k.observacao FROM caixas k WHERE k.id = ?`,
    [caixaId],
  );
  if (!caixa) throw new ErroNegocio('Caixa não encontrado.', 'nao_encontrado');
  const recebidoEm = (forma: FormaPagamento) =>
    ctx.banco.valor<number>(
      `SELECT COALESCE(SUM(p.valor_centavos), 0) FROM pagamentos p JOIN vendas v ON v.id = p.venda_id
       WHERE v.caixa_id = ? AND v.status = 'concluida' AND p.forma = ?`,
      [caixaId, forma],
    );
  const formas = caixa.fechadoEm === null ? formasEmAberto(ctx, caixaId) : formasConferidas(ctx, caixaId);
  return {
    ...caixa,
    formas,
    diferencas: formas.flatMap(({ forma, esperadoCentavos, contadoCentavos }) =>
      contadoCentavos === null || contadoCentavos === esperadoCentavos ? [] : [{ forma, centavos: contadoCentavos - esperadoCentavos }],
    ),
    porTipo: ctx.banco.todos(
      `SELECT tipo, forma, SUM(valor_centavos) AS valorCentavos, COUNT(*) AS quantidade FROM caixa_lancamentos
       WHERE caixa_id = ? GROUP BY tipo, forma ORDER BY MIN(id)`,
      [caixaId],
    ),
    lancamentos: ctx.banco.todos(
      `SELECT id, criado_em AS criadoEm, tipo, forma, valor_centavos AS valorCentavos, descricao
       FROM caixa_lancamentos WHERE caixa_id = ? ORDER BY id DESC`,
      [caixaId],
    ),
    vendas: ctx.banco.valor<number>("SELECT COUNT(*) FROM vendas WHERE caixa_id = ? AND status = 'concluida'", [caixaId]),
    fiadoCentavos: recebidoEm('crediario'),
    creditoLojaCentavos: recebidoEm('credito_loja'),
  };
}

function formasEmAberto(ctx: Contexto, caixaId: number): FormaDoCaixa[] {
  const esperado = esperadoNoCaixa(ctx, caixaId);
  return ORDEM.filter((f) => esperado[f] !== undefined).map((forma) => ({
    forma,
    esperadoCentavos: esperado[forma] ?? 0,
    contadoCentavos: null,
  }));
}

const formasConferidas = (ctx: Contexto, caixaId: number): FormaDoCaixa[] =>
  ctx.banco
    .todos<FormaDoCaixa>(
      `SELECT forma, esperado_centavos AS esperadoCentavos, contado_centavos AS contadoCentavos
       FROM caixa_conferencias WHERE caixa_id = ?`,
      [caixaId],
    )
    .sort((a, b) => ORDEM.indexOf(a.forma) - ORDEM.indexOf(b.forma));

export function situacaoDoCaixa(ctx: Contexto): SituacaoCaixa {
  const caixa = caixaAberto(ctx);
  return {
    aberto: caixa && obterCaixa(ctx, caixa.id),
    esquecido: caixa !== null && caixa.aberto_em.slice(0, 10) < hoje(ctx),
    sugestaoTrocoCentavos:
      ctx.banco.um<{ contado: number }>(
        `SELECT contado_centavos AS contado FROM caixa_conferencias WHERE forma = 'dinheiro' ORDER BY caixa_id DESC LIMIT 1`,
      )?.contado ?? null,
  };
}

export function fecharCaixaConferido(
  ctx: Contexto,
  dados: {
    caixaId: number;
    contado: Partial<Record<FormaPagamento, number>>;
    observacao?: string | null;
    confirmacoes?: Confirmacao[];
  },
): number {
  const caixa = exigirCaixaAberto(ctx);
  if (caixa.id !== dados.caixaId) throw new ErroNegocio('Este caixa já foi fechado.', 'conflito');
  const formas = formasEmAberto(ctx, caixa.id);
  const diferencas: string[] = [];
  for (const { forma, esperadoCentavos } of formas) {
    const contado = dados.contado[forma];
    const { rotulo } = FORMAS_PAGAMENTO[forma];
    if (contado === undefined) {
      throw new ErroNegocio(`Informe quanto você conferiu em ${rotulo}. Se não há nada, digite 0.`, 'validacao', `contado.${forma}`);
    }
    const diferenca = contado - esperadoCentavos;
    if (diferenca !== 0) {
      diferencas.push(`${rotulo}: ${diferenca < 0 ? 'faltam' : 'sobram'} ${formatarDinheiro(Math.abs(diferenca))}`);
    }
  }
  if (diferencas.length > 0) {
    exigirConfirmacao(
      dados.confirmacoes,
      'diferenca_caixa',
      `${diferencas.join('. ')}. Se fechar assim, a diferença fica registrada e o caixa não abre de novo.`,
    );
  }
  return fecharCaixa(ctx, { contado: dados.contado, observacao: dados.observacao });
}
