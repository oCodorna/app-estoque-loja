import { useSyncExternalStore } from 'react';

export type Tema = 'claro' | 'escuro';
const CHAVE = 'tela.tema';

function guardado(): Tema {
  try {
    return localStorage.getItem(CHAVE) === 'escuro' ? 'escuro' : 'claro';
  } catch {
    return 'claro';
  }
}

let atual: Tema = guardado();
const ouvintes = new Set<() => void>();

/** Chamado antes do primeiro desenho, para a tela não piscar no tema errado. */
export function aplicarTema(tema: Tema = atual): void {
  atual = tema;
  document.documentElement.dataset['tema'] = tema;
  try {
    localStorage.setItem(CHAVE, tema);
  } catch {
    // Sem espaço para guardar: vale até fechar o programa.
  }
  for (const o of ouvintes) o();
}

export function useTema(): Tema {
  return useSyncExternalStore(
    (ouvinte) => {
      ouvintes.add(ouvinte);
      return () => ouvintes.delete(ouvinte);
    },
    () => atual,
  );
}
