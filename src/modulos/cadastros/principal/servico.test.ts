import { beforeEach, describe, expect, it } from 'vitest';
import { criarContextoTeste, type ContextoTeste } from '../../../../testes/apoio';
import { definirAtivo, listarItens, salvarItem } from './servico';

let ctx: ContextoTeste;
beforeEach(() => {
  ctx = criarContextoTeste();
});

describe('categorias e marcas', () => {
  it('cria, renomeia e lista em ordem alfabética sem ligar para acento', () => {
    salvarItem(ctx, 'categorias', { id: null, nome: 'Vestidos' });
    const id = salvarItem(ctx, 'categorias', { id: null, nome: 'Oculos' });
    salvarItem(ctx, 'categorias', { id: null, nome: 'Calças' });
    salvarItem(ctx, 'categorias', { id, nome: 'Óculos' });
    expect(listarItens(ctx, 'categorias', false).map((i) => i.nome)).toEqual(['Calças', 'Óculos', 'Vestidos']);
    expect(listarItens(ctx, 'marcas', false)).toEqual([]);
  });

  it('não aceita nome repetido, mesmo com acento ou maiúscula diferente', () => {
    const id = salvarItem(ctx, 'marcas', { id: null, nome: 'Calção' });
    expect(() => salvarItem(ctx, 'marcas', { id: null, nome: 'CALCAO' })).toThrow('Já existe uma marca com esse nome.');
    expect(salvarItem(ctx, 'marcas', { id, nome: 'CALÇÃO' })).toBe(id);
  });

  it('inativo só aparece quando pedido', () => {
    const id = salvarItem(ctx, 'marcas', { id: null, nome: 'Antiga' });
    definirAtivo(ctx, 'marcas', id, false);
    expect(listarItens(ctx, 'marcas', false)).toEqual([]);
    expect(listarItens(ctx, 'marcas', true)).toEqual([{ id, nome: 'Antiga', ativo: false, produtos: 0 }]);
    expect(() => {
      definirAtivo(ctx, 'marcas', 999, true);
    }).toThrow(/não encontrado/);
  });
});
