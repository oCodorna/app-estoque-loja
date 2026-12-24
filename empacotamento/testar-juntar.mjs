// Roda no Wine o .bat de release/entrega: junção certa, repetida, com parte faltando, incompleta e estragada.
// O certutil do Wine 9 não calcula nada e o findstr dele ignora /i. Só na cópia de teste, o SHA-256 sai do 7z.exe de Windows que vem com o electron-builder
// (que escreve em maiúsculas). Uso, na raiz, depois de entrega.mjs e preparar-wine-teste.sh: node empacotamento/testar-juntar.mjs
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const tmp = resolve('empacotamento/.tmp');
const prefixo = join(tmp, 'prefixo-teste-juntar');
const lib = join(tmp, 'wine/usr/lib');
const release = resolve(process.env.ESTOQUE_SAIDA ?? 'release');
const origem = join(release, 'entrega');
const exe = readdirSync(release).find((n) => n.endsWith('.exe'));
const env = {
  ...process.env, WINEPREFIX: prefixo, WINEDEBUG: '-all', WINEDLLOVERRIDES: 'winemenubuilder.exe=d;mscoree=d;mshtml=d',
  LD_LIBRARY_PATH: `${join(lib, 'x86_64-linux-gnu/wine/x86_64-unix')}:${join(lib, 'x86_64-linux-gnu')}`,
};
const sha = (arquivo) => createHash('sha256').update(readFileSync(arquivo)).digest('hex');
const conferir = (certo, texto) => { if (!certo) throw new Error(`Falhou: ${texto}`); console.log(`ok   ${texto}`); };

rmSync(prefixo, { recursive: true, force: true });
const modelo = join(tmp, 'prefixo-modelo');
// A pasta windows (1,3 GB) vai por ligação; o resto é copiado.
cpSync(modelo, prefixo, { recursive: true, verbatimSymlinks: true, filter: (de) => de !== join(modelo, 'drive_c/windows') });
execFileSync('cp', ['-al', join(modelo, 'drive_c/windows'), join(prefixo, 'drive_c/windows')]);
for (const e of ['exe', 'dll']) copyFileSync(`empacotamento/node_modules/electron-winstaller/vendor/7z-x64.${e}`, join(prefixo, `drive_c/windows/system32/7z.${e}`));
// Pasta com espaço, parênteses e &, como as que o Windows e as pessoas criam.
const pasta = join(prefixo, 'drive_c/Loja & Cia (1)');
const bat = readdirSync(origem).find((n) => n.endsWith('.bat'));
const partes = readdirSync(origem).filter((n) => n.endsWith('.bin')).sort();
const final = join(pasta, exe);
const comecar = () => { rmSync(pasta, { recursive: true, force: true }); mkdirSync(pasta); for (const p of partes) copyFileSync(join(origem, p), join(pasta, p)); };
const original = readFileSync(join(origem, bat), 'latin1');
const deTeste = original.replace('certutil.exe" -hashfile "%~1" SHA256 |', '7z.exe" h -scrcSHA256 "%~1" |').replace(/set "SHA=(\w+)"/, (t) => t.replace(/[0-9a-f]{64}/, (h) => h.toUpperCase()));
if (deTeste === original) throw new Error('A troca do certutil não pegou.');
function rodar(extra = {}) {
  // O Wine refaz o LOCALAPPDATA ao abrir; para simular outro disco, troca no texto.
  writeFileSync(join(pasta, bat), extra.OUTRO_DISCO ? deTeste.replace('%LOCALAPPDATA:~0,2%', 'E:') : deTeste, 'latin1');
  const r = spawnSync(join(lib, 'wine/wine64'), ['cmd', '/c', bat], { cwd: pasta, env: { ...env, ...extra }, input: '\r\n', timeout: 90_000, encoding: 'latin1' });
  return { codigo: r.status, texto: r.stdout + r.stderr };
}
const semSobra = () => !readdirSync(pasta).some((n) => n.endsWith('.tmp'));

try {
  comecar();
  let r = rodar();
  if (process.env.MOSTRAR) console.log(r.texto);
  conferir(r.codigo === 0 && r.texto.includes('PRONTO!') && semSobra(), 'juntou as partes e disse PRONTO');
  conferir(sha(final) === sha(join(release, exe)), `o arquivo montado é idêntico ao instalador: ${sha(final)}`);
  r = rodar();
  conferir(r.codigo === 0 && r.texto.includes('PRONTO!') && !r.texto.includes('Juntando'), 'clicar de novo só confere o que já está pronto');

  comecar();
  rmSync(join(pasta, partes[1]));
  r = rodar();
  conferir(r.codigo === 1 && r.texto.includes(`FALTA UM ARQUIVO: ${partes[1]}`) && !r.texto.includes('PRONTO') && r.texto.includes('Extrair tudo') && !existsSync(final), 'parte faltando: diz qual, ensina o caso do .zip e não monta');

  comecar();
  writeFileSync(join(pasta, partes[2]), readFileSync(join(pasta, partes[2])).subarray(0, 1000));
  r = rodar();
  conferir(r.codigo === 1 && r.texto.includes(`ARQUIVO INCOMPLETO: ${partes[2]}`) && !r.texto.includes('PRONTO') && !existsSync(final), 'parte incompleta: diz qual e não monta');

  comecar();
  const dados = readFileSync(join(pasta, partes[0])); dados[12345] ^= 1;
  writeFileSync(join(pasta, partes[0]), dados);
  r = rodar();
  conferir(r.codigo === 1 && r.texto.includes('DEU CERTO: o arquivo montado') && !r.texto.includes('PRONTO') && !existsSync(final) && semSobra(), 'um bit trocado: recusa, apaga o que montou e não diz pronto');

  // Espaço, com o disco C: simulado de disco-pequeno.c (testar-disco.mjs explica).
  const so = join(tmp, 'disco-pequeno.so');
  execFileSync('gcc', ['-shared', '-fPIC', '-O2', '-o', so, 'empacotamento/disco-pequeno.c', '-ldl']);
  const [, juntar, tudo] = /PRECISA=(\d+)"[^]*?PRECISA=(\d+)"/.exec(original).map(Number);
  const comEspaco = (mb, mais = {}) => {
    comecar();
    writeFileSync(join(prefixo, 'conta'), Buffer.alloc(8));
    spawnSync(join(lib, 'wine/wineserver'), ['-k'], { env });
    const saida = rodar({ LD_PRELOAD: so, DISCO_PASTA: join(prefixo, 'drive_c'), DISCO_MB: String(mb), DISCO_CONTA: join(prefixo, 'conta'), ...mais });
    spawnSync(join(lib, 'wine/wineserver'), ['-k'], { env });
    if (process.env.MOSTRAR) console.log(saida.texto);
    return saida;
  };
  const mib = (milhoes) => Math.round(milhoes / 1.048576);
  r = comEspaco(mib(tudo - 60));
  conferir(r.codigo === 1 && /FALTA ESPA/.test(r.texto) && /Libere mais (5\d|6\d) MB/.test(r.texto) && !existsSync(final), `falta espaço para juntar e instalar (pede ${tudo} MB): diz quanto falta e não monta`);
  r = comEspaco(mib(tudo + 10));
  conferir(r.codigo === 0 && existsSync(final), `com ${tudo + 10} MB, monta`);
  r = comEspaco(mib(juntar + 10), { OUTRO_DISCO: '1' });
  conferir(r.codigo === 0 && existsSync(final), `em outro disco que não o do Windows, bastam ${juntar} MB`);
  r = comEspaco(60, { DISCO_MENTE: '1' });
  conferir(r.codigo === 1 && !r.texto.includes('PRONTO') && !existsSync(final) && semSobra(), 'o disco enche ao juntar: avisa, limpa e não diz pronto');
  console.log('Tudo certo.');
} finally {
  spawnSync(join(lib, 'wine/wineserver'), ['-k'], { env });
  rmSync(prefixo, { recursive: true, force: true });
}
