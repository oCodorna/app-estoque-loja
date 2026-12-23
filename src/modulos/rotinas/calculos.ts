/** Contas puras do módulo, usadas na tela (para mostrar antes) e no serviço (para gravar). */
import { lerData, somarDias, somarMeses } from '../../compartilhado/datas';

/** Dias de "de" até "ate". Negativo se "ate" vier antes. */
export function diasEntre(de: string, ate: string): number {
  // Arredonda por causa do horário de verão, em que um dia tem 23 ou 25 horas.
  return Math.round((lerData(ate.slice(0, 10)).getTime() - lerData(de.slice(0, 10)).getTime()) / 86_400_000);
}

export const diasDeAtraso = (vencimento: string, hoje: string) => Math.max(0, diasEntre(vencimento, hoje));

/** Dia do vencimento num mês "2027-02". Dia 31 em mês curto vira o último dia do mês. */
export function vencimentoNoMes(competencia: string, dia: number): string {
  const ultimo = somarDias(somarMeses(`${competencia}-01`, 1), -1);
  const pedido = `${competencia}-${String(dia).padStart(2, '0')}`;
  return pedido < ultimo ? pedido : ultimo;
}

export const proximoMes = (competencia: string) => somarMeses(`${competencia}-01`, 1).slice(0, 7);

export interface Taxas {
  /** Centésimos de por cento: 200 = 2%. Zero = não cobra. */
  multaPontos: number;
  jurosMesPontos: number;
}

/**
 * Multa (uma vez) e juros simples por dia sobre o que falta pagar. Se o cliente já pagou uma parte depois do
 * vencimento, a multa não se repete e os juros contam só desde esse pagamento.
 */
export function calcularEncargos(
  parcela: { abertoCentavos: number; vencimento: string; ultimoPagamento: string | null },
  hoje: string,
  taxas: Taxas,
): number {
  if (parcela.abertoCentavos <= 0 || parcela.vencimento >= hoje) return 0;
  const pagou = parcela.ultimoPagamento?.slice(0, 10) ?? '';
  const jaCobrado = pagou > parcela.vencimento;
  const dias = diasDeAtraso(jaCobrado ? pagou : parcela.vencimento, hoje);
  const multa = jaCobrado ? 0 : Math.round((parcela.abertoCentavos * taxas.multaPontos) / 10_000);
  return multa + Math.round((parcela.abertoCentavos * taxas.jurosMesPontos * dias) / (10_000 * 30));
}

/** Reparte o pagamento e o desconto entre as parcelas, na ordem recebida: só passa para a próxima ao quitar. */
export function distribuirRecebimento(
  parcelas: readonly { parcelaId: number; abertoCentavos: number }[],
  pagoCentavos: number,
  descontoCentavos: number,
): { parcelaId: number; pagoCentavos: number; descontoCentavos: number }[] {
  let pago = pagoCentavos;
  let desconto = descontoCentavos;
  return parcelas.map((p) => {
    const pagoAqui = Math.min(pago, p.abertoCentavos);
    const descontoAqui = Math.min(desconto, p.abertoCentavos - pagoAqui);
    pago -= pagoAqui;
    desconto -= descontoAqui;
    return { parcelaId: p.parcelaId, pagoCentavos: pagoAqui, descontoCentavos: descontoAqui };
  });
}
