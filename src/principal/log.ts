import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { dirname } from 'node:path';

const LIMITE = 2 * 1024 * 1024;

/** Log de erros em arquivo de texto, com um arquivo antigo guardado. Nunca derruba o programa. */
export function criarLog(caminho: string, agora: () => string) {
  return (onde: string, erro: unknown): void => {
    const texto = erro instanceof Error ? (erro.stack ?? erro.message) : String(erro);
    console.error(`[${onde}]`, texto);
    try {
      mkdirSync(dirname(caminho), { recursive: true });
      if ((statSync(caminho, { throwIfNoEntry: false })?.size ?? 0) > LIMITE) renameSync(caminho, `${caminho}.antigo`);
      appendFileSync(caminho, `${agora()} [${onde}] ${texto}\n`);
    } catch (falha) {
      console.error('Não foi possível gravar o log', falha);
    }
  };
}
