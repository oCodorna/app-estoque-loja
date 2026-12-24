import writeXlsxFile from 'write-excel-file/node';
import { beforeEach, describe, expect, it } from 'vitest';
import { criarContextoTeste, type ContextoTeste } from '../../../../testes/apoio';
import { conferirSaldos } from '../../../principal/nucleo/estoque';
import type { PedidoImportacao, PlanilhaLida, ProdutoParaSalvar } from '../contrato';
import { aplicarImportacao, previaImportacao } from './importacao';
import { decodificarTexto, gerarModeloPlanilha, lerPlanilha } from './planilha';
import { lerProduto, listarProdutos, salvarProduto } from './produtos';

let ctx: ContextoTeste;
beforeEach(() => {
  ctx = criarContextoTeste();
});
const texto = (t: string) => new TextEncoder().encode(t);
const pedido = (p: PlanilhaLida, pularExistentes = false): PedidoImportacao => ({ nomeArquivo: p.nomeArquivo, linhas: p.linhas, pularExistentes });
const csv = async (linhas: string, nome = 'estoque.csv') => pedido(await lerPlanilha(nome, texto(linhas)));

const BOA = `Preço de venda;PRODUTO;Tam;Cor;Qtde;Custo;Obs
"R$ 1.049,90";Vestido de festa;M;Vinho;2;500,5;linda
49,9;Camiseta;p;PRETO;3;19,90;
49,9;Camiseta;M;Preto;5;19,90;
59,90;Camiseta;GG;Preto;1;19,90;
30;Cinto;;;4;10;`;

describe('leitura', () => {
  it('aceita colunas fora de ordem, títulos parecidos, vírgula decimal e coluna sobrando', async () => {
    const lida = await lerPlanilha('x.csv', texto(BOA));
    expect(lida.colunasIgnoradas).toEqual(['Obs']);
    expect(lida.linhas[0]).toEqual({
      numero: 2,
      celulas: { produto: 'Vestido de festa', tamanho: 'M', cor: 'Vinho', quantidade: '2', custo: '500,5', preco: 'R$ 1.049,90' },
    });
  });

  it('entende CSV do Excel brasileiro (Windows-1252), vírgula com aspas e tabulação', async () => {
    const antigo = Uint8Array.from('Produto;Preço\nCalça;10,00', (c) => c.charCodeAt(0));
    expect((await lerPlanilha('a.csv', antigo)).linhas[0]?.celulas).toEqual({ produto: 'Calça', preco: '10,00' });
    const google = await lerPlanilha('b.csv', texto('\ufeffProduto,Preço\r\n"Saia ""midi"", longa","19,90"\r\n'));
    expect(google.linhas[0]?.celulas).toEqual({ produto: 'Saia "midi", longa', preco: '19,90' });
    expect((await lerPlanilha('c.txt', texto('Nome\tValor\nBolsa\t5'))).linhas).toHaveLength(1);
    expect(decodificarTexto(new Uint8Array([0xff, 0xfe, 0x41, 0]))).toBe('A');
  });

  it('lê Excel com números, título acima do cabeçalho e linha vazia no meio', async () => {
    const arquivo = await writeXlsxFile([
      [{ value: 'Estoque da loja' }],
      [{ value: 'Código de barras' }, { value: 'Nome' }, { value: 'Preço (R$)' }, { value: 'Tamanho' }, { value: 'Estoque' }],
      [{ value: 7891234567895 }, { value: 'Calça' }, { value: 159.9 }, { value: 40 }, { value: 2 }],
      [null, null, null, null, null],
      [null, { value: 'Saia' }, { value: 99 }, { value: 38 }, { value: 1 }],
    ]).toBuffer();
    const lida = await lerPlanilha('x.xlsx', arquivo);
    expect(lida.linhas).toEqual([
      { numero: 3, celulas: { codigo: '7891234567895', produto: 'Calça', preco: '159,90', tamanho: '40', quantidade: '2' } },
      { numero: 5, celulas: { produto: 'Saia', preco: '99,00', tamanho: '38', quantidade: '1' } },
    ]);
  });

  it('o modelo para baixar é lido pelo próprio programa', async () => {
    const modelo = await gerarModeloPlanilha();
    await expect(lerPlanilha('modelo.xlsx', modelo)).rejects.toThrow(/só tem os títulos/);
  });

  it('recusa planilha pequena que se expande demais, sem abrir', async () => {
    const titulos = [{ value: 'Produto' }, { value: 'Preço' }];
    const excel = (linhas: ({ value: string } | null)[][]) => writeXlsxFile([{ data: linhas, sheet: 'P' }]).toBuffer();
    const vazias = (n: number) => Array.from({ length: n }, () => []);
    const larga = await excel([titulos, [...Array<null>(300).fill(null), { value: 'x' }]]);
    await expect(lerPlanilha('x.xlsx', larga)).rejects.toThrow(/KO2.*200 colunas/);
    const comprida = await excel([titulos, ...vazias(100_000), [{ value: 'x' }]]);
    await expect(lerPlanilha('x.xlsx', comprida)).rejects.toThrow(/A100002.*100\.000 linhas/);
    await expect(lerPlanilha('x.csv', texto(`Produto;Preço\n${';\n'.repeat(100_001)}`))).rejects.toThrow(/100\.000 linhas/);
    await expect(lerPlanilha('x.csv', texto(`Produto;Preço\n${';'.repeat(300)}`))).rejects.toThrow(/200 colunas/);
  });

  it('explica quando o arquivo não serve', async () => {
    await expect(lerPlanilha('x.csv', texto('a;b\n1;2'))).rejects.toThrow(/Não achei as colunas/);
    await expect(lerPlanilha('x.xls', new Uint8Array([0xd0, 0xcf, 0x11]))).rejects.toThrow(/Excel antigo/);
    await expect(lerPlanilha('x.xlsx', new Uint8Array([0x50, 0x4b, 3, 4, 0]))).rejects.toThrow(/Não consegui abrir/);
  });
});

describe('importação', () => {
  it('mostra a prévia sem gravar, depois cria produtos, grade, listas e saldo inicial', async () => {
    const p = await csv(BOA);
    const previa = previaImportacao(ctx, p);
    expect(previa).toMatchObject({
      comErro: 0,
      resumo: { produtosNovos: 3, variacoesNovas: 5, pecas: 15, puladas: 0 },
      novos: [{ rotulo: 'Cores', nomes: ['Vinho'] }],
      jaImportadaEm: null,
    });
    expect(listarProdutos(ctx, {})).toEqual([]);
    aplicarImportacao(ctx, p);
    const produtos = listarProdutos(ctx, {});
    expect(produtos.map((x) => [x.nome, x.disponivel])).toEqual([['Camiseta', 9], ['Cinto', 4], ['Vestido de festa', 2]]);
    const camiseta = lerProduto(ctx, produtos[0]?.id ?? 0);
    expect(camiseta.variacoes.map((v) => [v.tamanhoNome, v.precoAtualCentavos])).toEqual([['P', 4990], ['M', 4990], ['GG', 5990]]);
    expect(camiseta.custoCentavos).toBe(1990);
    expect(conferirSaldos(ctx)).toEqual([]);
  });

  it('P a G3 em três cores: usa os tamanhos que já vêm prontos, na ordem, sem criar nenhum', async () => {
    const nomes = ['P', 'M', 'G', 'GG', 'G1', 'g2', 'G3'];
    const linhas = ['Preto', 'Branco', 'Azul'].flatMap((cor) => nomes.map((t) => `Blusa;${t};${cor};2;59,90`));
    const p = await csv(['Produto;Tamanho;Cor;Quantidade;Preço', ...linhas].join('\n'));
    const previa = previaImportacao(ctx, p);
    expect(previa).toMatchObject({ comErro: 0, resumo: { produtosNovos: 1, variacoesNovas: 21, pecas: 42 } });
    expect(previa.novos.filter((n) => n.rotulo === 'Tamanhos')).toEqual([]);
    aplicarImportacao(ctx, p);
    const blusa = lerProduto(ctx, listarProdutos(ctx, {})[0]?.id ?? 0);
    expect([...new Set(blusa.variacoes.map((v) => v.tamanhoNome))]).toEqual(['P', 'M', 'G', 'GG', 'G1', 'G2', 'G3']);
  });

  it('não importa a mesma planilha duas vezes, nem com outro nome ou outra ordem', async () => {
    aplicarImportacao(ctx, await csv(BOA));
    const [titulo = '', ...linhas] = BOA.split('\n');
    const outra = await csv([titulo, ...linhas.reverse()].join('\n'), 'copia.csv');
    expect(previaImportacao(ctx, outra).jaImportadaEm).toBe('2026-12-23 10:00:00');
    expect(() => aplicarImportacao(ctx, outra)).toThrow('Esta planilha já foi importada em 23/12/2026 10:00. Nada foi gravado.');
    expect(() => aplicarImportacao(ctx, { ...outra, pularExistentes: true })).toThrow(/já foi importada/);
  });

  it('planilha aumentada: recusa as peças que já têm estoque, ou importa só as novas se pedido', async () => {
    aplicarImportacao(ctx, await csv(BOA));
    const maior = await csv(`${BOA}\n20;Meia;;Branco;6;5;`);
    expect(previaImportacao(ctx, maior).comErro).toBe(5);
    expect(() => aplicarImportacao(ctx, maior)).toThrow(/Linha 2: Esta peça já tem estoque/);
    expect(aplicarImportacao(ctx, { ...maior, pularExistentes: true })).toMatchObject({ pecas: 6, puladas: 5, produtosNovos: 1 });
    expect(listarProdutos(ctx, {}).reduce((s, x) => s + x.disponivel, 0)).toBe(21);
  });

  it('aponta o erro de cada linha e não grava nada se uma estiver errada', async () => {
    const p = await csv(`Produto;Referência;Tamanho;Quantidade;Preço;Código de barras
Boa;;M;1;10,00;
;;M;1;10,00;
Sem preço;;M;1;;
Preço ruim;;M;1;dez;
Meia peça;;M;1,5;10,00;
Negativa;;M;-2;10,00;
Boa;;m;1;10,00;
Código curto;;M;1;10,00;7,89123E+12
Um;R1;M;1;10,00;
Outro;R1;G;1;10,00;
C1;;M;1;10,00;ABC
C2;;M;1;10,00;ABC`);
    const erros = Object.fromEntries(previaImportacao(ctx, p).linhas.map((l) => [l.numero, l.erros.join(' ')]));
    expect(erros[2]).toBe('');
    expect(erros[3]).toMatch(/Falta o nome/);
    expect(erros[4]).toMatch(/Falta o preço/);
    expect(erros[5]).toMatch(/não é um valor: "dez"/);
    expect(erros[6]).toMatch(/número inteiro: "1,5"/);
    expect(erros[7]).toMatch(/número inteiro: "-2"/);
    expect(erros[8]).toMatch(/da linha 2/);
    expect(erros[9]).toMatch(/encurtou o código/);
    expect(erros[11]).toMatch(/outro nome na linha 10/);
    expect(erros[13]).toMatch(/também está na linha 12/);
    expect(() => aplicarImportacao(ctx, p)).toThrow(/Linha 3: .*Nada foi gravado/);
    expect(listarProdutos(ctx, {})).toEqual([]);
    expect(ctx.banco.valor<number>('SELECT COUNT(*) FROM importacoes')).toBe(0);
  });

  it('falha no meio da gravação desfaz tudo', async () => {
    const p = await csv(BOA);
    ctx.banco.script(`CREATE TEMP TRIGGER falha BEFORE INSERT ON importacoes BEGIN SELECT RAISE(ABORT, 'falhou'); END;`);
    expect(() => aplicarImportacao(ctx, p)).toThrow();
    expect(listarProdutos(ctx, { incluirInativos: true })).toEqual([]);
    expect(ctx.banco.um("SELECT 1 FROM cores WHERE nome = 'Vinho'")).toBeUndefined();
  });

  it('completa a grade de um produto que já existe', async () => {
    aplicarImportacao(ctx, await csv('Produto;Tamanho;Quantidade;Preço\nBlusa;P;1;10,00'));
    aplicarImportacao(ctx, await csv('Produto;Tamanho;Quantidade;Preço\nblusa;M;2;12,00'));
    const [blusa, ...resto] = listarProdutos(ctx, {});
    expect(resto).toEqual([]);
    expect(blusa).toMatchObject({ variacoes: 2, disponivel: 3, precoMinCentavos: 1000, precoMaxCentavos: 1200 });
  });

  const cadastrar = (partes: Partial<ProdutoParaSalvar> = {}) =>
    salvarProduto(ctx, {
      nome: 'Camiseta',
      referencia: '100',
      custoCentavos: 2000,
      precoCentavos: 5000,
      estoqueMinimo: 0,
      variacoes: [{ corId: 1, tamanhoId: 1 }],
      ...partes,
    });

  it('referência que já é de outro produto é erro, mesmo deixando de fora as que têm estoque', async () => {
    cadastrar();
    const CAMISETA = 'Produto;Referência;Preço;Quantidade;Custo\ncamiseta;100;50,00;1;20';
    const VESTIDO = 'Produto;Referência;Preço;Quantidade;Custo\nVestido longo;100;199,00;4;80';
    expect(previaImportacao(ctx, await csv(VESTIDO)).linhas[0]?.erros).toEqual([
      expect.stringContaining('A referência "100" já é do produto "Camiseta"'),
    ]);
    const vestido = await csv(VESTIDO);
    expect(() => aplicarImportacao(ctx, vestido)).toThrow(/Camiseta/);

    aplicarImportacao(ctx, await csv(CAMISETA));
    const pulando = previaImportacao(ctx, { ...vestido, pularExistentes: true });
    expect(pulando).toMatchObject({ comErro: 1, linhas: [{ pulada: false }] });
  });

  it('usa o preço da planilha na peça já cadastrada, e avisa na conferência', async () => {
    const id = cadastrar({ referencia: null, variacoes: [{ corId: 1, tamanhoId: 3 }, { corId: 1, tamanhoId: 4 }] });
    const so = await csv('Produto;Tamanho;Preço;Quantidade;Custo\nCamiseta;P;79,90;4;20');
    expect(previaImportacao(ctx, so).linhas[0]?.avisos).toEqual([expect.stringMatching(/preço .*50,00.* para .*79,90/)]);
    aplicarImportacao(ctx, so);
    expect(lerProduto(ctx, id)).toMatchObject({ precoCentavos: 5000, variacoes: [{ precoAtualCentavos: 7990 }, { precoAtualCentavos: 5000 }] });
    // A grade toda com o mesmo preço: ele passa a ser o do produto.
    aplicarImportacao(ctx, await csv('Produto;Tamanho;Preço;Quantidade;Custo\nCamiseta;M;79,90;4;20'));
    expect(lerProduto(ctx, id)).toMatchObject({ precoCentavos: 7990, variacoes: [{ precoCentavos: null }, { precoCentavos: null }] });
  });

  it('avisa quando a promoção continua valendo no lugar do preço da planilha', async () => {
    const id = cadastrar({ precoPromocionalCentavos: 4000 });
    const p = await csv('Produto;Referência;Preço;Quantidade;Custo\nCamiseta;100;50,00;4;20');
    expect(previaImportacao(ctx, p).linhas[0]?.avisos).toEqual([expect.stringMatching(/promoção.*40,00/)]);
    aplicarImportacao(ctx, p);
    expect(lerProduto(ctx, id).variacoes[0]?.precoAtualCentavos).toBe(4000);
  });
});
