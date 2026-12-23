/**
 * Datas são gravadas como texto na hora local do computador da loja:
 * momento "2026-12-23 18:05:09" e dia "2026-12-23". Ordenam e comparam como texto no SQLite.
 */
const dois = (n: number) => String(n).padStart(2, '0');

export function paraDia(data: Date): string {
  return `${String(data.getFullYear()).padStart(4, '0')}-${dois(data.getMonth() + 1)}-${dois(data.getDate())}`;
}

export function paraMomento(data: Date): string {
  return `${paraDia(data)} ${dois(data.getHours())}:${dois(data.getMinutes())}:${dois(data.getSeconds())}`;
}

export function lerData(texto: string): Date {
  const [dia = '', hora = '00:00:00'] = texto.split(/[ T]/);
  const [a = 0, m = 1, d = 1] = dia.split('-').map(Number);
  const [h = 0, min = 0, s = 0] = hora.split(':').map(Number);
  return new Date(a, m - 1, d, h, min, s);
}

export function somarDias(dia: string, dias: number): string {
  const data = lerData(dia);
  data.setDate(data.getDate() + dias);
  return paraDia(data);
}

/** Soma meses mantendo o dia; 31/01 + 1 mês vira o último dia de fevereiro. */
export function somarMeses(dia: string, meses: number): string {
  const data = lerData(dia);
  const alvo = data.getDate();
  data.setDate(1);
  data.setMonth(data.getMonth() + meses);
  const ultimo = new Date(data.getFullYear(), data.getMonth() + 1, 0).getDate();
  data.setDate(Math.min(alvo, ultimo));
  return paraDia(data);
}

/** Confere se o texto é um dia que existe no calendário ("2026-02-30" não existe). */
export function diaValido(texto: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(texto) && paraDia(lerData(texto)) === texto;
}

/** "2026-12-23" → "23/12/2026" */
export function formatarDia(texto: string): string {
  const [a, m, d] = texto.slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
}

/** "2026-12-23 18:05:09" → "23/12/2026 18:05" */
export function formatarMomento(texto: string): string {
  return `${formatarDia(texto)} ${texto.slice(11, 16)}`;
}
