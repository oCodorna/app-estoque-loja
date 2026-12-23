/**
 * ÚNICO arquivo que conhece o driver do SQLite (better-sqlite3).
 * Para trocar o driver (por exemplo, num Electron 22 para Windows 7/8), mexa só aqui e no package.json.
 */
import SQLite from 'better-sqlite3';
import { normalizar } from '../../compartilhado/texto';

export type ValorSql = string | number | bigint | null | Uint8Array;
export type Parametros = readonly ValorSql[] | Readonly<Record<string, ValorSql>>;

export interface Banco {
  readonly caminho: string;
  readonly aberto: boolean;
  /** Todas as linhas. Parâmetros: lista para "?" ou objeto para ":nome". */
  todos<T>(sql: string, parametros?: Parametros): T[];
  /** Primeira linha, ou undefined. */
  um<T>(sql: string, parametros?: Parametros): T | undefined;
  /** Primeira coluna da primeira linha. Use quando a consulta sempre devolve linha (COUNT, SUM...). */
  valor<T>(sql: string, parametros?: Parametros): T;
  /** INSERT, UPDATE ou DELETE. */
  executar(sql: string, parametros?: Parametros): { alteradas: number; id: number };
  /** Vários comandos de uma vez, sem parâmetros. Para migrações. */
  script(sql: string): void;
  /**
   * Tudo ou nada. Se já houver transação aberta, vira um ponto de retorno dentro dela, então
   * serviços podem chamar uns aos outros. A função não pode ser async.
   */
  transacao<T>(funcao: () => T): T;
  pragma(texto: string): unknown;
  /** Cópia consistente pela API de backup do SQLite, segura com o banco em uso. */
  copiarPara(destino: string): Promise<void>;
  fechar(): void;
}

export interface ErroSqlite {
  codigo: string;
  mensagem: string;
}

export function comoErroSqlite(erro: unknown): ErroSqlite | null {
  return erro instanceof SQLite.SqliteError ? { codigo: erro.code, mensagem: erro.message } : null;
}

export function abrirBanco(caminho: string, opcoes: { somenteLeitura?: boolean } = {}): Banco {
  const somenteLeitura = opcoes.somenteLeitura ?? false;
  const db = new SQLite(caminho, { readonly: somenteLeitura, fileMustExist: somenteLeitura });
  try {
    db.pragma('busy_timeout = 5000');
    if (!somenteLeitura) {
      db.pragma('journal_mode = WAL');
      // FULL: venda confirmada não se perde nem se faltar luz logo depois.
      db.pragma('synchronous = FULL');
    }
    db.pragma('foreign_keys = ON');
    // Uso em consultas de busca: WHERE normalizar(nome) LIKE ... Não usar em índice, gatilho ou view.
    db.function('normalizar', { deterministic: true }, (texto: unknown) =>
      texto === null ? null : normalizar(String(texto)),
    );
  } catch (erro) {
    db.close();
    throw erro;
  }

  const comandos = new Map<string, SQLite.Statement<unknown[]>>();
  const preparar = (sql: string) => {
    let comando = comandos.get(sql);
    if (!comando) {
      comando = db.prepare<unknown[]>(sql);
      if (comandos.size > 500) comandos.clear();
      comandos.set(sql, comando);
    }
    return comando;
  };
  const args = (parametros?: Parametros): unknown[] =>
    parametros === undefined ? [] : Array.isArray(parametros) ? [...parametros] : [parametros];

  return {
    caminho,
    get aberto() {
      return db.open;
    },
    todos: <T>(sql: string, p?: Parametros) => preparar(sql).all(...args(p)) as T[],
    um: <T>(sql: string, p?: Parametros) => preparar(sql).get(...args(p)) as T | undefined,
    valor: <T>(sql: string, p?: Parametros) => {
      const linha = preparar(sql).get(...args(p)) as Record<string, unknown> | undefined;
      return (linha ? Object.values(linha)[0] : undefined) as T;
    },
    executar: (sql, p) => {
      const r = preparar(sql).run(...args(p));
      return { alteradas: r.changes, id: Number(r.lastInsertRowid) };
    },
    script: (sql) => {
      db.exec(sql);
    },
    transacao: <T>(funcao: () => T): T => db.transaction(funcao).immediate() as T,
    pragma: (texto) => db.pragma(texto, { simple: true }),
    copiarPara: async (destino) => {
      await db.backup(destino);
    },
    fechar: () => {
      comandos.clear();
      db.close();
    },
  };
}
