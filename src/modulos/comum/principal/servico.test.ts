import { expect, it } from 'vitest';
import { criarCliente, criarContextoTeste, criarPeca } from '../../../../testes/apoio';
import { buscarClientes, buscarPecas, listarGrade, pecaPorCodigo } from './servico';

it('acha a peça por palavras em qualquer ordem, sem acento, e por código exato', () => {
  const ctx = criarContextoTeste();
  const id = criarPeca(ctx, { nome: 'Calça jeans', saldo: 2 });
  criarPeca(ctx, { nome: 'Camiseta 100% algodão' });
  expect(buscarPecas(ctx, 'azul CALCA').map((p) => p.variacaoId)).toEqual([id]);
  expect(buscarPecas(ctx, '%').map((p) => p.produtoNome)).toEqual(['Camiseta 100% algodão']);
  expect(buscarPecas(ctx, '')).toHaveLength(2);
  const codigo = buscarPecas(ctx, 'calca')[0]?.codigoBarras ?? '';
  expect(buscarPecas(ctx, codigo)).toMatchObject([{ variacaoId: id, descricao: 'Calça jeans Azul M', disponivel: 2 }]);
  expect(pecaPorCodigo(ctx, '000')).toBeNull();
});

it('acha cliente e devolve a grade em ordem', () => {
  const ctx = criarContextoTeste();
  criarCliente(ctx, 'José da Silva');
  expect(buscarClientes(ctx, 'silva jose')).toMatchObject([{ nome: 'José da Silva', dividaCentavos: 0, creditoCentavos: 0 }]);
  expect(listarGrade(ctx).tamanhos.slice(0, 5).map((t) => t.nome)).toEqual(['Único', 'PP', 'P', 'M', 'G']);
});
