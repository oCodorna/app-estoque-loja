import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import type { ProdutoCompleto, VariacaoCompleta } from '../modulos/estoque/contrato';
import type { TamanhoNaRegua } from './componentes/Peca';
import { chamar } from './ponte';

/**
 * Foto, cores e tamanhos de um produto, para listas que só recebem o resumo dele. Mostra o que já tinha e busca de novo
 * a cada vez que a linha aparece. Sem resposta, a tela fica com o desenho da peça: nada depende disto para funcionar.
 */
const fichas = new Map<number, ProdutoCompleto>();
const ouvintes = new Set<() => void>();
const espera: number[] = [];
/** Na fila ou a caminho: duas partes da mesma linha pedem uma vez só. */
const pedidos = new Set<number>();
let ocupados = 0;
const AO_MESMO_TEMPO = 3;

function andar(): void {
  while (ocupados < AO_MESMO_TEMPO) {
    const id = espera.shift();
    if (id === undefined) return;
    ocupados += 1;
    chamar('estoque.produtos.ler', { id })
      .then(
        (produto) => {
          fichas.set(id, produto);
          for (const o of ouvintes) o();
        },
        () => undefined,
      )
      .finally(() => {
        ocupados -= 1;
        pedidos.delete(id);
        andar();
      });
  }
}

export function useFicha(id: number, visivel = true): ProdutoCompleto | undefined {
  useEffect(() => {
    if (!visivel || pedidos.has(id)) return;
    pedidos.add(id);
    espera.push(id);
    andar();
  }, [id, visivel]);
  return useSyncExternalStore(
    (ouvinte) => {
      ouvintes.add(ouvinte);
      return () => ouvintes.delete(ouvinte);
    },
    () => fichas.get(id),
  );
}

/** Verdadeiro depois que o elemento entra na parte visível: lista comprida não busca tudo de uma vez. */
export function useApareceu<T extends Element>(): [RefObject<T | null>, boolean] {
  const alvo = useRef<T>(null);
  const [apareceu, setApareceu] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (apareceu || !alvo.current) return;
    const olho = new IntersectionObserver((vistos) => {
      if (vistos.some((v) => v.isIntersecting)) setApareceu(true);
    });
    olho.observe(alvo.current);
    return () => {
      olho.disconnect();
    };
  }, [apareceu]);
  return [alvo, apareceu];
}

const usadas = (variacoes: readonly VariacaoCompleta[]) => variacoes.filter((v) => v.ativo || v.disponivel !== 0);

export function coresDaFicha(ficha: ProdutoCompleto): { nome: string; hex: string | null }[] {
  return [...new Map(usadas(ficha.variacoes).map((v) => [v.corId, { nome: v.corNome, hex: v.corHex }])).values()];
}

/** Soma as cores: quantas peças há de cada tamanho, e se a soma chega à soma dos mínimos. */
export function tamanhosDaFicha(ficha: ProdutoCompleto): TamanhoNaRegua[] {
  const variacoes = usadas(ficha.variacoes);
  // Variação desativada que ainda tem peça conta no saldo, mas ninguém vai repor.
  const minimo = (v: VariacaoCompleta) => (v.ativo ? (v.estoqueMinimo ?? ficha.estoqueMinimo) : 0);
  return [...new Map(variacoes.map((v) => [v.tamanhoId, v.tamanhoNome]))].map(([id, nome]) => {
    const deste = variacoes.filter((v) => v.tamanhoId === id);
    const quantidade = deste.reduce((s, v) => s + v.disponivel, 0);
    const baixo = quantidade < deste.reduce((s, v) => s + minimo(v), 0);
    return { nome, quantidade, baixo, faltaEmCor: !baixo && deste.some((v) => v.disponivel < minimo(v)) };
  });
}
