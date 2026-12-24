// Instala, usa, atualiza e desinstala o app no Wine, com tela virtual. NÃO é Windows de verdade.
// O programa instalado roda inteiro (processo principal, tela, banco), mas com a janela oculta: ao mostrá-la, o Chromium 156
// aborta no Wine 9, que só simula parte das funções de janela do Windows. Por isso não há imagens nem cliques aqui;
// os cliques são testados no Linux por "npm run janela".
// Antes: npm ci, empacotamento/preparar-wine-teste.sh (uma vez) e npm run instalador.
// Uso, na raiz: node empacotamento/testar-wine.mjs <instalador>            instala do zero, usa e desinstala
//               node empacotamento/testar-wine.mjs <antigo> <mais novo> [nome]   o mesmo, atualizando por cima no meio
// Podem rodar ao mesmo tempo, cada um com um nome. O que o programa gerou (PDF, Excel) fica em .cache/prova-wine-*, para olhar.
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { setTimeout as esperar } from 'node:timers/promises';
import Database from 'better-sqlite3';
import { readSheet } from 'read-excel-file/node';
import { defeitos, medirCodigos } from '../ferramentas/medir-barras.mjs';
import { abrirTelaVirtual } from '../ferramentas/xvfb.mjs';

const [antigo, novo] = process.argv.slice(2, 4).map((a) => resolve(a));
if (!antigo) throw new Error('Informe o instalador.');
const modo = process.argv[4] ?? (novo ? 'atualizacao' : 'limpo');
const NOME = 'Estoque da Loja';
const tmp = resolve('empacotamento/.tmp');
const prefixo = join(tmp, `prefixo-teste-${modo}`);
const registroDoPrograma = join(tmp, `programa-${modo}.log`);
const provas = resolve(`.cache/prova-wine-${modo}`);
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
rmSync(provas, { recursive: true, force: true });
mkdirSync(provas, { recursive: true });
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
  const tem = (tabela) => db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(tabela) !== undefined;
  const tudo = (tabela) => (tem(tabela) ? db.prepare(`SELECT * FROM ${tabela}`).all() : []);
  const r = {
    vendas: tudo('vendas'), saldos: tudo('saldos'), pagamentos: tudo('pagamentos'),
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
    const { app, BrowserWindow, dialog, shell } = (typeof require === 'function' ? require : process.mainModule.require)('electron');
    for (const f of ['show', 'maximize', 'focus']) BrowserWindow.prototype[f] = () => undefined; // janela oculta, ver o começo do arquivo
    globalThis.prova = { app, BrowserWindow, segundasAberturas: 0, escolha: null, aberto: null };
    // As janelas do Windows de escolher e abrir arquivo não existem aqui: responde com o caminho que o teste mandar.
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: prova.escolha });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [prova.escolha] });
    shell.openPath = async (caminho) => { prova.aberto = caminho; return ''; };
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

/** Caminho do Windows -> arquivo aqui. */
const noLinux = (caminho) => join(prefixo, 'drive_c', caminho.replace(/^C:/i, '').replaceAll('\\', '/'));
const guardar = (caminho, nome) => { copyFileSync(noLinux(caminho), join(provas, nome)); return readFileSync(join(provas, nome)); };
const conferirPdf = (dados, texto) => conferir(dados.subarray(0, 5).toString() === '%PDF-' && dados.subarray(-10).includes('%%EOF') && dados.length > 3000, `${texto} (${Math.round(dados.length / 1024)} KB)`);

/** As letras vêm dentro do programa: a tela tem que carregar as duas famílias, sem cair na letra do Windows. */
async function conferirLetras(app) {
  const letras = await app.tela.avaliar(`(async () => {
    const familias = ['Figtree Variable', 'Familjen Grotesk Variable'];
    const usadas = getComputedStyle(document.body).fontFamily + getComputedStyle(document.querySelector('h1')).fontFamily;
    const carregadas = await Promise.all(familias.map((f) => document.fonts.load('16px "' + f + '"', 'Coleção ção')));
    return familias.map((f, i) => usadas.includes(f) && carregadas[i].length > 0 && carregadas[i].every((c) => c.status === 'loaded'));
  })()`, true);
  conferir(letras.every(Boolean), 'as duas letras embutidas carregaram e são as usadas na tela');
}

/** Os tamanhos grandes que vêm prontos, na ordem da loja e na tela. */
async function conferirTamanhos(app) {
  const nomes = (await app.chamar('cadastros.tamanhos.listar', {})).map((i) => i.nome);
  const inicio = nomes.indexOf('G1');
  conferir(inicio > 0 && nomes.slice(inicio - 1, inicio + 4).join() === 'XG,G1,G2,G3,34', `tamanhos em ordem: ${nomes.join(' ')}`);
  for (const nome of ['G1', 'G2', 'G3']) await app.verTela('#/cadastros/tamanhos', nome);
  conferir(true, 'G1, G2 e G3 aparecem na tela Tamanhos');
}

/** Uma venda na versão antiga, para a atualização ter o que guardar. A 0.1.0 ainda não vendia. */
async function venderNaAntiga(app) {
  const produtoId = await app.chamar('estoque.produtos.salvar', { nome: 'Vestido de antes', custoCentavos: 3000, precoCentavos: 8990, estoqueMinimo: 0, variacoes: [{ tamanhoId: 1, corId: 1 }] });
  const variacaoId = (await app.chamar('estoque.produtos.ler', { id: produtoId })).variacoes[0].id;
  await app.chamar('estoque.ajustes.registrar', { motivo: 'correcao', sentido: 'entrada', itens: [{ variacaoId, quantidade: 5 }] });
  await app.chamar('vendas.caixa.abrir', { trocoInicialCentavos: 5000 });
  await app.chamar('vendas.venda.registrar', {
    chave: crypto.randomUUID(), descontoCentavos: 0, pagamentos: [{ forma: 'dinheiro', valorCentavos: 8990 }],
    itens: [{ variacaoId, quantidade: 1, precoUnitarioCentavos: 8990, descontoCentavos: 0 }],
  });
  conferir(true, 'vendeu uma peça na versão antiga');
}

/** Um dia curto pelas mesmas operações dos botões, com documentos e cópia de segurança restaurada. */
async function usarTudo(app, caixaAberto = false) {
  const escolher = (caminho) => app.principal.avaliar(`prova.escolha = ${JSON.stringify(caminho)}; 1`);
  await app.chamar('configuracoes.loja.gravar', { 'loja.nome': 'Loja do Teste' });
  const produtoId = await app.chamar('estoque.produtos.salvar', { nome: 'Camiseta São João', custoCentavos: 2000, precoCentavos: 5990, estoqueMinimo: 0, variacoes: [{ tamanhoId: 1, corId: 1 }] });
  const variacaoId = (await app.chamar('estoque.produtos.ler', { id: produtoId })).variacoes[0].id;
  await app.chamar('estoque.ajustes.registrar', { motivo: 'correcao', sentido: 'entrada', itens: [{ variacaoId, quantidade: 10 }] });
  if (!caixaAberto) await app.chamar('vendas.caixa.abrir', { trocoInicialCentavos: 5000 });
  const { vendaId, totalCentavos } = await app.chamar('vendas.venda.registrar', {
    chave: crypto.randomUUID(), descontoCentavos: 0, pagamentos: [{ forma: 'dinheiro', valorCentavos: 11980 }],
    itens: [{ variacaoId, quantidade: 2, precoUnitarioCentavos: 5990, descontoCentavos: 0 }],
  });
  conferir(totalCentavos === 11980, 'cadastrou produto, deu entrada, abriu o caixa e vendeu 2 peças');

  await app.chamar('vendas.feitas.comprovante', { vendaId, formato: 'cupom' });
  conferirPdf(guardar(await app.principal.avaliar('prova.aberto'), 'comprovante.pdf'), 'PDF do comprovante');
  const area = `C:\\users\\${basename(usuario)}\\Desktop\\`;
  for (const m of await app.chamar('estoque.etiquetas.modelos')) {
    const nome = `etiquetas-${m.id}.pdf`;
    const quantidade = m.colunas * 2;
    await escolher(area + nome);
    await app.chamar('estoque.etiquetas.gerar', { modeloId: m.id, itens: [{ variacaoId, quantidade }], posicaoInicial: 1, mostrarPreco: true, mostrarLoja: true, destino: 'salvar' });
    guardar(area + nome, nome);
    const codigos = medirCodigos(join(provas, nome));
    const ruins = codigos.flatMap((c) => defeitos(c));
    const ultimas = codigos.map(({ barras }) => Math.round((100 * barras.at(-1).visivel) / barras.at(-1).largura));
    // EAN-13 tem 30 barras.
    conferir(codigos.length === quantidade && codigos.every((c) => c.barras.length === 30) && ruins.length === 0,
      `PDF de etiquetas "${m.nome}": ${codigos.length} códigos, última barra com ${Math.min(...ultimas)}% da largura ${ruins.slice(0, 3).join('; ')}`);
  }
  for (const formato of ['pdf', 'excel']) {
    const nome = `relatorio.${formato === 'pdf' ? 'pdf' : 'xlsx'}`;
    await escolher(area + nome);
    await app.chamar('relatorios.relatorio.exportar', { id: 'estoque-posicao', filtros: {}, formato });
    const conteudo = guardar(area + nome, nome);
    if (formato === 'pdf') conferirPdf(conteudo, 'PDF do relatório de estoque');
    else {
      const celulas = (await readSheet(join(provas, nome))).flat();
      conferir(celulas.includes('Camiseta São João') && celulas.includes(8), 'Excel do relatório abre e traz o produto com 8 peças');
    }
  }
  await escolher(`${area}modelo.xlsx`);
  await app.chamar('estoque.importacao.baixarModelo');
  guardar(`${area}modelo.xlsx`, 'modelo.xlsx');
  conferir((await readSheet(join(provas, 'modelo.xlsx'))).flat().includes('Produto'), 'Excel do modelo de importação abre');

  // Cópia de segurança com um "pendrive" (pasta à parte), restaurada de lá.
  mkdirSync(join(prefixo, 'drive_c/pendrive'));
  await escolher('C:\\pendrive');
  await app.chamar('configuracoes.backup.adicionarPasta');
  const situacao = await app.chamar('configuracoes.backup.copiarAgora');
  conferir(situacao.nivel === 'ok' && situacao.pastasExtras.length === 1, 'cópia feita agora, na pasta local e no "pendrive"');
  const feita = (await app.chamar('configuracoes.backup.listar')).copias.find((c) => c.tipo === 'manual' && c.caminho.startsWith('C:\\pendrive'));
  await app.chamar('cadastros.itens.salvar', { lista: 'marcas', nome: 'Marca depois da cópia' });
  await escolher(feita.caminho);
  const { caminho } = await app.chamar('configuracoes.backup.escolherArquivo');
  await app.chamar('configuracoes.backup.restaurar', { caminho });
  const restaurado = ler(dados, 'loja.db');
  const vendas = await app.chamar('relatorios.relatorio.gerar', { id: 'estoque-posicao', filtros: {} });
  conferir(restaurado.integro && !restaurado.marcas.includes('Marca depois da cópia') && JSON.stringify(vendas).includes('Camiseta São João'), 'restaurou a cópia do "pendrive": o que veio depois saiu e o produto continua lá');
  const guardada = copias('antes-restaurar');
  conferir(guardada.length === 1 && ler(pastaCopias, guardada[0]).marcas.includes('Marca depois da cópia'), 'antes de restaurar, guardou o estado que estava em uso');
  await app.chamar('cadastros.itens.salvar', { lista: 'marcas', nome: 'Marca depois de restaurar' });
  conferir(ler(dados, 'loja.db').marcas.includes('Marca depois de restaurar'), 'continua gravando depois de restaurar');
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
  await app.chamar('cadastros.itens.salvar', { lista: 'marcas', nome: 'Marca do começo' });
  if (!novo) { await conferirLetras(app); await conferirTamanhos(app); }
  await app.verTela('#/cadastros/marcas', 'Marca do começo');
  conferir(true, 'gravou uma marca e ela aparece na tela');
  await ate(() => copias('diario').length === 1, 'cópia do dia');
  conferir(true, 'fez a cópia de segurança do dia');

  const inicio = Date.now();
  try { execFileSync(wine, [exe, '--no-sandbox', '--disable-gpu'], { env, stdio: 'ignore', timeout: 240_000 }); } // folga para a máquina cheia; o tempo real sai no relato
  catch (e) { if (e.code === 'ETIMEDOUT') throw new Error('Falhou: a segunda abertura do programa ficou rodando', { cause: e }); }
  conferir((await app.principal.avaliar('prova.segundasAberturas')) === 1 && (await app.principal.avaliar('prova.BrowserWindow.getAllWindows().length')) === 1, `abrir de novo não cria outro programa (o segundo saiu em ${Math.round((Date.now() - inicio) / 1000)} s)`);
  const vendia = novo !== undefined && ler(dados, 'loja.db').migracoes.includes(200);
  if (!novo) await usarTudo(app);
  else if (vendia) await venderNaAntiga(app);
  await app.fechar();
  conferir(copias('fechamento').length === 1, 'fechou e guardou a cópia de fechamento');
  const antes = ler(dados, 'loja.db');
  conferir(antes.integro && antes.marcas.includes('Marca do começo'), `banco em %APPDATA%\\${NOME}\\dados, migrações ${antes.migracoes}`);
  conferir(existsSync(join(dados, 'backup.json')), 'configuração de backup na mesma pasta');
  conferir(!existsSync(join(dados, 'erros.log')), 'nenhum erro no log');
  conferir(readdirSync(programa, { recursive: true }).length === arquivosDoPrograma, 'nada foi gravado na pasta do programa');

  if (novo) {
    rodar(novo, '/S');
    conferir(JSON.stringify(ler(dados, 'loja.db')) === JSON.stringify(antes), 'atualizar por cima não mexeu no banco');
    app = await abrir();
    await conferirLetras(app);
    await conferirTamanhos(app);
    const depois = ler(dados, 'loja.db');
    const novas = depois.migracoes.filter((n) => !antes.migracoes.includes(n));
    conferir(novas.length > 0 && antes.migracoes.every((n) => depois.migracoes.includes(n)), `a versão ${await app.principal.avaliar('prova.app.getVersion()')} abriu e aplicou as migrações ${novas}`);
    conferir(copias('antes-atualizar').length === 1, `cópia automática antes da migração: ${copias('antes-atualizar')[0]}`);
    const copia = ler(pastaCopias, copias('antes-atualizar')[0]);
    conferir(copia.integro && String(copia.migracoes) === String(antes.migracoes) && copia.marcas.includes('Marca do começo'), 'a cópia é do banco de antes, íntegra e com os dados');
    await app.chamar('cadastros.itens.salvar', { lista: 'marcas', nome: 'Marca da versão nova' });
    await app.verTela('#/cadastros/marcas', 'Marca do começo');
    await app.verTela('#/cadastros/marcas', 'Marca da versão nova');
    conferir(true, 'a marca antiga e a nova aparecem na versão nova');
    await app.verTela('#/configuracoes/backup', 'Guardada antes de atualizar o programa');
    conferir(true, 'a cópia de antes da atualização aparece na tela de cópias');
    if (vendia) {
      conferir(['vendas', 'saldos', 'pagamentos'].every((t) => antes[t].length > 0 && antes[t].length === depois[t].length
        && antes[t].every((linha, i) => Object.entries(linha).every(([c, v]) => depois[t][i][c] === v))), 'a venda, o pagamento e o saldo de antes estão iguais na versão nova');
      await app.verTela('#/estoque/produtos', 'Vestido de antes');
    }
    await usarTudo(app, vendia);
    await app.fechar();
    conferir(!existsSync(join(dados, 'erros.log')), 'nenhum erro no log da versão nova');
  }

  const final = JSON.stringify(ler(dados, 'loja.db'));
  const listaCopias = readdirSync(pastaCopias).join();
  const desinstalador = join(programa, `Uninstall ${NOME}.exe`);
  const ico = readFileSync('empacotamento/recursos/icone.ico');
  const imagens = Array.from({ length: ico.readUInt16LE(4) }, (_, i) => ico.subarray(ico.readUInt32LE(18 + i * 16), ico.readUInt32LE(18 + i * 16) + ico.readUInt32LE(14 + i * 16)));
  conferir([exe, desinstalador].every((f) => { const b = readFileSync(f); return imagens.every((im) => b.includes(im)); }), `o programa e o desinstalador têm o ícone, nos ${imagens.length} tamanhos`);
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
