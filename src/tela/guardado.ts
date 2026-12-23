import { useCallback, useEffect, useState } from 'react';
import type { Peca } from '../modulos/comum/contrato';
import { chamar } from './ponte';

// Memória de tela: sobrevive à troca de tela, não ao fechamento do programa.
const memoria = new Map<string, unknown>();

/** useState que lembra o valor quando a pessoa sai da tela e volta. Depois de gravar, chame esquecer(). */
export function useGuardado<T>(chave: string, inicial: T): [T, (mudanca: T | ((antes: T) => T)) => void] {
  const [valor, setValor] = useState<T>(() => (memoria.has(chave) ? (memoria.get(chave) as T) : inicial));
  const mudar = useCallback(
    (mudanca: T | ((antes: T) => T)) => {
      setValor((antes) => {
        const novo = typeof mudanca === 'function' ? (mudanca as (a: T) => T)(antes) : mudanca;
        memoria.set(chave, novo);
        return novo;
      });
    },
    [chave],
  );
  return [valor, mudar];
}
export const esquecer = (chave: string) => memoria.delete(chave);
/** Para os testes: cada um começa como o programa recém-aberto. */
export const esquecerTudo = () => {
  memoria.clear();
};

/** Ao voltar para uma lista guardada, traz o preço e o saldo de agora. aoAtualizar precisa ser estável (useCallback). */
export function usePecasDeAgora(pecas: readonly Peca[], aoAtualizar: (peca: Peca) => void): void {
  const [aoAbrir] = useState(() => pecas.map((p) => p.codigoBarras));
  useEffect(() => {
    let vale = true;
    for (const codigo of aoAbrir) {
      chamar('comum.pecas.porCodigo', { codigo }).then(
        (peca) => {
          if (vale && peca) aoAtualizar(peca);
        },
        () => undefined, // fica o que estava na tela; ao gravar, o serviço confere de novo
      );
    }
    return () => {
      vale = false;
    };
  }, [aoAbrir, aoAtualizar]);
}
