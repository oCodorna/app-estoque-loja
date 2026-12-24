import { useEffect, useRef, type RefObject } from 'react';

/** Onde a pessoa está escrevendo. Caixa de marcar e bolinha de escolher também são `input`, mas não recebem texto. */
const ESCREVENDO =
  'input:not([type="checkbox"], [type="radio"], [type="button"], [type="submit"]), select, textarea, [contenteditable="true"]';

/** Põe o cursor no campo de leitura que está dentro de `lugar`. */
export function focarLeitor(lugar: RefObject<HTMLElement | null>): void {
  lugar.current?.querySelector('input')?.focus();
}

/**
 * Leitor usado com o cursor fora dos campos (num botão, ou em lugar nenhum depois de fechar uma janela): a leitura vai
 * para o campo da peça, em vez de se perder. Não mexe com quem está digitando num campo nem com janela aberta.
 *
 * Uso, uma vez por tela:
 *   const leitor = useLeitorNaTela<HTMLDivElement>();
 *   <div ref={leitor}><BuscaPeca aoEscolher={incluir} /></div>   // vale o primeiro campo de dentro
 *   focarLeitor(leitor);                                         // se a tela quiser pôr o cursor lá
 */
export function useLeitorNaTela<T extends HTMLElement>(): RefObject<T | null> {
  const lugar = useRef<T>(null);
  useEffect(() => {
    // Ao mudar o foco aqui, no apertar da tecla, a própria tecla já cai no campo: nenhum número do código se perde.
    const ouvir = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !/^[\da-z]$/i.test(e.key) || e.ctrlKey || e.altKey || e.metaKey) return;
      if (document.querySelector('dialog[open]')) return;
      if (e.target instanceof Element && e.target.closest(ESCREVENDO)) return;
      focarLeitor(lugar);
    };
    window.addEventListener('keydown', ouvir);
    return () => {
      window.removeEventListener('keydown', ouvir);
    };
  }, []);
  return lugar;
}
