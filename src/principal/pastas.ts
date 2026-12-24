import { join } from 'node:path';

/** O pedaço do `app` do Electron que interessa aqui. */
interface AppDoElectron {
  isPackaged: boolean;
  getPath(nome: 'userData' | 'documents'): string;
  getAppPath(): string;
}

export interface Pastas {
  dados: string;
  /** null = o Windows não achou Documentos (a pasta foi movida para um disco que não está mais lá). */
  backup: string | null;
  /** Por que Documentos não foi achada, para o registro de erros. */
  falha: unknown;
}

/** Em desenvolvimento os dados ficam em .dados-dev (ou LOJA_DADOS_DIR), nunca na pasta do programa instalado. */
export function acharPastas(app: AppDoElectron, pastaDeTeste = process.env['LOJA_DADOS_DIR']): Pastas {
  if (!app.isPackaged) {
    const raiz = pastaDeTeste ?? join(app.getAppPath(), '.dados-dev');
    return { dados: raiz, backup: join(raiz, 'backups'), falha: null };
  }
  const dados = join(app.getPath('userData'), 'dados');
  try {
    return { dados, backup: join(app.getPath('documents'), 'Backup do Estoque'), falha: null };
  } catch (falha) {
    return { dados, backup: null, falha };
  }
}

/** A janela nunca exige mais espaço que a tela tem: notebook de 1366x768 com o Windows em 125% ou 150%. */
export function tamanhoMinimo(areaUtil: { width: number; height: number }): [largura: number, altura: number] {
  return [Math.min(960, areaUtil.width), Math.min(640, areaUtil.height)];
}
