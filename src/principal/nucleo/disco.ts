import { renameSync, rmSync } from 'node:fs';
import { rename, rm } from 'node:fs/promises';

/** Antivírus, OneDrive e o próprio Windows seguram um arquivo por instantes. Somadas, as esperas dão 1,5 s. */
const ESPERAS_MS = [50, 100, 200, 400, 750];
const PRESO = new Set(['EBUSY', 'EPERM', 'EACCES', 'ENOTEMPTY']);
const estaPreso = (erro: unknown) => PRESO.has(String((erro as { code?: unknown } | null)?.code));

/** Repete enquanto o arquivo estiver preso. Outro erro, ou o fim das esperas, sai na hora. */
export async function insistir<T>(fn: () => Promise<T>): Promise<T> {
  for (const espera of ESPERAS_MS) {
    try {
      return await fn();
    } catch (erro) {
      if (!estaPreso(erro)) throw erro;
      await new Promise((ok) => setTimeout(ok, espera));
    }
  }
  return fn();
}

/** Igual, parando o programa enquanto espera: só para a troca do banco, que não pode ficar pela metade. */
export function insistirSync<T>(fn: () => T): T {
  for (const espera of ESPERAS_MS) {
    try {
      return fn();
    } catch (erro) {
      if (!estaPreso(erro)) throw erro;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, espera);
    }
  }
  return fn();
}

export const renomear = (de: string, para: string) => insistir(() => rename(de, para));
export const renomearSync = (de: string, para: string) => {
  insistirSync(() => {
    renameSync(de, para);
  });
};
/** Não reclama se já não existe. */
export const apagar = (caminho: string) => insistir(() => rm(caminho, { force: true }));
export const apagarPasta = (caminho: string) => insistir(() => rm(caminho, { force: true, recursive: true }));
export const apagarSync = (caminho: string) => {
  insistirSync(() => {
    rmSync(caminho, { force: true });
  });
};
