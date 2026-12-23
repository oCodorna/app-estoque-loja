// Instala, usa, atualiza e desinstala o app no Wine, com tela virtual. NÃO é Windows de verdade.
// O programa instalado roda inteiro (processo principal, tela, banco), mas com a janela oculta: ao mostrá-la, o Chromium 156
// aborta no Wine 9, que só simula parte das funções de janela do Windows. Por isso não há imagens nem cliques aqui;
// os cliques são testados no Linux por "npm run janela".
// Antes: npm ci, empacotamento/preparar-wine-teste.sh (uma vez) e npm run instalador.
// Uso, na raiz: node empacotamento/testar-wine.mjs <instalador> <instalador de versão maior, feito com ajuste-de-teste.cjs>
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as esperar } from 'node:timers/promises';
import Database from 'better-sqlite3';
import { abrirTelaVirtual } from '../ferramentas/xvfb.mjs';

const [antigo, novo] = process.argv.slice(2).map((a) => resolve(a));
if (!antigo || !novo) throw new Error('Informe os dois instaladores.');
const NOME = 'Estoque da Loja';
const tmp = resolve('empacotamento/.tmp');
const prefixo = join(tmp, 'prefixo-teste');
const registroDoPrograma = join(tmp, 'programa.log');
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
rmSync(registroDoPrograma, { force: true });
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

// Encerra essa sessão: a próxima tem que nascer já ligada à tela virtual.
execFileSync(join(lib, 'wine/wineserver'), ['-w'], { env, stdio: 'ignore', timeout: 60_000 });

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
/** Conversa com o Chromium (tela) ou com o Node (processo principal) pela porta de depuração. */
async function conectar(url) {
  const ws = new WebSocket(url);
  await new Promise((ok, falhou) => { ws.onopen = ok; ws.onerror = () => falhou(new Error('Não conectou na depuração.')); });
  const espera = new Map();
  let numero = 0;
  ws.onmessage = ({ data }) => { const m = JSON.parse(data); espera.get(m.id)?.(m); espera.delete(m.id); };
  ws.onclose = () => { for (const ok of espera.values()) ok({ error: { message: 'o programa fechou' } }); };
  const pedir = async (method, params = {}) => {
    const m = await new Promise((ok) => {
      setTimeout(() => ok({ error: { message: 'sem resposta em 60 s' } }), 60_000).unref(); espera.set(++numero, ok); ws.send(JSON.stringify({ id: numero, method, params })); });
    if (m.error) throw new Error(`${method}: ${m.error.message}`);
    return m.result;
  };
  const avaliar = async (expression, awaitPromise = false) => {
    const r = await pedir('Runtime.evaluate', { expression, includeCommandLineAPI: true, awaitPromise, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  return { pedir, avaliar, desligar: () => ws.close() };
}

async function abrir() {
  const [portaTela, portaNode] = [await portaLivre(), await portaLivre()];
  const registro = openSync(registroDoPrograma, 'a');
  // --no-sandbox e --disable-gpu só no Wine.
  const processo = spawn(wine, [exe, '--no-sandbox', '--disable-gpu', '--enable-logging=stderr', `--remote-debugging-port=${portaTela}`, `--inspect-brk=${portaNode}`], {
    env: { ...env, WINEDEBUG: 'err+all,fixme-all' }, stdio: ['ignore', registro, registro],
  });
  const achar = async (porta, serve) => {
    let alvo;
    await ate(async () => {
      if (processo.exitCode !== null) throw new Error(`O programa fechou sozinho (código ${processo.exitCode}), ver ${registroDoPrograma}`);
      const lista = await fetch(`http://127.0.0.1:${porta}/json/list`, { signal: AbortSignal.timeout(5000) }).then((r) => r.json(), () => []);
      return (alvo = lista.find(serve)) !== undefined;
    }, `abrir o programa, ver ${registroDoPrograma}`, 120);
    return conectar(alvo.webSocketDebuggerUrl);
  };
  const principal = await achar(portaNode, () => true);
  await principal.pedir('Runtime.enable');
  await principal.pedir('Debugger.enable');
  void principal.pedir('Runtime.runIfWaitingForDebugger').catch(() => undefined); // às vezes só responde depois
  await esperar(1500);
  await principal.avaliar(`{
    const { app, BrowserWindow } = (typeof require === 'function' ? require : process.mainModule.require)('electron');
    for (const f of ['show', 'maximize', 'focus']) BrowserWindow.prototype[f] = () => undefined; // janela oculta, ver o começo do arquivo
    globalThis.prova = { app, BrowserWindow, segundasAberturas: 0 };
    app.on('second-instance', () => { globalThis.prova.segundasAberturas++; });
    1 }`);
  await principal.pedir('Debugger.resume');
  const tela = await achar(portaTela, (alvo) => alvo.type === 'page' && alvo.url.includes('renderer/index.html'));
  await ate(() => tela.avaliar(`!!document.querySelector('nav a')`), 'o menu aparecer');
  /** Mesmo caminho dos botões: tela -> ponte -> processo principal -> banco. */
  const chamar = async (nome, entrada) => {
    const r = await tela.avaliar(`window.loja.chamar(${JSON.stringify(nome)}, ${JSON.stringify(entrada)})`, true);
    if (!r.ok) throw new Error(`${nome}: ${JSON.stringify(r)}`);
    return r.valor;
  };
  const verTela = async (endereco, texto) => {
    await tela.avaliar(`location.hash = ${JSON.stringify(endereco)}`);
    await ate(() => tela.avaliar(`document.querySelector('main').textContent.includes(${JSON.stringify(texto)})`), `aparecer "${texto}" em ${endereco}`, 30);
  };
  const fechar = async () => {
    await principal.avaliar('setTimeout(() => prova.BrowserWindow.getAllWindows()[0].close(), 1000); 1');
    tela.desligar(); principal.desligar(); // o Node não termina com o inspetor ligado
    await ate(() => processo.exitCode !== null, 'fechar o programa', 120);
  };
  return { principal, tela, chamar, verTela, fechar };
}

try {
  rodar(antigo, '/S');
  conferir(existsSync(exe), 'instalou na pasta do usuário');
  conferir(existsSync(join(usuario, `Desktop/${NOME}.lnk`)), 'criou o atalho na área de trabalho');
  conferir(existsSync(join(usuario, `AppData/Roaming/Microsoft/Windows/Start Menu/Programs/${NOME}.lnk`)), 'criou o atalho no menu Iniciar');
  const arquivosDoPrograma = readdirSync(programa, { recursive: true }).length;

  let app = await abrir();
  conferir(true, `o programa instalado abriu e montou a tela (${(await app.tela.avaliar('navigator.userAgent')).match(/Electron\/\S+/)?.[0]}, versão ${await app.principal.avaliar('prova.app.getVersion()')})`);
  const idioma = await app.tela.avaliar("navigator.language + ' ' + new Date(2026, 11, 23).toLocaleDateString()");
  conferir(idioma === 'pt-BR 23/12/2026', `em português com o sistema em inglês: ${idioma}`);
  const pastaUsada = await app.principal.avaliar("prova.app.getPath('userData')");
  conferir(pastaUsada.endsWith(`\\AppData\\Roaming\\${NOME}`), `userData: ${pastaUsada}`);
  await app.chamar('cadastros.itens.salvar', { lista: 'marcas', nome: 'Marca da versão antiga' });
  await app.verTela('#/cadastros/marcas', 'Marca da versão antiga');
  conferir(true, 'gravou uma marca e ela aparece na tela');
  await ate(() => copias('diario').length === 1, 'cópia do dia');
  conferir(true, 'fez a cópia de segurança do dia');

  const inicio = Date.now();
  try { execFileSync(wine, [exe, '--no-sandbox', '--disable-gpu'], { env, stdio: 'ignore', timeout: 60_000 }); }
  catch (e) { if (e.code === 'ETIMEDOUT') throw new Error('Falhou: a segunda abertura do programa ficou rodando', { cause: e }); }
  conferir((await app.principal.avaliar('prova.segundasAberturas')) === 1 && (await app.principal.avaliar('prova.BrowserWindow.getAllWindows().length')) === 1, `abrir de novo não cria outro programa (o segundo saiu em ${Math.round((Date.now() - inicio) / 1000)} s)`);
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
  await app.chamar('cadastros.itens.salvar', { lista: 'marcas', nome: 'Marca da versão nova' });
  await app.verTela('#/cadastros/marcas', 'Marca da versão antiga');
  await app.verTela('#/cadastros/marcas', 'Marca da versão nova');
  conferir(true, 'a marca antiga e a nova aparecem na versão nova');
  await app.verTela('#/configuracoes/backup', 'Guardada antes de atualizar o programa');
  conferir(true, 'a cópia de antes da atualização aparece na tela de cópias');
  await app.fechar();

  const final = JSON.stringify(ler(dados, 'loja.db'));
  const listaCopias = readdirSync(pastaCopias).join();
  const desinstalador = join(programa, `Uninstall ${NOME}.exe`);
  rodar(desinstalador, '/S');
  await ate(() => !existsSync(exe) && !existsSync(join(usuario, `Desktop/${NOME}.lnk`)), 'remover o programa e o atalho');
  conferir(true, 'desinstalou o programa e o atalho');
  conferir(JSON.stringify(ler(dados, 'loja.db')) === final, `os dados ficaram: ${JSON.parse(final).marcas.join(', ')}`);
  conferir(readdirSync(pastaCopias).join() === listaCopias, 'as cópias de segurança ficaram');
  if (existsSync(join(dados, 'erros.log'))) console.log(readFileSync(join(dados, 'erros.log'), 'utf8'));
  console.log('Tudo certo.');
} finally {
  try { execFileSync(join(lib, 'wine/wineserver'), ['-k'], { env, stdio: 'ignore', timeout: 30_000 }); } catch { /* já tinha saído */ }
  tela.parar();
}
