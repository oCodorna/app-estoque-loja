import { expect, it, vi } from 'vitest';
import { criarPlataformaElectron } from './plataforma-electron';

vi.mock('electron', () => ({
  dialog: {},
  shell: {},
  BrowserWindow: class {
    webContents = { printToPDF: async () => Buffer.from('pdf pronto') };
    loadFile = async () => undefined;
    destroy = () => undefined;
  },
}));
vi.mock('node:fs/promises', async (original) => ({
  ...(await original<typeof import('node:fs/promises')>()),
  mkdtemp: async () => '/pasta/que/nao/existe',
  writeFile: async () => undefined,
  rm: async () => { throw Object.assign(new Error('preso'), { code: 'EBUSY' }); },
}));

it('pasta temporária presa não perde o PDF pronto: só vai para o registro de erros', async () => {
  const erros = vi.fn();
  const pdf = await criarPlataformaElectron(() => null, erros).gerarPdf('<p>oi</p>');
  expect(Buffer.from(pdf).toString()).toBe('pdf pronto');
  await vi.waitFor(() => { expect(erros).toHaveBeenCalledOnce(); }, 5000);
});
