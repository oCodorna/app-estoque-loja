import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Cenas do lote 2. Como escrever uma: veja o alto de ferramentas/janela-telas.mjs.
const LISTA = '#/estoque/produtos';
const produto = async (a, nome = 'Vestido midi floral') => (await a.chamar('estoque.produtos.listar', {})).find((p) => p.nome === nome).id;
const pagina = (a) => a.pagina;

/** Os casos que costumam quebrar a tela, numa coleção só deles. Cria uma vez por rodada e devolve os endereços. */
async function dificeis(a) {
  const { colecoes, tamanhos, cores } = await a.chamar('estoque.opcoes.listar');
  const antes = colecoes.find((c) => c.nome === 'Casos difíceis');
  if (antes) return antes.id;
  const colecaoId = await a.chamar('cadastros.itens.salvar', { lista: 'colecoes', nome: 'Casos difíceis' });
  const foto = await pagina(a).evaluate(() => {
    const quadro = document.createElement('canvas');
    quadro.width = 300;
    quadro.height = 300;
    const p = quadro.getContext('2d');
    p.fillStyle = 'rgb(214 190 160)';
    p.fillRect(0, 0, 300, 300);
    p.fillStyle = 'rgb(150 40 60)';
    p.fillRect(80, 60, 140, 190);
    return quadro.toDataURL('image/jpeg', 0.8);
  });
  const branco = cores.find((c) => c.nome === 'Branco').id;
  const grade = (ts, cs) => ts.flatMap((tamanhoId) => cs.map((corId) => ({ tamanhoId, corId })));
  const salvar = (nome, partes) =>
    a.chamar('estoque.produtos.salvar', { nome, colecaoId, custoCentavos: 4000, precoCentavos: 9990, estoqueMinimo: 0, variacoes: [{ tamanhoId: 1, corId: 1 }], ...partes });
  await salvar('Bolsa sem grade', { referencia: 'REF900', estoqueMinimo: 2 });
  await salvar('Camisa branca', { variacoes: grade(tamanhos.slice(1, 5).map((t) => t.id), [branco]) });
  await salvar('Vestido longo de festa com manga bufante e renda guipir na barra', {
    referencia: 'REF901-LONGA-2026',
    precoCentavos: 1234567,
    precoPromocionalCentavos: 1099999,
    foto,
    variacoes: grade(tamanhos.slice(1, 4).map((t) => t.id), [branco]),
  });
  const grande = await salvar('Calça de dez tamanhos e oito cores', {
    referencia: 'REF902',
    estoqueMinimo: 1,
    variacoes: grade(tamanhos.slice(1, 11).map((t) => t.id), cores.slice(1, 9).map((c) => c.id)),
  });
  const { variacoes } = await a.chamar('estoque.produtos.ler', { id: grande });
  await a.chamar('estoque.entradas.concluir', {
    data: '2026-12-01', freteCentavos: 1500, descontoCentavos: 0, parcelas: [],
    itens: variacoes.filter((_v, i) => i % 3 !== 0).map((v, i) => ({ variacaoId: v.id, quantidade: 1 + (i % 12), custoCentavos: 4000 })),
  });
  return colecaoId;
}
const chamadaDe = async (a, nome) => {
  await dificeis(a);
  return produto(a, nome);
};

/** A compra inteira sem o mouse: três produtos de oito combinações. Falha se o foco sair do caminho. */
async function lancarPeloTeclado(a) {
  const { tamanhos, cores } = await a.chamar('estoque.opcoes.listar');
  const variacoes = tamanhos.slice(1, 5).flatMap((t) => cores.slice(1, 3).map((c) => ({ tamanhoId: t.id, corId: c.id })));
  const nomes = ['Blusa teclado um', 'Saia teclado dois', 'Short teclado três'];
  const todos = await a.chamar('estoque.produtos.listar', { texto: 'teclado' });
  for (const nome of nomes) {
    if (!todos.some((p) => p.nome === nome)) {
      await a.chamar('estoque.produtos.salvar', { nome, custoCentavos: 0, precoCentavos: 8990, estoqueMinimo: 0, variacoes });
    }
  }
  const focado = () => pagina(a).evaluate(() => document.getElementById(document.activeElement?.id ?? '')?.labels?.[0]?.textContent ?? document.activeElement?.getAttribute('aria-label') ?? '');
  const esperarFoco = (texto) =>
    pagina(a).waitForFunction((t) => (document.activeElement?.labels?.[0]?.textContent ?? document.activeElement?.getAttribute('aria-label') ?? '').startsWith(t), texto);
  await pagina(a).getByRole('combobox', { name: 'Procurar produto' }).focus();
  for (const [n, nome] of nomes.entries()) {
    await pagina(a).keyboard.type(nome);
    await a.tecla('Enter');
    await esperarFoco('Custo de cada peça');
    await pagina(a).keyboard.type(String(30 + n));
    await a.tecla('Enter');
    for (let i = 0; i < 8; i += 1) {
      const onde = await focado();
      if (!onde.includes('tamanho')) throw new Error(`o Enter saiu da grade: "${onde}"`);
      await pagina(a).keyboard.type(String(1 + ((i + n) % 4)));
      if (n < nomes.length - 1 || i < 7) await a.tecla('Enter');
    }
    if (n < nomes.length - 1) await esperarFoco('Procurar produto');
  }
}
const abrirEntradaCheia = async (a) => {
  await lancarPeloTeclado(a);
  await a.campo('Criar as contas a pagar desta compra').check();
  await a.campo('Em quantas vezes').fill('3');
};

export const cenas = [
  { nome: 'produtos', escuro: true, grande: true, endereco: LISTA },
  { nome: 'produtos-nada-encontrado', endereco: LISTA, passos: async (a) => { await a.campo('Nome, referência ou código de barras').fill('xyz'); await a.texto('Nenhum produto com esses filtros.'); } },
  { nome: 'produtos-dificeis', endereco: async (a) => `${LISTA}?colecaoId=${await dificeis(a)}` },
  { nome: 'produtos-loja-nova', dados: 'vazia', endereco: LISTA },
  { nome: 'produto-novo', endereco: '#/estoque/produtos/novo' },
  {
    nome: 'produto-novo-grade', endereco: '#/estoque/produtos/novo',
    passos: async (a) => {
      await a.campo('Nome').fill('Vestido midi de linho');
      await a.campo('Custo').fill('80');
      await a.campo('Lucro sobre o custo').fill('120');
      for (const nome of ['P', 'M', 'G', 'GG', 'G1', 'G2', 'G3', 'Preto', 'Branco', 'Bege']) await a.campo(nome).check();
    },
  },
  { nome: 'produto', endereco: async (a) => `#/estoque/produtos/${await produto(a)}` },
  {
    nome: 'produto-fim', endereco: async (a) => `#/estoque/produtos/${await produto(a)}`, repetir: true,
    passos: async (a) => { await pagina(a).locator('#conteudo').evaluate((e) => { e.querySelectorAll('details').forEach((d) => { d.open = true; }); e.scrollTop = e.scrollHeight; }); },
  },
  { nome: 'produto-cor-nova', endereco: '#/estoque/produtos/novo', passos: (a) => a.botao('Outra cor').click() },
  {
    nome: 'produto-desativar', escuro: true, endereco: async (a) => `#/estoque/produtos/${await produto(a)}`,
    passos: (a) => a.botao('Desativar').click(),
  },
  { nome: 'consulta', endereco: '#/estoque/consulta' },
  { nome: 'consulta-falta', endereco: '#/estoque/consulta?situacao=abaixo_minimo' },
  { nome: 'consulta-dificeis', endereco: async (a) => `#/estoque/consulta?colecaoId=${await dificeis(a)}` },
  { nome: 'peca', escuro: true, endereco: async (a) => `#/estoque/consulta/${await produto(a)}` },
  {
    nome: 'peca-escolhida', endereco: async (a) => `#/estoque/consulta/${await produto(a)}`, repetir: true,
    passos: async (a) => {
      const b = pagina(a).locator('.estoque-saldo button[aria-pressed="false"]').nth(1);
      if ((await pagina(a).getByRole('button', { name: 'Ver todas' }).count()) === 0) await b.click();
      await a.botao('Ajustar esta peça').waitFor();
    },
  },
  { nome: 'peca-oitenta', endereco: async (a) => `#/estoque/consulta/${await chamadaDe(a, 'Calça de dez tamanhos e oito cores')}` },
  { nome: 'peca-sem-grade', endereco: async (a) => `#/estoque/consulta/${await chamadaDe(a, 'Bolsa sem grade')}` },
  { nome: 'entradas', endereco: '#/estoque/entradas' },
  { nome: 'entrada-nova', escuro: true, endereco: '#/estoque/entradas/nova' },
  { nome: 'entrada-teclado', escuro: true, endereco: '#/estoque/entradas/nova', passos: lancarPeloTeclado },
  { nome: 'entrada-parcelas', endereco: '#/estoque/entradas/nova', passos: abrirEntradaCheia },
  {
    nome: 'entrada-concluir', escuro: true, endereco: '#/estoque/entradas/nova',
    passos: async (a) => { await lancarPeloTeclado(a); await a.botao('Concluir entrada').click(); },
  },
  {
    nome: 'entrada-ate-g3', endereco: async (a) => `#/estoque/entradas/nova?produto=${await produto(a)}`, repetir: true,
    passos: (a) => pagina(a).getByRole('table').last().evaluate((e) => e.scrollIntoView({ block: 'end' })),
  },
  { nome: 'entrada-oitenta', endereco: async (a) => `#/estoque/entradas/nova?produto=${await chamadaDe(a, 'Calça de dez tamanhos e oito cores')}` },
  { nome: 'entrada-produto-novo', endereco: '#/estoque/entradas/nova', passos: (a) => a.botao('Cadastrar produto novo').click() },
  { nome: 'entrada-feita', endereco: async (a) => `#/estoque/entradas/${(await a.chamar('estoque.entradas.listar')).find((e) => e.status === 'confirmada').id}` },
  {
    nome: 'entrada-cancelar', escuro: true, endereco: async (a) => `#/estoque/entradas/${(await a.chamar('estoque.entradas.listar')).find((e) => e.status === 'confirmada').id}`,
    passos: (a) => a.botao('Cancelar entrada').click(),
  },
  { nome: 'ajustes', endereco: '#/estoque/ajustes' },
  {
    nome: 'ajustes-com-peca', endereco: '#/estoque/ajustes',
    passos: async (a) => {
      const busca = pagina(a).getByRole('combobox', { name: 'Procurar a peça' });
      for (const texto of ['vestido midi', 'calça jeans']) {
        await busca.fill(texto);
        await pagina(a).getByRole('listbox').getByRole('option').first().click();
      }
      await a.campo('Motivo').selectOption({ label: 'Acerto de quantidade' });
    },
  },
  { nome: 'remarcacao', endereco: '#/estoque/remarcacao' },
  {
    nome: 'remarcacao-previa', endereco: '#/estoque/remarcacao',
    passos: async (a) => {
      await a.campo('Quanto').fill('60');
      await pagina(a).getByRole('button', { name: /^Marcar todos da lista/ }).click();
      await a.botao('Ver como fica').click();
      await a.dialogo().waitFor();
    },
  },
  { nome: 'etiquetas-vazia', endereco: '#/estoque/etiquetas' },
  { nome: 'etiquetas', escuro: true, endereco: async (a) => `#/estoque/etiquetas?produto=${await produto(a)}` },
  {
    nome: 'etiquetas-folha', endereco: async (a) => `#/estoque/etiquetas?produto=${await produto(a)}`,
    passos: (a) => a.campo('Tipo de etiqueta').selectOption({ index: 3 }),
  },
  { nome: 'etiquetas-loja-toda', endereco: '#/estoque/etiquetas?todas=1' },
  { nome: 'etiquetas-trazer', endereco: '#/estoque/etiquetas', passos: (a) => a.botao('Trazer peças com estoque').click() },
  { nome: 'etiquetas-medidas', endereco: async (a) => `#/estoque/etiquetas?produto=${await produto(a)}`, passos: async (a) => { await pagina(a).getByText('Medidas', { exact: true }).click(); await a.botao('Mudar as medidas').click(); } },
  { nome: 'fornecedores', endereco: '#/estoque/fornecedores' },
  { nome: 'fornecedor', endereco: '#/estoque/fornecedores', passos: (a) => pagina(a).getByRole('row').nth(1).click() },
  { nome: 'fornecedor-novo', endereco: '#/estoque/fornecedores', passos: (a) => a.botao('Novo fornecedor').click() },
  { nome: 'importar', endereco: '#/estoque/importar' },
  {
    // O aviso verde do modelo ainda está na tela quando a planilha abre: não pode cobrir a barra de baixo.
    nome: 'importar-conferir', endereco: '#/estoque/importar',
    passos: async (a) => {
      const planilha = resolve('.cache/telas-estoque/planilha.csv');
      await a.arquivo(resolve('.cache/telas-estoque/modelo.xlsx'));
      await a.botao('Baixar o modelo').click();
      await a.texto(/^Modelo salvo em/);
      writeFileSync(planilha, 'Produto;Tamanho;Preço;Quantidade;Custo\nCamiseta da planilha;P;79,90;4;20\nCamiseta da planilha;M;79,90;2;20');
      await a.arquivo(planilha);
      await a.botao('Escolher a planilha').click();
      await a.botao('Importar 6 peças').waitFor();
    },
  },
];
