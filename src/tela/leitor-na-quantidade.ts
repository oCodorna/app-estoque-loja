import { useEffect, useRef } from 'react';
import { ean13Valido } from '../compartilhado/codigo-barras';
import { useAvisos } from './componentes';

/** Quatro números bastam para quantidade; a partir de seis é código. */
const DIGITOS_DE_QUANTIDADE = 4;
const DIGITOS_DE_CODIGO = 6;
/** Valor e desconto podem ter seis números; oito é o menor código de barras. */
const DIGITOS_DE_CODIGO_NO_DINHEIRO = 8;
/** Pausa maior que esta: a pessoa parou de digitar, e o que vier é outra coisa. */
export const PAUSA_MS = 1000;
/** Ninguém digita um número e aperta o leitor em menos tempo que isto. */
const DA_MAO_AO_LEITOR_MS = 50;
const EAN13 = 13;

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

interface Tecla {
  digito: string;
  hora: number;
  /** O que havia no campo antes desta tecla. */
  campo: string;
}

/**
 * Onde o código começa, quando a pessoa digitou um número e passou o leitor em seguida. Só separa com certeza: os 13 últimos
 * formam um código de barras e houve uma pausa antes deles, bem maior que as do leitor. Sem a pausa pode ser um código comprido,
 * que uma vez em dez termina parecido com um EAN-13. Sem certeza: null.
 */
function comecoDoCodigo(teclas: readonly Tecla[], maximoDigitado: number): number | null {
  const comeco = teclas.length - EAN13;
  if (comeco < 1 || comeco > maximoDigitado) return null;
  const codigo = teclas.slice(comeco);
  if (!ean13Valido(codigo.map((t) => t.digito).join(''))) return null;
  const pausa = (i: number) => (teclas[i]?.hora ?? 0) - (teclas[i - 1]?.hora ?? 0);
  const maiorDoLeitor = Math.max(...codigo.slice(1).map((_, i) => pausa(comeco + 1 + i)));
  return pausa(comeco) >= Math.max(DA_MAO_AO_LEITOR_MS, 2 * maiorDoLeitor) ? comeco : null;
}

/** EAN-13, UPC-A ou EAN-8 lido sozinho: não havia número digitado na frente. */
const soOCodigo = (digitos: string) => [8, 12, EAN13].includes(digitos.length) && ean13Valido(digitos.padStart(EAN13, '0'));

/**
 * Leitor passado com o cursor num campo de número: o código não vira quantidade nem valor, e o Enter dele não grava nada.
 * O campo volta ao que era e o código vai para `ler`. Número digitado logo antes da leitura fica no campo; quando não dá para
 * separar os dois, um aviso conta que o campo voltou. `onde`: os campos da tela ou os da janela aberta por cima.
 */
export function useLeitorNaQuantidade(ler: (codigo: string) => void, onde: 'tela' | 'janela' = 'tela'): void {
  const avisos = useAvisos();
  const atual = useRef(ler);
  useEffect(() => {
    atual.current = ler;
  });
  useEffect(() => {
    let campo: HTMLInputElement | null = null;
    let teclas: Tecla[] = [];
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
          teclas = [];
        }
        teclas.push({ digito: e.key, hora: e.timeStamp, campo: alvo.value });
        if (dinheiro) return;
        if (teclas.length > DIGITOS_DE_QUANTIDADE) e.preventDefault();
        if (teclas.length === DIGITOS_DE_CODIGO) devolver(alvo, teclas[0]?.campo ?? '');
        return;
      }
      if (e.key === 'Shift') return;
      if (mesma && (e.key === 'Enter' || e.key === 'Tab') && teclas.length >= minimoDoCodigo(alvo)) {
        e.preventDefault();
        e.stopPropagation();
        const comeco = comecoDoCodigo(teclas, dinheiro ? DIGITOS_DE_CODIGO_NO_DINHEIRO - 1 : DIGITOS_DE_QUANTIDADE);
        const valor = teclas[comeco ?? 0]?.campo ?? '';
        const lido = teclas.slice(comeco ?? 0).map((t) => t.digito).join('');
        if (alvo.value !== valor) devolver(alvo, valor);
        if (comeco === null && !soOCodigo(lido)) {
          const oque = dinheiro ? 'O valor' : 'A quantidade';
          avisos.erro(`${oque} voltou a ${valor === '' ? 'ficar em branco' : `ser ${valor}`}. Se você tinha digitado outro número, digite de novo.`);
        }
        atual.current(lido);
      }
      campo = null;
    };
    // Na captura: chega antes do Enter que grava o formulário ou anda pela grade.
    window.addEventListener('keydown', ouvir, true);
    return () => {
      window.removeEventListener('keydown', ouvir, true);
    };
  }, [onde, avisos]);
}
