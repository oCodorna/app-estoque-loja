import { describe, expect, it } from 'vitest';
import type { ProdutoCompleto, VariacaoCompleta } from '../modulos/estoque/contrato';
import { tamanhosDaFicha } from './fichas';

const ficha = (minimo: number, variacoes: Partial<VariacaoCompleta>[]) =>
  ({ estoqueMinimo: minimo, variacoes: variacoes.map((v) => ({ ativo: true, tamanhoId: 1, tamanhoNome: 'M', estoqueMinimo: null, ...v })) }) as ProdutoCompleto;

describe('tamanhosDaFicha: quando o tamanho fica âmbar', () => {
  it('soma acima do mínimo com uma cor em falta dá ponto, não âmbar', () => {
    expect(tamanhosDaFicha(ficha(2, [{ disponivel: 9 }, { disponivel: 0 }]))).toEqual([{ nome: 'M', quantidade: 9, baixo: false, faltaEmCor: true }]);
  });
  it('soma abaixo da soma dos mínimos é âmbar, sem o ponto', () => {
    expect(tamanhosDaFicha(ficha(2, [{ disponivel: 3 }, { disponivel: 0 }]))).toEqual([{ nome: 'M', quantidade: 3, baixo: true, faltaEmCor: false }]);
  });
  it('tudo no mínimo ou acima não avisa nada', () => {
    expect(tamanhosDaFicha(ficha(2, [{ disponivel: 2 }, { disponivel: 2 }]))).toEqual([{ nome: 'M', quantidade: 4, baixo: false, faltaEmCor: false }]);
  });
  it('vale o mínimo da própria variação, e a desativada com peça soma sem cobrar mínimo', () => {
    expect(tamanhosDaFicha(ficha(5, [{ disponivel: 1, estoqueMinimo: 1 }, { disponivel: 1, ativo: false }]))).toEqual([
      { nome: 'M', quantidade: 2, baixo: false, faltaEmCor: false },
    ]);
  });
  it('desativada e sem peça não aparece', () => {
    expect(tamanhosDaFicha(ficha(1, [{ disponivel: 0, ativo: false }]))).toEqual([]);
  });
});
