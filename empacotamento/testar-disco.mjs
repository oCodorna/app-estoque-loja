// Instala no Wine com pouco espaço simulado (disco-pequeno.c), do zero e por cima da versão antiga. A regra que ele cobra:
// ou o instalador diz que deu certo e o programa está inteiro, ou diz que falhou e tudo está como antes, com os dados intactos.
// Uso, na raiz: node empacotamento/testar-disco.mjs <instalador antigo> <novo> <pasta win-unpacked do novo> [filtro]
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [antigo, novo, esperado] = process.argv.slice(2, 5).map((a) => resolve(a));
const filtro = new RegExp(process.argv[5] ?? '.');
const tmp = resolve('empacotamento/.tmp');
const lib = join(tmp, 'wine/usr/lib');
const wine = join(lib, 'wine/wine64');
const so = join(tmp, 'disco-pequeno.so');
execFileSync('gcc', ['-shared', '-fPIC', '-O2', '-o', so, 'empacotamento/disco-pequeno.c', '-ldl']);

const ambiente = (prefixo, extra = {}) => {
  const env = {
    ...process.env, WINEPREFIX: prefixo, WINEDEBUG: '-all', WINEDLLOVERRIDES: 'winemenubuilder.exe=d;mscoree=d;mshtml=d;powershell.exe=d',
    LD_LIBRARY_PATH: `${join(lib, 'x86_64-linux-gnu/wine/x86_64-unix')}:${join(lib, 'x86_64-linux-gnu')}`, ...extra,
  };
  delete env.DISPLAY;
  return env;
};
const rodar = (args, env) => new Promise((ok) => {
  const p = spawn(wine, args, { env, stdio: 'ignore' });
  const limite = setTimeout(() => p.kill('SIGKILL'), 240_000);
  p.on('exit', (codigo) => { clearTimeout(limite); ok(codigo); });
});
const parar = (env, como) => { try { execFileSync(join(lib, 'wine/wineserver'), [como], { env, stdio: 'ignore', timeout: 60_000 }); } catch { /* já saiu */ } };
const lugares = (prefixo) => {
  const usuario = join(prefixo, 'drive_c/users', readdirSync(join(prefixo, 'drive_c/users')).find((u) => u !== 'Public'));
  const local = join(usuario, 'AppData/Local');
  return { local, programas: join(local, 'Programs'), programa: join(local, 'Programs/estoque-loja'), dados: join(usuario, 'AppData/Roaming/Estoque da Loja/dados'), atalho: join(usuario, 'Desktop/Estoque da Loja.lnk') };
};
const arquivos = (pasta) => (existsSync(pasta) ? readdirSync(pasta, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name).slice(pasta.length + 1)).sort() : []);
const retrato = (pasta) => createHash('sha256').update(arquivos(pasta).map((a) => `${a} ${createHash('sha1').update(readFileSync(join(pasta, a))).digest('hex')}`).join('\n')).digest('hex');

function preparar(prefixo, origem) {
  rmSync(prefixo, { recursive: true, force: true });
  // A pasta windows (1,3 GB) vai por ligação; o resto, que muda, é copiado.
  cpSync(origem, prefixo, { recursive: true, verbatimSymlinks: true, filter: (de) => de !== join(origem, 'drive_c/windows') });
  execFileSync('cp', ['-al', join(origem, 'drive_c/windows'), join(prefixo, 'drive_c/windows')]);
  for (const s of ['system32', 'syswow64']) rmSync(join(prefixo, `drive_c/windows/${s}/WindowsPowerShell/v1.0/powershell.exe`), { force: true });
}

// Base para "por cima": a versão antiga instalada com espaço, mais um arquivo de dados.
const rodada = `disco-${process.pid}`; // duas rodadas podem correr juntas
const base = join(tmp, `${rodada}-base`);
preparar(base, join(tmp, 'prefixo-modelo'));
await rodar([antigo, '/S'], ambiente(base));
parar(ambiente(base), '-w');
mkdirSync(lugares(base).dados, { recursive: true });
writeFileSync(join(lugares(base).dados, 'loja.db'), 'dados da loja');
if (!existsSync(join(lugares(base).programa, 'Estoque da Loja.exe'))) throw new Error('A versão antiga não instalou.');

const casos = [];
for (const cima of [false, true]) {
  for (const mb of [300, 420, 500, 650, 5000]) casos.push({ nome: `${mb} MB livres`, cima, mb });
  // Passa pela conferência de espaço e o disco enche no meio.
  for (const mb of [60, 300, 420]) casos.push({ nome: `disco enche no meio, em ${mb} MB`, cima, mb, extra: { DISCO_MENTE: '1' }, falha: true });
}
casos.push({ nome: 'o Windows não deixa pôr a pasta nova no lugar', cima: true, mb: 5000, extra: { DISCO_RECUSA: 'estoque-loja.novo' }, falha: true });
casos.push({ nome: 'o Windows não deixa tirar a pasta antiga', cima: true, mb: 5000, extra: { DISCO_RECUSA: 'estoque-loja' }, falha: true });
casos.push({ nome: 'queda de luz no meio da troca, e instalar de novo sem espaço', cima: true, mb: 300, interrompida: true, falha: true });
casos.push({ nome: 'temporários em outro disco, com 520 MB no do programa', cima: false, mb: 520, tempFora: true, certo: true });
casos.push({ nome: 'temporários em outro disco, com 100 MB nele', cima: false, mb: 100, tempFora: 'pequeno', falha: true });

// Sobras de antes: nenhuma pode travar a instalação seguinte.
const resto = (pasta, ...nomes) => { mkdirSync(join(pasta, 'locales'), { recursive: true }); for (const n of nomes) writeFileSync(join(pasta, n), 'resto'); };
const sobra = (nome, cima, antesDe, mais = {}) => casos.push({ nome: `sobra: ${nome}`, cima, mb: 5000, antesDe, certo: true, ...mais });
sobra('.antigo pela metade, sem o .exe', true, (p) => resto(`${p}.antigo`, 'ffmpeg.dll', 'locales/pt-BR.pak'));
sobra('.antigo vazia', true, (p) => mkdirSync(`${p}.antigo`));
sobra('arquivo solto em estoque-loja, e instalar duas vezes', false, (p) => resto(p, 'ffmpeg.dll'), { vezes: 2 });
sobra('arquivo preso em .antigo', true, (p) => resto(`${p}.antigo`, 'ffmpeg.dll', 'preso.dll'), { extra: { DISCO_PRESO: '.antigo/preso.dll' }, fica: 'estoque-loja.antigo' });
casos.push({ nome: 'queda de luz no meio da troca, com um .exe preso em .antigo', cima: true, mb: 300, falha: true, fica: 'estoque-loja.antigo', extra: { DISCO_PRESO: '.antigo/Estoque da Loja.exe' },
  antesDe: (p) => { execFileSync('mv', [p, `${p}.antigo2`]); resto(`${p}.antigo`, 'Estoque da Loja.exe'); } });
casos.push({ nome: 'antivírus segura a leitura do app.asar por instantes', cima: true, mb: 5000, extra: { DISCO_ILEGIVEL: '.novo/resources/app.asar', DISCO_VEZES: '3' }, certo: true, leitura: true });
casos.push({ nome: 'antivírus nunca solta o app.asar', cima: true, mb: 5000, extra: { DISCO_ILEGIVEL: '.novo/resources/app.asar', DISCO_VEZES: '999999' }, falha: true, fica: 'estoque-loja.novo' }); // preso, nem o instalador consegue apagar; sai na próxima vez
casos.push({ nome: 'desinstalar com sobras de .novo, .antigo e .antigo2', desinstalar: ['/S'], cima: true, mb: 5000 });
casos.push({ nome: 'desinstalador chamado por uma atualização não apaga as sobras', desinstalar: ['/S', '--updated'], cima: true, mb: 5000 });

async function testar(caso, i) {
  const prefixo = join(tmp, `${rodada}-${i}`);
  preparar(prefixo, caso.cima ? base : join(tmp, 'prefixo-modelo'));
  const l = lugares(prefixo);
  const antes = { programa: retrato(l.programa), dados: retrato(l.dados), atalho: existsSync(l.atalho) };
  if (caso.interrompida) execFileSync('mv', [l.programa, `${l.programa}.antigo`]);
  caso.antesDe?.(l.programa);
  const extra = { ...caso.extra };
  let pasta = join(prefixo, 'drive_c'); // o disco inteiro: no Windows, os temporários ficam no mesmo disco do programa
  if (caso.tempFora) {
    const fora = join(prefixo, 'disco-d');
    mkdirSync(join(fora, 'temp'), { recursive: true });
    symlinkSync('../disco-d', join(prefixo, 'dosdevices/d:'));
    if (caso.tempFora === 'pequeno') pasta = fora;
    parar(ambiente(prefixo), '-w');
    for (const v of ['TEMP', 'TMP']) await rodar(['reg', 'add', 'HKCU\\Environment', '/v', v, '/d', 'D:\\temp', '/f'], ambiente(prefixo));
    parar(ambiente(prefixo), '-w');
  }
  const conta = join(prefixo, 'conta');
  writeFileSync(conta, Buffer.alloc(16));
  const env = ambiente(prefixo, { LD_PRELOAD: so, DISCO_PASTA: pasta, DISCO_MB: String(caso.mb), DISCO_CONTA: conta, ...extra });
  const inicio = Date.now();
  let codigo = await rodar([novo, '/S'], env);
  parar(env, '-w');
  for (let v = 1; v < (caso.vezes ?? 1) && codigo === 0; v++) { codigo = await rodar([novo, '/S'], env); parar(env, '-w'); }
  if (caso.desinstalar) {
    for (const s of ['novo', 'antigo', 'antigo2']) resto(`${l.programa}.${s}`, 'ffmpeg.dll');
    codigo = await rodar([join(l.programa, 'Uninstall Estoque da Loja.exe'), ...caso.desinstalar], env);
    parar(env, '-w');
    const ficou = readdirSync(l.programas);
    const certo = codigo === 0 && ficou.filter((n) => n !== 'estoque-loja').length === (caso.desinstalar.length === 1 ? 0 : 3) && !existsSync(join(l.programa, 'Estoque da Loja.exe')) && retrato(l.dados) === antes.dados;
    console.log(`${certo ? 'ok   ' : 'FALHA'} ${caso.nome} | código ${codigo}, ficou: ${ficou.join(', ') || 'nada'}`);
    rmSync(prefixo, { recursive: true, force: true });
    return certo;
  }
  const inteiro = arquivos(esperado).every((a) => existsSync(join(l.programa, a)) && statSync(join(l.programa, a)).size === statSync(join(esperado, a)).size) && existsSync(l.atalho);
  const igual = retrato(l.programa) === antes.programa && existsSync(l.atalho) === antes.atalho;
  const sobras = existsSync(l.programas) ? readdirSync(l.programas).filter((n) => /\.(novo|antigo\d*)$/.test(n) && n !== caso.fica) : [];
  const dadosIntactos = retrato(l.dados) === antes.dados;
  const deuCerto = codigo === 0;
  const certo = (deuCerto ? inteiro && !caso.falha : igual && !caso.certo && caso.mb !== 5000 || (caso.falha && igual)) && !sobras.length && dadosIntactos && (!caso.leitura || readFileSync(conta).readBigInt64LE(8) >= 3n);
  console.log(`${certo ? 'ok   ' : 'FALHA'} ${caso.cima ? 'por cima' : 'do zero '} | ${caso.nome} | código ${codigo}, programa ${inteiro ? 'novo inteiro' : igual ? (caso.cima ? 'antigo como estava' : 'não instalado, nada sobrou') : 'QUEBRADO'}${dadosIntactos ? '' : ', DADOS MEXIDOS'}${sobras.length ? `, sobrou ${sobras}` : ''} (${Math.round((Date.now() - inicio) / 1000)} s)`);
  rmSync(prefixo, { recursive: true, force: true });
  return certo;
}

const fila = casos.map((c, i) => [c, i]).filter(([c]) => filtro.test(`${c.cima ? 'por cima' : 'do zero'} ${c.nome}`));
let falhas = 0;
await Promise.all([0, 1, 2].map(async () => {
  for (let proximo; (proximo = fila.shift());) if (!(await testar(...proximo))) falhas++;
}));
rmSync(base, { recursive: true, force: true });
console.log(falhas ? `${falhas} caso(s) com falha.` : 'Tudo certo.');
process.exit(falhas ? 1 : 0);
