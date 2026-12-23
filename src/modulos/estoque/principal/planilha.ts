/** Lê Excel e CSV do jeito que a loja tiver: colunas fora de ordem, títulos parecidos, vírgula decimal, acentos. */
import readXlsxFile from 'read-excel-file/node';
import writeXlsxFile from 'write-excel-file/node';
import { normalizar } from '../../../compartilhado/texto';
import { ErroNegocio } from '../../../principal/nucleo/erros';
import { COLUNAS_PLANILHA, type ColunaPlanilha, type LinhaPlanilha, type PlanilhaLida } from '../contrato';
import { conferirMedidas, conferirXlsx } from './limites-planilha';

const TAMANHO_MAXIMO = 20 * 1024 * 1024;
export const MAXIMO_LINHAS = 20_000;
/** Vira erro na conferência: o Excel troca tamanho "10/12" por data sem avisar. */
export const CELULA_DATA = '#data';

const SINONIMOS: Record<ColunaPlanilha, string[]> = {
  produto: ['produto', 'nome', 'nome do produto', 'descricao', 'descricao do produto', 'modelo', 'peca', 'item'],
  referencia: ['referencia', 'ref', 'codigo do modelo', 'codigo do produto', 'sku'],
  categoria: ['categoria', 'tipo', 'grupo', 'departamento'],
  marca: ['marca', 'fabricante', 'grife'],
  colecao: ['colecao', 'estacao'],
  fornecedor: ['fornecedor'],
  tamanho: ['tamanho', 'tam', 'numero', 'numeracao'],
  cor: ['cor', 'cores', 'estampa'],
  quantidade: ['quantidade', 'qtd', 'qtde', 'quant', 'estoque', 'estoque atual', 'saldo', 'pecas'],
  custo: ['custo', 'preco de custo', 'valor de custo', 'custo unitario', 'preco custo', 'compra', 'preco de compra'],
  preco: ['preco', 'preco de venda', 'valor', 'valor de venda', 'venda', 'preco venda', 'preco unitario'],
  codigo: ['codigo de barras', 'codigo de barra', 'cod barras', 'cod de barras', 'codigo barras', 'ean', 'gtin', 'codigo'],
  minimo: ['estoque minimo', 'minimo', 'qtd minima', 'quantidade minima'],
};
const NOMES = Object.keys(COLUNAS_PLANILHA) as ColunaPlanilha[];

/** "Preço (R$) *" → "preco" */
function tituloLimpo(texto: string): string {
  return normalizar(texto.replace(/\(.*?\)|R\$|[*:.]/gi, ' '));
}

type Celula = string | number | boolean | Date | null | undefined | object;

function paraTexto(celula: Celula, coluna: ColunaPlanilha): string {
  if (celula == null) return '';
  if (celula instanceof Date) return CELULA_DATA;
  if (typeof celula === 'number') {
    if (coluna === 'custo' || coluna === 'preco') return celula.toFixed(2).replace('.', ',');
    // Contas do Excel deixam sobra como 2.9999999999999996.
    return String(Number(celula.toPrecision(15))).replace('.', ',');
  }
  return String(celula as string | boolean).trim();
}

export function interpretarLinhas(nomeArquivo: string, linhas: readonly (readonly Celula[])[]): PlanilhaLida | null {
  for (let i = 0; i < Math.min(linhas.length, 15); i++) {
    const titulos = (linhas[i] ?? []).map((c) => tituloLimpo(typeof c === 'string' ? c : ''));
    const posicoes = new Map<ColunaPlanilha, number>();
    // Primeiro o nome exato, depois os parecidos na ordem da lista: "Código" só é o de barras se não houver outro melhor.
    for (const nome of NOMES) {
      for (const sinonimo of [tituloLimpo(COLUNAS_PLANILHA[nome]), ...SINONIMOS[nome]]) {
        const p = titulos.indexOf(sinonimo);
        if (p >= 0 && ![...posicoes.values()].includes(p)) {
          posicoes.set(nome, p);
          break;
        }
      }
    }
    if (!posicoes.has('produto') || !posicoes.has('preco')) continue;
    const usadas = new Set(posicoes.values());
    const lidas: LinhaPlanilha[] = [];
    linhas.slice(i + 1).forEach((linha, j) => {
      const celulas: LinhaPlanilha['celulas'] = {};
      for (const [nome, p] of posicoes) {
        const texto = paraTexto(linha[p], nome);
        if (texto !== '') celulas[nome] = texto;
      }
      if (Object.keys(celulas).length > 0) lidas.push({ numero: i + j + 2, celulas });
    });
    return {
      nomeArquivo,
      linhas: lidas,
      colunasIgnoradas: (linhas[i] ?? []).flatMap((c, p) => (typeof c === 'string' && c.trim() && !usadas.has(p) ? [c.trim()] : [])),
    };
  }
  return null;
}

/** Excel brasileiro grava CSV com ";" e em Windows-1252; Google Planilhas grava com "," e em UTF-8. */
export function decodificarTexto(dados: Uint8Array): string {
  if (dados[0] === 0xff && dados[1] === 0xfe) return new TextDecoder('utf-16le').decode(dados);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(dados);
  } catch {
    return new TextDecoder('windows-1252').decode(dados);
  }
}

export function lerCsv(texto: string): string[][] {
  const primeira = texto.slice(0, 20_000).split(/\r?\n/).find((l) => l.trim() !== '' && !/^sep=/i.test(l)) ?? '';
  const contar = (s: string) => primeira.split(s).length;
  const separador = [';', '\t', ','].reduce((melhor, s) => (contar(s) > contar(melhor) ? s : melhor));
  const linhas: string[][] = [];
  let linha: string[] = [];
  let campo = '';
  let aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i] ?? '';
    if (aspas) {
      if (c === '"' && texto[i + 1] === '"') {
        campo += '"';
        i += 1;
      } else if (c === '"') aspas = false;
      else campo += c;
    } else if (c === '"' && campo.trim() === '') {
      campo = '';
      aspas = true;
    } else if (c === separador) {
      linha.push(campo);
      campo = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i += 1;
      linha.push(campo);
      linhas.push(linha);
      conferirMedidas(linhas.length, linha.length);
      linha = [];
      campo = '';
    } else campo += c;
  }
  if (campo !== '' || linha.length > 0) linhas.push([...linha, campo]);
  conferirMedidas(linhas.length, linhas.at(-1)?.length ?? 0);
  return linhas;
}

export async function lerPlanilha(nome: string, dados: Uint8Array): Promise<PlanilhaLida> {
  if (dados.length > TAMANHO_MAXIMO) throw new ErroNegocio('Este arquivo é grande demais para uma planilha de estoque.');
  if (dados[0] === 0xd0 && dados[1] === 0xcf) {
    throw new ErroNegocio('Este arquivo é do Excel antigo (.xls) ou tem senha. Abra no Excel, use "Salvar como", escolha "Pasta de Trabalho do Excel (.xlsx)" e tente de novo.');
  }
  let abas: (readonly (readonly Celula[])[])[];
  if (dados[0] === 0x50 && dados[1] === 0x4b) {
    try {
      await conferirXlsx(Buffer.from(dados));
      abas = (await readXlsxFile(Buffer.from(dados))).map((a) => a.data as Celula[][]);
    } catch (erro) {
      if (erro instanceof ErroNegocio) throw erro;
      throw new ErroNegocio('Não consegui abrir esta planilha. Abra no Excel, salve de novo como .xlsx e tente outra vez.');
    }
  } else {
    abas = [lerCsv(decodificarTexto(dados))];
  }
  for (const aba of abas) {
    const lida = interpretarLinhas(nome, aba);
    if (!lida) continue;
    if (lida.linhas.length === 0) throw new ErroNegocio('A planilha só tem os títulos. Preencha uma linha para cada peça e tente de novo.');
    if (lida.linhas.length > MAXIMO_LINHAS) {
      throw new ErroNegocio(`A planilha tem mais de ${MAXIMO_LINHAS.toLocaleString('pt-BR')} linhas. Divida em partes.`);
    }
    return lida;
  }
  throw new ErroNegocio('Não achei as colunas "Produto" e "Preço" no começo da planilha. Baixe o modelo e copie seus dados para ele.');
}

const EXPLICACAO: Record<ColunaPlanilha, string> = {
  produto: 'Obrigatório. Nome da peça, igual em todas as linhas do mesmo modelo.',
  referencia: 'Código do modelo, se tiver.',
  categoria: 'Ex.: Camisetas, Calças. Se não existir, o programa cria.',
  marca: 'Se não existir, o programa cria.',
  colecao: 'Ex.: Verão 2027. Se não existir, o programa cria.',
  fornecedor: 'Se não existir, o programa cria.',
  tamanho: 'P, M, G, 38, 40... Em branco: tamanho único.',
  cor: 'Azul, Preto... Em branco: sem cor.',
  quantidade: 'Quantas peças tem na loja hoje. Em branco: cadastra sem estoque.',
  custo: 'Quanto você pagou por uma peça. Ex.: 19,90',
  preco: 'Obrigatório. Preço de venda de uma peça. Ex.: 49,90',
  codigo: 'Só se a peça já veio com código. Em branco, o programa cria um.',
  minimo: 'Avisar quando tiver menos que isso. Pode deixar em branco.',
};
const EXEMPLOS = [
  ['Camiseta básica', 'CB01', 'Camisetas', 'Hering', 'Verão 2027', 'Atacado Exemplo', 'P', 'Preto', 3, 19.9, 49.9, '', 1],
  ['Camiseta básica', 'CB01', 'Camisetas', 'Hering', 'Verão 2027', 'Atacado Exemplo', 'M', 'Preto', 5, 19.9, 49.9, '', 1],
  ['Calça jeans reta', '', 'Calças', '', '', '', '40', 'Jeans', 2, 65, 159.9, '7891234567895', ''],
  ['Cinto de couro', '', 'Acessórios', '', '', '', '', '', 4, 22, 59.9, '', ''],
];

export function gerarModeloPlanilha(): Promise<Buffer> {
  const titulos = NOMES.map((n) => ({ value: COLUNAS_PLANILHA[n], fontWeight: 'bold' as const, backgroundColor: '#e0eff1' }));
  const larguras = NOMES.map((n) => ({ width: n === 'produto' ? 32 : n === 'codigo' ? 20 : 15 }));
  const titulo = (value: string) => ({ value, fontWeight: 'bold' as const });
  return writeXlsxFile([
    { data: [titulos], sheet: 'Produtos', columns: larguras, stickyRowsCount: 1 },
    {
      data: [
        [titulo('Coluna'), titulo('O que escrever')],
        ...NOMES.map((n) => [{ value: COLUNAS_PLANILHA[n] }, { value: EXPLICACAO[n] }]),
        [{ value: '' }, { value: '' }],
        [{ value: 'Uma linha para cada tamanho e cor. Preencha na aba "Produtos".' }, { value: '' }],
      ],
      sheet: 'Como preencher',
      columns: [{ width: 24 }, { width: 80 }],
    },
    {
      data: [titulos, ...EXEMPLOS.map((l) => l.map((value) => (value === '' ? null : { value })))],
      sheet: 'Exemplo',
      columns: larguras,
    },
  ]).toBuffer();
}
