import { useEffect, useRef } from 'react';
import { chamar } from '../../../tela/ponte';
import { codigoDesconhecido, codigoRepetido, useFilaDeLeitura } from '../../../tela/componentes';
import type { Peca } from '../../comum/contrato';

/** Quatro números. Mais que isso num campo de quantidade é engano ou código de barras. */
export const MAXIMO_POR_PECA = 9999;
const DIGITOS_DE_QUANTIDADE = 4;
const DIGITOS_DE_CODIGO = 6;
/** Custo e frete podem ter seis números; oito é o menor código de barras. */
const DIGITOS_DE_CODIGO_NO_DINHEIRO = 8;
/** Pausa maior que esta: a pessoa parou de digitar, e o que vier é outra coisa. */
const PAUSA_MS = 1000;

/** Põe de volta o que havia no campo, avisando o React como se fosse digitado. */
function devolver(campo: HTMLInputElement, valor: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(campo, valor);
  campo.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * Leitor passado com o cursor num campo de número: o código não vira quantidade nem valor, e o Enter dele não grava nada.
 * O campo volta ao que era, a leitura vai para `ler` e o cursor vai para a busca da peça.
 */
export function useLeitorNaQuantidade(ler: (codigo: string) => void): void {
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
      if (!(alvo instanceof HTMLInputElement) || !['numeric', 'decimal'].includes(alvo.inputMode) || alvo.closest('dialog')) {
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
      if (mesma && (e.key === 'Enter' || e.key === 'Tab') && digitos.length >= (dinheiro ? DIGITOS_DE_CODIGO_NO_DINHEIRO : DIGITOS_DE_CODIGO)) {
        e.preventDefault();
        e.stopPropagation();
        if (dinheiro) devolver(alvo, antes);
        document.querySelector<HTMLInputElement>('input[role="combobox"]')?.focus();
        atual.current(digitos);
      }
      campo = null;
    };
    // Na captura: chega antes do Enter que grava o formulário ou anda pela grade.
    window.addEventListener('keydown', ouvir, true);
    return () => {
      window.removeEventListener('keydown', ouvir, true);
    };
  }, []);
}

/** A leitura de uma peça nas telas que usam BuscaPeca: mesmo caminho e mesmas mensagens do campo de busca. */
export function useLerPeca(aoEscolher: (peca: Peca) => void): (codigo: string) => void {
  return useFilaDeLeitura(async (codigo) => {
    const peca = await chamar('comum.pecas.porCodigo', { codigo });
    if (peca) {
      aoEscolher(peca);
      return null;
    }
    const [achada, outra] = (await chamar('comum.pecas.buscar', { texto: codigo, limite: 100 })).filter((p) => p.referencia === codigo);
    if (!achada) return codigoDesconhecido(codigo);
    if (outra) return codigoRepetido(codigo);
    aoEscolher(achada);
    return null;
  });
}
