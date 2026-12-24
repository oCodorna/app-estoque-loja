// Lista cada arquivo do programa com o tamanho, para o instalador conferir a extração (instalador.nsh) e a entrega saber o espaço.
const { readdirSync, statSync, writeFileSync } = require('node:fs');
const { join, relative } = require('node:path');

const MB = 1024 * 1024;
exports.gravarLista = (pasta, destino) => {
  const arquivos = readdirSync(pasta, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => join(f.parentPath, f.name))
    .map((f) => ({ nome: relative(pasta, f).replaceAll('/', '\\').replaceAll('$', '$$$$'), bytes: statSync(f).size }));
  // Conta blocos de 4 KB, como o disco.
  const programaMb = Math.ceil(arquivos.reduce((s, a) => s + Math.ceil(a.bytes / 4096) * 4096, 0) / MB);
  writeFileSync(destino, `!define PROGRAMA_MB ${programaMb}
!macro conferirArquivos
${arquivos.map((a) => `  !insertmacro conferirArquivo "${a.nome}" ${a.bytes}`).join('\n')}
!macroend
`);
  return programaMb;
};
