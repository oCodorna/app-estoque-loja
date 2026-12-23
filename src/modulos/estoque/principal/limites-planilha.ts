/**
 * Confere o tamanho de uma planilha antes de abrir. O leitor de Excel monta a tabela inteira na memória: uma célula
 * perdida lá no fim da folha, num arquivo de 300 KB, vira bilhões de células e trava o programa.
 */
import { promisify } from 'node:util';
import { inflateRaw } from 'node:zlib';
import { ErroNegocio } from '../../../principal/nucleo/erros';

const descompactar = promisify(inflateRaw);
export const LIMITE_LINHAS = 100_000;
export const LIMITE_COLUNAS = 200;
const LIMITE_ABERTO = 150 * 1024 * 1024;
const SAIDA = 'Copie só a parte dos produtos para o modelo do programa e tente de novo.';

export function conferirMedidas(linhas: number, colunas: number, onde = ''): void {
  if (linhas > LIMITE_LINHAS) {
    throw new ErroNegocio(`Esta planilha é comprida demais${onde}. O programa lê até ${LIMITE_LINHAS.toLocaleString('pt-BR')} linhas, contando as vazias. ${SAIDA}`);
  }
  if (colunas > LIMITE_COLUNAS) {
    throw new ErroNegocio(`Esta planilha é larga demais${onde}. O programa lê até ${LIMITE_COLUNAS} colunas. ${SAIDA}`);
  }
}

const grandeDemais = () => new ErroNegocio(`Esta planilha fica grande demais depois de aberta. ${SAIDA}`);

/** Partes .xml de um .xlsx, pelo índice que fica no fim do arquivo zip. */
function listarPartes(zip: Buffer): { nome: string; metodo: number; guardado: number; aberto: number; inicio: number }[] {
  const fim = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (fim < 0) throw new Error('zip sem índice');
  const partes = [];
  let p = zip.readUInt32LE(fim + 16);
  for (let i = zip.readUInt16LE(fim + 10); i > 0; i--) {
    if (zip.readUInt32LE(p) !== 0x02014b50) throw new Error('índice do zip estragado');
    const tamanhoNome = zip.readUInt16LE(p + 28);
    const local = zip.readUInt32LE(p + 42);
    partes.push({
      nome: zip.toString('utf8', p + 46, p + 46 + tamanhoNome),
      metodo: zip.readUInt16LE(p + 10),
      guardado: zip.readUInt32LE(p + 20),
      aberto: zip.readUInt32LE(p + 24),
      inicio: local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28),
    });
    p += 46 + tamanhoNome + zip.readUInt16LE(p + 30) + zip.readUInt16LE(p + 32);
  }
  return partes.filter((x) => /\.(xml|rels)$/i.test(x.nome));
}

function numeroDaColuna(letras: string): number {
  let numero = 0;
  for (const letra of letras) numero = numero * 26 + letra.charCodeAt(0) - 64;
  return numero;
}

/** Só olha célula com conteúdo: as vazias com cor ou borda o leitor já descarta. */
function conferirFolha(xml: string): void {
  for (const c of xml.matchAll(/<(?:\w+:)?c\s(?:[^>]*?\s)?r="([A-Z]{1,3})(\d{1,7})"[^>]*(?<!\/)>\s*<(?!\/)/g)) {
    const [, letras = '', linha = ''] = c;
    conferirMedidas(Number(linha), numeroDaColuna(letras), `: tem algo escrito na célula ${letras}${linha}`);
  }
}

/** Arquivo que não é um zip inteiro lança erro comum, que quem chama explica. */
export async function conferirXlsx(zip: Buffer): Promise<void> {
  const partes = listarPartes(zip);
  let resta = LIMITE_ABERTO;
  for (const parte of partes) {
    // Descompacta tudo, e não só as folhas: o tamanho escrito no índice pode não ser o verdadeiro.
    if (parte.aberto > resta) throw grandeDemais();
    const dados = zip.subarray(parte.inicio, parte.inicio + parte.guardado);
    let aberta = dados;
    if (parte.metodo !== 0) {
      try {
        aberta = await descompactar(dados, { maxOutputLength: Math.max(1, resta) });
      } catch (erro) {
        if ((erro as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE') throw grandeDemais();
        throw erro;
      }
    }
    resta -= aberta.length;
    if (/worksheets\/[^/]+\.xml$/i.test(parte.nome)) conferirFolha(aberta.toString('latin1'));
  }
}
