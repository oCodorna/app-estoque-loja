import { contextBridge, ipcRenderer } from 'electron';
import { CANAL_EVENTO, CANAL_OPERACAO, type Ponte } from '../compartilhado/ponte';

const ponte: Ponte = {
  chamar: (nome, entrada) => ipcRenderer.invoke(CANAL_OPERACAO, nome, entrada),
  ouvir: (evento, aoReceber) => {
    const ouvinte = (_e: unknown, nome: string, dados: Parameters<typeof aoReceber>[0]) => {
      if (nome === evento) aoReceber(dados);
    };
    ipcRenderer.on(CANAL_EVENTO, ouvinte);
    return () => {
      ipcRenderer.removeListener(CANAL_EVENTO, ouvinte);
    };
  },
};

contextBridge.exposeInMainWorld('loja', ponte);
