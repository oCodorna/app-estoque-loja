// Confere, sem executar nada, o pacote de uma variante. Uso: node verificar.js win10-x64
const fs = require('fs'), path = require('path');
const variante = process.argv[2] || 'win10-x64';
const saida = path.join(__dirname, 'saida', variante);
const trab = path.join(__dirname, '.tmp', variante);
const arch = variante.endsWith('ia32') ? 'ia32' : 'x64';
const pkg = require(path.join(trab, 'package.json'));
let falhas = 0;
const ok = (nome, cond, extra = '') => { if (!cond) falhas++; console.log(`${cond ? 'OK   ' : 'FALHA'} ${nome} ${extra}`); };
const pe = (arq) => {
  const b = fs.readFileSync(arq), p = b.readUInt32LE(0x3c);
  const valido = b.toString('latin1', 0, 2) === 'MZ' && b.toString('latin1', p, p + 4) === 'PE\0\0';
  const so = p + 24 + 40; // MajorOperatingSystemVersion no optional header
  return { valido, maquina: { 0x8664: 'x64', 0x14c: 'ia32' }[b.readUInt16LE(p + 4)] || '?',
    winMin: `${b.readUInt16LE(so + 8)}.${b.readUInt16LE(so + 10)}`, buf: b };
};
const listar = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? listar(path.join(d, e.name)) : [path.join(d, e.name)]);
const instalador = fs.readdirSync(saida).filter((f) => /Instalador.*\.exe$/.test(f));
ok('instalador gerado', instalador.length > 0);
for (const f of instalador) {
  // Cabecalho NSIS: marca 0xDEADBEEF "NullsoftInst", tamanho do cabecalho e tamanho total dos dados. Pega arquivo cortado.
  const b = fs.readFileSync(path.join(saida, f));
  const i = b.indexOf(Buffer.from('efbeadde4e756c6c736f6674496e7374', 'hex'));
  // Menor que 30 MB e o instalador temporario do desinstalador, sobra de geracao interrompida.
  const inteiro = b.length > 30 * 1048576 && i > 0 && b.length - (i - 4) === b.readUInt32LE(i + 20);
  ok('instalador NSIS inteiro', inteiro, `${f} ${(b.length / 1048576).toFixed(1)} MB`);
}
const pastaApp = path.join(saida, arch === 'ia32' ? 'win-ia32-unpacked' : 'win-unpacked');
const exe = pe(path.join(pastaApp, 'Estoque Loja Teste.exe'));
ok('programa e PE ' + arch, exe.valido && exe.maquina === arch, `subsistema minimo Windows ${exe.winMin}`);
ok('Electron ' + pkg.devDependencies.electron, exe.buf.includes('Electron/' + pkg.devDependencies.electron));
ok('nome do programa nos recursos', exe.buf.includes(Buffer.from('Estoque Loja Teste', 'utf16le')));
const nodes = listar(path.join(pastaApp, 'resources')).filter((f) => f.endsWith('.node'));
ok('so um binario nativo, fora do asar', nodes.length === 1, nodes.map((f) => path.relative(pastaApp, f)).join(', '));
for (const f of nodes) {
  const m = pe(f);
  ok('SQLite nativo e PE ' + arch, m.valido && m.maquina === arch, `subsistema minimo Windows ${m.winMin}`);
  const napi = m.buf.includes('napi_module_register') || m.buf.includes('napi_register_module_v1') || m.buf.includes('napi_create_function');
  console.log('     tipo: ' + (napi ? 'Node-API (nao depende da versao do Electron)' : 'preso ao ABI de uma versao do Electron'));
}
const asar = fs.readFileSync(path.join(pastaApp, 'resources', 'app.asar')).toString('latin1');
ok('versao no pacote ' + pkg.version, asar.includes(`"version": "${pkg.version}"`));
const cfg = require(path.join(trab, 'electron-builder.config.js'));
ok('configuracao nao apaga dados ao desinstalar', cfg.nsis.deleteAppDataOnUninstall === false);
process.exit(falhas ? 1 : 0);
