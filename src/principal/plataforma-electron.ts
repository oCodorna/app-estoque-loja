import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { BrowserWindow, dialog, nativeImage, shell } from 'electron';
import type { OpenDialogOptions } from 'electron';
import { apagarPasta } from './nucleo/disco';
import { ErroNegocio } from './nucleo/erros';
import type { FiltroArquivo, Plataforma } from './plataforma';

const MM_POR_POLEGADA = 25.4;
const filtrosElectron = (filtros: FiltroArquivo[]) =>
  filtros.map((f) => ({ name: f.nome, extensions: f.extensoes }));

export function criarPlataformaElectron(
  janela: () => BrowserWindow | null,
  registrarErro: (onde: string, erro: unknown) => void,
): Plataforma {
  const abrir = async (opcoes: OpenDialogOptions) => {
    const dona = janela();
    const r = await (dona ? dialog.showOpenDialog(dona, opcoes) : dialog.showOpenDialog(opcoes));
    return r.canceled ? null : (r.filePaths[0] ?? null);
  };
  return {
    escolherPasta: (titulo) => abrir({ title: titulo, properties: ['openDirectory', 'createDirectory'] }),
    escolherCaminho: ({ titulo, filtros }) =>
      abrir({ title: titulo, filters: filtrosElectron(filtros), properties: ['openFile'] }),
    escolherArquivo: async ({ titulo, filtros }) => {
      const caminho = await abrir({ title: titulo, filters: filtrosElectron(filtros), properties: ['openFile'] });
      return caminho ? { caminho, nome: basename(caminho), dados: await readFile(caminho) } : null;
    },
    salvarArquivo: async ({ nomeSugerido, filtros, dados }) => {
      const opcoes = { defaultPath: nomeSugerido, filters: filtrosElectron(filtros) };
      const dona = janela();
      const r = await (dona ? dialog.showSaveDialog(dona, opcoes) : dialog.showSaveDialog(opcoes));
      if (r.canceled || !r.filePath) return null;
      await writeFile(r.filePath, dados);
      return r.filePath;
    },
    gerarPdf: async (html, opcoes = {}) => {
      // Arquivo temporário, porque endereço data: tem limite de tamanho e relatório grande não caberia.
      const pasta = await mkdtemp(join(tmpdir(), 'estoque-loja-'));
      const oculta = new BrowserWindow({
        show: false,
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false },
      });
      try {
        await writeFile(join(pasta, 'documento.html'), html, 'utf8');
        await oculta.loadFile(join(pasta, 'documento.html'));
        const { larguraMm, alturaMm, paisagem } = opcoes;
        return await oculta.webContents.printToPDF({
          printBackground: true,
          landscape: paisagem ?? false,
          ...(larguraMm && alturaMm
            ? {
                pageSize: { width: larguraMm / MM_POR_POLEGADA, height: alturaMm / MM_POR_POLEGADA },
                margins: { top: 0, bottom: 0, left: 0, right: 0 },
              }
            : { pageSize: 'A4' as const }),
        });
      } finally {
        oculta.destroy();
        // Sem esperar: o PDF já está pronto, e a sobra na pasta temporária não atrapalha ninguém.
        void apagarPasta(pasta).catch((erro: unknown) => {
          registrarErro('apagar a pasta temporária do PDF', erro);
        });
      }
    },
    reduzirImagem: (dados, lado) => {
      const imagem = nativeImage.createFromBuffer(Buffer.from(dados));
      if (imagem.isEmpty()) return null;
      const { width, height } = imagem.getSize();
      const maior = Math.max(width, height);
      const medida = (n: number) => Math.max(1, Math.round((n * lado) / maior));
      const pequena = maior <= lado ? imagem : imagem.resize({ width: medida(width), height: medida(height), quality: 'good' });
      const jpeg = pequena.toJPEG(75);
      return jpeg.length > 0 ? jpeg : null;
    },
    abrirArquivo: async (caminho) => {
      const falha = await shell.openPath(caminho);
      if (falha) throw new ErroNegocio('Não foi possível abrir o arquivo. Abra-o pela pasta onde foi salvo.', 'disco');
    },
  };
}
