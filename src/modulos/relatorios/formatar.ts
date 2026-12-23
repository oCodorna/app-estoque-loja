import { formatarDia, formatarMomento } from '../../compartilhado/datas';
import { formatarDinheiro } from '../../compartilhado/dinheiro';
import type { Relatorio, TipoValor, Valor } from './contrato';

const inteiro = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const percentual = new Intl.NumberFormat('pt-BR', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Usado na tela e no PDF. Sem valor vira travessão. */
export function formatarValorDe(tipo: TipoValor, valor: Valor | undefined): string {
  if (valor === null || valor === undefined || valor === '') return '–';
  switch (tipo) {
    case 'dinheiro':
      return formatarDinheiro(Number(valor));
    case 'inteiro':
      return inteiro.format(Number(valor));
    case 'percentual':
      return percentual.format(Number(valor));
    case 'dia':
      return formatarDia(String(valor));
    case 'momento':
      return formatarMomento(String(valor));
    case 'texto':
      return String(valor);
  }
}

export const eNumero = (tipo: TipoValor) => tipo === 'dinheiro' || tipo === 'inteiro' || tipo === 'percentual';

/** "01/12/2026 a 31/12/2026", ou a situação de agora quando o relatório não tem período. */
export function textoPeriodo(r: Pick<Relatorio, 'periodo' | 'geradoEm'>): string {
  if (!r.periodo) return `Situação em ${formatarMomento(r.geradoEm)}`;
  const { inicio, fim } = r.periodo;
  return inicio === fim ? formatarDia(inicio) : `${formatarDia(inicio)} a ${formatarDia(fim)}`;
}
