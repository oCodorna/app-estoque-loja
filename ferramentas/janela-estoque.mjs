// node ferramentas/janela-estoque.mjs — abre o programa compilado com a loja fictícia e usa o módulo Estoque de verdade:
// produto novo, entrada, etiquetas em PDF, ajuste, remarcação e planilha. Imagens e PDFs em .cache/janela-estoque.
// Antes: npm run build e npm run dados:ficticios.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright-core';
import caminhoElectron from 'electron';
import { defeitos, medirCodigos } from './medir-barras.mjs';
import { irPeloMenu } from './menu.mjs';
import { abrirTelaVirtual } from './xvfb.mjs';

const conferir = (condicao, texto) => {
  if (!condicao) throw new Error(`Falhou: ${texto}`);
  console.log(`ok  ${texto}`);
};
const base = resolve('.dados-dev/loja.db');
if (!existsSync('out/main/index.js') || !existsSync(base)) throw new Error('Rode "npm run build" e "npm run dados:ficticios" antes.');
const saida = resolve('.cache/janela-estoque');
rmSync(saida, { recursive: true, force: true });
mkdirSync(saida, { recursive: true });
const dados = mkdtempSync(join(tmpdir(), 'estoque-modulo-'));
copyFileSync(base, join(dados, 'loja.db'));
const tela = process.env.DISPLAY ? { display: process.env.DISPLAY, parar: () => undefined } : await abrirTelaVirtual();
let programa;
let pagina;
let numero = 0;
const foto = async (nome) => {
  numero += 1;
  await pagina.screenshot({ path: join(saida, `${String(numero).padStart(2, '0')}-${nome}.png`) });
};
/** Tela inteira, mesmo a parte que precisa rolar. */
const fotoInteira = async (nome) => {
  await programa.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.unmaximize());
  const altura = await pagina.evaluate(() => document.querySelector('#conteudo')?.scrollHeight ?? 768);
  await programa.evaluate(({ BrowserWindow }, h) => BrowserWindow.getAllWindows()[0]?.setContentSize(1366, h), Math.min(3000, altura + 20));
  await pagina.waitForTimeout(200);
  await foto(nome);
  await programa.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1366, 768));
};
const menu = (nome) => irPeloMenu(pagina, nome);
const botao = (nome) => pagina.getByRole('button', { name: nome, exact: true });
/** O Electron de teste não pode abrir janela do sistema: troca as funções pelo caminho combinado. */
const janelaDeArquivo = (caminho) =>
  programa.evaluate(({ dialog, shell }, c) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: c });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [c] });
    shell.openPath = async (aberto) => {
      globalThis.ultimoAberto = aberto;
      return '';
    };
  }, caminho);

try {
  programa = await _electron.launch({
    executablePath: caminhoElectron,
    args: ['--no-sandbox', '.'],
    env: { ...process.env, DISPLAY: tela.display, LOJA_DADOS_DIR: dados },
    timeout: 60_000,
  });
  pagina = await programa.firstWindow();
  const erros = [];
  pagina.on('pageerror', (e) => erros.push(String(e)));
  pagina.on('console', (m) => m.type() === 'error' && erros.push(m.text()));
  pagina.setDefaultTimeout(20_000);
  await pagina.getByRole('navigation').waitFor({ timeout: 60_000 });

  await menu('Produtos');
  await pagina.getByRole('cell', { name: /Camiseta básica/ }).first().waitFor();
  await foto('produtos');
  await botao('Novo produto').click();
  await pagina.getByLabel('Nome', { exact: true }).fill('Blusa de tricô');
  await pagina.getByLabel('Custo', { exact: true }).fill('45');
  await pagina.getByLabel('Lucro sobre o custo').fill('120');
  for (const opcao of ['P', 'M', 'G', 'Preto', 'Bege']) await pagina.getByLabel(opcao, { exact: true }).check();
  const [seletor] = await Promise.all([pagina.waitForEvent('filechooser'), botao('Escolher foto').click()]);
  await seletor.setFiles(join(saida, '01-produtos.png'));
  await pagina.getByAltText('Foto de Blusa de tricô').waitFor();
  await fotoInteira('produto-novo');
  await botao('Salvar produto').click();
  await botao('Lançar quantidades').click();
  conferir(true, 'cadastrou produto com grade e foto');

  await pagina.getByLabel('Preto, tamanho P').fill('4');
  await pagina.keyboard.press('ArrowRight');
  await pagina.keyboard.type('6');
  await pagina.getByLabel('Bege, tamanho G').fill('3');
  await pagina.getByLabel('Número da nota (se tiver)').fill('7788');
  await pagina.getByLabel('Procurar produto').fill('calça reta');
  await pagina.getByRole('option', { name: /Calça jeans reta/ }).waitFor();
  await foto('entrada-busca');
  await pagina.keyboard.press('Enter');
  await pagina.getByRole('heading', { name: 'Calça jeans reta' }).waitFor();
  await pagina.locator('[data-produto]').nth(1).locator('.grade input').first().fill('2');
  await botao('Cadastrar produto novo').click();
  await pagina.getByRole('dialog').getByLabel('Nome', { exact: true }).fill('Lenço');
  await pagina.getByRole('dialog').getByLabel('Preço de venda').fill('29,90');
  await foto('entrada-produto-novo');
  await pagina.getByRole('dialog').getByRole('button', { name: 'Salvar produto' }).click();
  await pagina.getByLabel('Única, tamanho Único').fill('5');
  await pagina.getByLabel('Criar as contas a pagar desta compra').check();
  await pagina.getByLabel('Em quantas vezes').fill('2');
  await fotoInteira('entrada');
  await botao('Concluir entrada').click();
  await foto('entrada-confirmar');
  await pagina.getByRole('dialog').getByRole('button', { name: 'Concluir entrada' }).click();
  await botao('Fazer etiquetas').click();
  conferir((await pagina.getByLabel('Etiquetas de Blusa de tricô Preto M').inputValue()) === '6', 'entrada concluída e etiquetas sugeridas na quantidade que chegou');

  await pagina.getByLabel('Mostrar o nome da loja').check();
  for (const [i, tipo] of (await pagina.getByLabel('Tipo de etiqueta').locator('option').allInnerTexts()).entries()) {
    await pagina.getByLabel('Tipo de etiqueta').selectOption({ label: tipo });
    if (tipo.startsWith('Folha')) {
      const quinta = botao('Começar na etiqueta 5');
      if (!(await quinta.isVisible())) await pagina.getByText('Folha já usada?').click();
      await quinta.click();
    }
    const destino = join(saida, `etiquetas-${i + 1}.pdf`);
    await janelaDeArquivo(destino);
    await botao('Salvar em PDF…').click();
    await pagina.getByText(`Etiquetas salvas em ${destino}`).waitFor();
    const codigos = medirCodigos(destino);
    const ruins = codigos.flatMap((c) => defeitos(c));
    conferir(codigos.length === 20 && ruins.length === 0, `PDF de "${tipo}": 20 códigos com as barras inteiras${ruins.length ? ` (${ruins.slice(0, 3).join('; ')})` : ''}`);
  }
  await fotoInteira('etiquetas');
  await botao('Abrir para imprimir').click();
  await pagina.getByText('Abri as etiquetas em outra janela').waitFor();
  conferir(existsSync(await programa.evaluate(() => globalThis.ultimoAberto)), 'PDF aberto para imprimir');
  await pagina.getByText('Medidas', { exact: true }).click();
  await botao('Mudar as medidas').click();
  await foto('etiqueta-medidas');
  await pagina.keyboard.press('Escape');

  await menu('Consultar estoque');
  await botao('Mais filtros').click();
  await pagina.getByLabel('Situação').selectOption({ label: 'Abaixo do mínimo' });
  await pagina.waitForTimeout(500);
  await foto('consulta-abaixo-minimo');
  await botao('Limpar filtros').click();
  await pagina.getByLabel('Nome, referência ou código de barras').fill('camiseta básica');
  await pagina.getByRole('row', { name: /Camiseta básica/ }).click();
  await pagina.getByRole('heading', { name: 'Camiseta básica' }).waitFor();
  await pagina.getByRole('table', { name: 'Histórico' }).waitFor();
  await pagina.locator('.estoque-saldo button:not(.estoque-zerado)').first().click();
  await pagina.waitForTimeout(500);
  await foto('peca-historico');
  await botao('Ajustar esta peça').click();
  await pagina.getByLabel('Motivo', { exact: true }).selectOption({ label: 'Acerto de quantidade' });
  await pagina.getByLabel('O que fazer').selectOption({ label: 'Somar no estoque' });
  await pagina.getByLabel('Explicação').fill('Achei no fundo da gaveta');
  await foto('ajuste');
  await botao('Fazer ajuste').click();
  await botao('Somar no estoque').click();
  await pagina.getByText('Achei no fundo da gaveta').waitFor();
  conferir(true, 'consultou, viu o histórico e ajustou uma peça');

  await menu('Remarcar preços');
  await pagina.getByLabel('Quanto', { exact: true }).fill('30');
  await pagina.getByLabel('Categoria', { exact: true }).selectOption({ label: 'Vestidos' });
  await botao('Marcar todos da lista (2)').click();
  await fotoInteira('remarcar');
  await botao('Ver como fica').click();
  await botao('Mudar 2 preços').waitFor();
  await foto('remarcar-previa');
  await botao('Mudar 2 preços').click();
  await pagina.getByText('2 preços mudados').waitFor();
  conferir(true, 'remarcou uma categoria com prévia');

  await menu('Importar planilha');
  const modelo = join(saida, 'modelo-estoque.xlsx');
  await janelaDeArquivo(modelo);
  await botao('Baixar o modelo').click();
  await pagina.getByText(`Modelo salvo em ${modelo}`).waitFor();
  const ruim = join(saida, 'com-erros.csv');
  writeFileSync(ruim, 'Preço;Produto;Tam;Cor;Qtde;Custo\n89,90;Macacão;M;Vinho;2;40\ncaro;Macacão;G;Vinho;1;40\n19,90;;U;;3;5\n');
  await janelaDeArquivo(ruim);
  await botao('Escolher a planilha').click();
  await pagina.getByText('2 linhas com problema').waitFor();
  await foto('importar-erros');
  const boa = join(saida, 'boa.csv');
  writeFileSync(boa, Buffer.from('Preço;Produto;Tam;Cor;Qtde;Custo\n89,90;Macacão;M;Vinho;2;40\n89,90;Macacão;G;Vinho;1;40\n', 'latin1'));
  await janelaDeArquivo(boa);
  await botao('Escolher outra planilha').click();
  await pagina.getByText('Tudo certo').waitFor();
  await foto('importar-certo');
  await botao('Importar 3 peças').click();
  await botao('Importar').click();
  await pagina.getByText('Pronto: 3 peças no estoque.').waitFor();
  await foto('importar-pronto');
  await botao('Fazer etiquetas').click();
  // A lista é comprida e mostra o resto conforme rola.
  const macacao = pagina.getByLabel('Etiquetas de Macacão Vinho M');
  const resto = pagina.getByRole('button', { name: /^Mostrar mais/ });
  await pagina.getByRole('table', { name: 'Peças para etiquetar' }).waitFor();
  for (let i = 0; i < 20 && (await macacao.count()) === 0 && (await resto.count()) > 0; i += 1) {
    await resto.scrollIntoViewIfNeeded().catch(() => undefined); // ele some quando a lista termina de aparecer
    await pagina.waitForTimeout(200);
  }
  conferir((await macacao.inputValue()) === '2', 'da planilha direto para as etiquetas da loja toda');
  await fotoInteira('etiquetas-loja-toda');
  await botao('Trazer peças com estoque').click();
  await foto('etiquetas-trazer');
  await pagina.keyboard.press('Escape');
  await menu('Importar planilha');
  await botao('Escolher a planilha').click();
  await pagina.getByText(/já foi importada em/).waitFor();
  await foto('importar-de-novo');
  conferir(true, 'importou a planilha uma vez só');

  await menu('Entrada de mercadoria');
  await pagina.getByRole('cell', { name: '7788' }).waitFor();
  await foto('entradas');
  await pagina.getByRole('cell', { name: '7788' }).click();
  await botao('Cancelar entrada').first().click();
  await pagina.getByLabel('Motivo').fill('Lancei errado');
  await foto('entrada-cancelar');
  await pagina.getByRole('dialog').getByRole('button', { name: 'Cancelar entrada' }).click();
  await pagina.getByText('Cancelada em').waitFor();
  await foto('entrada-cancelada');
  conferir(true, 'cancelou a entrada');

  for (const nome of ['Fornecedores', 'Coleções', 'Tamanhos', 'Cores']) {
    await menu(nome);
    await pagina.getByRole('table').waitFor();
    await foto(nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase());
  }
  await menu('Produtos');
  await pagina.getByRole('row', { name: /Blusa de tricô/ }).click();
  await botao('Duplicar').click();
  await pagina.getByRole('heading', { name: 'Duplicar produto' }).waitFor();
  await foto('duplicar');
  conferir(erros.length === 0, `nenhum erro na tela ${erros.join(' | ')}`);
  conferir(!existsSync(join(dados, 'erros.log')), 'nenhum erro no log');
  console.log(`Imagens em ${saida}`);
} catch (erro) {
  if (pagina) await foto('FALHA').catch(() => undefined);
  throw erro;
} finally {
  // Fecha direto: a cópia de segurança ao fechar já é conferida em "npm run janela".
  await programa?.evaluate(({ app }) => app.exit(0)).catch(() => undefined);
  tela.parar();
  rmSync(dados, { recursive: true, force: true });
}
