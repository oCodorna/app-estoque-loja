// Imagens das telas de um lote, na janela de verdade, com a loja inventada. Antes: npm run build e npm run dados:ficticios.
//   node ferramentas/janela-telas.mjs vendas                      todas as cenas de ferramentas/cenas/vendas.mjs
//   node ferramentas/janela-telas.mjs vendas vender caixa         só as cenas cujo nome tem "vender" ou "caixa"
//   node ferramentas/janela-telas.mjs vendas --so=700,escuro      só alguns tamanhos: 700, escuro, 125, 1920
//   node ferramentas/janela-telas.mjs vendas --lista              diz os nomes, sem abrir nada
//   node ferramentas/janela-telas.mjs todos                       todos os lotes
// Na VPS, dentro de uma vaga: vez.sh node ferramentas/janela-telas.mjs ...
//
// Saída: .cache/telas-<lote>/<cena>[-escuro|-125|-1920].png. Falha se uma cena não abrir, se houver erro no console ou se algo
// passar da largura. Usa uma cópia dos dados em pasta temporária: nada mexe em .dados-dev nem no programa de outro workspace.
//
// Uma cena, no arquivo do lote (export const cenas = [...]):
//   { nome: 'venda-feita',                          // vira o nome do arquivo
//     endereco: '#/vendas/feitas/1',                // ou async (a) => `#/vendas/feitas/${await a.id('vendas.feitas.listar', {...})}`
//     passos: async (a) => { ... },                 // opcional: abrir diálogo, preencher. A foto sai no fim
//     repetir: true,                                // refazer os passos em cada tamanho (o que fecha quando a janela muda)
//     escuro: true,                                 // também no tema escuro
//     grande: true,                                 // também em 1920x1080
//     mouse: true,                                  // a foto é do que aparece com o mouse em cima: não tirar o mouse da frente
//     so125: false,                                 // false: não tirar em 125% (o padrão é tirar)
//     papel: '#conteudo',                          // imagem do manual: só este pedaço, em docs/imagens, sem as outras variantes
//     dados: 'vazia' }                              // loja nova, sem nada (o padrão é a loja inventada)
// Em `a`: pagina (Playwright), chamar(operacao, entrada), botao(nome), campo(rotulo), dialogo(), tecla(t), texto(t),
// evento(nome, dados): o que o processo principal avisa à tela, como 'programa:fechando';
// escolherPasta(caminho): responde à janela do Windows de escolher pasta;
// arquivo(caminho): o que as janelas de salvar e abrir do sistema devolvem.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright-core';
import caminhoElectron from 'electron';
import { medirCortes } from './medir.mjs';
import { abrirTelaVirtual } from './xvfb.mjs';

const argumentos = process.argv.slice(2);
const opcoes = argumentos.filter((x) => x.startsWith('--'));
const [lote, ...pedidas] = argumentos.filter((x) => !x.startsWith('--'));
const lotes = readdirSync(new URL('./cenas/', import.meta.url)).map((n) => n.replace('.mjs', ''));
if (lote !== 'todos' && !lotes.includes(lote)) throw new Error(`Diga o lote: ${lotes.join(', ')} ou todos.`);
const so = opcoes.find((o) => o.startsWith('--so='))?.slice(5).split(',');
const quer = (variante) => !so || so.includes(variante);

const cenas = [];
for (const l of lote === 'todos' ? lotes : [lote]) {
  const arquivo = await import(new URL(`./cenas/${l}.mjs`, import.meta.url));
  for (const c of arquivo.cenas) if (pedidas.length === 0 || pedidas.some((p) => c.nome.includes(p))) cenas.push({ ...c, lote: l });
}
if (opcoes.includes('--lista')) {
  for (const c of cenas) console.log(`${c.lote}  ${c.nome}`);
  process.exit(0);
}
if (cenas.length === 0) throw new Error('Nenhuma cena com esse nome. Veja os nomes com --lista.');
if (!existsSync('out/main/index.js')) throw new Error('Rode "npm run build" antes.');
if (!existsSync('.dados-dev/loja.db')) throw new Error('Rode "npm run dados:ficticios" antes.');

/** O mesmo de src/compartilhado. */
const CANAL_EVENTO = 'loja:evento';
const problemas = [];
const tela = await abrirTelaVirtual('1920x1080');
const raiz = mkdtempSync(join(tmpdir(), 'estoque-telas-'));

async function rodar(tipo, lista) {
  const dados = join(raiz, tipo);
  mkdirSync(dados);
  if (tipo !== 'vazia') copyFileSync(resolve('.dados-dev/loja.db'), join(dados, 'loja.db'));
  const programa = await _electron.launch({
    executablePath: caminhoElectron,
    args: ['--no-sandbox', `--user-data-dir=${join(dados, 'perfil')}`, '.'],
    env: { ...process.env, DISPLAY: tela.display, LOJA_DADOS_DIR: dados },
    timeout: 60_000,
  });
  try {
    const pagina = await programa.firstWindow();
    let erros = [];
    pagina.on('pageerror', (e) => erros.push(String(e)));
    pagina.on('console', (m) => m.type() === 'error' && erros.push(m.text()));
    pagina.setDefaultTimeout(8000);
    const protocolo = await pagina.context().newCDPSession(pagina);
    // Sem animação: a foto não espera nada assentar.
    await pagina.emulateMedia({ reducedMotion: 'reduce' });
    await pagina.getByRole('navigation').waitFor({ timeout: 60_000 }); // abrir inclui atualizar o banco e a cópia do dia
    const chamar = (nome, entrada) =>
      pagina.evaluate(async ([n, e]) => {
        const r = await window.loja.chamar(n, e);
        if (!r.ok) throw new Error(`${n}: ${r.erro.mensagem}`);
        return r.valor;
      }, [nome, entrada]);
    if (tipo !== 'vazia') await chamar('configuracoes.loja.gravar', { 'loja.nome': 'Modas Exemplo' });
    const janela = async (largura, altura, zoom = 1) => {
      // Com o computador carregado, o tamanho pedido logo depois de desmaximizar às vezes se perde: pede de novo.
      for (let vez = 1; ; vez++) {
        await programa.evaluate(({ BrowserWindow }, [l, a, z]) => {
          const j = BrowserWindow.getAllWindows()[0];
          j.unmaximize();
          j.setContentSize(l, a);
          j.webContents.setZoomFactor(z);
        }, [largura, altura, zoom]);
        try {
          await pagina.waitForFunction((l) => Math.abs(innerWidth - l) <= 2, largura / zoom);
          return;
        } catch (e) {
          if (vez === 3) throw e;
        }
      }
    };
    const tema = (t) => pagina.evaluate((x) => { document.documentElement.dataset.tema = x; }, t);
    const a = {
      pagina,
      chamar,
      botao: (nome) => pagina.getByRole('button', { name: nome, exact: true }),
      campo: (nome) => pagina.getByLabel(nome, { exact: true }),
      dialogo: () => pagina.getByRole('dialog').last(),
      tecla: (t) => pagina.keyboard.press(t),
      evento: (nome, dados) =>
        programa.evaluate(({ BrowserWindow }, x) => { BrowserWindow.getAllWindows()[0].webContents.send(...x); }, [CANAL_EVENTO, nome, dados]),
      escolherPasta: (p) => programa.evaluate(({ dialog }, x) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [x] }); }, p),
      arquivo: (caminho) =>
        programa.evaluate(({ dialog }, c) => {
          dialog.showSaveDialog = async () => ({ canceled: false, filePath: c });
          dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [c] });
        }, caminho),
      texto: (t) => pagina.getByText(t).first().waitFor(),
    };
    for (const c of lista) {
      const inicio = Date.now();
      const saida = resolve(`.cache/telas-${c.lote}`);
      mkdirSync(saida, { recursive: true });
      erros = [];
      const reclamar = (o) => problemas.push(`${c.lote}/${c.nome}: ${o}`);
      const foto = async (sufixo) => {
        // O mouse fica no meio da tela virtual e acenderia o que estivesse embaixo dele: vai para a margem do alto.
        if (!c.mouse) await pagina.mouse.move(await pagina.evaluate(() => innerWidth - 40), 1);
        await pagina.evaluate(() => new Promise((ok) => { requestAnimationFrame(() => requestAnimationFrame(ok)); }));
        for (const corte of await medirCortes(pagina)) reclamar(`${sufixo || '700'}: ${corte}`);
        // Direto pelo protocolo: a foto do Playwright corta a janela com zoom, e o capturePage() do Electron pode devolver o quadro anterior.
        const { data: png } = await protocolo.send('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(saida, `${c.nome}${sufixo}.png`), Buffer.from(png, 'base64'));
      };
      try {
        // Do papel: janela menor e foto maior, para a letra sair do tamanho do texto.
        await (c.papel ? janela(1120, 620) : janela(1366, 700));
        const endereco = typeof c.endereco === 'function' ? await c.endereco(a) : c.endereco;
        // Cada cena começa do zero: sem rascunho, filtro ou diálogo da anterior.
        await pagina.evaluate((h) => { window.paginaVelha = true; localStorage.clear(); sessionStorage.clear(); location.hash = h; location.reload(); }, endereco);
        await pagina.waitForFunction(() => !window.paginaVelha && document.querySelector('h1') && !document.querySelector('.carregando, .tela-cheia'));
        await tema('claro');
        await c.passos?.(a);
        await pagina.waitForTimeout(150);
        if (c.papel) {
          const { x, y, width, height } = await pagina.locator(c.papel).last().boundingBox();
          const { data: png } = await protocolo.send('Page.captureScreenshot', { format: 'png', clip: { x, y, width, height: Math.min(height, 620 - y), scale: 1.6 } });
          mkdirSync('docs/imagens', { recursive: true });
          writeFileSync(`docs/imagens/${c.nome}.png`, Buffer.from(png, 'base64'));
          console.log(`docs/imagens/${c.nome}.png`);
          continue;
        }
        if (quer('700')) await foto('');
        if (c.escuro && quer('escuro')) {
          await tema('escuro');
          await foto('-escuro');
          await tema('claro');
        }
        if (c.so125 !== false && quer('125')) {
          await janela(1366, 700, 1.25);
          if (c.repetir) await c.passos?.(a);
          await foto('-125');
        }
        if (c.grande && quer('1920')) {
          await janela(1920, 1080);
          if (c.repetir) await c.passos?.(a);
          await foto('-1920');
        }
      } catch (e) {
        reclamar(String(e.message ?? e).split('\n').slice(0, 4).join(' '));
        await pagina.screenshot({ path: join(saida, `${c.nome}-ERRO.png`) }).catch(() => undefined);
      }
      for (const e of erros) reclamar(`erro na tela: ${e}`);
      console.log(`${c.lote}/${c.nome}  ${((Date.now() - inicio) / 1000).toFixed(1)}s`);
    }
  } finally {
    await programa.evaluate(({ app }) => app.exit(0)).catch(() => undefined);
    await programa.close().catch(() => undefined);
  }
}

try {
  for (const [tipo, lista] of [['inventada', cenas.filter((c) => c.dados !== 'vazia')], ['vazia', cenas.filter((c) => c.dados === 'vazia')]]) {
    if (lista.length > 0) await rodar(tipo, lista);
  }
} finally {
  tela.parar();
  rmSync(raiz, { recursive: true, force: true });
}
console.log(problemas.length ? `\n${problemas.length} problemas:\n${problemas.join('\n')}` : `\nok  ${cenas.length} cenas, nenhum erro e nada cortado`);
process.exitCode = problemas.length ? 1 : 0;
