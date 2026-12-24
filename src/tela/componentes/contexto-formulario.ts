import { createContext, useContext } from 'react';

export const ContextoErros = createContext<{ campo: string; mensagem: string } | null>(null);

/** Tentaram salvar com um valor que não dá para entender: os campos com `invalido` mostram a mensagem. */
export const ContextoInvalidos = createContext(false);

/**
 * O primeiro campo com um texto que não é valor ("10,,5"). A tela recebe null dele, igual ao do vazio, e gravaria zero.
 * Abre a parte fechada em que ele estiver e põe o cursor nele. O Formulario já faz isto antes de aoSalvar: só chame
 * onde se grava por outro caminho.
 */
export function irAoValorInvalido(dentro: Element | null | undefined): HTMLInputElement | null {
  const campo = dentro?.querySelector<HTMLInputElement>('input[data-invalido]:not(:disabled)') ?? null;
  for (let e = campo?.parentElement; e; e = e.parentElement) if (e instanceof HTMLDetailsElement) e.open = true;
  campo?.focus();
  return campo;
}

/** O que AcoesDoFormulario precisa saber do Formulario em volta. */
export const ContextoAcoes = createContext<{ salvando: boolean; textoSalvar: string; textoCancelar: string; aoCancelar?: (() => void) | undefined } | null>(
  null,
);

/** Mensagem do erro que o processo principal apontou para este campo. */
export function useErroDoCampo(nome: string | undefined): string | null {
  const erro = useContext(ContextoErros);
  return nome !== undefined && erro?.campo === nome ? erro.mensagem : null;
}
