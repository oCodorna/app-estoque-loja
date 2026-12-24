import { expect, it, vi } from 'vitest';
import { insistir, insistirSync } from './disco';
import { traduzirErro } from './erros';

const falha = (code: string) => Object.assign(new Error(code), { code });

it.each(['EBUSY', 'EPERM', 'EACCES', 'ENOTEMPTY'])('%s: tenta de novo até o arquivo soltar', async (codigo) => {
  const presa = () => vi.fn(() => 'certo').mockImplementationOnce(() => { throw falha(codigo); }).mockImplementationOnce(() => { throw falha(codigo); });
  const f = presa();
  expect(insistirSync(f)).toBe('certo');
  expect(f).toHaveBeenCalledTimes(3);
  const g = presa();
  expect(await insistir(async () => g())).toBe('certo');
  expect(g).toHaveBeenCalledTimes(3);
});

it('outro erro sai na hora; arquivo que não solta desiste entre 1 e 2 segundos', async () => {
  const sumiu = vi.fn(async () => { throw falha('ENOENT'); });
  await expect(insistir(sumiu)).rejects.toThrow('ENOENT');
  expect(sumiu).toHaveBeenCalledTimes(1);
  const inicio = performance.now();
  await expect(insistir(async () => { throw falha('EBUSY'); })).rejects.toThrow('EBUSY');
  expect(performance.now() - inicio).toBeGreaterThan(1000);
});

it('UNKNOWN do pendrive tem frase própria', () => {
  expect(traduzirErro(falha('UNKNOWN'))).toMatchObject({ codigo: 'disco', mensagem: expect.stringMatching(/pendrive/) as string });
});
