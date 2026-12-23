import { beforeEach, expect, it } from 'vitest';
import { criarContextoTeste, type ContextoTeste } from '../../../../testes/apoio';
import type { PedidoRemarcacao } from '../contrato';
import { lerProduto, salvarProduto } from './produtos';
import { aplicarRemarcacao, previaRemarcacao } from './remarcacao';

let ctx: ContextoTeste;
beforeEach(() => {
  ctx = criarContextoTeste();
});
const criar = (preco: number, custo = 2000, precoDoG: number | null = null) =>
  salvarProduto(ctx, {
    nome: `Peça ${preco}`,
    custoCentavos: custo,
    precoCentavos: preco,
    estoqueMinimo: 0,
    variacoes: [
      { corId: 1, tamanhoId: 4 },
      { corId: 1, tamanhoId: 5, precoCentavos: precoDoG },
    ],
  });
const pedido = (produtoIds: number[], partes: Partial<PedidoRemarcacao> = {}): PedidoRemarcacao => ({
  produtoIds,
  modo: 'promocao',
  regra: { tipo: 'percentual', pontos: 2000, sentido: 'desconto' },
  arredondamento: 'final_90',
  ...partes,
});
const aplicar = (p: PedidoRemarcacao) =>
  aplicarRemarcacao(ctx, {
    ...p,
    conferidos: previaRemarcacao(ctx, p).flatMap((l) =>
      l.precoNovoCentavos === null ? [] : [{ produtoId: l.produtoId, precoAtualCentavos: l.precoAtualCentavos, precoNovoCentavos: l.precoNovoCentavos }],
    ),
  });
const precos = (id: number) => lerProduto(ctx, id).variacoes.map((v) => v.precoAtualCentavos);

it('promoção em lote guarda o preço normal, e encerrar volta a ele', () => {
  const ids = [criar(4990), criar(9990)];
  expect(aplicar(pedido(ids))).toBe(2);
  expect(precos(ids[0] ?? 0)).toEqual([3990, 3990]);
  expect(lerProduto(ctx, ids[1] ?? 0)).toMatchObject({ precoCentavos: 9990, precoPromocionalCentavos: 7990 });
  expect(aplicar(pedido(ids, { regra: { tipo: 'encerrar' } }))).toBe(2);
  expect(precos(ids[1] ?? 0)).toEqual([9990, 9990]);
});

it('mudança definitiva acompanha o tamanho com preço próprio e termina a promoção', () => {
  const id = criar(5000, 2000, 6000);
  aplicar(pedido([id], { regra: { tipo: 'preco_fixo', centavos: 4000 } }));
  expect(precos(id)).toEqual([4000, 4000]);
  aplicar(pedido([id], { modo: 'definitivo', arredondamento: 'nenhum', regra: { tipo: 'percentual', pontos: 1000, sentido: 'aumento' } }));
  expect(precos(id)).toEqual([5500, 6600]);
  aplicar(pedido([id], { modo: 'definitivo', regra: { tipo: 'preco_fixo', centavos: 7000 } }));
  expect(precos(id)).toEqual([7000, 7000]);
});

it('a prévia avisa preço abaixo do custo e deixa de fora o que não muda', () => {
  const [barata, outra, comTamanho] = [criar(2100), criar(1000, 500), criar(5000, 100, 3000)];
  const regra = { tipo: 'valor', centavos: 1000, sentido: 'desconto' } as const;
  const linhas = previaRemarcacao(ctx, pedido([barata, outra, comTamanho], { regra, arredondamento: 'nenhum' }));
  const por = (id: number) => linhas.find((l) => l.produtoId === id);
  expect(por(barata)).toMatchObject({ precoNovoCentavos: 1100 });
  expect(por(barata)?.aviso).toMatch(/Abaixo do custo/);
  expect(por(outra)).toMatchObject({ precoNovoCentavos: null, aviso: 'O desconto é maior que o preço.' });
  expect(por(comTamanho)?.precoNovoCentavos).toBeNull();
  expect(por(comTamanho)?.aviso).toMatch(/Tem tamanho que já custa/);
});

it('recusa aumento em promoção, lista vazia, nada para mudar e preço que mudou depois da prévia', () => {
  const id = criar(5000);
  expect(() => previaRemarcacao(ctx, pedido([]))).toThrow(/pelo menos um produto/);
  expect(() => previaRemarcacao(ctx, pedido([id], { regra: { tipo: 'valor', centavos: 100, sentido: 'aumento' } }))).toThrow(/só pode baixar/);
  expect(() => aplicar(pedido([id], { regra: { tipo: 'encerrar' } }))).toThrow(/Nenhum preço muda/);
  const conferidos = [{ produtoId: id, precoAtualCentavos: 4900, precoNovoCentavos: 3990 }];
  expect(() => aplicarRemarcacao(ctx, { ...pedido([id]), conferidos })).toThrow(/mudou depois da prévia/);
  expect(precos(id)).toEqual([5000, 5000]);
});
