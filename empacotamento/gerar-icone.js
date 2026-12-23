// Gera um PNG 512x512 simples (icone provisorio), sem dependencias.
const zlib = require('zlib'), fs = require('fs');
const n = 512, raw = Buffer.alloc(n * (n * 4 + 1));
for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
  const camiseta = (y > 150 && y < 420 && x > 160 && x < 352) || (y > 130 && y < 230 && x > 90 && x < 422);
  const gola = (x - 256) ** 2 + (y - 125) ** 2 < 45 ** 2;
  raw.set(camiseta && !gola ? [255, 255, 255, 255] : [20, 110, 90, 255], y * (n * 4 + 1) + 1 + x * 4);
}
const bloco = (t, d) => {
  const b = Buffer.concat([Buffer.from(t), d]), len = Buffer.alloc(4), crc = Buffer.alloc(4);
  len.writeUInt32BE(d.length); crc.writeUInt32BE(zlib.crc32(b)); return Buffer.concat([len, b, crc]);
};
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(n, 0); ihdr.writeUInt32BE(n, 4); ihdr.set([8, 6, 0, 0, 0], 8);
fs.writeFileSync(process.argv[2], Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  bloco('IHDR', ihdr), bloco('IDAT', zlib.deflateSync(raw)), bloco('IEND', Buffer.alloc(0))]));
