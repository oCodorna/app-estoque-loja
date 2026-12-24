// npm run janela — abre o programa já compilado (npm run build antes), passa por todas as telas do menu, grava uma
// marca de verdade, fecha e confere a cópia de segurança. Imagens em .cache/telas. Usa pasta de dados temporária.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright-core';
import caminhoElectron from 'electron';
import { irPeloMenu, telasDoMenu } from './menu.mjs';
import { abrirTelaVirtual } from './xvfb.mjs';

const conferir = (condicao, texto) => {
  if (!condicao) throw new Error(`Falhou: ${texto}`);
  console.log(`ok  ${texto}`);
};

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

if (!existsSync('out/main/index.js')) throw new Error('Rode "npm run build" antes.');
const imagens = resolve('.cache/telas');
rmSync(imagens, { recursive: true, force: true });
mkdirSync(imagens, { recursive: true });
const dados = mkdtempSync(join(tmpdir(), 'estoque-janela-'));
const tela = process.env.DISPLAY ? { display: process.env.DISPLAY, parar: () => undefined } : await abrirTelaVirtual();
let programa;
/** De Contas a pagar para Balanço com o menu rolado: a gaveta já ficou escondida assim, e o clique nela caía na tela de trás. */
async function gavetaComMenuRolado(programa, pagina) {
  const tamanho = (t) => programa.evaluate(({ BrowserWindow }, novo) => {
    const j = BrowserWindow.getAllWindows()[0];
    const antes = j.getContentSize();
    j.unmaximize();
    j.setContentSize(...novo);
    return antes;
  }, t);
  const antes = await tamanho([1366, 560]);
  await irPeloMenu(pagina, 'Contas a pagar');
  await pagina.locator('.menu-rolagem').evaluate((e) => { e.scrollTop = e.scrollHeight; });
  await pagina.locator('.menu-rolou').waitFor();
  await pagina.getByRole('navigation').getByRole('button', { name: 'Rotinas' }).click();
  await pagina.screenshot({ path: join(imagens, 'gaveta-menu-rolado.png') });
  await pagina.getByRole('navigation').getByRole('link', { name: 'Balanço', exact: true }).click();
  await pagina.getByRole('heading', { level: 1, name: 'Balanço' }).waitFor();
  conferir(true, 'foi de Contas a pagar para Balanço com o menu rolado');
  await tamanho(antes);
}

try {
  programa = await _electron.launch({
    executablePath: caminhoElectron,
    // --no-sandbox só aqui: a VPS não deixa o Chromium criar a própria caixa de areia. O programa instalado usa a dele.
    args: ['--no-sandbox', '.'],
    // Sistema em inglês de propósito: o programa tem que ficar em português assim mesmo.
    env: { ...process.env, LANG: 'en_US.UTF-8', LANGUAGE: '', LC_ALL: '', DISPLAY: tela.display, LOJA_DADOS_DIR: dados },
    timeout: 30_000,
  });
  const pagina = await programa.firstWindow();
  const erros = [];
  pagina.on('pageerror', (e) => erros.push(String(e)));
  pagina.on('console', (m) => m.type() === 'error' && erros.push(m.text()));
  pagina.setDefaultTimeout(10_000);
  await pagina.getByRole('navigation').waitFor({ timeout: 60_000 });
  conferir(await programa.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible()), 'a janela abriu e está visível');
  conferir(await pagina.evaluate(() => typeof window.require === 'undefined' && typeof window.process === 'undefined'), 'a tela não tem acesso ao Node');

  conferir((await digitarData(pagina)) === '2026-12-23', 'campo de data em dia/mês/ano com o sistema em inglês');

  const links = await telasDoMenu(pagina);
  for (const [i, nome] of links.entries()) {
    await irPeloMenu(pagina, nome);
    const titulo = (await pagina.locator('h1').innerText()).trim();
    if (/problema|não encontrada/.test(titulo)) throw new Error(`Tela quebrada: ${nome}`);
    await pagina.screenshot({ path: join(imagens, `${String(i).padStart(2, '0')}-${titulo.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\W+/g, '-')}.png`) });
  }
  conferir(links.length > 0, `${links.length} telas do menu abriram`);

  await gavetaComMenuRolado(programa, pagina);

  await irPeloMenu(pagina, 'Marcas');
  await pagina.getByRole('button', { name: 'Nova marca' }).click();
  await pagina.keyboard.type('Marca de Teste');
  await pagina.screenshot({ path: join(imagens, 'dialogo.png') });
  await pagina.keyboard.press('Enter');
  await pagina.getByRole('cell', { name: 'Marca de Teste', exact: true }).waitFor();
  conferir(true, 'cadastrou uma marca só com o teclado');
  await pagina.getByRole('button', { name: 'Nova marca' }).click();
  await pagina.keyboard.type('marca de TESTE');
  await pagina.keyboard.press('Enter');
  await pagina.getByText('Já existe uma marca com esse nome.').waitFor();
  await pagina.keyboard.press('Escape');
  conferir((await pagina.getByRole('dialog').count()) === 0, 'nome repetido foi recusado em português e Esc fechou');

  // Restaurar pela tela: a cópia feita ao abrir é de antes da marca, então ela tem que sumir.
  await irPeloMenu(pagina, 'Cópias de segurança');
  await pagina.getByRole('button', { name: /^Restaurar cópia de/ }).last().click();
  await pagina.screenshot({ path: join(imagens, 'restaurar.png') });
  await pagina.getByRole('button', { name: 'Restaurar cópia', exact: true }).click();
  await pagina.getByText('Guardada antes de restaurar').filter({ visible: true }).waitFor();
  await irPeloMenu(pagina, 'Marcas');
  await pagina.getByText('Nenhuma marca cadastrada.').waitFor();
  conferir(true, 'restaurou uma cópia pela tela, guardando antes o estado atual');
  conferir(erros.length === 0, `nenhum erro na tela ${erros.join(' | ')}`);

  const fechou = programa.waitForEvent('close');
  await programa.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
  await fechou;
  programa = undefined;
  const copias = readdirSync(join(dados, 'backups'));
  conferir(copias.some((n) => n.endsWith('-fechamento.db')), 'fez a cópia de segurança ao fechar');
  conferir(!existsSync(join(dados, 'erros.log')), 'nenhum erro no log');
  console.log(`Imagens em ${imagens}`);
} finally {
  await programa?.close().catch(() => undefined);
  tela.parar();
  rmSync(dados, { recursive: true, force: true });
}
