import { createContext, useContext } from 'react';

export const ContextoErros = createContext<{ campo: string; mensagem: string } | null>(null);

/** Mensagem do erro que o processo principal apontou para este campo. */
export function useErroDoCampo(nome: string | undefined): string | null {
  const erro = useContext(ContextoErros);
  return nome !== undefined && erro?.campo === nome ? erro.mensagem : null;
}
