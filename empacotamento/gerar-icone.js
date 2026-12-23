// Desenha recursos/icone.png (512x512): camiseta branca com etiqueta, fundo verde arredondado. Sem dependências.
const zlib = require('node:zlib'), fs = require('node:fs'), path = require('node:path');
const N = 512, AMOSTRAS = 4;
const VERDE = [15, 107, 90], BRANCO = [255, 255, 255], AMARELO = [250, 190, 60];
const camiseta = [[186, 112], [84, 164], [118, 252], [164, 232], [164, 408], [348, 408], [348, 232], [394, 252], [428, 164], [326, 112]];
const dentro = (p, x, y) => {
  let d = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) d = !d;
  }
  return d;
};
const cor = (x, y) => {
  const r = 96, cx = Math.min(Math.max(x, r), N - r), cy = Math.min(Math.max(y, r), N - r);
  if ((x - cx) ** 2 + (y - cy) ** 2 > r * r) return null;
  const gola = ((x - 256) / 70) ** 2 + ((y - 108) / 48) ** 2 < 1;
  if (!dentro(camiseta, x, y) || gola) return VERDE;
  return x > 268 && x < 324 && y > 250 && y < 322 && (x - 296) ** 2 + (y - 264) ** 2 > 36 ? AMARELO : BRANCO;
};
const cru = Buffer.alloc(N * (N * 4 + 1));
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
  let n = 0; const s = [0, 0, 0];
  for (let a = 0; a < AMOSTRAS; a++) for (let b = 0; b < AMOSTRAS; b++) {
    const c = cor(x + (a + 0.5) / AMOSTRAS, y + (b + 0.5) / AMOSTRAS);
    if (c) { n++; c.forEach((v, i) => (s[i] += v)); }
  }
  if (n) cru.set([...s.map((v) => Math.round(v / n)), Math.round((255 * n) / AMOSTRAS ** 2)], y * (N * 4 + 1) + 1 + x * 4);
}
const bloco = (t, d) => {
  const b = Buffer.concat([Buffer.from(t), d]), tam = Buffer.alloc(4), crc = Buffer.alloc(4);
  tam.writeUInt32BE(d.length); crc.writeUInt32BE(zlib.crc32(b));
  return Buffer.concat([tam, b, crc]);
};
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr.set([8, 6, 0, 0, 0], 8);
fs.writeFileSync(path.join(__dirname, 'recursos/icone.png'), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  bloco('IHDR', ihdr), bloco('IDAT', zlib.deflateSync(cru, { level: 9 })), bloco('IEND', Buffer.alloc(0))]));
