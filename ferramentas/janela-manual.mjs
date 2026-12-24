// node ferramentas/janela-manual.mjs — segue docs/MANUAL.md na janela, com a loja vazia, do primeiro dia ao fechamento do caixa.
// Só clica em nome que está em negrito no manual (função m): se faltar um passo no texto, o roteiro para ali. Antes: npm run build.
// Imagens em .cache/telas-dia-manual. As janelas do Windows de escolher e salvar são simuladas.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright-core';
import caminhoElectron from 'electron';
import { irPeloMenu } from './menu.mjs';
import { abrirTelaVirtual } from './xvfb.mjs';

const manual = readFileSync('docs/MANUAL.md', 'utf8');
/** O nome, só se o manual o disser. */
const m = (nome) => {
  if (!manual.includes(`**${nome}**`)) throw new Error(`O manual não fala em "${nome}".`);
  return nome;
};
const saida = resolve('.cache/telas-dia-manual');
rmSync(saida, { recursive: true, force: true });
mkdirSync(saida, { recursive: true });
const raiz = mkdtempSync(join(tmpdir(), 'estoque-manual-'));
const pendrive = join(raiz, 'pendrive');
mkdirSync(pendrive);
const tela = await abrirTelaVirtual();
let programa;
let p;
let n = 0;
const foto = async (nome) => { n += 1; await p.waitForTimeout(150); await p.screenshot({ path: join(saida, `${String(n).padStart(2, '0')}-${nome}.png`) }); };
const passo = async (nome, fazer) => { await fazer(); await foto(nome.replace(/\W+/g, '-')); console.log(`ok  ${nome}`); };
const janela = () => p.getByRole('dialog').last();
const clicar = (nome, onde = p) => onde.getByRole('button', { name: m(nome), exact: true }).click();
const menu = (nome) => irPeloMenu(p, m(nome));
const campo = (nome, onde = p) => onde.getByLabel(nome, { exact: true });
const texto = (t) => p.getByText(t).first().waitFor();
const tecla = (t) => p.keyboard.press(t);
const escolher = async (rotulo, valor) => {
  await p.getByRole('combobox', { name: rotulo }).last().fill(valor);
  await p.getByRole('listbox').getByRole('option').first().waitFor();
  await tecla('Enter');
};
/** O que o leitor faz: digita o código e aperta Enter, sem clicar em campo nenhum. */
const leitor = async (codigo) => { await p.keyboard.type(codigo); await tecla('Enter'); await p.waitForTimeout(300); };

try {
  programa = await _electron.launch({
    executablePath: caminhoElectron, args: ['--no-sandbox', `--user-data-dir=${join(raiz, 'perfil')}`, '.'],
    env: { ...process.env, DISPLAY: tela.display, LOJA_DADOS_DIR: join(raiz, 'dados') }, timeout: 60_000,
  });
  await programa.evaluate(({ dialog, shell }, pasta) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [pasta] });
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: `${pasta}-salvo-${Date.now()}.pdf` });
    shell.openPath = async () => '';
  }, pendrive);
  p = await programa.firstWindow();
  const erros = [];
  p.on('pageerror', (e) => erros.push(String(e)));
  p.on('console', (e) => e.type() === 'error' && erros.push(e.text()));
  p.setDefaultTimeout(12_000);
  await p.getByRole('navigation').waitFor();

  await passo('primeiro dia: dados da loja', async () => {
    await menu('Dados da loja');
    await campo('Nome da loja').fill('Loja Exemplo');
    await clicar('Salvar');
    await texto('Dados da loja salvos.');
  });
  await passo('primeiro dia: pendrive', async () => {
    await menu('Cópias de segurança');
    await clicar('Adicionar pendrive ou pasta');
    await texto('Pasta adicionada e cópia feita.');
  });
  await passo('primeiro dia: vendedor', async () => {
    await menu('Vendedores');
    await clicar('Novo vendedor');
    await campo('Nome').fill('Ana');
    await tecla('Enter');
    await p.getByRole('cell', { name: 'Ana', exact: true }).waitFor();
  });
  await passo('primeiro dia: produto', async () => {
    await menu('Produtos');
    await clicar('Novo produto');
    await campo('Nome').fill('Camiseta lisa');
    await campo('Custo').fill('20');
    await campo('Preço de venda').fill('50');
    for (const o of ['P', 'M', 'Preto', 'Branco']) await campo(o).check();
    await texto(m('Peças que existem'));
    await clicar('Salvar produto');
  });
  await passo('primeiro dia: quantidades', async () => {
    await clicar('Lançar quantidades');
    for (const o of ['Preto, tamanho P', 'Preto, tamanho M', 'Branco, tamanho M']) await campo(o).fill('5');
    await clicar('Concluir entrada');
    await clicar('Concluir entrada', janela());
    await texto(/concluída/);
  });
  await passo('primeiro dia: planilha', async () => {
    if (await p.getByRole('dialog').count()) await tecla('Escape');
    await menu('Importar planilha');
    for (const o of ['Baixar o modelo', 'Escolher a planilha']) await p.getByRole('button', { name: m(o), exact: true }).waitFor();
  });
  await passo('primeiro dia: etiquetas', async () => {
    await menu('Etiquetas');
    await clicar('Trazer peças com estoque');
    await clicar('Trazer peças', janela());
    await campo(m('Tipo de etiqueta')).waitFor();
    await clicar('Abrir para imprimir');
    await texto(/Tamanho real/);
  });
  await passo('primeiro dia: caderno, com cliente novo', async () => {
    await menu('Fiado');
    await clicar('Lançar dívida do caderno');
    await clicar('Cadastrar cliente novo');
    await campo('Nome', janela()).fill('Joana');
    await janela().getByRole('button', { name: 'Salvar', exact: true }).click();
    await campo('Valor total que falta pagar').fill('80');
    await clicar('Lançar dívida');
    await texto('Dívida lançada.');
  });
  await passo('todo dia: abrir o caixa', async () => {
    await menu('Caixa do dia');
    await clicar('Abrir o caixa');
    await p.getByLabel(/Dinheiro na gaveta/).fill('100');
    await foto('caixa-abrir');
    await tecla('Enter');
    await p.getByRole('button', { name: 'Fechar o caixa', exact: true }).waitFor();
  });
  const codigos = await p.evaluate(async () => {
    const { valor } = await window.loja.chamar('estoque.produtos.listar', {});
    return (await window.loja.chamar('estoque.produtos.ler', { id: valor[0].id })).valor.variacoes.filter((v) => v.disponivel > 0).map((v) => v.codigoBarras);
  });
  const vender = async (quais) => {
    await menu('Vender');
    await p.waitForFunction(() => document.querySelector('h1')?.textContent === 'Vender' && document.activeElement?.getAttribute('role') === 'combobox');
    for (const c of quais) await leitor(c);
    await p.getByLabel(/^Vendedor/).selectOption({ label: 'Ana' });
  };
  await passo('todo dia: vender, parte em dinheiro e parte no débito', async () => {
    await vender([codigos[0], codigos[1]]);
    await clicar('Receber (F9)');
    await janela().getByRole('button', { name: /^Dinheiro/ }).click();
    await campo(m('Valor a pagar em dinheiro'), janela()).fill('40');
    await janela().getByRole('button', { name: /Cartão de débito/ }).click();
    await foto('vender-dois-pagamentos');
    await clicar('Concluir (F9)', janela());
    await texto(/Venda nº 1 gravada/);
    await clicar('Comprovante (cupom)');
    await texto('O PDF foi aberto. Imprima por ele.');
  });
  await passo('todo dia: vender fiado', async () => {
    await vender([codigos[0]]);
    await p.getByRole('combobox', { name: /Cliente \(F4\)/ }).fill('joana');
    await p.getByRole('listbox').getByRole('option', { name: /Joana/ }).waitFor();
    await tecla('Enter');
    await clicar('Receber (F9)');
    await janela().getByRole('button', { name: new RegExp(`^${m('Fiado / crediário')}`) }).click();
    await clicar('Concluir (F9)', janela());
    await texto(/Venda nº 2 gravada/);
  });
  await passo('todo dia: trocar', async () => {
    await menu('Trocas e devoluções');
    await p.getByRole('table', { name: 'Vendas' }).getByRole('row').last().click();
    await p.getByLabel(/^Quantas ".*" voltaram/).first().fill('1');
    await campo(m('Motivo')).selectOption({ index: 1 });
    await p.getByRole('combobox', { name: m('Peça nova') }).fill(codigos[2]);
    await tecla('Enter');
    await p.getByRole('button', { name: /^(Concluir troca|Receber a diferença)$/ }).waitFor();
    await clicar('Concluir troca');
    await janela().getByRole('button', { name: 'Concluir', exact: true }).click();
    await p.getByRole('heading', { level: 1, name: 'Troca nº 1' }).waitFor();
  });
  await passo('todo dia: receber o fiado, com recibo', async () => {
    await menu('Fiado');
    await p.getByRole('cell', { name: /Joana/ }).click();
    await p.getByRole('table', { name: 'Parcelas' }).waitFor();
    await foto('fiado-ficha');
    await p.getByRole('button', { name: new RegExp(`^${m('Receber')}`) }).first().click();
    await campo('Quanto o cliente vai pagar agora', janela()).fill('30');
    await janela().getByRole('button', { name: /^Receber/ }).last().click();
    await p.getByRole('button', { name: m('Gerar recibo em PDF'), exact: true }).waitFor();
    await foto('fiado-recibo');
    await janela().getByRole('button', { name: 'Fechar sem recibo' }).click();
    await p.getByText(m('Pagamentos que o cliente fez')).click();
    await p.getByRole('button', { name: new RegExp(m('Desfazer')) }).first().waitFor();
    await p.getByRole('button', { name: m('Mudar vencimento'), exact: true }).waitFor();
  });
  await passo('todo dia: condicional sai', async () => {
    await menu('Condicional');
    await clicar('Nova condicional');
    await escolher(/Cliente/, 'joana');
    for (const c of [codigos[0], codigos[1]]) await leitor(c);
    await p.getByLabel(/^Vendedor/).selectOption({ label: 'Ana' });
    await clicar('Gravar saída');
    await clicar('Comprovante em PDF');
    await texto(/Comprovante salvo/);
  });
  await passo('todo dia: condicional volta', async () => {
    await menu('Condicional');
    await p.getByRole('cell', { name: /Joana/ }).click();
    await p.getByRole('button', { name: m('O resto voltou'), exact: true }).waitFor();
    await leitor(codigos[0]);
    await clicar('Comprou o resto');
    await texto(m('Nenhuma peça continua com o cliente'));
    await campo('Forma de pagamento').selectOption({ label: 'Pix' });
    await foto('condicional-acerto');
    await clicar('Gravar acerto');
    await clicar('Gravar acerto', janela());
    await p.getByRole('link', { name: /^Venda nº/ }).waitFor();
  });
  await passo('de vez em quando: chegou mercadoria', async () => {
    await menu('Entrada de mercadoria');
    await clicar('Nova entrada');
    for (const c of [codigos[0], codigos[1]]) { await campo('Procurar produto').fill(c); await tecla('Enter'); await p.waitForTimeout(400); }
    await campo(m('Criar as contas a pagar desta compra')).check();
    await clicar('Concluir entrada');
    await clicar('Concluir entrada', janela());
    await clicar('Fazer etiquetas');
    await p.getByRole('heading', { level: 1, name: 'Etiquetas' }).waitFor();
  });
  await passo('de vez em quando: pagar conta pela gaveta', async () => {
    await menu('Contas a pagar');
    await p.getByRole('button', { name: m('Despesas de todo mês'), exact: true }).waitFor();
    await clicar('Nova conta');
    await campo('Descrição').fill('Luz');
    await campo('Valor total').fill('30');
    await janela().getByRole('button', { name: 'Lançar conta', exact: true }).click();
    await p.getByRole('cell', { name: /Luz/ }).first().click();
    await clicar('Pagar', janela());
    await campo(m('Saiu do caixa da loja')).check();
    await foto('conta-pagar');
    await janela().getByRole('button', { name: /^Pagar/ }).last().click();
    await texto('Conta paga.');
  });
  await passo('todo dia: sangria e suprimento', async () => {
    await menu('Caixa do dia');
    for (const [nome, valor, motivo] of [['Sangria (tirar dinheiro)', '20', 'Banco'], ['Suprimento (pôr dinheiro)', '10', 'Troco']]) {
      await clicar(nome);
      await campo('Valor', janela()).fill(valor);
      await campo('Motivo', janela()).fill(motivo);
      await tecla('Enter');
      await janela().waitFor({ state: 'detached' });
    }
  });
  await passo('de vez em quando: balanço', async () => {
    await menu('Balanço');
    await clicar('Começar balanço');
    await clicar('Começar a contar', janela());
    await p.getByRole('button', { name: m('Parar por agora'), exact: true }).waitFor();
    await leitor(codigos[0]);
    await clicar('Conferir e terminar');
    await texto(m('Faltando'));
    await texto(m('Peças que não foram contadas'));
    await p.getByLabel(m('Zerar: contei tudo e elas não estão na loja')).waitFor();
    await p.getByRole('button', { name: m('Acertar estoque e terminar'), exact: true }).waitFor();
    await clicar('Voltar a contar');
  });
  await passo('de vez em quando: outras tarefas', async () => {
    for (const nome of ['Consultar estoque', 'Remarcar preços', 'Ajustes', 'Clientes', 'Relatórios']) await menu(nome);
    await p.getByRole('link', { name: /^Resultado do período/ }).click();
    for (const nome of ['Salvar em Excel', 'Salvar em PDF']) await p.getByRole('button', { name: m(nome), exact: true }).waitFor();
  });
  await passo('errado: cancelar uma venda', async () => {
    await vender([codigos[2]]);
    await clicar('Receber (F9)');
    await janela().getByRole('button', { name: /^Pix/ }).click();
    await clicar('Concluir (F9)', janela());
    await texto(/Venda nº 5 gravada|Venda nº 4 gravada/);
    await menu('Vendas feitas');
    await p.locator('table.tabela-abre tbody tr').first().click();
    await clicar('Cancelar venda');
    await foto('cancelar-venda');
    await campo('Motivo', janela()).fill('teste');
    await janela().getByRole('button', { name: /Cancelar a venda/ }).click();
    await texto(/cancelada/);
  });
  await passo('todo dia: fechar o caixa', async () => {
    await menu('Caixa do dia');
    await clicar('Fechar o caixa');
    for (const linha of await janela().locator('.vendas-conferencia').all()) {
      await linha.locator('input').fill(/No sistema: R\$\s([\d.,]+)/.exec(await linha.innerText())?.[1] ?? '0');
    }
    await foto('caixa-conferido');
    await clicar('Fechar o caixa', janela());
    await texto('Caixa fechado.');
    await texto('O caixa bateu.');
  });
  await passo('errado: restaurar', async () => {
    await menu('Cópias de segurança');
    for (const nome of ['Restaurar de outro arquivo']) await p.getByRole('button', { name: m(nome), exact: true }).waitFor();
    await p.getByRole('button', { name: /^Restaurar cópia de/ }).first().waitFor();
  });
  const antes = readdirSync(pendrive, { recursive: true }).length;
  const fechou = programa.waitForEvent('close');
  await programa.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
  await fechou;
  programa = undefined;
  console.log(`ok  fechou pelo X; cópias no pendrive: ${antes} antes, ${readdirSync(pendrive, { recursive: true }).length} depois`);
  if (erros.length || existsSync(join(raiz, 'dados', 'erros.log'))) throw new Error(`Erro na tela ou no log: ${erros.join(' | ')}`);
  console.log(`Tudo certo. Imagens em ${saida}`);
} catch (erro) {
  await foto('TRAVOU').catch(() => undefined);
  throw erro;
} finally {
  await programa?.evaluate(({ app }) => app.exit(0)).catch(() => undefined);
  tela.parar();
  rmSync(raiz, { recursive: true, force: true });
}
