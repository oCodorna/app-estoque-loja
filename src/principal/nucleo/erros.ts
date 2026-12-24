import { ZodError } from 'zod';
import type { CodigoErro, ErroApp } from '../../compartilhado/resultado';
import { comoErroSqlite } from '../banco/driver';

/** Erro esperado, com mensagem que o lojista entende. Todo serviço lança este. */
export class ErroNegocio extends Error {
  override readonly name = 'ErroNegocio';
  constructor(
    mensagem: string,
    readonly codigo: CodigoErro = 'validacao',
    readonly campo?: string,
  ) {
    super(mensagem);
  }
}

const SEM_PERMISSAO =
  'O Windows não deixou gravar nessa pasta. Escolha outra pasta, ou libere o programa no "Acesso controlado a pastas" do Windows.';
const ERRO_DISCO: Record<string, string> = {
  ENOSPC: 'Não há espaço livre no disco. Apague arquivos que não usa e tente de novo.',
  EACCES: SEM_PERMISSAO,
  EPERM: SEM_PERMISSAO,
  EROFS: 'Essa pasta é somente leitura. Escolha outra pasta.',
  ENOENT: 'Pasta ou arquivo não encontrado. Se for um pendrive, confira se está conectado.',
  EIO: 'Falha ao ler ou gravar no disco. Se for um pendrive, tire e coloque de novo.',
  // Leitor de cartão vazio ou pendrive com defeito: o Node não tem nome para o erro do Windows.
  UNKNOWN: 'O Windows não conseguiu usar esse lugar. Se for um pendrive, tire, coloque de novo e tente outra vez.',
  EBUSY: 'O arquivo está sendo usado por outro programa. Feche o outro programa e tente de novo.',
};

/** Diz se o erro é defeito nosso (vai para o arquivo de log) ou situação esperada. */
export function traduzirErro(erro: unknown): ErroApp {
  if (erro instanceof ErroNegocio) {
    return { codigo: erro.codigo, mensagem: erro.message, ...(erro.campo ? { campo: erro.campo } : {}) };
  }
  if (erro instanceof ZodError) {
    const primeiro = erro.issues[0];
    const campo = primeiro?.path.join('.');
    return { codigo: 'validacao', mensagem: primeiro?.message ?? 'Dados inválidos.', ...(campo ? { campo } : {}) };
  }
  const sqlite = comoErroSqlite(erro);
  if (sqlite) return traduzirSqlite(sqlite.codigo, sqlite.mensagem);
  const codigoDisco = (erro as { code?: unknown } | null)?.code;
  if (typeof codigoDisco === 'string' && ERRO_DISCO[codigoDisco]) {
    return { codigo: 'disco', mensagem: ERRO_DISCO[codigoDisco] };
  }
  return {
    codigo: 'interno',
    mensagem: 'Algo deu errado no programa. Antes de repetir, confira se a última ação foi gravada. Se continuar, avise o suporte.',
  };
}

function traduzirSqlite(codigo: string, mensagem: string): ErroApp {
  // Gatilhos do banco já trazem a mensagem em português.
  if (codigo === 'SQLITE_CONSTRAINT_TRIGGER') return { codigo: 'conflito', mensagem };
  if (codigo === 'SQLITE_CONSTRAINT_UNIQUE' || codigo === 'SQLITE_CONSTRAINT_PRIMARYKEY') {
    return { codigo: 'conflito', mensagem: 'Já existe um cadastro com esses dados.' };
  }
  if (codigo === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
    return { codigo: 'conflito', mensagem: 'Este cadastro está em uso, ou depende de outro que não existe mais.' };
  }
  if (codigo.startsWith('SQLITE_FULL')) {
    return { codigo: 'disco', mensagem: ERRO_DISCO.ENOSPC ?? '' };
  }
  if (codigo.startsWith('SQLITE_CORRUPT') || codigo.startsWith('SQLITE_NOTADB')) {
    return { codigo: 'disco', mensagem: 'O arquivo de dados está danificado. Restaure uma cópia de segurança.' };
  }
  if (/^SQLITE_(IOERR|READONLY|CANTOPEN|BUSY|LOCKED)/.test(codigo)) {
    return { codigo: 'disco', mensagem: 'Não foi possível gravar os dados no disco. Tente de novo.' };
  }
  return {
    codigo: 'interno',
    mensagem: 'Os dados não passaram na conferência e nada foi gravado. Se continuar, avise o suporte.',
  };
}
