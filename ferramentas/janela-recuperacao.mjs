// node ferramentas/janela-recuperacao.mjs — abre o programa de verdade com os dados corrompidos, vazios e ausentes, restaura
// pela tela e confere que os dados voltaram; depois, a data errada do computador. Antes: npm run build.
// Imagens em .cache/telas-recuperacao.
import { closeSync, mkdirSync, mkdtempSync, openSync, readdirSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright-core';
import caminhoElectron from 'electron';
import { abrirTelaVirtual } from './xvfb.mjs';

const conferir = (condicao, texto) => {
  if (!condicao) throw new Error(`Falhou: ${texto}`);
  console.log(`ok  ${texto}`);
};
const imagens = resolve('.cache/telas-recuperacao');
rmSync(imagens, { recursive: true, force: true });
mkdirSync(imagens, { recursive: true });
const dados = mkdtempSync(join(tmpdir(), 'estoque-recuperacao-'));
const banco = join(dados, 'loja.db');
const tela = process.env.DISPLAY ? { display: process.env.DISPLAY, parar: () => undefined } : await abrirTelaVirtual();
let programa;
let pagina;

const abrir = async () => {
  programa = await _electron.launch({
    executablePath: caminhoElectron,
    args: ['--no-sandbox', '.'],
    env: { ...process.env, DISPLAY: tela.display, LOJA_DADOS_DIR: dados },
    timeout: 30_000,
  });
  pagina = await programa.firstWindow();
  pagina.setDefaultTimeout(15_000);
};
/** Fecha pelo X da janela. A caixa do sistema que avisa de cópia com falha é respondida com "Fechar assim mesmo". */
const fechar = async () => {
  await programa.evaluate(({ dialog, BrowserWindow }) => {
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false });
    setTimeout(() => BrowserWindow.getAllWindows()[0]?.close(), 0);
  });
  await programa.waitForEvent('close');
  programa = undefined;
};
const foto = (nome) => pagina.screenshot({ path: join(imagens, `${nome}.png`) });
const menu = (nome) => pagina.getByRole('navigation').getByRole('link', { name: nome, exact: true }).click();
const temMarca = async () => {
  await menu('Marcas');
  await pagina.getByRole('cell', { name: 'Marca Guardada', exact: true }).waitFor();
};
/** A lista vem da mais nova para a mais velha. */
const restaurarMaisNova = async () => {
  await pagina.getByRole('button', { name: /^Restaurar cópia de/ }).first().click();
  await pagina.getByRole('button', { name: 'Restaurar cópia', exact: true }).click();
  await pagina.getByRole('navigation').waitFor();
};
const apagarBanco = () => {
  for (const s of ['', '-wal', '-shm']) rmSync(banco + s, { force: true });
};

try {
  await abrir();
  await pagina.getByText('Vamos começar').waitFor();
  conferir(true, 'primeira instalação abre como loja nova');
  await menu('Marcas');
  await pagina.getByRole('button', { name: 'Nova marca' }).click();
  await pagina.keyboard.type('Marca Guardada');
  await pagina.keyboard.press('Enter');
  await pagina.getByRole('cell', { name: 'Marca Guardada', exact: true }).waitFor();
  await fechar();

  // Lixo da terceira página até o fim: cabeçalho e lista de tabelas ficam, o conteúdo não.
  const arquivo = openSync(banco, 'r+');
  writeSync(arquivo, Buffer.alloc(statSync(banco).size - 4096 * 40, 0x5a), 0, undefined, 4096 * 40);
  closeSync(arquivo);
  await abrir();
  await pagina.getByText(/danificado/).first().waitFor();
  await foto('corrompido');
  if (await pagina.getByRole('navigation').count()) await menu('Cópias de segurança');
  await restaurarMaisNova();
  await temMarca();
  conferir(readdirSync(join(dados, 'backups')).some((n) => n.startsWith('danificado-')), 'arquivo corrompido: restaurou pela tela e guardou o ruim');
  await fechar();

  for (const [nome, estragar] of [['vazio', () => writeFileSync(banco, '')], ['ausente', () => undefined]]) {
    apagarBanco();
    estragar();
    await abrir();
    await pagina.getByText(/sumiu ou ficou vazio/).waitFor();
    conferir((await pagina.getByText('Vamos começar').count()) === 0, `arquivo ${nome}: não abriu como loja nova`);
    await foto(nome);
    await restaurarMaisNova();
    await temMarca();
    conferir(true, `arquivo ${nome}: restaurou pela tela`);
    await fechar();
  }

  apagarBanco();
  await abrir();
  await pagina.getByRole('button', { name: 'Começar uma loja nova, sem dados' }).click();
  await pagina.getByRole('button', { name: 'Começar loja nova', exact: true }).click();
  await pagina.getByText('Vamos começar').waitFor();
  conferir(true, 'quem quer começar do zero consegue');
  await fechar();

  writeFileSync(join(dados, 'relogio.json'), JSON.stringify({ ultimoUso: '2040-01-01 10:00:00' }));
  await abrir();
  await pagina.getByRole('dialog', { name: 'Confira a data do computador' }).waitFor();
  await foto('relogio');
  await pagina.keyboard.press('Escape');
  await pagina.keyboard.press('Escape');
  await pagina.getByRole('button', { name: 'Já acertei o relógio' }).click();
  await pagina.getByText(/ainda não combina/).waitFor();
  await pagina.getByRole('button', { name: /^A data .* está certa$/ }).click();
  await pagina.getByText('Vamos começar').waitFor();
  conferir(true, 'data errada: avisou, Esc não escapou, e confirmar liberou o programa');
  await fechar();
  console.log(`Imagens em ${imagens}`);
} finally {
  await programa?.close().catch(() => undefined);
  tela.parar();
  rmSync(dados, { recursive: true, force: true });
}
