import { somarDias } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import type { FormaPagamento } from '../../../compartilhado/dominio';
import { esperadoNoCaixa, estornarPagamentos, exigirCaixaAberto, registrarPagamento } from '../../../principal/nucleo/caixa';
import { criarContasPagar } from '../../../principal/nucleo/contas';
import { dataSuspeita, hoje, type Contexto } from '../../../principal/nucleo/contexto';
import { calcularParcelas } from '../../../principal/nucleo/crediario';
import { ErroNegocio } from '../../../principal/nucleo/erros';
import type { ItemLista } from '../../comum/contrato';
import { diasDeAtraso, proximoMes, vencimentoNoMes } from '../calculos';
import type {
  AlteracaoConta,
  Conta,
  ContaDetalhe,
  DadosDespesaFixa,
  DespesaFixa,
  NovaConta,
  PagamentoConta,
  ResumoContas,
  TotalContas,
  VisaoContas,
} from '../contrato';
import { umaVez } from './pedido';

const MOTIVO_FIXA_DESATIVADA = 'Despesa fixa desativada';

const CONSULTA = `
  SELECT * FROM (
    SELECT c.id, c.descricao, c.categoria_despesa_id AS categoriaId, cat.nome AS categoriaNome,
      c.fornecedor_id AS fornecedorId, f.nome AS fornecedorNome, c.numero_documento AS numeroDocumento, c.parcela,
      c.total_parcelas AS totalParcelas, c.despesa_fixa_id, c.vencimento, c.valor_centavos AS valorCentavos,
      c.juros_centavos AS jurosCentavos, c.desconto_centavos AS descontoCentavos, c.status, c.paga_em AS pagaEm,
      c.observacao, c.motivo_cancelamento AS motivoCancelamento,
      COALESCE((SELECT -SUM(p.valor_centavos) FROM pagamentos p WHERE p.conta_pagar_id = c.id), 0) AS pagoCentavos
    FROM contas_pagar c
    LEFT JOIN categorias_despesa cat ON cat.id = c.categoria_despesa_id
    LEFT JOIN fornecedores f ON f.id = c.fornecedor_id
  )`;

type LinhaConta = Omit<Conta, 'abertoCentavos' | 'diasAtraso' | 'fixa'> & {
  despesa_fixa_id: number | null;
  observacao: string | null;
  motivoCancelamento: string | null;
};

function paraConta(ctx: Contexto, linha: LinhaConta): Omit<ContaDetalhe, 'pagamentos'> {
  const { despesa_fixa_id, ...c } = linha;
  const aberta = c.status === 'aberta';
  return {
    ...c,
    fixa: despesa_fixa_id !== null,
    abertoCentavos: aberta ? c.valorCentavos + c.jurosCentavos - c.descontoCentavos - c.pagoCentavos : 0,
    diasAtraso: aberta ? diasDeAtraso(c.vencimento, hoje(ctx)) : 0,
  };
}

/** "Próximos 7 dias" conta hoje; "Este mês" mostra o que ainda falta pagar, inclusive o que já venceu no mês. */
const FILTROS: Record<VisaoContas, string> = {
  atrasadas: "status = 'aberta' AND vencimento < :hoje",
  semana: "status = 'aberta' AND vencimento BETWEEN :hoje AND :semana",
  mes: "status = 'aberta' AND substr(vencimento, 1, 7) = substr(:hoje, 1, 7)",
  abertas: "status = 'aberta'",
  pagas: "status = 'paga'",
  canceladas: "status = 'cancelada'",
};

export function listarContas(ctx: Contexto, visao: VisaoContas, categoriaId?: number | null): Conta[] {
  const dia = hoje(ctx);
  const recentes = visao === 'pagas' || visao === 'canceladas';
  return ctx.banco
    .todos<LinhaConta>(
      `${CONSULTA} WHERE ${FILTROS[visao]} AND (:categoria IS NULL OR categoriaId = :categoria)
       ORDER BY ${recentes ? 'COALESCE(pagaEm, vencimento) DESC' : 'vencimento'}, id LIMIT 2000`,
      { hoje: dia, semana: somarDias(dia, 6), categoria: categoriaId ?? null },
    )
    .map((l) => paraConta(ctx, l));
}

export function resumirContas(ctx: Contexto): ResumoContas {
  const somar = (contas: Conta[]): TotalContas => ({
    quantidade: contas.length,
    totalCentavos: contas.reduce((s, c) => s + c.abertoCentavos, 0),
  });
  const abertas = listarContas(ctx, 'abertas');
  const grupos = new Map<number | null, Conta[]>();
  for (const c of abertas) grupos.set(c.categoriaId, [...(grupos.get(c.categoriaId) ?? []), c]);
  return {
    atrasadas: somar(listarContas(ctx, 'atrasadas')),
    semana: somar(listarContas(ctx, 'semana')),
    mes: somar(listarContas(ctx, 'mes')),
    abertas: somar(abertas),
    porCategoria: [...grupos]
      .map(([categoriaId, contas]) => ({
        categoriaId,
        nome: contas[0]?.categoriaNome ?? 'Sem categoria',
        ...somar(contas),
      }))
      .sort((a, b) => b.totalCentavos - a.totalCentavos),
  };
}

export function obterConta(ctx: Contexto, id: number): ContaDetalhe {
  const linha = ctx.banco.um<LinhaConta>(`${CONSULTA} WHERE id = ?`, [id]);
  if (!linha) throw new ErroNegocio('Conta não encontrada.', 'nao_encontrado');
  return {
    ...paraConta(ctx, linha),
    pagamentos: ctx.banco
      .todos<{ id: number; criadoEm: string; forma: FormaPagamento; valorCentavos: number; noCaixa: number }>(
        `SELECT p.id, p.criado_em AS criadoEm, p.forma, -p.valor_centavos AS valorCentavos,
           EXISTS (SELECT 1 FROM caixa_lancamentos l WHERE l.pagamento_id = p.id) AS noCaixa
         FROM pagamentos p WHERE p.conta_pagar_id = ? ORDER BY p.id`,
        [id],
      )
      .map((p) => ({ ...p, noCaixa: p.noCaixa === 1 })),
  };
}

function exigirAberta(ctx: Contexto, id: number): ContaDetalhe {
  const conta = obterConta(ctx, id);
  if (conta.status !== 'aberta') {
    throw new ErroNegocio(`Esta conta já foi ${conta.status === 'paga' ? 'paga' : 'cancelada'}.`, 'conflito');
  }
  return conta;
}

export function criarConta(ctx: Contexto, dados: NovaConta): number[] {
  return umaVez(ctx, 'contas.criar', dados, () => {
    if (dados.parcelas > dados.valorCentavos) {
      throw new ErroNegocio('São parcelas demais para esse valor.', 'validacao', 'parcelas');
    }
    return criarContasPagar(ctx, {
      descricao: dados.descricao,
      parcelas: calcularParcelas(dados.valorCentavos, dados.parcelas, dados.primeiroVencimento),
      fornecedorId: dados.fornecedorId,
      categoriaDespesaId: dados.categoriaId,
      numeroDocumento: dados.numeroDocumento,
      observacao: dados.observacao,
    });
  });
}

export function alterarConta(ctx: Contexto, dados: AlteracaoConta): void {
  ctx.banco.transacao(() => {
    const conta = exigirAberta(ctx, dados.id);
    if (conta.pagoCentavos !== 0 && dados.valorCentavos !== conta.valorCentavos) {
      throw new ErroNegocio(
        'Esta conta já tem pagamento. Para mudar o valor, desfaça os pagamentos antes, ou use juros e desconto ao pagar.',
        'conflito',
        'valorCentavos',
      );
    }
    ctx.banco.executar(
      `UPDATE contas_pagar SET descricao = ?, valor_centavos = ?, vencimento = ?, categoria_despesa_id = ?,
         fornecedor_id = ?, numero_documento = ?, observacao = ? WHERE id = ?`,
      [
        dados.descricao,
        dados.valorCentavos,
        dados.vencimento,
        dados.categoriaId ?? null,
        dados.fornecedorId ?? null,
        dados.numeroDocumento ?? null,
        dados.observacao ?? null,
        dados.id,
      ],
    );
  });
}

export function cancelarConta(ctx: Contexto, id: number, motivo: string): void {
  ctx.banco.transacao(() => {
    if (exigirAberta(ctx, id).pagoCentavos !== 0) {
      throw new ErroNegocio('Esta conta já tem pagamento. Desfaça os pagamentos antes de cancelar.', 'conflito');
    }
    ctx.banco.executar(
      "UPDATE contas_pagar SET status = 'cancelada', cancelada_em = ?, motivo_cancelamento = ? WHERE id = ?",
      [ctx.agora(), motivo, id],
    );
  });
}

export function pagarConta(ctx: Contexto, dados: PagamentoConta): null {
  return umaVez(ctx, 'contas.pagar', dados, () => {
    const conta = exigirAberta(ctx, dados.id);
    const juros = dados.jurosCentavos ?? 0;
    const desconto = dados.descontoCentavos ?? 0;
    const falta = conta.abertoCentavos + juros - desconto;
    if (falta <= 0) {
      throw new ErroNegocio('O desconto precisa ser menor que o que falta pagar.', 'validacao', 'descontoCentavos');
    }
    if (dados.valorCentavos > falta) {
      throw new ErroNegocio(`O valor passa do que falta pagar, que é ${formatarDinheiro(falta)}.`, 'validacao', 'valorCentavos');
    }
    if (dados.doCaixa) {
      const caixa = exigirCaixaAberto(ctx);
      if (dados.forma === 'dinheiro' && dados.valorCentavos > (esperadoNoCaixa(ctx, caixa.id).dinheiro ?? 0)) {
        throw new ErroNegocio(
          'Não há esse valor em dinheiro no caixa. Se o dinheiro veio de outro lugar, desmarque "Saiu do caixa da loja".',
          'conflito',
          'valorCentavos',
        );
      }
    }
    registrarPagamento(ctx, {
      documento: { tipo: 'conta_pagar', id: dados.id },
      forma: dados.forma,
      valorCentavos: -dados.valorCentavos,
      foraDoCaixa: !dados.doCaixa,
    });
    const quitou = dados.valorCentavos === falta;
    ctx.banco.executar(
      `UPDATE contas_pagar SET juros_centavos = juros_centavos + ?, desconto_centavos = desconto_centavos + ?,
         status = ?, paga_em = ? WHERE id = ?`,
      [juros, desconto, quitou ? 'paga' : 'aberta', quitou ? ctx.agora() : null, dados.id],
    );
    return null;
  });
}

export function estornarConta(ctx: Contexto, id: number): void {
  ctx.banco.transacao(() => {
    if (obterConta(ctx, id).pagoCentavos === 0) {
      throw new ErroNegocio('Esta conta não tem pagamento para desfazer.', 'conflito');
    }
    estornarPagamentos(ctx, { tipo: 'conta_pagar', id });
    // Juros e desconto eram dos pagamentos desfeitos: a conta volta ao valor original.
    ctx.banco.executar(
      "UPDATE contas_pagar SET status = 'aberta', paga_em = NULL, juros_centavos = 0, desconto_centavos = 0 WHERE id = ?",
      [id],
    );
  });
}

export const listarCategorias = (ctx: Contexto): ItemLista[] =>
  ctx.banco.todos('SELECT id, nome FROM categorias_despesa WHERE ativo = 1 ORDER BY normalizar(nome)');

/** Nome que já existe devolve a categoria existente (e a reativa). */
export function salvarCategoria(ctx: Contexto, nome: string): number {
  const existente = ctx.banco.valor<number | undefined>(
    'SELECT id FROM categorias_despesa WHERE normalizar(nome) = normalizar(?)',
    [nome],
  );
  if (existente === undefined) return ctx.banco.executar('INSERT INTO categorias_despesa (nome) VALUES (?)', [nome]).id;
  ctx.banco.executar('UPDATE categorias_despesa SET ativo = 1 WHERE id = ?', [existente]);
  return existente;
}

// ===== Despesas fixas =====
export function listarFixas(ctx: Contexto): DespesaFixa[] {
  return ctx.banco
    .todos<Omit<DespesaFixa, 'ativa'> & { ativo: number }>(
      `SELECT d.id, d.descricao, d.valor_centavos AS valorCentavos, d.dia_vencimento AS diaVencimento,
         d.categoria_despesa_id AS categoriaId, c.nome AS categoriaNome, d.fornecedor_id AS fornecedorId, d.ativo
       FROM despesas_fixas d LEFT JOIN categorias_despesa c ON c.id = d.categoria_despesa_id
       ORDER BY d.ativo DESC, d.dia_vencimento, normalizar(d.descricao)`,
    )
    .map(({ ativo, ...d }) => ({ ...d, ativa: ativo === 1 }));
}

const mesAtual = (ctx: Contexto) => hoje(ctx).slice(0, 7);

/**
 * Cria as contas que faltam até o mês que vem, inclusive as dos meses em que o programa não foi aberto. O par
 * despesa + mês é único no banco: conta já criada (mesmo paga, alterada ou cancelada) não se repete.
 */
export function gerarFixas(ctx: Contexto): number {
  // Um dia com o relógio em 2036 criaria dez anos de aluguel.
  if (dataSuspeita(ctx)) return 0;
  return ctx.banco.transacao(() => {
    const ultimoMes = proximoMes(mesAtual(ctx));
    let criadas = 0;
    const despesas = ctx.banco.todos<{ id: number; dia: number; inicio: string }>(
      `SELECT d.id, d.dia_vencimento AS dia, COALESCE(d.gerar_desde,
         (SELECT MAX(competencia) FROM contas_pagar c WHERE c.despesa_fixa_id = d.id), substr(d.criado_em, 1, 7)) AS inicio
       FROM despesas_fixas d WHERE d.ativo = 1`,
    );
    for (const d of despesas) {
      for (let mes = d.inicio; mes <= ultimoMes; mes = proximoMes(mes)) {
        criadas += ctx.banco.executar(
          `INSERT INTO contas_pagar (descricao, categoria_despesa_id, fornecedor_id, despesa_fixa_id, competencia,
             vencimento, valor_centavos, criado_em)
           SELECT descricao, categoria_despesa_id, fornecedor_id, id, ?, ?, valor_centavos, ? FROM despesas_fixas WHERE id = ?
           ON CONFLICT (despesa_fixa_id, competencia) DO NOTHING`,
          [mes, vencimentoNoMes(mes, d.dia), ctx.agora(), d.id],
        ).alteradas;
      }
    }
    return criadas;
  });
}

export function salvarFixa(ctx: Contexto, dados: DadosDespesaFixa): number {
  return umaVez(ctx, 'contas.salvarFixa', dados, () => {
    const campos = [
      dados.descricao,
      dados.categoriaId ?? null,
      dados.fornecedorId ?? null,
      dados.valorCentavos,
      dados.diaVencimento,
    ];
    if (dados.id) {
      const antes = ctx.banco.um<{ valor: number; dia: number }>(
        'SELECT valor_centavos AS valor, dia_vencimento AS dia FROM despesas_fixas WHERE id = ?',
        [dados.id],
      );
      if (!antes) throw new ErroNegocio('Despesa fixa não encontrada.', 'nao_encontrado');
      ctx.banco.executar(
        `UPDATE despesas_fixas SET descricao = ?, categoria_despesa_id = ?, fornecedor_id = ?, valor_centavos = ?,
           dia_vencimento = ? WHERE id = ?`,
        [...campos, dados.id],
      );
      // Contas ainda por vencer e sem pagamento acompanham, menos o que foi ajustado à mão naquele mês. As que saíram
      // porque a despesa está parada também: são elas que voltam quando a despesa for retomada.
      for (const conta of ctx.banco.todos<{ id: number; competencia: string; vencimento: string; valor: number }>(
        `SELECT id, competencia, vencimento, valor_centavos AS valor FROM contas_pagar c
         WHERE despesa_fixa_id = :id
           AND ((status = 'aberta' AND vencimento >= :hoje)
             OR (status = 'cancelada' AND motivo_cancelamento = :parada AND competencia >= :mes))
           AND COALESCE((SELECT SUM(p.valor_centavos) FROM pagamentos p WHERE p.conta_pagar_id = c.id), 0) = 0`,
        { id: dados.id, hoje: hoje(ctx), parada: MOTIVO_FIXA_DESATIVADA, mes: mesAtual(ctx) },
      )) {
        const vencimentoIntocado = conta.vencimento === vencimentoNoMes(conta.competencia, antes.dia);
        ctx.banco.executar(
          `UPDATE contas_pagar SET descricao = ?, categoria_despesa_id = ?, fornecedor_id = ?, valor_centavos = ?,
             vencimento = ? WHERE id = ?`,
          [
            dados.descricao,
            dados.categoriaId ?? null,
            dados.fornecedorId ?? null,
            conta.valor === antes.valor ? dados.valorCentavos : conta.valor,
            vencimentoIntocado ? vencimentoNoMes(conta.competencia, dados.diaVencimento) : conta.vencimento,
            conta.id,
          ],
        );
      }
      return dados.id;
    }
    const inicio = dados.comecarNoProximoMes ? proximoMes(mesAtual(ctx)) : mesAtual(ctx);
    const { id } = ctx.banco.executar(
      `INSERT INTO despesas_fixas (descricao, categoria_despesa_id, fornecedor_id, valor_centavos, dia_vencimento,
         gerar_desde, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [...campos, inicio, ctx.agora()],
    );
    gerarFixas(ctx);
    return id;
  });
}

/** Desativar cancela a conta do mês que vem, se ainda não foi paga; a deste mês continua valendo. */
export function definirFixaAtiva(ctx: Contexto, id: number, ativa: boolean): void {
  ctx.banco.transacao(() => {
    const { alteradas } = ctx.banco.executar(
      `UPDATE despesas_fixas SET ativo = :ativa, gerar_desde = CASE WHEN :ativa THEN :mes ELSE gerar_desde END
       WHERE id = :id AND ativo <> :ativa`,
      { ativa: ativa ? 1 : 0, mes: mesAtual(ctx), id },
    );
    if (alteradas === 0) return;
    if (ativa) {
      ctx.banco.executar(
        `UPDATE contas_pagar SET status = 'aberta', cancelada_em = NULL, motivo_cancelamento = NULL
         WHERE despesa_fixa_id = ? AND competencia >= ? AND status = 'cancelada' AND motivo_cancelamento = ?`,
        [id, mesAtual(ctx), MOTIVO_FIXA_DESATIVADA],
      );
      gerarFixas(ctx);
    } else {
      ctx.banco.executar(
        `UPDATE contas_pagar AS c SET status = 'cancelada', cancelada_em = ?, motivo_cancelamento = ?
         WHERE despesa_fixa_id = ? AND competencia > ? AND status = 'aberta'
           AND COALESCE((SELECT SUM(p.valor_centavos) FROM pagamentos p WHERE p.conta_pagar_id = c.id), 0) = 0`,
        [ctx.agora(), MOTIVO_FIXA_DESATIVADA, id, mesAtual(ctx)],
      );
    }
  });
}
