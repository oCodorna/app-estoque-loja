import { readFile, rm } from 'node:fs/promises';
import { beforeEach, expect, it } from 'vitest';
import { criarContextoTeste, criarPeca, plataformaFalsa, type ContextoTeste } from '../../../../testes/apoio';
import type { ContextoOperacao } from '../../../principal/nucleo/contexto';
import type { ModeloEtiqueta, PedidoEtiquetas } from '../contrato';
import { apagarModelo, gerarEtiquetas, listarModelos, prepararEtiquetas, salvarModelo, sugerirEtiquetas } from './etiquetas';
import { larguras, montarHtml, type DadosEtiqueta } from './etiquetas-html';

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

/** Barras de cada desenho do HTML, em mm, com a sobra até a borda onde o desenho é recortado. */
function medirDesenhos(html: string) {
  return [...html.matchAll(/<svg[^>]*viewBox="0 0 ([\d.]+) [\d.]+"[^>]*style="width:([\d.]+)mm[^>]*><path d="([^"]*)"/g)].map((m) => {
    const mm = Number(m[2]) / Number(m[1]);
    const barras = [...(m[3] ?? '').matchAll(/M([\d.]+) ([\d.]+)h([\d.]+)/g)].map((b) => ({
      x: Number(b[1]) * mm,
      y: Number(b[2]) * mm,
      largura: Number(b[3]) * mm,
    }));
    return { barras, sobra: Number(m[2]) - Math.max(...barras.map((b) => b.x + b.largura)) };
  });
}

it.each(['40 x 25', '50 x 30', '33 x 22', '65 etiquetas', '33 etiquetas', '21 etiquetas'])(
  'modelo %s: barras inteiras, em pontos da impressora, com branco dos dois lados e dentro da etiqueta',
  (nome) => {
    const m = modelo(nome);
    const naFileira = m.colunas;
    // Gerado pelo programa, de fábrica, EAN-8 e referência com letra.
    for (const codigo of ['2000000000015', '7891234567895', '12345670', 'AB-123']) {
      const v = criarPeca(ctx);
      ctx.banco.executar('UPDATE variacoes SET codigo_barras = ? WHERE id = ?', [codigo, v]);
      const { html } = prepararEtiquetas(ctx, pedido({ modeloId: m.id, itens: [{ variacaoId: v, quantidade: naFileira }], mostrarLoja: true }));
      const desenhos = medirDesenhos(html);
      // O Chromium arredonda o recorte para pixel (0,26 mm): barra encostada nele sai cortada no PDF.
      for (const d of desenhos) expect(d.sobra).toBeGreaterThan(0.6);
      const partes = larguras(codigo);
      const esperadas = partes.filter((_, i) => i % 2 === 0);
      const barras = desenhos.flatMap((d) => d.barras);
      expect(barras).toHaveLength(naFileira * esperadas.length);
      for (let c = 0; c < naFileira; c++) {
        const minhas = barras.slice(c * esperadas.length, (c + 1) * esperadas.length);
        const [primeira, ultima] = [minhas[0], minhas.at(-1)];
        if (!primeira || !ultima) throw new Error('Sem barras');
        const modulo = primeira.largura / (esperadas[0] ?? 1);
        expect(modulo).toBeGreaterThanOrEqual(0.25 - 1e-9); // 2 pontos a 203 dpi
        minhas.forEach((b, i) => {
          expect(b.largura).toBeCloseTo((esperadas[i] ?? 0) * modulo, 6);
          expect(b.x / 0.125).toBeCloseTo(Math.round(b.x / 0.125), 6);
        });
        // EAN-13 pede 11 módulos de branco, o maior dos três tipos; meio ponto é o arredondamento.
        const esquerda = m.margemEsquerdaMm + c * (m.larguraMm + m.espacoHorizontalMm);
        const branco = 11 * modulo - 0.0626;
        expect(primeira.x - esquerda).toBeGreaterThanOrEqual(branco);
        expect(esquerda + m.larguraMm - ultima.x - ultima.largura).toBeGreaterThanOrEqual(branco);
      }
    }
  },
);

/** Largura de cada letra da Arial em negrito, em milésimos do tamanho da letra. */
const ARIAL: Record<string, number> = {};
for (const [largura, letras] of Object.entries({
  278: ' \u00a0,.·Iijl', 333: '-ft', 389: 'r', 500: 'z', 556: '$0123456789Jacekvxsy', 611: 'FLTZbdghnopqu', 667: 'EPSVXY',
  722: 'ABCDHKNRU', 778: 'GOQw', 833: 'M', 889: 'm', 944: 'W',
})) {
  for (const letra of letras) ARIAL[letra] = Number(largura) / 1000;
}
const medir = (texto: string) =>
  [...texto].reduce((soma, letra) => {
    const largura = ARIAL[letra];
    if (largura === undefined) throw new Error(`Sem a largura de "${letra}"`);
    return soma + largura;
  }, 0);

/** Linhas de cor, tamanho e preço de cada etiqueta, com a largura de cada parte em mm. */
function medirTextos(html: string) {
  return html.split('<div class="etiqueta"').slice(1).map((etiqueta) =>
    [...etiqueta.matchAll(/<div class="meio" style="font-size:([\d.]+)mm[^>]*>(.*?)<\/div>/g)].map((m) => {
      const parte = (padrao: RegExp) => padrao.exec(m[2] ?? '')?.[1] ?? '';
      const [cor, tamanho] = [parte(/class="cor">([^<]*)/), parte(/class="tamanho">([^<]*)/)];
      const [antes, preco] = [parte(/<s>([^<]*)/), parte(/<b>([^<]*)/)];
      const letra = Number(m[1]);
      const larguraPreco = preco === '' ? 0 : letra * (medir(preco) + (antes ? medir(antes) * 0.75 + medir(' ') : 0));
      const vao = cor + tamanho && preco ? 2 : 0;
      return { cor, tamanho, antes, preco, letra, larguraCor: letra * medir(cor), fixo: letra * medir(tamanho) + larguraPreco + vao };
    }),
  );
}
const MODELOS = ['40 x 25', '50 x 30', '33 x 22', '65 etiquetas', '33 etiquetas', '21 etiquetas'];
const etiqueta = (partes: Partial<DadosEtiqueta>): DadosEtiqueta => ({
  codigo: '2000000000015', produto: 'Camisa polo', cor: 'Azul', tamanho: 'M', precoCentavos: 12990, precoAntesCentavos: null, ...partes,
});

it.each(MODELOS)('modelo %s: toda cor e tamanho do programa cabe inteiro, com e sem promoção', (nome) => {
  const nomes = (tabela: string) => ['', ...ctx.banco.todos<{ nome: string }>(`SELECT nome FROM ${tabela} WHERE id > 1`).map((x) => x.nome)];
  const etiquetas = nomes('cores').flatMap((cor) =>
    nomes('tamanhos').flatMap((tamanho) => [
      etiqueta({ cor, tamanho }),
      etiqueta({ cor, tamanho, precoCentavos: 9990, precoAntesCentavos: 12990 }),
      etiqueta({ cor, tamanho, precoCentavos: 119990, precoAntesCentavos: 129990 }),
    ]),
  );
  expect(etiquetas).toHaveLength(14 * 19 * 3);
  const m = modelo(nome);
  for (const loja of [null, 'Minha loja']) {
    const medidas = medirTextos(montarHtml(etiquetas, m, { mostrarPreco: true, loja, posicaoInicial: 1 }).html);
    expect(medidas).toHaveLength(etiquetas.length);
    medidas.forEach((linhas, i) => {
      const e = etiquetas[i];
      const junto = (parte: 'cor' | 'tamanho' | 'antes' | 'preco') => linhas.map((l) => l[parte]).join('');
      expect(junto('cor')).toBe(e?.cor);
      expect(junto('tamanho').replace(' · ', '')).toBe(e?.tamanho);
      expect(junto('preco')).not.toBe('');
      expect(junto('antes') !== '').toBe(e?.precoAntesCentavos !== null);
      for (const l of linhas) expect(l.larguraCor + l.fixo).toBeLessThanOrEqual(m.larguraMm - 3);
    });
  }
});

it('nome comprido: só a cor pode ser cortada, nunca o tamanho nem o preço', () => {
  const baixa = { ...modelo('33 x 22'), alturaMm: 15 };
  for (const m of [...MODELOS.map(modelo), baixa]) {
    for (const tamanho of ['GG', 'Do 46 ao 54 com elastano e cintura alta']) {
      for (const antes of [null, 12990]) {
        const e = etiqueta({ cor: 'Azul-marinho estonado com detalhe branco', tamanho, precoCentavos: 9990, precoAntesCentavos: antes });
        const { html } = montarHtml([e], m, { mostrarPreco: true, loja: null, posicaoInicial: 1 });
        const linhas = medirTextos(html)[0] ?? [];
        expect(linhas.map((l) => l.tamanho).join('')).toBe(` · ${tamanho}`);
        expect(linhas.some((l) => l.preco)).toBe(true);
        for (const l of linhas) expect(l.fixo).toBeLessThanOrEqual(m.larguraMm - 3);
        expect(html).toMatch(/\.cor \{[^}]*text-overflow: ellipsis/);
        expect(html).toMatch(/\.tamanho, \.preco \{ flex: none/);
      }
    }
  }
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
  expect(html).toContain('<span class="cor">Azul</span><span class="tamanho"> · M</span>');
  const sem = prepararEtiquetas(ctx, pedido({ itens, mostrarPreco: false })).html;
  expect(sem).not.toMatch(/39,90|Minha loja/);
});

it('recusa pedido vazio, exagerado e código que não cabe legível', () => {
  const v = criarPeca(ctx);
  expect(() => prepararEtiquetas(ctx, pedido({}))).toThrow(/pelo menos uma peça/);
  expect(() => prepararEtiquetas(ctx, pedido({ itens: [{ variacaoId: v, quantidade: 3001 }] }))).toThrow(/em partes/);
  ctx.banco.executar("UPDATE variacoes SET codigo_barras = 'REFERENCIA-MUITO-COMPRIDA-123' WHERE id = ?", [v]);
  expect(() => prepararEtiquetas(ctx, pedido({ itens: [{ variacaoId: v, quantidade: 1 }] }))).toThrow(/não cabe nesta etiqueta/);
  // Código gerado pelo programa: 95 módulos mais o branco, a 0,25 mm, pedem 29,25 mm.
  ctx.banco.executar("UPDATE variacoes SET codigo_barras = '2000000000015' WHERE id = ?", [v]);
  const comLargura = (larguraMm: number) => {
    const modeloId = salvarModelo(ctx, { ...modelo('40 x 25'), id: null, nome: `Rolo de ${larguraMm}`, larguraMm });
    return () => prepararEtiquetas(ctx, pedido({ modeloId, itens: [{ variacaoId: v, quantidade: 1 }] }));
  };
  expect(comLargura(29)).toThrow(/Escolha uma etiqueta mais larga/);
  expect(comLargura(29.5)).not.toThrow();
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

it('sugere a loja toda na quantidade em estoque, com filtro de categoria e marca', () => {
  const calca = criarPeca(ctx, { nome: 'Calça', saldo: 3 });
  const blusa = criarPeca(ctx, { nome: 'Blusa', saldo: 2 });
  criarPeca(ctx, { nome: 'Sem estoque' });
  const parada = criarPeca(ctx, { nome: 'Desativada', saldo: 1 });
  ctx.banco.executar('UPDATE produtos SET ativo = 0 WHERE id = (SELECT produto_id FROM variacoes WHERE id = ?)', [parada]);
  const categoriaId = ctx.banco.executar("INSERT INTO categorias (nome, criado_em) VALUES ('Calças', '2026-01-02 10:00:00')").id;
  const marcaId = ctx.banco.executar("INSERT INTO marcas (nome, criado_em) VALUES ('Boa', '2026-01-02 10:00:00')").id;
  ctx.banco.executar("UPDATE produtos SET categoria_id = ? WHERE nome = 'Calça'", [categoriaId]);
  ctx.banco.executar("UPDATE produtos SET marca_id = ? WHERE nome = 'Blusa'", [marcaId]);
  const pedir = (todas: { categoriaId?: number | null; marcaId?: number | null }) =>
    sugerirEtiquetas(ctx, { todas }).map((i) => [i.peca.variacaoId, i.quantidade]);
  expect(pedir({})).toEqual([[blusa, 2], [calca, 3]]);
  expect(pedir({ categoriaId, marcaId: null })).toEqual([[calca, 3]]);
  expect(pedir({ marcaId })).toEqual([[blusa, 2]]);
  expect(pedir({ categoriaId, marcaId })).toEqual([]);
});
