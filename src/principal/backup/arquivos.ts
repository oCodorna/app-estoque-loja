import { somarDias } from '../../compartilhado/datas';
import type { TipoBackup } from '../../compartilhado/backup';

const FORMATO =
  /^estoque-(\d{4}-\d{2}-\d{2})_(\d{2})(\d{2})(\d{2})-(diario|fechamento|manual|antes-restaurar|antes-atualizar)\.db$/;

export function nomeDaCopia(momento: string, tipo: TipoBackup): string {
  return `estoque-${momento.replace(' ', '_').replace(/:/g, '')}-${tipo}.db`;
}

export function lerNomeDaCopia(nome: string): { criadaEm: string; tipo: TipoBackup } | null {
  const m = FORMATO.exec(nome);
  return m ? { criadaEm: `${m[1]} ${m[2]}:${m[3]}:${m[4]}`, tipo: m[5] as TipoBackup } : null;
}

/** Sobra de cópia interrompida: desligaram o computador ou tiraram o pendrive no meio. */
export function ehSobra(nome: string): boolean {
  const m = /^(.+)\.parcial(-wal|-shm|-journal)?$/.exec(nome);
  return m?.[1] !== undefined && lerNomeDaCopia(m[1]) !== null;
}

/** O mesmo caminho nas outras letras de disco. Vazio se não começa com letra. A: e B: são de disquete. */
export function emOutrasLetras(pasta: string): string[] {
  if (!/^[a-z]:/i.test(pasta)) return [];
  return [...'CDEFGHIJKLMNOPQRSTUVWXYZ'].filter((l) => l !== pasta[0]?.toUpperCase()).map((l) => l + pasta.slice(1));
}

/**
 * Retenção. Ficam: as 10 mais recentes, a última de cada dia dos últimos 30 dias, a última de cada mês dos
 * últimos 12 meses e as 5 últimas guardadas antes de restaurar ou atualizar. Arquivo que não é nosso nunca entra.
 * Cópia de data no futuro também não entra nem conta.
 * recente é a cópia que acabou de ser feita: fica sempre, mesmo que o relógio tenha voltado e ela pareça a mais velha.
 */
export function copiasParaApagar(nomes: readonly string[], hoje: string, recente?: string): string[] {
  const copias = nomes
    .flatMap((nome) => {
      const lido = lerNomeDaCopia(nome);
      return lido && lido.criadaEm.slice(0, 10) <= hoje ? [{ nome, ...lido }] : [];
    })
    .sort((a, b) => (a.criadaEm < b.criadaEm ? 1 : -1));
  const protegidas = copias.filter((c) => c.tipo.startsWith('antes-'));
  const comuns = copias.filter((c) => !c.tipo.startsWith('antes-'));
  const manter = new Set([...protegidas.slice(0, 5), ...comuns.slice(0, 10)].map((c) => c.nome));
  if (recente !== undefined) manter.add(recente);
  const limiteDias = somarDias(hoje, -30);
  const limiteMeses = somarDias(hoje, -365);
  const vistos = new Set<string>();
  for (const c of comuns) {
    const dia = c.criadaEm.slice(0, 10);
    const mes = c.criadaEm.slice(0, 7);
    if (dia >= limiteDias && !vistos.has(dia)) manter.add(c.nome);
    if (dia >= limiteMeses && !vistos.has(mes)) manter.add(c.nome);
    vistos.add(dia).add(mes);
  }
  return copias.filter((c) => !manter.has(c.nome)).map((c) => c.nome);
}

/**
 * Disco apertado: o que pode sair, do que faz menos falta para o que faz mais. Nunca entram a mais nova (e a recente),
 * a última guardada antes de restaurar ou atualizar, nem as de datas espaçadas: a última de cada um dos últimos 7 dias, de
 * cada uma das últimas 5 semanas e de cada um dos últimos 12 meses. Nem as de data no futuro: se o relógio errado é o daqui, são as
 * últimas da loja.
 */
export function copiasDispensaveis(nomes: readonly string[], agora: string, recente?: string): string[] {
  const copias = nomes
    .flatMap((nome) => {
      const lido = lerNomeDaCopia(nome);
      return lido && lido.criadaEm <= agora ? [{ nome, ...lido, dia: lido.criadaEm.slice(0, 10) }] : [];
    })
    .sort((a, b) => (a.criadaEm < b.criadaEm ? 1 : -1));
  const comuns = copias.filter((c) => !c.tipo.startsWith('antes-'));
  const manter = new Set([recente, copias[0]?.nome, comuns[0]?.nome, copias.find((c) => c.tipo.startsWith('antes-'))?.nome]);
  const ultimasDoDia = new Set<string>();
  const vistos = new Set<string>();
  const dias = (n: number) => somarDias(agora.slice(0, 10), -n);
  for (const c of comuns) {
    const semana = String(Math.floor(Date.parse(c.dia) / 604_800_000));
    if (!vistos.has(c.dia)) ultimasDoDia.add(c.nome);
    if (c.dia > dias(7) && !vistos.has(c.dia)) manter.add(c.nome);
    if (c.dia > dias(35) && !vistos.has(semana)) manter.add(c.nome);
    if (c.dia > dias(365) && !vistos.has(c.dia.slice(0, 7))) manter.add(c.nome);
    vistos.add(c.dia).add(semana).add(c.dia.slice(0, 7));
  }
  const saem = copias.filter((c) => !manter.has(c.nome)).reverse();
  return [...saem.filter((c) => !ultimasDoDia.has(c.nome)), ...saem.filter((c) => ultimasDoDia.has(c.nome))].map((c) => c.nome);
}

/** Cópias de depois de agora: ou foram feitas com a data errada, ou errado é o relógio de agora. */
export const copiasDoFuturo = (nomes: readonly string[], agora: string) => nomes.filter((n) => (lerNomeDaCopia(n)?.criadaEm ?? '') > agora);

/**
 * Pendrive pequeno: a cópia do dia vale mais que o histórico. A ordem em que saem até ela caber: as dispensáveis e depois as
 * outras, da mais velha para a mais nova (meses, semanas, dias). Com cópia do futuro ali, "dispensável" não quer dizer nada: só a
 * idade conta. Nunca entram a mais nova de todas nem a mais nova até agora.
 */
export function copiasPorFalta(nomes: readonly string[], agora: string): string[] {
  const copias = nomes
    .flatMap((nome) => {
      const lido = lerNomeDaCopia(nome);
      return lido ? [{ nome, criadaEm: lido.criadaEm }] : [];
    })
    .sort((a, b) => (a.criadaEm < b.criadaEm ? -1 : 1));
  const ficam = [copias.at(-1), copias.filter((c) => c.criadaEm <= agora).at(-1)];
  const dispensaveis = copiasDoFuturo(nomes, agora).length > 0 ? [] : copiasDispensaveis(nomes, agora);
  return [...dispensaveis, ...copias.filter((c) => !ficam.includes(c) && !dispensaveis.includes(c.nome)).map((c) => c.nome)];
}
