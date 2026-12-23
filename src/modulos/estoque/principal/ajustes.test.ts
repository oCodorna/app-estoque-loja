import { expect, it } from 'vitest';
import { criarContextoTeste, criarPeca } from '../../../../testes/apoio';
import { pecaPorCodigo } from '../../comum/principal/servico';
import { desfazerAjuste, listarAjustes, registrarAjuste } from './ajustes';
import { definirProdutoAtivo } from './produtos';

it('N2: desfazer o ajuste que zerou a peça reativa o produto desativado depois', () => {
  const ctx = criarContextoTeste();
  const peca = criarPeca(ctx, { nome: 'Saia', saldo: 1 });
  const { codigo, produto } = ctx.banco.um<{ codigo: string; produto: number }>(
    'SELECT codigo_barras AS codigo, produto_id AS produto FROM variacoes WHERE id = ?',
    [peca],
  ) ?? { codigo: '', produto: 0 };
  registrarAjuste(ctx, { motivo: 'perda', sentido: 'saida', itens: [{ variacaoId: peca, quantidade: 1 }] });
  definirProdutoAtivo(ctx, produto, false);
  expect(pecaPorCodigo(ctx, codigo)).toBeNull();
  const ajuste = listarAjustes(ctx, '2026-12-01', '2026-12-31')[0]?.id ?? 0;
  expect(desfazerAjuste(ctx, ajuste, 'Achei a peça')).toEqual({ reativados: ['Saia'] });
  expect(pecaPorCodigo(ctx, codigo)).toMatchObject({ variacaoId: peca, disponivel: 1 });
});
