// Confere o resultado do build: dados fictícios e apoio de teste não podem ir para o programa instalado.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const PROIBIDOS = ['LOJA-FICTICIA-SO-PARA-DESENVOLVIMENTO'];
const OBRIGATORIOS = ['out/main/index.js', 'out/preload/index.js', 'out/renderer/index.html'];

const arquivos = readdirSync('out', { recursive: true })
  .map((nome) => join('out', String(nome)))
  .filter((caminho) => statSync(caminho).isFile());
const problemas = OBRIGATORIOS.filter((o) => !arquivos.includes(join(o))).map((o) => `faltou ${o}`);
for (const caminho of arquivos) {
  const texto = readFileSync(caminho, 'utf8');
  for (const p of PROIBIDOS) if (texto.includes(p)) problemas.push(`${caminho} contém dados fictícios (${p})`);
}
if (problemas.length > 0) {
  console.error(problemas.join('\n'));
  process.exit(1);
}
console.log(`Build conferido: ${arquivos.length} arquivos, sem dados fictícios.`);
