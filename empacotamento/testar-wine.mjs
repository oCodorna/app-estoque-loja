// Instala, usa, atualiza e desinstala o app no Wine, com tela virtual. NÃO é Windows de verdade.
// Antes: npm ci, empacotamento/preparar-wine-teste.sh (uma vez) e npm run instalador.
// Uso, na raiz: node empacotamento/testar-wine.mjs <instalador> <instalador de versão maior, feito com ajuste-de-teste.cjs>
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as esperar } from 'node:timers/promises';
import Database from 'better-sqlite3';
import { chromium } from 'playwright-core';
import { abrirTelaVirtual } from '../ferramentas/xvfb.mjs';

const [antigo, novo] = process.argv.slice(2).map((a) => resolve(a));
if (!antigo || !novo) throw new Error('Informe os dois instaladores.');
const NOME = 'Estoque da Loja';
const tmp = resolve('empacotamento/.tmp');
const prefixo = join(tmp, 'prefixo-teste');
const imagens = join(tmp, 'imagens');
const lib = join(tmp, 'wine/usr/lib');
const wine = join(lib, 'wine/wine64');
if (!existsSync(join(tmp, 'prefixo-modelo'))) throw new Error('Rode antes empacotamento/preparar-wine-teste.sh');

const conferir = (certo, texto) => {
  if (!certo) throw new Error(`Falhou: ${texto}`);
  console.log(`ok   ${texto}`);
};
const ate = async (condicao, texto, segundos = 90) => {
  for (const fim = Date.now() + segundos * 1000; Date.now() < fim; await esperar(500)) if (await condicao()) return;
  throw new Error(`Passou de ${segundos} s: ${texto}`);
};

rmSync(prefixo, { recursive: true, force: true });
rmSync(imagens, { recursive: true, force: true });
mkdirSync(imagens, { recursive: true });
cpSync(join(tmp, 'prefixo-modelo'), prefixo, { recursive: true, verbatimSymlinks: true });
// O PowerShell do Wine é um simulacro que responde sucesso a tudo, e o instalador entenderia "programa aberto".
for (const s of ['system32', 'syswow64']) rmSync(join(prefixo, `drive_c/windows/${s}/WindowsPowerShell/v1.0/powershell.exe`), { force: true });

const tela = await abrirTelaVirtual();
const env = {
  ...process.env, LANG: 'en_US.UTF-8', LANGUAGE: '', LC_ALL: '', DISPLAY: tela.display, WINEPREFIX: prefixo, WINEDEBUG: '-all',
  WINEDLLOVERRIDES: 'winemenubuilder.exe=d;mscoree=d;mshtml=d;powershell.exe=d',
  LD_LIBRARY_PATH: `${join(lib, 'x86_64-linux-gnu/wine/x86_64-unix')}:${join(lib, 'x86_64-linux-gnu')}`,
};
const rodar = (...args) => execFileSync(wine, args, { env, stdio: 'ignore', timeout: 300_000 });
rodar('reg', 'add', 'HKCU\\Software\\Wine\\Drivers', '/v', 'Graphics', '/d', 'x11', '/f'); // o modelo usa vídeo nulo

const usuario = join(prefixo, 'drive_c/users', readdirSync(join(prefixo, 'drive_c/users')).find((u) => u !== 'Public'));
const programa = join(usuario, 'AppData/Local/Programs/estoque-loja');
const exe = join(programa, `${NOME}.exe`);
const dados = join(usuario, 'AppData/Roaming', NOME, 'dados');
const pastaCopias = join(usuario, 'Documents/Backup do Estoque');
const copias = (tipo) => (existsSync(pastaCopias) ? readdirSync(pastaCopias).filter((n) => n.endsWith(`-${tipo}.db`)) : []);

/** Lê uma cópia do banco (com o -wal), para não mexer no original. */
function ler(pasta, arquivo) {
  const temp = mkdtempSync(join(tmpdir(), 'estoque-wine-'));
  for (const s of ['', '-wal']) if (existsSync(join(pasta, arquivo + s))) copyFileSync(join(pasta, arquivo + s), join(temp, `b.db${s}`));
  const db = new Database(join(temp, 'b.db'));
  const r = {
    marcas: db.prepare('SELECT nome FROM marcas ORDER BY id').pluck().all(),
    migracoes: db.prepare('SELECT numero FROM migracoes ORDER BY numero').pluck().all(),
    integro: db.pragma('integrity_check', { simple: true }) === 'ok',
  };
  db.close();
  rmSync(temp, { recursive: true });
  return r;
}

const portaLivre = () => new Promise((ok) => {
  const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); });
});
async function abrir() {
  const porta = await portaLivre();
  // --no-sandbox e --disable-gpu só no Wine. A porta de depuração é como este teste clica na janela.
  const processo = spawn(wine, [exe, '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${porta}`], { env, stdio: 'ignore' });
  const fim = new Promise((ok) => processo.once('exit', ok));
  let navegador;
  await ate(async () => {
    if (processo.exitCode !== null) throw new Error(`O programa fechou sozinho (código ${processo.exitCode}).`);
    navegador = await chromium.connectOverCDP(`http://127.0.0.1:${porta}`, { timeout: 5000 }).catch(() => undefined);
    return navegador !== undefined;
  }, 'abrir a janela', 120);
  let pagina;
  await ate(() => (pagina = navegador.contexts()[0]?.pages()[0]) !== undefined, 'achar a janela');
  pagina.setDefaultTimeout(60_000);
  await pagina.getByRole('navigation').waitFor();
  const foto = (nome) => pagina.screenshot({ path: join(imagens, `${nome}.png`) }).catch((e) => console.log(`     sem imagem ${nome}: ${e.message.split('\n')[0]}`));
  const fechar = async () => {
    await pagina.evaluate(() => { setTimeout(() => window.close(), 100); });
    await ate(() => processo.exitCode !== null, 'fechar o programa', 120);
    await fim;
    await navegador.close().catch(() => undefined);
  };
  return { pagina, foto, fechar };
}
async function novaMarca(pagina, nome) {
  await pagina.getByRole('link', { name: 'Marcas' }).click();
  await pagina.getByRole('button', { name: 'Nova marca' }).click();
  await pagina.keyboard.type(nome);
  await pagina.keyboard.press('Enter');
  await pagina.getByRole('cell', { name: nome, exact: true }).waitFor();
}
async function digitarData(pagina) {
  // 23122026 só é aceito se o campo estiver em dia/mês/ano.
  await pagina.evaluate(() => {
    const campo = Object.assign(document.createElement('input'), { type: 'date', id: 'prova-data' });
    campo.style.cssText = 'position:fixed;top:0;left:0;z-index:9999';
    document.body.append(campo);
  });
  await pagina.locator('#prova-data').click({ position: { x: 8, y: 8 } });
  await pagina.keyboard.type('23122026');
  const valor = await pagina.locator('#prova-data').inputValue();
  await pagina.locator('#prova-data').evaluate((campo) => campo.remove());
  return valor;
}
const versaoNaTela = (pagina) => pagina.evaluate(() => navigator.userAgent);

try {
  rodar(antigo, '/S');
  conferir(existsSync(exe), 'instalou na pasta do usuário');
  conferir(existsSync(join(usuario, `Desktop/${NOME}.lnk`)), 'criou o atalho na área de trabalho');
  conferir(existsSync(join(usuario, `AppData/Roaming/Microsoft/Windows/Start Menu/Programs/${NOME}.lnk`)), 'criou o atalho no menu Iniciar');
  const arquivosDoPrograma = readdirSync(programa, { recursive: true }).length;

  let app = await abrir();
  conferir(true, `a janela abriu (${(await versaoNaTela(app.pagina)).match(/Electron\/\S+/)?.[0]})`);
  const idioma = await app.pagina.evaluate(() => navigator.language);
  conferir(idioma === 'pt-BR' && (await digitarData(app.pagina)) === '2026-12-23', 'programa em pt-BR, campo de data em dia/mês/ano');
  await novaMarca(app.pagina, 'Marca da versão antiga');
  await app.foto('1-instalado');
  conferir(true, 'gravou uma marca pela tela');
  await ate(() => copias('diario').length === 1, 'cópia do dia');
  conferir(true, 'fez a cópia de segurança do dia');

  const inicio = Date.now();
  try { execFileSync(wine, [exe, '--no-sandbox', '--disable-gpu'], { env, stdio: 'ignore', timeout: 60_000 }); }
  catch (e) { if (e.code === 'ETIMEDOUT') throw new Error('Falhou: a segunda abertura do programa ficou rodando', { cause: e }); }
  conferir(await app.pagina.getByRole('navigation').isVisible(), `abrir de novo não cria outro programa (o segundo saiu em ${Math.round((Date.now() - inicio) / 1000)} s)`);
  await app.fechar();
  conferir(copias('fechamento').length === 1, 'fechou e guardou a cópia de fechamento');
  const antes = ler(dados, 'loja.db');
  conferir(antes.integro && antes.marcas.includes('Marca da versão antiga'), `banco em %APPDATA%\\${NOME}\\dados, migrações ${antes.migracoes}`);
  conferir(existsSync(join(dados, 'backup.json')), 'configuração de backup na mesma pasta');
  conferir(!existsSync(join(dados, 'erros.log')), 'nenhum erro no log');
  conferir(readdirSync(programa, { recursive: true }).length === arquivosDoPrograma, 'nada foi gravado na pasta do programa');

  rodar(novo, '/S');
  conferir(JSON.stringify(ler(dados, 'loja.db')) === JSON.stringify(antes), 'atualizar por cima não mexeu no banco');
  app = await abrir();
  const depois = ler(dados, 'loja.db');
  conferir(depois.migracoes.includes(9999), `versão nova abriu e aplicou a migração (${depois.migracoes})`);
  conferir(copias('antes-atualizar').length === 1, `cópia automática antes da migração: ${copias('antes-atualizar')[0]}`);
  const copia = ler(pastaCopias, copias('antes-atualizar')[0]);
  conferir(copia.integro && !copia.migracoes.includes(9999) && copia.marcas.includes('Marca da versão antiga'), 'a cópia é do banco de antes, íntegra e com os dados');
  await novaMarca(app.pagina, 'Marca da versão nova');
  conferir(await app.pagina.getByRole('cell', { name: 'Marca da versão antiga', exact: true }).isVisible(), 'a marca antiga aparece na versão nova');
  await app.foto('2-atualizado');
  await app.pagina.getByRole('link', { name: 'Cópias de segurança' }).click();
  await app.pagina.getByText('Guardada antes de atualizar o programa').waitFor();
  await app.foto('3-copias');
  await app.fechar();

  const final = JSON.stringify(ler(dados, 'loja.db'));
  const listaCopias = readdirSync(pastaCopias).join();
  const desinstalador = join(programa, `Uninstall ${NOME}.exe`);
  rodar(desinstalador, '/S');
  await ate(() => !existsSync(exe), 'desinstalar');
  conferir(!existsSync(join(usuario, `Desktop/${NOME}.lnk`)), 'desinstalou o programa e o atalho');
  conferir(JSON.stringify(ler(dados, 'loja.db')) === final, `os dados ficaram: ${JSON.parse(final).marcas.join(', ')}`);
  conferir(readdirSync(pastaCopias).join() === listaCopias, 'as cópias de segurança ficaram');
  if (existsSync(join(dados, 'erros.log'))) console.log(readFileSync(join(dados, 'erros.log'), 'utf8'));
  console.log(`Imagens em ${imagens}`);
} finally {
  try { execFileSync(join(lib, 'wine/wineserver'), ['-k'], { env, stdio: 'ignore', timeout: 30_000 }); } catch { /* já tinha saído */ }
  tela.parar();
}
