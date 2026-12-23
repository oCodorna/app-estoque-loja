import type { Banco } from './driver';
import { ErroNegocio } from '../nucleo/erros';

export interface Migracao {
  /**
   * Número único em todo o programa. Faixas: 1–99 base, 100–199 estoque, 200–299 vendas,
   * 300–399 rotinas, 400–499 relatórios, 500+ depois da primeira entrega (sequência única).
   */
  numero: number;
  nome: string;
  /** SQL puro ou função. Roda dentro de transação, com as chaves estrangeiras conferidas no fim. */
  aplicar: string | ((banco: Banco) => void);
}

/** Marca no cabeçalho do arquivo que diz "este banco é do nosso programa" ("LOJA" em hexadecimal). */
export const ID_APLICACAO = 0x4c4f4a41;

const CRIAR_CONTROLE = `
  CREATE TABLE IF NOT EXISTS migracoes (
    numero INTEGER PRIMARY KEY,
    nome TEXT NOT NULL,
    aplicada_em TEXT NOT NULL
  ) STRICT`;

function ordenar(migracoes: readonly Migracao[]): Migracao[] {
  const ordenadas = [...migracoes].sort((a, b) => a.numero - b.numero);
  ordenadas.forEach((m, i) => {
    if (ordenadas[i - 1]?.numero === m.numero) {
      throw new Error(`Migração ${m.numero} repetida: "${ordenadas[i - 1]?.nome}" e "${m.nome}".`);
    }
  });
  return ordenadas;
}

export function migracoesAplicadas(banco: Banco): number[] {
  const existe = banco.valor<number>("SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='migracoes'");
  if (!existe) return [];
  return banco.todos<{ numero: number }>('SELECT numero FROM migracoes ORDER BY numero').map((m) => m.numero);
}

export function migracoesPendentes(banco: Banco, migracoes: readonly Migracao[]): Migracao[] {
  const aplicadas = new Set(migracoesAplicadas(banco));
  return ordenar(migracoes).filter((m) => !aplicadas.has(m.numero));
}

/** Recusa banco gravado por uma versão mais nova do programa: abrir com a antiga estragaria os dados. */
export function exigirVersaoConhecida(banco: Banco, migracoes: readonly Migracao[]): void {
  const conhecidas = new Set(migracoes.map((m) => m.numero));
  if (migracoesAplicadas(banco).some((n) => !conhecidas.has(n))) {
    throw new ErroNegocio(
      'Estes dados foram gravados por uma versão mais nova do programa. Instale a versão mais recente e tente de novo.',
      'conflito',
    );
  }
}

/**
 * Aplica o que falta, cada migração na própria transação. Se uma falhar, ela é desfeita por inteiro
 * e o banco fica como estava antes dela.
 */
export function migrar(banco: Banco, migracoes: readonly Migracao[], agora: () => string): number[] {
  exigirVersaoConhecida(banco, migracoes);
  const pendentes = migracoesPendentes(banco, migracoes);
  if (pendentes.length === 0) return [];
  banco.pragma(`application_id = ${ID_APLICACAO}`);
  banco.script(CRIAR_CONTROLE);
  // Desligadas para permitir recriar tabela; a conferência abaixo garante que nada ficou solto.
  banco.pragma('foreign_keys = OFF');
  try {
    for (const m of pendentes) {
      banco.transacao(() => {
        if (typeof m.aplicar === 'string') banco.script(m.aplicar);
        else m.aplicar(banco);
        const soltas = banco.todos('PRAGMA foreign_key_check');
        if (soltas.length > 0) throw new Error(`Migração ${m.numero} deixou ${soltas.length} referência(s) quebrada(s).`);
        banco.executar('INSERT INTO migracoes (numero, nome, aplicada_em) VALUES (?, ?, ?)', [m.numero, m.nome, agora()]);
      });
    }
  } finally {
    banco.pragma('foreign_keys = ON');
  }
  return pendentes.map((m) => m.numero);
}
