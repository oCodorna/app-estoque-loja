// Desenha recursos/icone.ico (programa, janela, instalador e desinstalador) e docs/imagens/icone-conferencia.png.
// É a etiqueta do visual (Simbolo, em src/tela/componentes/Marca.tsx), creme sobre o azul do menu. Em 16, 24 e 32, um desenho próprio, sem o cordão.
// Uso, na raiz: node empacotamento/gerar-icone.mjs   (precisa do Chromium do Playwright, como gerar-pdfs.mjs)
import { globSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { chromium } from 'playwright-core';

const AZUL = '#26507f', AZUL_ALTO = '#2d5483', CREME = '#f4ecdb', MOSTARDA = '#e09f3e';
const svg = (lado, dentro, raio) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${lado} ${lado}">
  <defs><linearGradient id="f" x2="0" y2="1"><stop stop-color="${AZUL_ALTO}"/><stop offset="1" stop-color="${AZUL}"/></linearGradient></defs>
  <rect width="${lado}" height="${lado}" rx="${raio}" fill="url(#f)"/>${dentro}</svg>`;
/** Nos pequenos, as beiras retas caem em pixel inteiro. */
const DESENHOS = {
  16: svg(16, `<path d="M6 4h7a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H6L2 8.6V7.4Z" fill="${CREME}"/><rect x="5" y="7" width="2" height="2" fill="${AZUL}"/>`, 3),
  24: svg(24, `<path d="M9 6h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9L3 13V11Z" fill="${CREME}"/><circle cx="9" cy="12" r="2" fill="${AZUL}"/>`, 5),
  32: svg(32, `<path d="M12 8h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H12L4 18v-4Z" fill="${CREME}"/><circle cx="12" cy="15" r="2.5" fill="${AZUL}"/><path d="M16 20h4m2 0h4" stroke="${MOSTARDA}" stroke-width="2"/>`, 7),
};
/** O mesmo caminho da tela. */
const grande = (n) => svg(48, `<g transform="translate(4.6 5.2) scale(.82)" fill="none" stroke="${MOSTARDA}" stroke-width="${n < 64 ? 3 : 2.4}" stroke-linecap="round">
  <path d="M20 14h20a4 4 0 0 1 4 4v18a4 4 0 0 1-4 4H20L9 31.5v-9Z" fill="${CREME}" stroke="none"/>
  <circle cx="18.5" cy="27" r="3.2" fill="${AZUL}" stroke="none"/>
  <path d="M18.5 27C8 27 3 20 5 13S15 3 18 9s-5 9-9 6"/><path d="M27 34h12" stroke-dasharray="4 4"/></g>`, 10);
const TAMANHOS = [16, 24, 32, 48, 64, 128, 256];

const navegador = await chromium.launch({ executablePath: globSync(`${homedir()}/.cache/ms-playwright/chromium-*/chrome-linux*/chrome`).at(-1) });
const pagina = await navegador.newPage({ viewport: { width: 1180, height: 680 } });
const imagens = [];
for (const n of TAMANHOS) {
  const { png, cor } = await pagina.evaluate(async ([texto, n]) => {
    const im = new Image(n, n);
    im.src = `data:image/svg+xml,${encodeURIComponent(texto)}`;
    await im.decode();
    const tela = Object.assign(document.createElement('canvas'), { width: n, height: n }), c = tela.getContext('2d');
    c.drawImage(im, 0, 0, n, n);
    return { png: tela.toDataURL().split(',')[1], cor: [...c.getImageData(0, 0, n, n).data] };
  }, [DESENHOS[n] ?? grande(n), n]);
  imagens.push({ n, png: Buffer.from(png, 'base64'), cor });
}

/** Até 128, no formato antigo (BMP com transparência), que toda parte do Windows lê; o de 256 vai em PNG. */
function bmp({ n, cor }) {
  const cabeca = Buffer.alloc(40), pontos = Buffer.alloc(n * n * 4), largura = Math.ceil(n / 32) * 4, mascara = Buffer.alloc(largura * n);
  cabeca.writeUInt32LE(40, 0); cabeca.writeInt32LE(n, 4); cabeca.writeInt32LE(n * 2, 8); cabeca.writeUInt16LE(1, 12); cabeca.writeUInt16LE(32, 14);
  cabeca.writeUInt32LE(pontos.length + mascara.length, 20);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { // de baixo para cima, em BGRA
    const [r, g, b, a] = cor.slice(((n - 1 - y) * n + x) * 4, ((n - 1 - y) * n + x) * 4 + 4);
    pontos.set([b, g, r, a], (y * n + x) * 4);
    if (a === 0) mascara[y * largura + (x >> 3)] |= 0x80 >> (x & 7);
  }
  return Buffer.concat([cabeca, pontos, mascara]);
}
const dados = imagens.map((i) => (i.n === 256 ? i.png : bmp(i)));
const indice = Buffer.alloc(6 + dados.length * 16);
indice.writeUInt16LE(1, 2); indice.writeUInt16LE(dados.length, 4);
let lugar = indice.length;
dados.forEach((d, i) => {
  const p = 6 + i * 16;
  indice[p] = indice[p + 1] = TAMANHOS[i] % 256;
  indice.writeUInt16LE(1, p + 4); indice.writeUInt16LE(32, p + 6); indice.writeUInt32LE(d.length, p + 8); indice.writeUInt32LE(lugar, p + 12);
  lugar += d.length;
});
const ico = Buffer.concat([indice, ...dados]);
writeFileSync('empacotamento/recursos/icone.ico', ico);

// Conferência: as mesmas imagens que foram para o .ico, em tamanho real, e as pequenas também ampliadas.
const fila = (lista, vezes = 1) => lista.map(({ n, png }) => `<figure><img width="${n * vezes}" height="${n * vezes}" src="data:image/png;base64,${png.toString('base64')}"><figcaption>${n}${vezes > 1 ? `, ampliado ${vezes}x` : ''}</figcaption></figure>`).join('');
await pagina.setContent(`<style>body{margin:0;font:14px sans-serif}section{padding:20px 24px;display:flex;gap:26px;align-items:end;height:340px;box-sizing:border-box}
  figure{margin:0;text-align:center}figcaption{margin-top:8px}img{image-rendering:pixelated}</style>
  ${[['#f3f3f3', '#111'], ['#202020', '#fff']].map(([fundo, letra]) => `<section style="background:${fundo};color:${letra}">${fila(imagens)}${fila(imagens.slice(0, 3), 4)}</section>`).join('')}`);
await pagina.screenshot({ path: 'docs/imagens/icone-conferencia.png', fullPage: true });
await navegador.close();
console.log(`icone.ico: ${TAMANHOS.join(', ')}; ${ico.length} bytes`);
