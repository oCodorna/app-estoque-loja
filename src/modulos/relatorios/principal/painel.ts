import { formatarDia, lerData, somarDias, somarMeses } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import type { FormaPagamento } from '../../../compartilhado/dominio';
import { caixaAberto, esperadoNoCaixa } from '../../../principal/nucleo/caixa';
import { lerConfig } from '../../../principal/nucleo/configuracoes';
import { hoje, type Contexto, type ContextoOperacao } from '../../../principal/nucleo/contexto';
import { RELATORIOS, type Alerta, type Comparacao, type Painel, type PassoInicial } from '../contrato';
import { contarVendas, fracao, ticket, um } from './base';
import { DIAS_CONTAS_PROXIMAS, condicionaisAtrasadas, resumoContas, resumoFiado } from './dinheiro';
import { ABAIXO_DO_MINIMO, listarGradeFurada, listarParadas } from './estoque';
import { diaCurto, vendasPorDia } from './vendas';

const DIAS_NO_GRAFICO = 14;
const DIAS = ['no domingo', 'na segunda', 'na terça', 'na quarta', 'na quinta', 'na sexta', 'no sábado'];

function somaEntre(ctx: Contexto, de: string, ate: string) {
  return um<{ receita: number; custo: number }>(
    ctx,
    `SELECT COALESCE(SUM(receita_centavos), 0) AS receita, COALESCE(SUM(custo_centavos), 0) AS custo
     FROM v_resultado_itens WHERE criado_em BETWEEN ? AND ?`,
    [de, ate],
  );
}

function comparar(valorCentavos: number, anteriorCentavos: number, comparadoCom: string): Comparacao {
  const variacao = anteriorCentavos > 0 ? (valorCentavos - anteriorCentavos) / anteriorCentavos : null;
  return { valorCentavos, anteriorCentavos, variacao, comparadoCom };
}

const plural = (n: number, um_: string, muitos: string) => `${n} ${n === 1 ? um_ : muitos}`;

export function lerAlertas(ctx: ContextoOperacao): Alerta[] {
  const alertas: Alerta[] = [];
  const dia = hoje(ctx);
  const backup = ctx.backup.situacao();
  if (backup.nivel !== 'ok' && backup.mensagem !== null) {
    alertas.push({ tipo: 'backup', nivel: backup.nivel, titulo: 'Cópia de segurança', detalhe: backup.mensagem, destino: '/configuracoes/backup' });
  }
  const caixa = caixaAberto(ctx);
  if (caixa && caixa.aberto_em.slice(0, 10) < dia) {
    alertas.push({
      tipo: 'caixa',
      nivel: 'atencao',
      titulo: 'Caixa de outro dia ainda aberto',
      detalhe: `Aberto em ${formatarDia(caixa.aberto_em)}. Conte o dinheiro e feche.`,
      destino: '/vendas/caixa',
    });
  }
  const contas = resumoContas(ctx);
  if (contas.vencidas + contas.proximas > 0) {
    const partes = [
      contas.vencidas > 0 ? `${plural(contas.vencidas, 'vencida', 'vencidas')} (${formatarDinheiro(contas.valorVencido)})` : '',
      contas.proximas > 0
        ? `${plural(contas.proximas, 'vence', 'vencem')} em até ${DIAS_CONTAS_PROXIMAS} dias (${formatarDinheiro(contas.valorProximo)})`
        : '',
    ].filter(Boolean);
    alertas.push({
      tipo: 'contas',
      nivel: contas.vencidas > 0 ? 'erro' : 'atencao',
      titulo: 'Contas a pagar',
      detalhe: `${partes.join(' e ')}.`,
      destino: '/relatorios/contas?situacao=semana',
    });
  }
  const fiado = resumoFiado(ctx);
  if (fiado.atrasado > 0) {
    alertas.push({
      tipo: 'fiado',
      nivel: 'erro',
      titulo: 'Fiado atrasado',
      detalhe: `${plural(fiado.clientesAtrasados, 'cliente deve', 'clientes devem')} ${formatarDinheiro(fiado.atrasado)}.`,
      destino: '/relatorios/fiado?situacao=atrasado',
    });
  }
  const atrasadas = condicionaisAtrasadas(ctx);
  if (atrasadas > 0) {
    alertas.push({
      tipo: 'condicional',
      nivel: 'erro',
      titulo: 'Condicional atrasada',
      detalhe: `${plural(atrasadas, 'condicional passou', 'condicionais passaram')} do dia combinado para voltar.`,
      destino: '/relatorios/condicionais?situacao=atrasado',
    });
  }
  const baixo = ctx.banco.valor<number>(`SELECT COUNT(*) FROM v_variacoes x WHERE ${ABAIXO_DO_MINIMO}`);
  if (baixo > 0) {
    alertas.push({
      tipo: 'estoque_baixo',
      nivel: 'atencao',
      titulo: 'Estoque baixo',
      detalhe: `${plural(baixo, 'item está', 'itens estão')} abaixo do mínimo.`,
      destino: '/relatorios/estoque-posicao?situacao=baixo',
    });
  }
  const furadas = listarGradeFurada(ctx, {}, RELATORIOS['grade-furada'].dias.padrao).length;
  if (furadas > 0) {
    alertas.push({
      tipo: 'grade_furada',
      nivel: 'atencao',
      titulo: 'Grade furada',
      detalhe: `${plural(furadas, 'produto e cor que vende está', 'produtos e cores que vendem estão')} sem algum tamanho.`,
      destino: '/relatorios/grade-furada',
    });
  }
  const dias = lerConfig(ctx, 'estoque.dias_peca_parada');
  const paradas = listarParadas(ctx, {}, dias, false).length;
  if (paradas > 0) {
    alertas.push({
      tipo: 'pecas_paradas',
      nivel: 'atencao',
      titulo: 'Peças paradas',
      detalhe: `${plural(paradas, 'produto não vende', 'produtos não vendem')} há ${dias} dias ou mais.`,
      destino: '/relatorios/pecas-paradas',
    });
  }
  return alertas;
}

/** Some depois da primeira venda. */
function primeirosPassos(ctx: ContextoOperacao): PassoInicial[] | null {
  const existe = (sql: string) => ctx.banco.um(sql) !== undefined;
  if (existe('SELECT 1 FROM vendas LIMIT 1')) return null;
  return [
    {
      titulo: 'Coloque o nome da loja',
      detalhe: 'Ele sai nos comprovantes e nos relatórios.',
      destino: '/configuracoes/loja',
      feito: existe("SELECT 1 FROM configuracoes WHERE chave = 'loja.nome'"),
    },
    {
      titulo: 'Escolha onde guardar a cópia de segurança',
      detalhe: 'Um pendrive, por exemplo. Se o computador quebrar, os dados não se perdem.',
      destino: '/configuracoes/backup',
      feito: ctx.backup.situacao().pastasExtras.length > 0,
    },
    {
      titulo: 'Cadastre os produtos',
      detalhe: 'Com tamanhos, cores, custo e preço. Se já tiver uma planilha, use Importar planilha.',
      destino: '/estoque/produtos',
      feito: existe('SELECT 1 FROM produtos LIMIT 1'),
    },
    {
      titulo: 'Diga quantas peças há na loja',
      detalhe: 'Lance a entrada da mercadoria, com a quantidade de cada tamanho e cor.',
      destino: '/estoque/entradas',
      feito: existe('SELECT 1 FROM movimentacoes LIMIT 1'),
    },
    {
      titulo: 'Abra o caixa do dia',
      detalhe: 'Conte o troco que está na gaveta e anote.',
      destino: '/vendas/caixa',
      feito: existe('SELECT 1 FROM caixas LIMIT 1'),
    },
    { titulo: 'Faça a primeira venda', detalhe: 'Depois dela, esta tela passa a mostrar o resumo da loja.', destino: '/vendas/nova', feito: false },
  ];
}

export function lerPainel(ctx: ContextoOperacao): Painel {
  const agora = ctx.agora();
  const dia = hoje(ctx);
  const hora = agora.slice(11);
  const mes = `${dia.slice(0, 7)}-01`;
  const semanaPassada = somarDias(dia, -7);
  const mesPassado = somarMeses(dia, -1);
  const deHoje = somaEntre(ctx, `${dia} 00:00:00`, agora);
  const doMes = somaEntre(ctx, `${mes} 00:00:00`, agora);
  const lucroMes = doMes.receita - doMes.custo;
  const contaHoje = contarVendas(ctx, { inicio: dia, fim: dia });
  const contaMes = contarVendas(ctx, { inicio: mes, fim: dia });
  const caixa = caixaAberto(ctx);
  const esperado = Object.entries(caixa ? esperadoNoCaixa(ctx, caixa.id) : {}) as [FormaPagamento, number][];
  const periodo = { inicio: somarDias(dia, 1 - DIAS_NO_GRAFICO), fim: dia };
  return {
    loja: lerConfig(ctx, 'loja.nome'),
    hoje: dia,
    primeirosPassos: primeirosPassos(ctx),
    vendasHoje: comparar(
      deHoje.receita,
      somaEntre(ctx, `${semanaPassada} 00:00:00`, `${semanaPassada} ${hora}`).receita,
      `${DIAS[lerData(semanaPassada).getDay()] ?? ''} da semana passada, até esta hora`,
    ),
    vendasMes: comparar(
      doMes.receita,
      somaEntre(ctx, `${mesPassado.slice(0, 7)}-01 00:00:00`, `${mesPassado} ${hora}`).receita,
      `no mês passado, até o dia ${diaCurto(mesPassado)}`,
    ),
    numeroVendasHoje: contaHoje.numero,
    numeroVendasMes: contaMes.numero,
    lucroHojeCentavos: deHoje.receita - deHoje.custo,
    lucroMesCentavos: lucroMes,
    margemMes: fracao(lucroMes, doMes.receita),
    ticketMesCentavos: ticket(contaMes),
    caixa: caixa && {
      abertoEm: caixa.aberto_em,
      dinheiroCentavos: esperado.find(([f]) => f === 'dinheiro')?.[1] ?? 0,
      outrasFormasCentavos: esperado.reduce((s, [f, v]) => s + (f === 'dinheiro' ? 0 : v), 0),
    },
    alertas: lerAlertas(ctx),
    ultimosDias: {
      titulo: `Vendas dos últimos ${DIAS_NO_GRAFICO} dias`,
      forma: 'colunas',
      tipo: 'dinheiro',
      pontos: [...vendasPorDia(ctx, {}, periodo)].map(([d, s]) => ({ rotulo: diaCurto(d), valor: s.receita })),
    },
  };
}
