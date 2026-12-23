// node ferramentas/janela-dia.mjs [vazio|ficticio] — um dia de loja no programa de verdade, usando só o que aparece na tela.
// vazio: começa sem nenhum dado e segue os primeiros passos até fechar o caixa. ficticio: loja inventada já em uso; segue
// os avisos do painel e abre as telas de detalhe. Imagens em .cache/telas-dia-<modo>, no tamanho útil de um PC de 1366x768.
// Em cada imagem confere se algo ficou cortado na largura. Antes: npm run build (e, para o ficticio, npm run dados:ficticios).
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright-core';
import caminhoElectron from 'electron';
import { irPeloMenu, telasDoMenu } from './menu.mjs';
import { abrirTelaVirtual } from './xvfb.mjs';

const modo = process.argv[2] === 'ficticio' ? 'ficticio' : 'vazio';
const conferir = (condicao, texto) => {
  if (!condicao) throw new Error(`Falhou: ${texto}`);
  console.log(`ok  ${texto}`);
};
if (!existsSync('out/main/index.js')) throw new Error('Rode "npm run build" antes.');
const saida = resolve(`.cache/telas-dia-${modo}`);
rmSync(saida, { recursive: true, force: true });
mkdirSync(saida, { recursive: true });
const dados = mkdtempSync(join(tmpdir(), 'estoque-dia-'));
if (modo === 'ficticio') copyFileSync(resolve('.dados-dev/loja.db'), join(dados, 'loja.db'));
const tela = process.env.DISPLAY ? { display: process.env.DISPLAY, parar: () => undefined } : await abrirTelaVirtual();
let programa;
let pagina;
let numero = 0;
const cortes = [];
/** 768 menos a barra de título e a barra de tarefas do Windows. */
const ALTURA = 700;
const tamanho = async (altura) => {
  await programa.evaluate(({ BrowserWindow }, h) => {
    const janela = BrowserWindow.getAllWindows()[0];
    janela?.unmaximize();
    janela?.setContentSize(1366, h);
  }, altura);
  await pagina.waitForTimeout(250);
};
/** O que passa da largura: a tela inteira, uma tabela que precisa rolar para o lado, ou texto escondido num botão. */
const medirCortes = () =>
  pagina.evaluate(() => {
    const achados = [];
    if (document.documentElement.scrollHeight > window.innerHeight + 1) achados.push('a janela inteira rola, além do conteúdo');
    const dentro = document.querySelector('dialog[open]') ?? document.querySelector('#conteudo');
    if (dentro && dentro.scrollWidth > dentro.clientWidth + 1) achados.push(`tela ${dentro.scrollWidth}>${dentro.clientWidth}`);
    for (const e of dentro?.querySelectorAll('.tabela-rolagem, button, select, td, th, strong') ?? []) {
      if (e.scrollWidth > e.clientWidth + 2 && e.clientWidth > 0 && getComputedStyle(e).display !== 'inline') {
        achados.push(`${e.tagName.toLowerCase()}.${e.className} "${(e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 40)}" ${e.scrollWidth}>${e.clientWidth}`);
      }
    }
    for (const s of dentro?.querySelectorAll('select') ?? []) {
      const medida = document.createElement('canvas').getContext('2d');
      const estilo = getComputedStyle(s);
      medida.font = estilo.font;
      // 20: a setinha do campo.
      const cabe = s.clientWidth - parseFloat(estilo.paddingLeft) - parseFloat(estilo.paddingRight) - 20;
      const escolhido = s.selectedOptions[0]?.text ?? '';
      if (s.clientWidth > 0 && medida.measureText(escolhido).width > cabe) achados.push(`opção "${escolhido}" não cabe`);
    }
    return achados;
  });
const foto = async (nome, inteira = false) => {
  numero += 1;
  const arquivo = `${String(numero).padStart(2, '0')}-${nome}`;
  await pagina.waitForTimeout(200);
  for (const c of await medirCortes()) cortes.push(`${arquivo}: ${c}`);
  if (inteira) await tamanho(Math.min(3000, Math.max(ALTURA, await pagina.evaluate(() => (document.querySelector('#conteudo')?.scrollHeight ?? 700) + 20))));
  await pagina.screenshot({ path: join(saida, `${arquivo}.png`) });
  if (inteira) await tamanho(ALTURA);
};
const menu = (nome) => irPeloMenu(pagina, nome);
const botao = (nome) => pagina.getByRole('button', { name: nome, exact: true });
const campo = (nome) => pagina.getByLabel(nome, { exact: true });
const janela = () => pagina.getByRole('dialog').last();
const tecla = (t) => pagina.keyboard.press(t);
const titulo = (nome) => pagina.getByRole('heading', { level: 1, name: nome }).waitFor();
const texto = (t) => pagina.getByText(t).first().waitFor();

async function diaComecandoVazio() {
  await titulo('Vamos começar');
  await foto('primeiros-passos');
  await pagina.getByRole('link', { name: 'Coloque o nome da loja' }).click();
  await campo('Nome da loja').fill('Bazar da Esquina');
  await foto('dados-da-loja');
  await botao('Salvar').click();
  await texto('Dados da loja salvos.');

  await menu('Início');
  await pagina.getByRole('link', { name: 'Cadastre os produtos' }).click();
  await foto('produtos-vazio');
  await botao('Novo produto').click();
  await campo('Nome').fill('Camiseta lisa');
  await campo('Custo').fill('20');
  await campo('Preço de venda').fill('50');
  for (const opcao of ['P', 'M', 'G', 'Preto', 'Branco']) await campo(opcao).check();
  await foto('produto', true);
  await botao('Salvar produto').click();
  await botao('Lançar quantidades').click();
  for (const [onde, quantas] of [['Preto, tamanho P', '5'], ['Preto, tamanho M', '5'], ['Branco, tamanho M', '4']]) await campo(onde).fill(quantas);
  await campo('Criar as contas a pagar desta compra').check();
  await foto('entrada', true);
  await botao('Concluir entrada').click();
  await janela().getByRole('button', { name: 'Concluir entrada' }).click();
  await foto('entrada-pronta');
  await botao('Fazer etiquetas').click();
  conferir((await campo('Etiquetas de Camiseta lisa Preto P').inputValue()) === '5', 'da entrada direto para as etiquetas, na quantidade que chegou');
  await foto('etiquetas', true);

  await menu('Início');
  await foto('primeiros-passos-andando');
  conferir((await pagina.getByText('Feito', { exact: true }).count()) === 3, 'os passos feitos aparecem marcados');
  await pagina.getByRole('link', { name: 'Abra o caixa do dia' }).click();
  await foto('caixa-fechado');
  await botao('Abrir o caixa').click();
  await pagina.getByLabel(/Dinheiro na gaveta/).fill('100');
  await foto('caixa-abrir');
  await tecla('Enter');
  await botao('Fechar o caixa').waitFor();

  await menu('Vendedores');
  await botao('Novo vendedor').click();
  await campo('Nome').fill('Ana');
  await foto('vendedor');
  await tecla('Enter');
  await pagina.getByRole('cell', { name: 'Ana', exact: true }).waitFor();
  await menu('Clientes');
  await botao('Novo cliente').click();
  await campo('Nome').fill('Maria das Graças Oliveira');
  await campo('Telefone').fill('11 98888-7777');
  await foto('cliente-novo');
  await tecla('Enter');
  await pagina.getByRole('cell', { name: /Maria das Graças/ }).waitFor();

  await menu('Vender');
  await foto('vender-vazio');
  const peca = pagina.getByRole('combobox', { name: 'Peça (F2)' });
  await peca.fill('camiseta');
  await pagina.getByRole('listbox').getByRole('option').first().waitFor();
  await foto('vender-busca');
  await tecla('Enter');
  await campo('Preto, tamanho P').fill('2');
  await campo('Branco, tamanho M').fill('1');
  await foto('vender-grade');
  await tecla('Enter');
  await campo('Quantidade de Camiseta lisa Preto P').waitFor();
  await pagina.getByRole('combobox', { name: /Cliente \(F4\)/ }).fill('maria');
  await pagina.getByRole('listbox').getByRole('option', { name: /Maria/ }).waitFor();
  await tecla('Enter');
  await foto('vender-com-pecas');
  await tecla('F9');
  await janela().waitFor();
  await tecla('F2');
  await janela().getByLabel('Valor').fill('50');
  await tecla('F1');
  await janela().getByLabel('Valor a pagar em dinheiro').fill('40');
  await janela().getByLabel('Cliente entregou').fill('50');
  await tecla('F5');
  await janela().getByLabel('Parcelas').fill('2');
  await foto('vender-pagamento');
  await tecla('F9');
  await texto(/Venda nº 1 gravada/);
  await foto('vender-pronto');
  conferir(true, 'vendeu com Pix, dinheiro e fiado');

  await menu('Início');
  await texto('Vendas de hoje');
  await foto('painel', true);
  await menu('Clientes');
  await pagina.getByRole('cell', { name: /Maria das Graças/ }).click();
  await foto('cliente', true);
  await botao('Receber fiado').click();
  await pagina.getByRole('table', { name: 'Parcelas' }).waitFor();
  await foto('fiado-ficha', true);
  await pagina.getByRole('button', { name: /^Receber 1 parcela/ }).click();
  await foto('fiado-receber');
  await janela().getByRole('button', { name: /^Receber/ }).last().click();
  await janela().getByRole('button', { name: 'Fechar sem recibo' }).click();
  await texto('Pagamentos que o cliente fez');
  await foto('fiado-recebido', true);
  await pagina.getByRole('link', { name: 'Venda nº 1' }).first().click();
  await titulo('Venda nº 1');
  await foto('venda', true);
  conferir(true, 'cliente, fiado e venda de origem ligados');

  await botao('Trocar ou devolver').click();
  await pagina.getByLabel(/^Quantas "Camiseta lisa Preto P" voltaram/).fill('1');
  await campo('Motivo').selectOption({ index: 1 });
  await pagina.getByRole('combobox', { name: 'Peça nova' }).fill('camiseta');
  await pagina.getByRole('listbox').getByRole('option').first().waitFor();
  await tecla('Enter');
  await campo('Preto, tamanho M').fill('1');
  await tecla('Enter');
  await foto('troca', true);
  await botao('Concluir troca').click();
  await foto('troca-confirmar');
  await janela().getByRole('button', { name: 'Concluir', exact: true }).click();
  await titulo('Troca nº 1');
  await foto('troca-feita', true);

  await menu('Condicional');
  await foto('condicional-vazio');
  await botao('Nova condicional').click();
  await pagina.getByRole('combobox', { name: /Cliente/ }).fill('maria');
  await pagina.getByRole('listbox').getByRole('option', { name: /Maria/ }).waitFor();
  await tecla('Enter');
  await pagina.getByRole('combobox', { name: 'Peças que o cliente vai levar' }).fill('camiseta preto m');
  await pagina.getByRole('listbox').getByRole('option').first().waitFor();
  await tecla('Enter');
  await pagina.getByLabel(/^Quantidade: Camiseta lisa/).fill('2');
  await foto('condicional-nova', true);
  await botao('Gravar saída').click();
  await titulo('Condicional nº 1');
  await pagina.getByLabel(/^Voltaram: /).fill('1');
  await pagina.getByLabel(/^Comprou: /).fill('1');
  await foto('condicional-acerto', true);
  await botao('Gravar acerto').click();
  await foto('condicional-confirmar');
  await janela().getByRole('button', { name: 'Gravar acerto' }).click();
  await pagina.getByRole('link', { name: /^Venda nº/ }).waitFor();
  await foto('condicional-encerrada');
  await pagina.getByRole('link', { name: /^Venda nº/ }).click();
  await pagina.getByText('Veio da condicional').waitFor();
  conferir(true, 'condicional acertada, com ligação de ida e volta com a venda');

  await menu('Balanço');
  await foto('balanco-vazio');
  await botao('Começar balanço').click();
  await foto('balanco-novo');
  await janela().getByRole('button', { name: 'Começar a contar' }).click();
  await titulo(/Balanço|Contagem/);
  await foto('balanco-contagem', true);
  await botao('Conferir e terminar').click();
  await foto('balanco-conferir', true);

  await menu('Contas a pagar');
  await pagina.getByRole('table', { name: 'Contas', exact: true }).waitFor();
  await foto('contas', true);
  await botao('Nova conta').click();
  await foto('conta-nova');
  await tecla('Escape');

  await menu('Relatórios');
  await foto('relatorios', true);
  await pagina.getByRole('link', { name: 'Resultado do período' }).click();
  await pagina.getByRole('table').first().waitFor();
  await foto('resultado', true);

  await menu('Caixa do dia');
  await botao('Fechar o caixa').waitFor();
  await foto('caixa', true);
  await botao('Fechar o caixa').click();
  await foto('caixa-fechar');
  for (const linha of await janela().locator('.vendas-conferencia').all()) {
    const valor = /No sistema: R\$\s([\d.,]+)/.exec(await linha.innerText())?.[1] ?? '0';
    await linha.locator('input').fill(valor);
  }
  await foto('caixa-fechar-conferido');
  await janela().getByRole('button', { name: 'Fechar o caixa' }).click();
  await texto('Caixa fechado.');
  await foto('caixa-fechado-resumo', true);
  conferir(true, 'fechou o caixa batendo');
}

async function lojaEmUso() {
  await texto('Vendas de hoje');
  await foto('painel', true);
  const avisos = await pagina.locator('.relatorios-alerta').evaluateAll((links) => links.map((a) => [a.querySelector('b')?.textContent, a.getAttribute('href')]));
  for (const [nome] of avisos) {
    await menu('Início');
    const aviso = pagina.locator('.relatorios-alerta', { hasText: nome }).first();
    await aviso.waitFor({ state: 'attached' });
    if (!(await aviso.isVisible())) await pagina.locator('.relatorios-mais-alertas summary').click();
    await aviso.click();
    await pagina.getByRole('table').first().waitFor();
    await foto(`aviso-${nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\W+/g, '-')}`);
  }
  conferir(avisos.length > 2, `${avisos.length} avisos levam à tela com a lista: ${avisos.map((a) => a.join(' ')).join('; ')}`);
  const links = await telasDoMenu(pagina);
  for (const nome of links) {
    await menu(nome);
    await pagina.waitForTimeout(400);
    await foto(`menu-${nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\W+/g, '-')}`);
    // Abre o primeiro item das listas que têm detalhe.
    const linha = pagina.locator('table.tabela-abre tbody tr').first();
    if ((await linha.count()) > 0) {
      await linha.focus();
      await tecla('Enter');
      await pagina.waitForTimeout(500);
      await foto(`detalhe-${nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\W+/g, '-')}`, (await pagina.getByRole('dialog').count()) === 0);
      if ((await pagina.getByRole('dialog').count()) > 0) await tecla('Escape');
    }
  }
  await menu('Relatórios');
  const relatorios = await pagina.locator('#conteudo a[href^="#/relatorios/"]').evaluateAll((l) => l.map((a) => a.getAttribute('href')));
  for (const endereco of relatorios) {
    await pagina.evaluate((h) => { location.hash = h; }, endereco);
    await pagina.locator('.relatorios-corpo[aria-busy=false]').waitFor();
    await foto(`relatorio-${endereco.split('/').at(-1)}`);
  }
  conferir(relatorios.length >= 15, `${relatorios.length} relatórios abriram`);
}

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
  pagina.setDefaultTimeout(15_000);
  await pagina.getByRole('navigation').waitFor();
  await tamanho(ALTURA);
  await (modo === 'vazio' ? diaComecandoVazio() : lojaEmUso());
  conferir(erros.length === 0, `nenhum erro na tela ${erros.join(' | ')}`);
  conferir(!existsSync(join(dados, 'erros.log')), 'nenhum erro no log');
  console.log(cortes.length === 0 ? 'ok  nada cortado na largura' : `Para olhar, passou da largura:\n  ${cortes.join('\n  ')}`);
  console.log(`Imagens em ${saida}`);
} catch (erro) {
  if (pagina) await foto('FALHA').catch(() => undefined);
  throw erro;
} finally {
  await programa?.evaluate(({ app }) => app.exit(0)).catch(() => undefined);
  tela.parar();
  rmSync(dados, { recursive: true, force: true });
}
