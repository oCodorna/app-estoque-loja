import { readFile, rm } from 'node:fs/promises';
import { beforeEach, expect, it } from 'vitest';
import { criarContextoTeste, criarPeca, plataformaFalsa, type ContextoTeste } from '../../../../testes/apoio';
import type { ContextoOperacao } from '../../../principal/nucleo/contexto';
import type { ModeloEtiqueta, PedidoEtiquetas } from '../contrato';
import { apagarModelo, gerarEtiquetas, listarModelos, prepararEtiquetas, salvarModelo, sugerirEtiquetas } from './etiquetas';
import { larguras } from './etiquetas-html';

let ctx: ContextoTeste;
beforeEach(() => {
  ctx = criarContextoTeste();
});
const modelo = (nome: string): ModeloEtiqueta => {
  const m = listarModelos(ctx).find((x) => x.nome.includes(nome));
  if (!m) throw new Error(`Sem modelo ${nome}`);
  return m;
};
const pedido = (partes: Partial<PedidoEtiquetas>): PedidoEtiquetas => ({
  modeloId: modelo('40 x 25').id,
  itens: [],
  posicaoInicial: 1,
  mostrarPreco: true,
  mostrarLoja: false,
  destino: 'abrir',
  ...partes,
});

/** Lê o EAN-13 de volta pelas larguras das barras, como um leitor faria. */
function decodificarEan13(partes: number[]): string {
  const bits = partes.map((l, i) => (i % 2 === 0 ? '1' : '0').repeat(l)).join('');
  const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
  const inverter = (s: string) => s.replace(/./g, (c) => (c === '1' ? '0' : '1'));
  const R = L.map(inverter);
  const G = R.map((r) => [...r].reverse().join(''));
  const PARIDADE = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
  const pedaco = (inicio: number, i: number) => bits.slice(inicio + i * 7, inicio + i * 7 + 7);
  let paridade = '';
  let texto = '';
  for (let i = 0; i < 6; i++) {
    const p = pedaco(3, i);
    paridade += L.includes(p) ? 'L' : 'G';
    texto += L.includes(p) ? L.indexOf(p) : G.indexOf(p);
  }
  for (let i = 0; i < 6; i++) texto += R.indexOf(pedaco(50, i));
  return `${PARIDADE.indexOf(paridade)}${texto}`;
}

it('as barras desenhadas voltam ao mesmo código', () => {
  for (const codigo of ['2000000000015', '7891234567895']) expect(decodificarEan13(larguras(codigo))).toBe(codigo);
  expect(larguras('12345670').reduce((a, b) => a + b)).toBe(67); // EAN-8
  expect(larguras('AB-123').reduce((a, b) => a + b)).toBe(101); // Code 128: 11 módulos por símbolo + 13 do fim
});

it('conta folhas a partir da posição escolhida e escapa o texto', () => {
  const v = criarPeca(ctx, { nome: 'Blusa <b>&' });
  const folha = modelo('33 etiquetas');
  const itens = [{ variacaoId: v, quantidade: 3 }];
  expect(prepararEtiquetas(ctx, pedido({ modeloId: folha.id, itens, posicaoInicial: 31 })).folhas).toBe(1);
  const duas = prepararEtiquetas(ctx, pedido({ modeloId: folha.id, itens, posicaoInicial: 32 }));
  expect(duas).toMatchObject({ folhas: 2, etiquetas: 3, pagina: { larguraMm: 210, alturaMm: 297 } });
  expect(duas.html).toContain('Blusa &lt;b&gt;&amp;');
  expect(() => prepararEtiquetas(ctx, pedido({ modeloId: folha.id, itens, posicaoInicial: 34 }))).toThrow('Esta folha tem só 33 etiquetas.');
  const rolo = prepararEtiquetas(ctx, pedido({ modeloId: modelo('33 x 22').id, itens: [{ variacaoId: v, quantidade: 4 }] }));
  expect(rolo).toMatchObject({ folhas: 2, pagina: { larguraMm: 105, alturaMm: 22 } });
});

it('mostra preço de/por na promoção, e esconde preço e loja se pedido', () => {
  const v = criarPeca(ctx, { preco: 5000 });
  ctx.banco.executar('UPDATE produtos SET preco_promocional_centavos = 3990');
  const itens = [{ variacaoId: v, quantidade: 1 }];
  const { html } = prepararEtiquetas(ctx, pedido({ itens, mostrarLoja: true }));
  expect(html).toMatch(/<s>R\$\s50,00<\/s> <b>R\$\s39,90/);
  expect(html).toContain('Minha loja');
  expect(html).toContain('Azul · M');
  const sem = prepararEtiquetas(ctx, pedido({ itens, mostrarPreco: false })).html;
  expect(sem).not.toMatch(/39,90|Minha loja/);
});

it('recusa pedido vazio, exagerado e código que não cabe legível', () => {
  const v = criarPeca(ctx);
  expect(() => prepararEtiquetas(ctx, pedido({}))).toThrow(/pelo menos uma peça/);
  expect(() => prepararEtiquetas(ctx, pedido({ itens: [{ variacaoId: v, quantidade: 3001 }] }))).toThrow(/em partes/);
  ctx.banco.executar("UPDATE variacoes SET codigo_barras = 'REFERENCIA-MUITO-COMPRIDA-123' WHERE id = ?", [v]);
  expect(() => prepararEtiquetas(ctx, pedido({ itens: [{ variacaoId: v, quantidade: 1 }] }))).toThrow(/não cabe nesta etiqueta/);
});

it('modelo próprio: grava, confere se cabe na folha e não deixa ficar sem nenhum', () => {
  const base = { ...modelo('21 etiquetas'), id: null, nome: 'Minha folha' };
  const id = salvarModelo(ctx, base);
  expect(() => salvarModelo(ctx, base)).toThrow(/Já existe/);
  expect(() => salvarModelo(ctx, { ...base, nome: 'Larga', colunas: 4 })).toThrow(/folha A4 tem 210 mm/);
  expect(() => salvarModelo(ctx, { ...base, nome: 'Alta', linhas: 9 })).toThrow(/folha A4 tem 297 mm/);
  salvarModelo(ctx, { ...base, id, tipo: 'termica', linhas: 5 });
  expect(modelo('Minha folha')).toMatchObject({ tipo: 'termica', linhas: 1 });
  for (const m of listarModelos(ctx)) if (m.id !== id) apagarModelo(ctx, m.id);
  expect(() => {
    apagarModelo(ctx, id);
  }).toThrow(/único tipo/);
});

it('sugere a quantidade em estoque do produto; abre o PDF ou salva onde a pessoa escolher', async () => {
  const v = criarPeca(ctx, { saldo: 4 });
  const produtoId = ctx.banco.valor<number>('SELECT produto_id FROM variacoes WHERE id = ?', [v]);
  expect(sugerirEtiquetas(ctx, { produtoId })).toMatchObject([{ quantidade: 4, peca: { variacaoId: v } }]);
  const abertos: string[] = [];
  const op = {
    ...ctx,
    plataforma: plataformaFalsa({
      gerarPdf: async () => new Uint8Array([1, 2]),
      abrirArquivo: async (c) => {
        abertos.push(c);
      },
    }),
  } as unknown as ContextoOperacao;
  const itens = [{ variacaoId: v, quantidade: 2 }];
  const r = await gerarEtiquetas(op, pedido({ itens }));
  expect(abertos).toEqual([r?.caminho]);
  expect([...(await readFile(r?.caminho ?? ''))]).toEqual([1, 2]);
  await rm(r?.caminho ?? '');
  expect(await gerarEtiquetas(op, pedido({ itens, destino: 'salvar' }))).toBeNull();
});
