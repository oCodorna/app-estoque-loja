import { useEffect, useRef } from 'react';

/** Mesmo jeito do módulo Estoque: quatro números bastam para quantidade; a partir de seis é código. */
const DIGITOS_DE_QUANTIDADE = 4;
const DIGITOS_DE_CODIGO = 6;
/** Valor e desconto podem ter seis números; oito é o menor código de barras. */
const DIGITOS_DE_CODIGO_NO_DINHEIRO = 8;
/** Pausa maior que esta: a pessoa parou de digitar, e o que vier é outra coisa. */
export const PAUSA_MS = 1000;

/** Campo de quantidade ou de valor. Data, telefone e nome não entram: neles, muitos números seguidos são normais. */
export const campoDeNumero = (alvo: EventTarget | null): alvo is HTMLInputElement =>
  alvo instanceof HTMLInputElement && ['numeric', 'decimal'].includes(alvo.inputMode);
export const minimoDoCodigo = (campo: HTMLInputElement) =>
  campo.inputMode === 'decimal' ? DIGITOS_DE_CODIGO_NO_DINHEIRO : DIGITOS_DE_CODIGO;

/** Põe de volta o que havia no campo, avisando o React como se fosse digitado. */
function devolver(campo: HTMLInputElement, valor: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(campo, valor);
  campo.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * Leitor passado com o cursor num campo de número: o código não vira quantidade nem valor, e o Enter dele não grava nada.
 * O campo volta ao que era e o código vai para `ler`. `onde`: os campos da tela ou os da janela aberta por cima.
 */
export function useLeitorNaQuantidade(ler: (codigo: string) => void, onde: 'tela' | 'janela' = 'tela'): void {
  const atual = useRef(ler);
  useEffect(() => {
    atual.current = ler;
  });
  useEffect(() => {
    let campo: HTMLInputElement | null = null;
    let antes = '';
    let digitos = '';
    let ultimo = -Infinity;
    const ouvir = (e: KeyboardEvent) => {
      const alvo = e.target;
      if (!campoDeNumero(alvo) || (alvo.closest('dialog') !== null) !== (onde === 'janela')) {
        campo = null;
        return;
      }
      const dinheiro = alvo.inputMode === 'decimal';
      const mesma = campo === alvo && e.timeStamp - ultimo < PAUSA_MS;
      ultimo = e.timeStamp;
      if (/^\d$/.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey) {
        if (!mesma) {
          campo = alvo;
          antes = alvo.value;
          digitos = '';
        }
        digitos += e.key;
        if (dinheiro) return;
        if (digitos.length > DIGITOS_DE_QUANTIDADE) e.preventDefault();
        if (digitos.length === DIGITOS_DE_CODIGO) devolver(alvo, antes);
        return;
      }
      if (e.key === 'Shift') return;
      if (mesma && (e.key === 'Enter' || e.key === 'Tab') && digitos.length >= minimoDoCodigo(alvo)) {
        e.preventDefault();
        e.stopPropagation();
        if (dinheiro) devolver(alvo, antes);
        atual.current(digitos);
      }
      campo = null;
    };
    // Na captura: chega antes do Enter que grava o formulário ou anda pela grade.
    window.addEventListener('keydown', ouvir, true);
    return () => {
      window.removeEventListener('keydown', ouvir, true);
    };
  }, [onde]);
}
