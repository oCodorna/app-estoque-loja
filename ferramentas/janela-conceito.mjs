// node ferramentas/janela-conceito.mjs [01 02 ...|movimento] — imagens das telas do conceito visual, na janela de verdade, com
// a loja inventada. Sem nada, faz todas. Saem em .cache/conceito. Antes: npm run build e npm run dados:ficticios.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright-core';
import caminhoElectron from 'electron';
import { abrirTelaVirtual } from './xvfb.mjs';

const pedidas = process.argv.slice(2);
const filme = pedidas[0] === 'movimento';
const quer = (numero) => !filme && (pedidas.length === 0 || pedidas.includes(numero));
if (!existsSync('out/main/index.js')) throw new Error('Rode "npm run build" antes.');
const saida = resolve('.cache/conceito');
mkdirSync(saida, { recursive: true });
const dados = mkdtempSync(join(tmpdir(), 'estoque-conceito-'));
copyFileSync(resolve('.dados-dev/loja.db'), join(dados, 'loja.db'));
const tela = await abrirTelaVirtual('1920x1080');
const PECA = 'Vestido midi floral';
let programa;
const abrir = (gravar) =>
  _electron.launch({
    executablePath: caminhoElectron,
    // Perfil só desta rodada: rascunho de venda e tema de outra janela não entram na foto.
    args: ['--no-sandbox', `--user-data-dir=${join(dados, 'perfil')}`, '.'],
    env: { ...process.env, DISPLAY: tela.display, LOJA_DADOS_DIR: dados },
    timeout: 60_000,
    ...(gravar ? { recordVideo: { dir: join(dados, 'filme'), size: { width: 1366, height: 768 } } } : {}),
  });
try {
  // Abre uma vez só para dar o nome à loja: as fotos e o filme já começam com ele.
  programa = await abrir(false);
  const primeira = await programa.firstWindow();
  await primeira.getByRole('navigation').waitFor();
  await primeira.evaluate(() => window.loja.chamar('configuracoes.loja.gravar', { 'loja.nome': 'Modas Exemplo' }));
  await programa.evaluate(({ app }) => app.exit(0)).catch(() => undefined);
  await programa.close().catch(() => undefined);
  programa = await abrir(filme);
  const pagina = await programa.firstWindow();
  const erros = [];
  pagina.on('pageerror', (e) => erros.push(String(e)));
  pagina.on('console', (m) => m.type() === 'error' && erros.push(m.text()));
  pagina.setDefaultTimeout(12_000);
  await pagina.getByRole('navigation').waitFor({ timeout: 60_000 });
  const tamanho = async (largura, altura) => {
    await programa.evaluate(
      ({ BrowserWindow }, [l, a]) => {
        const janela = BrowserWindow.getAllWindows()[0];
        janela?.unmaximize();
        janela?.setContentSize(l, a);
      },
      [largura, altura],
    );
    await pagina.waitForFunction(([l, a]) => innerWidth === l && innerHeight === a, [largura, altura]);
  };
  await tamanho(1366, 768);
  const chamar = (nome, entrada) =>
    pagina.evaluate(async ([n, e]) => {
      const r = await window.loja.chamar(n, e);
      if (!r.ok) throw new Error(`${n}: ${r.erro.mensagem}`);
      return r.valor;
    }, [nome, entrada]);
  const ir = async (endereco) => {
    await pagina.mouse.move(700, 2);
    await pagina.evaluate((h) => { location.hash = h; }, endereco);
    await pagina.waitForTimeout(700);
  };
  const tema = (qual) => pagina.evaluate((t) => { document.documentElement.dataset.tema = t; }, qual);
  const foto = async (nome) => {
    await pagina.waitForTimeout(500);
    await pagina.screenshot({ path: join(saida, `${nome}.png`) });
    console.log(nome);
  };
  const doisTemas = async (nome) => {
    await foto(`${nome}-claro`);
    await tema('escuro');
    await foto(`${nome}-escuro`);
    await tema('claro');
  };
  const busca = pagina.getByRole('combobox', { name: 'Peça (F2)' });
  const produtos = await chamar('estoque.produtos.listar', {});
  const ficha = async (nome) => chamar('estoque.produtos.ler', { id: produtos.find((p) => p.nome === nome).id });
  const lerPeca = async (nome) => {
    const v = (await ficha(nome)).variacoes.find((x) => x.disponivel > 1) ?? (await ficha(nome)).variacoes[0];
    await busca.fill(v.codigoBarras);
    await busca.press('Enter');
    await pagina.getByLabel(new RegExp(`^Quantidade de ${nome}`)).waitFor();
  };

  if (quer('01')) {
    await ir('#/configuracoes/loja');
    await ir('#/');
    await doisTemas('01-inicio');
    await tamanho(1920, 1080);
    await foto('01-inicio-claro-1920');
    await tamanho(1366, 768);
  }
  if (quer('02') || quer('03') || filme) {
    await ir('#/');
    await ir('#/vendas/nova');
    const espera = filme ? 900 : 120;
    await pagina.waitForTimeout(espera);
    for (const nome of ['Camiseta estampada', PECA, 'Short jeans', 'Jaqueta jeans']) {
      await lerPeca(nome);
      await pagina.waitForTimeout(espera);
    }
    await pagina.getByRole('combobox', { name: /Cliente \(F4\)/ }).fill('elisa');
    await pagina.getByRole('option', { name: /Elisa/ }).waitFor();
    await pagina.keyboard.press('Enter');
    await pagina.getByLabel('Vendedor (F6)').selectOption({ index: 1 });
    await busca.focus();
    await pagina.waitForTimeout(espera);
    if (quer('02')) await doisTemas('02-vender');
    await pagina.keyboard.press('F9');
    await pagina.getByRole('dialog').waitFor();
    await pagina.waitForTimeout(espera);
    await pagina.keyboard.press('F2');
    await pagina.getByRole('dialog').getByLabel('Valor', { exact: true }).fill('250');
    await pagina.waitForTimeout(espera);
    await pagina.keyboard.press('F1');
    await pagina.waitForTimeout(espera);
    const falta = await pagina.getByLabel('Valor a pagar em dinheiro').inputValue();
    const centavos = Number(falta.replace(/\D/g, ''));
    await pagina.getByLabel('Cliente entregou').fill(String(Math.ceil(centavos / 5000) * 50));
    if (quer('03')) await foto('03-pagamento-claro');
    if (filme) {
      await pagina.waitForTimeout(espera);
      await pagina.keyboard.press('F9');
      await pagina.getByText(/gravada/).waitFor();
      await pagina.waitForTimeout(2200);
    }
    if (!filme) {
      await pagina.keyboard.press('Escape');
      await pagina.evaluate(() => { localStorage.removeItem('vendas.rascunho.1'); });
    }
  }
  if (quer('04')) {
    await ir('#/estoque/produtos');
    await foto('04-produtos-claro');
  }
  const f = await ficha(PECA);
  if (quer('05')) {
    await ir('#/estoque/produtos/novo');
    const campo = (nome) => pagina.getByLabel(nome, { exact: true });
    await campo('Nome').fill(f.nome);
    await campo('Referência (se tiver)').fill(f.referencia);
    await campo('Categoria').selectOption(String(f.categoriaId));
    await campo('Marca').selectOption(String(f.marcaId));
    await campo('Custo').fill(String(f.custoCentavos / 100).replace('.', ','));
    await campo('Preço de venda').fill(String(f.precoCentavos / 100).replace('.', ','));
    for (const t of new Set(f.variacoes.map((v) => v.tamanhoNome))) await campo(t).check();
    for (const c of new Set(f.variacoes.map((v) => v.corNome))) await campo(c).check();
    await campo('Estoque mínimo de cada tamanho e cor').fill('1');
    await pagina.evaluate(() => {
      const grade = [...document.querySelectorAll('.estoque-grupo')].find((g) => g.textContent.includes('Tamanhos'));
      document.activeElement.blur();
      document.querySelector('#conteudo').scrollTop += grade.getBoundingClientRect().top - 24;
    });
    await foto('05-novo-produto-claro');
    await pagina.evaluate(() => { document.querySelector('#conteudo').scrollTop = 0; });
    await foto('05-novo-produto-topo-claro');
  }
  if (quer('06')) {
    await ir(`#/estoque/consulta/${f.id}`);
    await foto('06-consultar-estoque-claro');
  }
  for (const [numero, endereco, nome] of [['07', '#/vendas/caixa', '07-caixa'], ['08', '#/rotinas/fiado', '08-fiado'], ['09', '#/relatorios', '09-relatorios']]) {
    if (!quer(numero)) continue;
    await ir(endereco);
    await foto(`${nome}-claro`);
  }
  if (quer('10')) {
    await ir('#/relatorios/vendas-periodo');
    await doisTemas('10-vendas-por-dia');
  }
  if (quer('extra')) {
    await ir('#/estoque/produtos');
    await pagina.getByRole('button', { name: 'Estoque', exact: true }).or(pagina.getByRole('button', { name: /^Estoque/ })).first().click();
    await foto('extra-menu-aberto');
    await ir('#/estoque/consulta');
    await foto('extra-consulta-lista');
    // Windows em 125%: a mesma tela com menos espaço.
    await programa.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]?.webContents.setZoomFactor(1.25); });
    await pagina.waitForFunction(() => innerWidth < 1100);
    for (const [e, n] of [['#/', 'inicio'], ['#/vendas/nova', 'vender'], ['#/vendas/caixa', 'caixa'], ['#/estoque/produtos', 'produtos']]) {
      await ir(e);
      await pagina.waitForTimeout(400);
      // A foto do Playwright corta a janela com zoom; a do próprio Electron, não.
      const png = await programa.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toPNG().toString('base64'));
      writeFileSync(join(saida, `extra-125-${n}.png`), Buffer.from(png, 'base64'));
      console.log(`extra-125-${n}`);
    }
  }
  if (filme) {
    await programa.evaluate(({ app }) => app.exit(0)).catch(() => undefined);
    await programa.close().catch(() => undefined);
    const [video] = readdirSync(join(dados, 'filme'));
    renameSync(join(dados, 'filme', video), join(dados, 'movimento.webm'));
    copyFileSync(join(dados, 'movimento.webm'), join(saida, 'movimento.webm'));
    programa = undefined;
  }
  console.log(erros.length ? `ERROS NA TELA: ${erros.join(' | ')}` : 'ok  nenhum erro na tela');
} finally {
  await programa?.evaluate(({ app }) => app.exit(0)).catch(() => undefined);
  tela.parar();
  rmSync(dados, { recursive: true, force: true });
}
