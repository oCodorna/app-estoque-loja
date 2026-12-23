import { beforeEach, expect, it } from 'vitest';
import { criarContextoTeste, criarPeca, type ContextoTeste } from '../../../../testes/apoio';
import { definirGradeAtiva, listarCores, listarTamanhos, ordenarTamanhos, salvarCor, salvarTamanho } from './grade';
import { salvarItem } from './servico';

let ctx: ContextoTeste;
beforeEach(() => {
  ctx = criarContextoTeste();
});

it('tamanho novo entra no fim e a ordem pode mudar', () => {
  const novo = salvarTamanho(ctx, { id: null, nome: '3 anos' });
  expect(listarTamanhos(ctx, false).at(-1)).toMatchObject({ id: novo, nome: '3 anos', produtos: 0 });
  const ids = listarTamanhos(ctx, true).map((t) => t.id);
  ordenarTamanhos(ctx, [novo, ...ids.filter((i) => i !== novo)]);
  expect(listarTamanhos(ctx, false)[0]?.id).toBe(novo);
  expect(() => {
    ordenarTamanhos(ctx, ids.slice(1));
  }).toThrow(/lista de tamanhos mudou/);
});

it('recusa nome repetido e protege o "Único"', () => {
  expect(() => salvarTamanho(ctx, { id: null, nome: 'gg' })).toThrow('Já existe um tamanho com esse nome.');
  expect(() => salvarCor(ctx, { id: null, nome: 'PRETO', hex: null })).toThrow('Já existe uma cor com esse nome.');
  expect(() => salvarTamanho(ctx, { id: 1, nome: 'Outro' })).toThrow(/não pode mudar/);
  expect(() => {
    definirGradeAtiva(ctx, 'cores', 1, false);
  }).toThrow(/não pode ser desativado/);
  expect(() => salvarItem(ctx, 'colecoes', { id: salvarItem(ctx, 'colecoes', { id: null, nome: 'Verão' }) + 1, nome: 'verao' })).toThrow(
    'Já existe uma coleção com esse nome.',
  );
});

it('cor guarda a amostra, conta produtos e some quando inativa', () => {
  const id = salvarCor(ctx, { id: null, nome: 'Vinho', hex: '#701c2c' });
  criarPeca(ctx, { corId: id });
  expect(listarCores(ctx, false).find((c) => c.id === id)).toMatchObject({ hex: '#701c2c', produtos: 1 });
  definirGradeAtiva(ctx, 'cores', id, false);
  expect(listarCores(ctx, false).some((c) => c.id === id)).toBe(false);
  expect(listarCores(ctx, true).some((c) => c.id === id)).toBe(true);
});
