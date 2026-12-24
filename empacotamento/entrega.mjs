// Divide o instalador para um canal com limite de tamanho e faz o .bat que junta, confere o SHA-256 e avisa. Sai em release/entrega.
// Uso, na raiz, depois de npm run instalador e de gerar-pdfs.mjs: node empacotamento/entrega.mjs
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const MAXIMO = 45_000_000;
const release = resolve(process.env.ESTOQUE_SAIDA ?? 'release');
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const nome = `Estoque-da-Loja-Instalador-${version}.exe`;
const exe = readFileSync(join(release, nome));
const sha = createHash('sha256').update(exe).digest('hex');
const total = Math.ceil(exe.length / MAXIMO);
const tamanho = Math.ceil(exe.length / total);

const saida = join(release, 'entrega');
rmSync(saida, { recursive: true, force: true });
mkdirSync(saida);
const partes = Array.from({ length: total }, (_, i) => {
  const dados = exe.subarray(i * tamanho, (i + 1) * tamanho);
  const arquivo = `instalador-parte-${i + 1}-de-${total}.bin`;
  writeFileSync(join(saida, arquivo), dados);
  return { arquivo, bytes: dados.length };
});

// Em milhões de bytes, como o .bat mede. O programa e a folga são os mesmos números do instalador (instalador.nsh).
const numero = (arquivo, nome) => Number(new RegExp(`!define ${nome} (\\d+)`).exec(readFileSync(arquivo, 'utf8'))[1]) * 1.048576;
const milhoes = exe.length / 1e6;
const instalar = numero('empacotamento/.tmp/arquivos-do-programa.nsh', 'PROGRAMA_MB') + numero('empacotamento/instalador.nsh', 'FOLGA_MB') + milhoes;
const arredondar = (n) => Math.ceil(n / 50) * 50;
const trocas = {
  MB_JUNTAR: String(arredondar(milhoes + 20)), MB_TUDO: String(arredondar(milhoes + instalar)),
  FINAL: nome, SHA: sha, TOTAL: String(total),
  CHAMADAS: partes.map((p) => `call :parte "${p.arquivo}" ${p.bytes}\nif errorlevel 1 goto erro`).join('\n'),
  SOMA: partes.map((p) => `"${p.arquivo}"`).join('+'),
};
const texto = readFileSync('empacotamento/juntar.modelo.bat', 'utf8').replace(/@([A-Z_]+)@/g, (_, chave) => trocas[chave]);
// O cmd lê o arquivo na página 850 (a do Windows em português) e exige CR LF para achar os rótulos.
const CP850 = { á: 0xa0, ã: 0xc6, â: 0x83, à: 0x85, ç: 0x87, é: 0x82, ê: 0x88, í: 0xa1, ó: 0xa2, õ: 0xe4, ô: 0x93, ú: 0xa3, Á: 0xb5, Ã: 0xc7, Ç: 0x80, É: 0x90 };
writeFileSync(join(saida, 'CLIQUE AQUI para juntar o instalador.bat'), Buffer.from([...texto.replaceAll('\n', '\r\n')].map((c) => {
  const n = CP850[c] ?? c.charCodeAt(0);
  if (n > 127 && !CP850[c]) throw new Error(`Falta a letra "${c}" na tabela da página 850.`);
  return n;
})));
for (const pdf of readdirSync(release).filter((n) => n.endsWith('.pdf'))) copyFileSync(join(release, pdf), join(saida, pdf));
for (const n of readdirSync(saida)) console.log(String(readFileSync(join(saida, n)).length).padStart(10), n);
console.log(`SHA-256 de ${nome}: ${sha}`);
