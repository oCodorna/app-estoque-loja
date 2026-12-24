import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SituacaoBackup } from '../compartilhado/backup';
import { criarEncerramento } from './encerramento';
import { acharPastas, tamanhoMinimo } from './pastas';

const situacao = (nivel: SituacaoBackup['nivel']) => ({ nivel, mensagem: nivel === 'erro' ? 'O pendrive sumiu.' : null }) as SituacaoBackup;
const dep = {
  dadosAbertos: () => true,
  copiar: vi.fn(async () => situacao('ok')),
  esperarFila: vi.fn(async () => undefined),
  copiaPendente: vi.fn(() => true),
  anotarInacabada: vi.fn(),
  avisarTela: vi.fn(),
  perguntar: vi.fn(async () => true),
  sair: vi.fn(),
};
beforeEach(() => {
  vi.resetAllMocks();
  dep.copiar.mockResolvedValue(situacao('ok'));
  dep.esperarFila.mockResolvedValue(undefined);
  dep.copiaPendente.mockReturnValue(true);
});

describe('Windows desligando', () => {
  it('com gravação sem cópia: pede para esperar, copia e fecha', async () => {
    expect(criarEncerramento(dep).desligar(['shutdown'])).toBe(true);
    await vi.waitFor(() => { expect(dep.sair).toHaveBeenCalledOnce(); });
    expect(dep.copiar).toHaveBeenCalledOnce();
  });

  it('sem nada novo, ou desligamento forçado, não segura', () => {
    expect(criarEncerramento(dep).desligar(['critical', 'logoff'])).toBe(false);
    expect(criarEncerramento(dep).desligar(['close-app'])).toBe(false);
    dep.copiaPendente.mockReturnValue(false);
    expect(criarEncerramento(dep).desligar(['shutdown'])).toBe(false);
    expect(dep.copiar).not.toHaveBeenCalled();
  });

  it('a cópia falhou: fecha sem perguntar, porque não há quem responda', async () => {
    dep.copiar.mockResolvedValue(situacao('erro'));
    criarEncerramento(dep).desligar(['shutdown']);
    await vi.waitFor(() => { expect(dep.sair).toHaveBeenCalledOnce(); });
    expect(dep.perguntar).not.toHaveBeenCalled();
  });

  it('já fechando pelo X: espera a mesma cópia terminar', async () => {
    const e = criarEncerramento(dep);
    const fechar = e.fechar();
    expect(e.desligar(['shutdown'])).toBe(true);
    await fechar;
    expect(dep.copiar).toHaveBeenCalledOnce();
    expect(dep.sair).toHaveBeenCalledOnce();
  });
});

it('fechar pelo X com a cópia falhando pergunta, e "Voltar" mantém o programa aberto', async () => {
  dep.copiar.mockResolvedValue(situacao('erro'));
  dep.perguntar.mockResolvedValue(false);
  await criarEncerramento(dep).fechar();
  expect(dep.perguntar).toHaveBeenCalledWith('O pendrive sumiu.');
  expect(dep.sair).not.toHaveBeenCalled();
  expect(dep.avisarTela).toHaveBeenLastCalledWith(false);
});

it('Documentos num disco que não existe mais: o programa ainda acha os dados', () => {
  const app = (documentos: () => string) => ({
    isPackaged: true, getAppPath: () => '', getPath: (n: string) => (n === 'documents' ? documentos() : join('/', 'perfil')),
  });
  const erro = new Error("Failed to get 'documents' path");
  expect(acharPastas(app(() => { throw erro; }))).toEqual({ dados: join('/', 'perfil', 'dados'), backup: null, falha: erro });
  expect(acharPastas(app(() => join('/', 'doc'))).backup).toBe(join('/', 'doc', 'Backup do Estoque'));
});

it.each([
  ['1366x768 a 100%', 1366, 720, [960, 640]],
  ['1366x768 a 125%', 1093, 566, [960, 566]],
  ['1366x768 a 150%', 911, 464, [911, 464]],
])('tamanho mínimo da janela em %s', (_n, width, height, minimo) => {
  expect(tamanhoMinimo({ width, height })).toEqual(minimo);
});
