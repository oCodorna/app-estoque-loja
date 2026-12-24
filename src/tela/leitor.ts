import { useEffect, useRef, type RefObject } from 'react';
import { campoDeNumero, PAUSA_MS } from './leitor-na-quantidade';

/** Onde a pessoa está escrevendo. Caixa de marcar e bolinha de escolher também são `input`, mas não recebem texto. */
const ESCREVENDO =
  'input:not([type="checkbox"], [type="radio"], [type="button"], [type="submit"]), textarea, [contenteditable="true"]';
/** Campo que recebe texto livre ou data, e a busca de cliente. A de peça já sabe ler; o de número é de useLeitorNaQuantidade. */
const TEXTO_LIVRE = 'input:is([type="text"], [type="date"]):not([data-le-codigo]), textarea';

/** Numa lista de escolha, um ou dois números procuram a opção ("3x"); com seis em seguida, é código. */
const DIGITOS_DE_OPCAO = 2;
const DIGITOS_DE_CODIGO = 6;
/**
 * Num texto, telefone e data também têm muitos números: ali só conta o tamanho de um código de peça, na rapidez de um leitor.
 * Acima de 14 não é peça: a chave da nota tem 44.
 */
const CODIGO_NO_TEXTO = /^\d{8,14}$/;
const LEITOR_MS_POR_DIGITO = 80;
/** Os números escritos em seguida num texto vieram do leitor, e não da pessoa. `duracaoMs`: do primeiro número ao Enter. */
export const foiLeitorNoTexto = (digitos: string, duracaoMs: number) =>
  CODIGO_NO_TEXTO.test(digitos) && duracaoMs <= digitos.length * LEITOR_MS_POR_DIGITO;

type CampoComValor = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/** Escreve no campo avisando o React, como se fosse a pessoa. */
export function escreverNoCampo(campo: CampoComValor, valor: string): void {
  if (campo.value === valor) return;
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(campo), 'value')?.set?.call(campo, valor);
  campo.dispatchEvent(new Event(campo instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}

/** Põe o cursor no campo de leitura que está dentro de `lugar`. */
export function focarLeitor(lugar: RefObject<HTMLElement | null>): void {
  lugar.current?.querySelector('input')?.focus();
}

/**
 * Leitor usado com o cursor fora do campo da peça: a leitura vai para ele, em vez de se perder.
 * - Num botão, ou em lugar nenhum depois de fechar uma janela: o cursor muda no primeiro número.
 * - Numa lista de escolha: a escolha volta a ser a de antes, e o código inteiro vai para o campo.
 * - Num texto livre, numa data ou na busca de cliente: o campo volta ao que era, e o Enter do leitor não grava o formulário.
 * Não mexe com quem está digitando nem com janela aberta. Campo de quantidade ou valor: useLeitorNaQuantidade.
 *
 * Uso, uma vez por tela:
 *   const leitor = useLeitorNaTela<HTMLDivElement>();
 *   <div ref={leitor}><BuscaPeca aoEscolher={incluir} /></div>   // vale o primeiro campo de dentro
 *   focarLeitor(leitor);                                         // se a tela quiser pôr o cursor lá
 */
export function useLeitorNaTela<T extends HTMLElement>(): RefObject<T | null> {
  const lugar = useRef<T>(null);
  useEffect(() => {
    let campo: CampoComValor | null = null;
    let antes = '';
    let digitos = '';
    let primeiro = 0;
    let ultimo = -Infinity;
    const mandar = (codigo: string): HTMLInputElement | null => {
      const peca = lugar.current?.querySelector('input') ?? null;
      peca?.focus();
      if (!peca) return null;
      escreverNoCampo(peca, codigo);
      // O resto do código entra no fim, não no começo.
      peca.setSelectionRange(codigo.length, codigo.length);
      return peca;
    };
    const juntar = (alvo: CampoComValor, e: KeyboardEvent) => {
      if (campo !== alvo || e.timeStamp - ultimo >= PAUSA_MS) {
        campo = alvo;
        antes = alvo.value;
        digitos = '';
        primeiro = e.timeStamp;
      }
      ultimo = e.timeStamp;
      digitos += e.key;
    };
    const naLista = (lista: HTMLSelectElement, e: KeyboardEvent) => {
      juntar(lista, e);
      if (digitos.length > DIGITOS_DE_OPCAO) e.preventDefault();
      if (digitos.length < DIGITOS_DE_CODIGO) return;
      // O resto do código e o Enter já caem no campo da peça.
      escreverNoCampo(lista, antes);
      campo = null;
      mandar(digitos);
    };
    const noTexto = (texto: HTMLInputElement | HTMLTextAreaElement, e: KeyboardEvent) => {
      if (campo === texto && foiLeitorNoTexto(digitos, e.timeStamp - primeiro)) {
        e.preventDefault();
        e.stopPropagation();
        escreverNoCampo(texto, antes);
        mandar(digitos)?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      }
      campo = null;
    };
    // Na captura: chega antes do Enter que grava o formulário.
    const noCampo = (e: KeyboardEvent) => {
      if (e.key === 'Shift') return;
      const alvo = e.target;
      const lista = alvo instanceof HTMLSelectElement;
      const texto =
        (alvo instanceof HTMLInputElement || alvo instanceof HTMLTextAreaElement) &&
        alvo.matches(TEXTO_LIVRE) &&
        !campoDeNumero(alvo) &&
        !lugar.current?.contains(alvo);
      if ((!lista && !texto) || document.querySelector('dialog[open]') || e.ctrlKey || e.altKey || e.metaKey) {
        campo = null;
      } else if (/^\d$/.test(e.key)) {
        if (lista) naLista(alvo, e);
        else juntar(alvo, e);
      } else if (!lista && (e.key === 'Enter' || e.key === 'Tab')) {
        noTexto(alvo, e);
      } else {
        campo = null;
      }
    };
    // Ao mudar o foco aqui, no apertar da tecla, a própria tecla já cai no campo: nenhum número do código se perde.
    const foraDosCampos = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !/^[\da-z]$/i.test(e.key) || e.ctrlKey || e.altKey || e.metaKey) return;
      if (document.querySelector('dialog[open]')) return;
      if (e.target instanceof HTMLSelectElement || (e.target instanceof Element && e.target.closest(ESCREVENDO))) return;
      focarLeitor(lugar);
    };
    window.addEventListener('keydown', noCampo, true);
    window.addEventListener('keydown', foraDosCampos);
    return () => {
      window.removeEventListener('keydown', noCampo, true);
      window.removeEventListener('keydown', foraDosCampos);
    };
  }, []);
  return lugar;
}
