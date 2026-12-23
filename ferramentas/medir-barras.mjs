// Mede as barras dos códigos num PDF feito pelo programa: posição e largura do que aparece, já com os recortes.
// Decodificar não basta: o leitor aceita uma última barra cortada na tela, e a etiqueta impressa falha.
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

const MM = 25.4 / 72;
const vezes = (m, n) => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
];
const caixa = (pontos) => {
  const xs = pontos.map((p) => p[0]);
  const ys = pontos.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};
const cruzar = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];

/** Conteúdo de cada página, na ordem. O Chromium grava um bloco comprimido por página. */
function conteudos(pdf) {
  const texto = pdf.toString('latin1');
  return [...texto.matchAll(/\/Type\s*\/Page\b[^s].*?\/Contents (\d+) 0 R|\/Contents (\d+) 0 R/gs)].map((m) => {
    const inicio = texto.search(new RegExp(`(^|\\n)${m[1] ?? m[2]} 0 obj`));
    const dados = texto.indexOf('stream', inicio) + 6;
    return inflateSync(pdf.subarray(texto[dados] === '\r' ? dados + 2 : dados + 1), { finishFlush: 2 }).toString('latin1');
  });
}

/** Retângulos pretos de uma página: inteiros e o que sobra depois dos recortes, em mm a partir da esquerda. */
function retangulos(conteudo) {
  let estado = { m: [1, 0, 0, 1, 0, 0], recorte: [-1e9, -1e9, 1e9, 1e9], cor: '0 0 0' };
  const pilha = [];
  let formas = [];
  let recortar = false;
  const achados = [];
  const ponto = (x, y) => {
    const { m } = estado;
    return [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]];
  };
  for (const linha of conteudo.split('\n')) {
    let n = [];
    for (const t of linha.trim().split(/\s+/)) {
      if (/^[-+.\d]/.test(t)) {
        n.push(Number(t));
        continue;
      }
      if (t === 'q') pilha.push(estado);
      else if (t === 'Q') estado = pilha.pop() ?? estado;
      else if (t === 'cm') estado = { ...estado, m: vezes(n, estado.m) };
      else if (t === 'rg') estado = { ...estado, cor: n.join(' ') };
      else if (t === 'm') formas.push([ponto(n[0], n[1])]);
      else if (t === 'l') formas.at(-1)?.push(ponto(n[0], n[1]));
      else if (t === 're') formas.push([ponto(n[0], n[1]), ponto(n[0] + n[2], n[1] + n[3])]);
      else if (t.startsWith('W')) recortar = true;
      else if (t.startsWith('f')) {
        if (estado.cor === '0 0 0') for (const f of formas) achados.push({ inteiro: caixa(f), visivel: cruzar(caixa(f), estado.recorte) });
        formas = [];
      } else if (t === 'n') {
        if (recortar && formas.length) estado = { ...estado, recorte: cruzar(estado.recorte, caixa(formas.flat())) };
        formas = [];
        recortar = false;
      }
      n = [];
    }
  }
  return achados;
}

/** Um item por código: { pagina, topo, barras: [{ x, largura, visivel }] }, em mm, barras da esquerda para a direita. */
export function medirCodigos(arquivo) {
  return conteudos(readFileSync(arquivo)).flatMap((c, i) => {
    const barras = retangulos(c)
      .filter(({ inteiro: r }) => r[2] - r[0] < 3 / MM && r[3] - r[1] > 4 / MM)
      .map(({ inteiro: r, visivel: v }) => ({ topo: r[1], x: r[0] * MM, largura: (r[2] - r[0]) * MM, visivel: Math.max(0, v[2] - v[0]) * MM }))
      .sort((a, b) => Math.round(b.topo - a.topo) || a.x - b.x);
    const codigos = [];
    for (const b of barras) {
      const atual = codigos.at(-1);
      const ultima = atual?.barras.at(-1);
      // Dentro de um código o espaço é de até 4 módulos (2 mm); entre dois há pelo menos as margens brancas.
      if (ultima && Math.abs(atual.topo - b.topo) < 1 && b.x - ultima.x - ultima.largura < 2.2) atual.barras.push(b);
      else codigos.push({ pagina: i + 1, topo: b.topo, barras: [b] });
    }
    return codigos;
  });
}

/** Defeitos de um código, em frases; lista vazia = bom. `pontoMm`: ponto da impressora térmica de 203 dpi. */
export function defeitos({ barras }, pontoMm = 0.125) {
  const modulo = Math.min(...barras.map((b) => b.largura));
  const lista = [];
  if (modulo < 2 * pontoMm - 0.002) lista.push(`barra fina demais: ${modulo.toFixed(3)} mm`);
  for (const [i, b] of barras.entries()) {
    if (b.visivel < b.largura - 0.005) lista.push(`barra ${i + 1} de ${barras.length} cortada: sobra ${Math.round((100 * b.visivel) / b.largura)}%`);
    const pontos = Math.round((b.x + b.visivel) / pontoMm) - Math.round(b.x / pontoMm);
    const certo = Math.round(b.largura / modulo) * Math.round(modulo / pontoMm);
    if (pontos !== certo) lista.push(`barra ${i + 1} sai com ${pontos} pontos em vez de ${certo} a 203 dpi`);
  }
  return lista;
}
