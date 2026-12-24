// Mede, no desenho feito pelo Chromium, se algum texto das etiquetas sai cortado: todas as cores e tamanhos que vêm no
// programa, nos modelos que vêm nele, com e sem promoção e nome da loja. Imagens em .cache/telas-etiquetas.
// Uso: npx tsx ferramentas/medir-etiquetas.mjs
// Sem Arial na máquina, aponte FONTCONFIG_FILE para uma Liberation Sans (mesmas larguras); outra fonte é mais larga e reprova.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { criarContextoTeste } from '../testes/apoio';
import { listarModelos } from '../src/modulos/estoque/principal/etiquetas';
import { montarHtml } from '../src/modulos/estoque/principal/etiquetas-html';
import { abrirTelaVirtual } from './xvfb.mjs';

const saida = resolve('.cache/telas-etiquetas');
rmSync(saida, { recursive: true, force: true });
mkdirSync(saida, { recursive: true });

const ctx = criarContextoTeste();
const nomes = (tabela) => ['', ...ctx.banco.todos(`SELECT nome FROM ${tabela} WHERE id > 1`).map((x) => x.nome)];
const PRECOS = [[5990, null], [12990, null], [9990, 12990], [119990, 129990]];
const etiqueta = (cor, tamanho, [precoCentavos, precoAntesCentavos]) =>
  ({ codigo: '2000000000015', produto: 'Camisa polo', cor, tamanho, precoCentavos, precoAntesCentavos });
const todas = nomes('cores').flatMap((c) => nomes('tamanhos').flatMap((t) => PRECOS.map((p) => etiqueta(c, t, p))));
const amostra = [['Azul', 'M'], ['Azul-marinho', 'GG'], ['Estampado', '48'], ['', 'GG']].flatMap(([c, t]) => PRECOS.slice(1).map((p) => etiqueta(c, t, p)));
const paginas = listarModelos(ctx).flatMap((m) =>
  [null, 'Minha loja'].flatMap((loja) => {
    const montar = (lista) => montarHtml(lista, m, { mostrarPreco: true, loja, posicaoInicial: 1 }).html;
    return [
      { nome: `${m.nome}${loja ? ', com loja' : ''}`, html: montar(todas), etiquetas: todas.length },
      { imagem: join(saida, `${m.id}${loja ? '-loja' : ''}.png`), html: montar(amostra), etiquetas: amostra.length },
    ];
  }),
);
writeFileSync(join(saida, 'paginas.json'), JSON.stringify(paginas));

const medir = () => {
  const cortadas = [];
  const etiquetas = [...document.querySelectorAll('.etiqueta')];
  for (const e of etiquetas) {
    for (const linha of e.querySelectorAll('.meio')) {
      const area = linha.getBoundingClientRect();
      const partes = [...linha.querySelectorAll('.cor, .tamanho, .preco')];
      const ruim = partes.some((p) => {
        const r = p.getBoundingClientRect();
        return p.scrollWidth > p.clientWidth + 1 || r.left < area.left || r.right > area.right;
      });
      if (ruim || partes.length === 0) cortadas.push(linha.textContent);
    }
  }
  return { etiquetas: etiquetas.length, cortadas };
};
writeFileSync(join(saida, 'medir.cjs'), `
const { app, BrowserWindow } = require('electron'); const fs = require('fs');
app.on('window-all-closed', () => {}); app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const pasta = ${JSON.stringify(saida)}; const r = [];
  const w = new BrowserWindow({ show: false, width: 850, height: 700 });
  for (const p of JSON.parse(fs.readFileSync(pasta + '/paginas.json', 'utf8'))) {
    fs.writeFileSync(pasta + '/pagina.html', p.html); await w.loadFile(pasta + '/pagina.html');
    w.webContents.setZoomFactor(p.imagem ? 2 : 1); if (p.imagem) await new Promise((ok) => setTimeout(ok, 300));
    r.push({ ...p, html: undefined, ...(await w.webContents.executeJavaScript('(' + ${JSON.stringify(String(medir))} + ')()')) });
    if (p.imagem) fs.writeFileSync(p.imagem, (await w.webContents.capturePage()).toPNG());
  }
  fs.writeFileSync(pasta + '/medidas.json', JSON.stringify(r)); app.exit(0);
}).catch((e) => { console.error(e); app.exit(1); });`);

const tela = await abrirTelaVirtual();
try {
  execFileSync(createRequire(import.meta.url)('electron'), ['--no-sandbox', join(saida, 'medir.cjs')], {
    env: { ...process.env, DISPLAY: tela.display }, stdio: ['ignore', 'ignore', 'inherit'], timeout: 90_000,
  });
} finally {
  tela.parar();
}
const medidas = JSON.parse(readFileSync(join(saida, 'medidas.json'), 'utf8'));
let ruins = 0;
for (const m of medidas) {
  if (m.etiquetas !== paginas[medidas.indexOf(m)].etiquetas) throw new Error(`Faltou etiqueta em ${m.nome ?? m.imagem}`);
  ruins += m.cortadas.length;
  if (m.nome) console.log(`${m.cortadas.length ? 'ERRO' : 'ok'}  ${m.nome}: ${m.etiquetas} etiquetas, ${m.cortadas.length} com texto cortado ${[...new Set(m.cortadas)].slice(0, 4).join(' | ')}`);
}
process.exit(ruins ? 1 : 0);
