// Confere o pacote pronto, sem executar. Chamado pelo gerar.sh; falha = instalador não serve.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const asar = require('@electron/asar');
const raiz = path.join(__dirname, '..');
const copia = process.env.ESTOQUE_COPIA || path.join(__dirname, '.tmp/copia');
const saida = process.env.ESTOQUE_SAIDA || path.join(raiz, 'release');
process.env.ESTOQUE_COPIA = copia;
const pkg = require(path.join(copia, 'package.json'));
const cfg = require('./electron-builder.config.cjs');

let falhas = 0;
const ok = (texto, certo, extra = '') => { if (!certo) falhas++; console.log(`${certo ? 'ok   ' : 'FALHA'} ${texto} ${extra}`); };
const lerPe = (arquivo) => {
  const b = fs.readFileSync(arquivo), p = b.readUInt32LE(0x3c);
  return { b, x64: b.toString('latin1', 0, 2) === 'MZ' && b.toString('latin1', p, p + 4) === 'PE\0\0' && b.readUInt16LE(p + 4) === 0x8664 };
};

// Identidade: escrita aqui de propósito, para uma troca sem querer parar a geração.
ok('identidade não mudou', cfg.appId === 'br.com.estoquedaloja' && pkg.name === 'estoque-loja' && pkg.productName === 'Estoque da Loja');
ok('desinstalar não apaga os dados', cfg.nsis.deleteAppDataOnUninstall === false);

// A lista que o instalador usa para conferir a extração tem que ser a deste pacote.
const lista = fs.readFileSync(path.join(__dirname, '.tmp/arquivos-do-programa.nsh'), 'utf8');
const naLista = [...lista.matchAll(/conferirArquivo "(.+)" (\d+)/g)];
ok('instalador confere espaço e cada arquivo', cfg.nsis.include?.endsWith('instalador.nsh') && naLista.length > 20
  && naLista.every(([, f, bytes]) => fs.statSync(path.join(saida, 'win-unpacked', f.replaceAll('\\', '/'))).size === Number(bytes)), `${naLista.length} arquivos`);

const nome = `Estoque-da-Loja-Instalador-${pkg.version}.exe`;
const inst = fs.readFileSync(path.join(saida, nome));
const i = inst.indexOf(Buffer.from('efbeadde4e756c6c736f6674496e7374', 'hex')); // marca do NSIS
ok('instalador inteiro', inst.length > 30 * 1048576 && i > 0 && inst.length - (i - 4) === inst.readUInt32LE(i + 20), `${nome}, ${(inst.length / 1048576).toFixed(1)} MB`);

const app = path.join(saida, 'win-unpacked');
const exe = lerPe(path.join(app, `${pkg.productName}.exe`));
ok(`programa de Windows 64 bits, Electron ${pkg.devDependencies.electron}`, exe.x64 && exe.b.includes(`Electron/${pkg.devDependencies.electron}`));
ok('nome do programa nos recursos', exe.b.includes(Buffer.from(pkg.productName, 'utf16le')));

const pacote = path.join(app, 'resources/app.asar');
const itens = asar.listPackage(pacote, { isPack: false }).map((f) => f.replace(/\\/g, '/').replace(/^\//, ''));
const arquivos = itens.filter((f) => !('files' in asar.statFile(pacote, f, false)));
const lock = require(path.join(copia, 'package-lock.json')).packages;
const execucao = (f) => {
  const partes = f.split('node_modules/').slice(1).map((p) => p.split('/').slice(0, p[0] === '@' ? 2 : 1).join('/'));
  const chave = 'node_modules/' + partes.join('/node_modules/');
  return lock[chave] && !lock[chave].dev && !lock[chave].devOptional;
};
const estranhos = arquivos.filter((f) => !(f === 'package.json' || f.startsWith('out/') || (f.startsWith('node_modules/') && execucao(f))));
ok('só há build e dependências de execução', estranhos.length === 0, estranhos.slice(0, 5).join(', '));
const teste = arquivos.filter((f) => /\.(test|spec)\.|\.map$|(^|\/)test\.[cm]?js$|Tests\.js$|vitest\.config|(^|\/)(dev|testes|__tests__|ferramentas)\/|dados-ficticios/.test(f.replace(/^node_modules\/[^/]+\//, '')));
ok('sem testes, mapas ou ferramentas', teste.length === 0, teste.slice(0, 5).join(', '));
const ficticio = arquivos.filter((f) => f.startsWith('out/') && asar.extractFile(pacote, f).includes('LOJA-FICTICIA-SO-PARA-DESENVOLVIMENTO'));
ok('sem dados fictícios', ficticio.length === 0, ficticio.join(', '));
ok('nenhum banco de dados no pacote', !arquivos.some((f) => /\.db(-|$)/.test(f)));
const dentro = JSON.parse(asar.extractFile(pacote, 'package.json'));
ok('versão, name e productName dentro do pacote', dentro.version === pkg.version && dentro.name === pkg.name && dentro.productName === pkg.productName, dentro.version);
const principal = asar.extractFile(pacote, 'out/main/index.js').toString();
ok('appId do programa igual ao do instalador', principal.includes(cfg.appId));
ok('trava de uma instância só', principal.includes('requestSingleInstanceLock'));

// Letras do visual: o CSS só pode apontar para arquivos que estão no pacote, e as letras com acento (latin) têm que ser arquivo.
const css = arquivos.filter((f) => /^out\/renderer\/.*\.css$/.test(f)).map((f) => asar.extractFile(pacote, f).toString()).join('\n');
const pedidas = [...css.matchAll(/url\(["']?([^"')]+\.woff2)["']?\)/g)].map(([, u]) => path.posix.basename(u));
const letras = arquivos.filter((f) => f.endsWith('.woff2') && asar.extractFile(pacote, f).toString('latin1', 0, 4) === 'wOF2').map((f) => path.posix.basename(f));
ok('letras embutidas', ['figtree-latin-wght', 'familjen-grotesk-latin-wght'].every((l) => pedidas.some((p) => p.startsWith(l))) && pedidas.every((p) => letras.includes(p)), `${letras.length} arquivos`);

// Ícone: as imagens de recursos/icone.ico têm que estar no programa (janela e atalhos) e no instalador. O desinstalador é conferido pelo testar-wine.mjs.
const ico = fs.readFileSync(cfg.win.icon);
const imagens = Array.from({ length: ico.readUInt16LE(4) }, (_, n) => ico.subarray(ico.readUInt32LE(18 + n * 16), ico.readUInt32LE(18 + n * 16) + ico.readUInt32LE(14 + n * 16)));
ok('ícone no programa e no instalador', imagens.length > 3 && [exe.b, inst].every((b) => imagens.every((im) => b.includes(im))), `${imagens.length} tamanhos`);

// Nada desta máquina nem de quem gerou.
const { execFileSync } = require('node:child_process');
const pessoais = [os.homedir(), execFileSync('git', ['-C', raiz, 'log', '-1', '--format=%ae'], { encoding: 'utf8' }).trim()].filter((t) => t.length > 5);
const comPessoais = arquivos.filter((f) => pessoais.some((t) => asar.extractFile(pacote, f).includes(t)));
ok('sem caminho desta máquina nem e-mail de quem gerou', comPessoais.length === 0 && !pessoais.some((t) => exe.b.includes(t)), comPessoais.slice(0, 5).join(', '));

const nativos = fs.readdirSync(path.join(app, 'resources'), { recursive: true }).filter((f) => f.endsWith('.node'));
ok('um só binário nativo, o SQLite de Windows 64 bits', nativos.length === 1 && lerPe(path.join(app, 'resources', nativos[0])).x64, nativos.join(', '));
const pacotes = new Set(arquivos.filter((f) => f.startsWith('node_modules/')).map((f) => f.split('/').slice(1, f.split('/')[1][0] === '@' ? 3 : 2).join('/')));
console.log(`     ${arquivos.length} arquivos; dependências: ${[...pacotes].join(', ')}`);
process.exit(falhas ? 1 : 0);
