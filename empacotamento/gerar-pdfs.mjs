// Transforma os guias do lojista em PDF, ao lado do instalador. Uso, na raiz: node empacotamento/gerar-pdfs.mjs
// Precisa do npm ci da raiz (playwright-core) e de um Chromium do Playwright já baixado (~/.cache/ms-playwright, qualquer versão). Entende só o Markdown que os guias usam e recusa o resto.
import { globSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';

const GUIAS = [
  { origem: 'docs/GUIA-DA-LOJA.md', nome: '1 - Como instalar o programa' },
  { origem: 'docs/MANUAL.md', nome: '2 - Manual da loja' },
];
const saida = resolve(process.env.ESTOQUE_SAIDA ?? 'release');

const escapar = (t) => t.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
/** O lojista não tem os arquivos .md: a referência vira o nome do outro PDF. */
const trocarNomes = (t) => GUIAS.reduce((s, g) => s.replaceAll(`\`${g.origem.replace('docs/', '')}\``, `arquivo "${g.nome}"`), t);
const linha = (t) => escapar(trocarNomes(t)).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

function paraHtml(md) {
  // Junta as linhas que só foram quebradas para caber no editor.
  const blocos = [];
  let aberto = false;
  for (const bruta of md.split('\n')) {
    const texto = bruta.trim();
    const [, recuo, marca, resto] = /^( *)(#{1,2}|-|\d+\.) (.*)$/.exec(bruta) ?? [];
    if (!texto) aberto = false;
    else if (marca) { blocos.push({ marca, fundo: recuo.length > 0, texto: resto }); aberto = !marca.startsWith('#'); }
    else if (aberto) blocos.at(-1).texto += ` ${texto}`;
    else { blocos.push({ marca: '', fundo: false, texto }); aberto = true; }
  }
  let html = '';
  const listas = [];
  const fecharAte = (n) => { while (listas.length > n) html += `</li></${listas.pop()}>`; };
  for (const { marca, fundo, texto } of blocos) {
    if (marca === '' || marca.startsWith('#')) {
      fecharAte(0);
      const tag = marca ? `h${marca.length}` : 'p';
      html += `<${tag}>${linha(texto)}</${tag}>`;
      continue;
    }
    const tipo = marca === '-' ? 'ul' : 'ol';
    const nivel = fundo ? 2 : 1;
    fecharAte(nivel);
    if (listas.length === nivel && listas.at(-1) !== tipo) fecharAte(nivel - 1);
    if (listas.length === nivel) html += '</li>';
    else { listas.push(tipo); html += `<${tipo}>`; }
    html += `<li>${linha(texto)}`;
  }
  fecharAte(0);
  const sobrou = /\*\*|`|\.md\b|\]\(|^\s*\|/m.exec(html);
  if (sobrou) throw new Error(`Há Markdown que este script não entende: ${html.slice(Math.max(0, sobrou.index - 40), sobrou.index + 40)}`);
  return html;
}

const CSS = `
  body { margin: 0; font: 12pt/1.45 'DejaVu Sans', 'Segoe UI', Arial, sans-serif; color: #1d1d1d; }
  h1 { font-size: 24pt; line-height: 1.2; margin: 0 0 4mm; color: #14643c; }
  h2 { font-size: 16pt; margin: 6mm 0 2mm; padding-bottom: 1mm; border-bottom: 2px solid #14643c; color: #14643c; break-after: avoid; }
  p { margin: 0 0 3mm; } ul, ol { margin: 0 0 3mm; padding-left: 8mm; } li { margin-bottom: 1.5mm; break-inside: avoid; } li ul { margin: 2mm 0 0; }
  p, li { orphans: 3; widows: 3; }`;

mkdirSync(saida, { recursive: true });
const executablePath = globSync(join(homedir(), '.cache/ms-playwright/chromium_headless_shell-*/*/{chrome-headless-shell,headless_shell}')).sort().at(-1);
if (!executablePath) throw new Error('Falta o Chromium do Playwright em ~/.cache/ms-playwright.');
const navegador = await chromium.launch({ executablePath });
try {
  for (const { origem, nome } of GUIAS) {
    const pagina = await navegador.newPage();
    const titulo = nome.replace(/^\d+ - /, '');
    await pagina.setContent(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>${titulo}</title><style>${CSS}</style>${paraHtml(readFileSync(origem, 'utf8'))}</html>`);
    const caminho = join(saida, `${nome}.pdf`);
    await pagina.pdf({
      path: caminho, format: 'A4', printBackground: true, tagged: true, outline: true, displayHeaderFooter: true, headerTemplate: '<span></span>',
      footerTemplate: `<div style="width:100%;text-align:center;font:9pt sans-serif;color:#555">${titulo} · página <span class="pageNumber"></span> de <span class="totalPages"></span></div>`,
      margin: { top: '14mm', bottom: '16mm', left: '16mm', right: '16mm' },
    });
    console.log(caminho);
  }
} finally {
  await navegador.close();
}
