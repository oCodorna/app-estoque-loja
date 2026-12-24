// node ferramentas/mostruario.mjs [papel tabela ...] — as peças comuns de src/tela/componentes em uso (dev/mostruario.tsx), sem
// abrir o Electron. Tira cada cena em 1366x700 nos dois temas, em 125% e estreita. Imagens em .cache/mostruario.
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import react from '@vitejs/plugin-react';
import { chromium } from 'playwright-core';
import { build } from 'vite';

const cenas = process.argv.slice(2).length ? process.argv.slice(2) : ['papel', 'papel-curto', 'formulario', 'organizar', 'tabela', 'desenhos', 'estados'];
const saida = resolve('.cache/mostruario');
mkdirSync(saida, { recursive: true });
await build({
  configFile: false, root: 'dev', base: './', logLevel: 'warn', plugins: [react()],
  build: { outDir: join(saida, 'pagina'), emptyOutDir: true, rollupOptions: { input: 'dev/mostruario.html' }, chunkSizeWarningLimit: 5000 },
});
const navegadores = join(homedir(), '.cache/ms-playwright');
const pasta = readdirSync(navegadores).filter((n) => n.startsWith('chromium_headless_shell-')).at(-1);
const executablePath = join(navegadores, pasta ?? '', 'chrome-headless-shell-linux64/chrome-headless-shell');
if (!pasta || !existsSync(executablePath)) throw new Error('Não achei o Chromium do Playwright em ~/.cache/ms-playwright.');
const navegador = await chromium.launch({ executablePath, args: ['--allow-file-access-from-files'] });
const TAMANHOS = [['', 1366, 700, 1, 'claro'], ['-escuro', 1366, 700, 1, 'escuro'], ['-125', 1093, 560, 1.25, 'claro'], ['-estreita', 960, 700, 1, 'claro']];
let falhas = 0;
try {
  for (const [sufixo, width, height, deviceScaleFactor, tema] of TAMANHOS) {
    const pagina = await navegador.newPage({ viewport: { width, height }, deviceScaleFactor, reducedMotion: 'reduce' });
    pagina.on('pageerror', (e) => { falhas++; console.log(`ERRO  ${e}`); });
    for (const cena of cenas) {
      await pagina.goto(`${pathToFileURL(join(saida, 'pagina/mostruario.html'))}?cena=${cena}&tema=${tema}`);
      await pagina.locator('h1').waitFor();
      await pagina.evaluate(() => document.fonts.ready);
      const sobra = await pagina.evaluate(() => [document.documentElement, document.querySelector('#conteudo')].some((e) => e.scrollWidth > e.clientWidth + 1));
      if (sobra) { falhas++; console.log(`ERRO  ${cena}${sufixo}: rola para o lado`); }
      await pagina.screenshot({ path: join(saida, `${cena}${sufixo}.png`) });
    }
    await pagina.close();
  }
} finally {
  await navegador.close();
}
console.log(falhas ? `${falhas} problemas` : `ok  ${cenas.length} cenas em ${saida}`);
process.exitCode = falhas ? 1 : 0;
