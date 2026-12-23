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
 * recente é a cópia que acabou de ser feita: fica sempre, mesmo que o relógio tenha voltado e ela pareça a mais velha.
 */
export function copiasParaApagar(nomes: readonly string[], hoje: string, recente?: string): string[] {
  const copias = nomes
    .flatMap((nome) => {
      const lido = lerNomeDaCopia(nome);
      return lido ? [{ nome, ...lido }] : [];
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
