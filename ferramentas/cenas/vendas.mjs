// Cenas do lote 1. Como escrever uma: veja o alto de ferramentas/janela-telas.mjs.
const TUDO = { de: '2020-01-01', ate: '2099-12-31' };
const validas = async (a) => (await a.chamar('vendas.feitas.listar', TUDO)).vendas.filter((v) => v.situacao !== 'cancelada');
/** Uma venda com pelo menos `pecas` peças e nenhuma devolução, para trocar ou cancelar. */
const venda = async (a, pecas = 1) => (await validas(a)).find((v) => v.pecas >= pecas && !v.temDevolucao).id;
const devedor = async (a) => (await a.chamar('rotinas.fiado.devedores', {}))[0].clienteId;
const semDivida = async (a) => (await a.chamar('vendas.clientes.listar', {})).find((c) => c.dividaCentavos === 0).id;
const caixaCom = async (a, teste) => (await a.chamar('vendas.caixa.listar', TUDO)).find((c) => c.fechadoEm && teste(c.diferencaCentavos)).id;

const busca = (a) => a.pagina.getByRole('combobox', { name: 'Peça (F2)' });
const quantidades = (a) => a.pagina.getByLabel(/^Quantidade de/);
const ler = async (a, codigos) => {
  for (const codigo of codigos) {
    await busca(a).fill(codigo);
    await a.tecla('Enter');
  }
  await quantidades(a).nth(codigos.length - 1).waitFor();
};
/** Peças de todos os produtos com estoque, que passem em `serve`. */
const variacoes = async (a, serve = () => true, porProduto = 2) => {
  const achadas = [];
  for (const p of (await a.chamar('estoque.produtos.listar', {})).filter((o) => o.disponivel > 0)) {
    const { variacoes: todas } = await a.chamar('estoque.produtos.ler', { id: p.id });
    achadas.push(...todas.filter((v) => v.ativo && v.disponivel > 0 && serve(v)).slice(0, porProduto).map((v) => ({ ...v, produtoId: p.id })));
  }
  return achadas;
};
/** Põe peças na venda pelo leitor, uma de cada produto com estoque. */
export async function lerPecas(a, quantas) {
  await ler(a, (await variacoes(a)).slice(0, quantas).map((v) => v.codigoBarras));
}
const escolher = async (a, rotulo, texto) => {
  await a.pagina.getByRole('combobox', { name: rotulo }).fill(texto);
  await a.pagina.getByRole('listbox').getByRole('option').first().waitFor();
  await a.tecla('Enter');
};
const receber = async (a, quantas = 2) => {
  await lerPecas(a, quantas);
  await a.pagina.getByLabel('Vendedor (F6)').selectOption({ index: 1 });
  await a.tecla('F9');
  await a.dialogo().waitFor();
};
const abrirBotao = (nome) => async (a) => {
  await a.botao(nome).first().click();
  await a.dialogo().waitFor();
};
const clienteComprido = async (a) =>
  (await a.chamar('vendas.clientes.listar', {})).find((c) => c.nome.startsWith('Maria Aparecida'))?.id ??
  a.chamar('vendas.clientes.salvar', { nome: 'Maria Aparecida dos Santos Albuquerque de Oliveira', telefone: '11 98888-7777', limiteFiadoCentavos: 1234567 });
/** Uma troca com a primeira peça devolvida e uma peça nova. */
const montarTroca = async (a, nova) => {
  await a.pagina.getByRole('button', { name: /^Uma a mais de/ }).first().click();
  await a.campo('Motivo').selectOption({ index: 1 });
  if (nova) {
    const [peca] = (await variacoes(a, (v) => v.disponivel > 1)).slice(nova);
    const campo = a.pagina.getByRole('combobox', { name: 'Peça nova' });
    await campo.fill(peca.codigoBarras);
    await campo.press('Enter');
    await a.pagina.getByRole('list', { name: 'Peças novas' }).waitFor();
  }
  await a.campo('Motivo').focus();
};

export const cenas = [
  { nome: 'vender-vazia', endereco: '#/vendas/nova' },
  { nome: 'vender-1', endereco: '#/vendas/nova', passos: (a) => lerPecas(a, 1) },
  { nome: 'vender-cliente-lista', endereco: '#/vendas/nova', passos: async (a) => { await lerPecas(a, 1); const c = a.pagina.getByRole('combobox', { name: 'Cliente (F4), se quiser' }); await c.fill('exemplo'); await a.pagina.getByRole('option').first().waitFor(); } },
  { nome: 'vender-cliente-nada', endereco: '#/vendas/nova', escuro: true, passos: async (a) => { await lerPecas(a, 1); const c = a.pagina.getByRole('combobox', { name: 'Cliente (F4), se quiser' }); await c.fill('Josefa Pereira'); await a.texto('Nada encontrado.'); } },
  { nome: 'vender-cliente-novo', endereco: '#/vendas/nova', passos: async (a) => { await lerPecas(a, 1); const c = a.pagina.getByRole('combobox', { name: 'Cliente (F4), se quiser' }); await c.fill('Josefa Pereira'); await a.texto('Nada encontrado.'); await a.botao('Cadastrar cliente novo').click(); await a.dialogo().waitFor(); } },
  { nome: 'vender-4', endereco: '#/vendas/nova', escuro: true, grande: true, passos: (a) => lerPecas(a, 4) },
  { nome: 'vender-15', endereco: '#/vendas/nova', passos: (a) => lerPecas(a, 15) },
  {
    // Só tem 1 no estoque, peça branca, cliente que deve, nome comprido e desconto.
    nome: 'vender-dificil', endereco: '#/vendas/nova', escuro: true,
    passos: async (a) => {
      const uma = (await variacoes(a, (v) => v.disponivel === 1, 1))[0];
      const branca = (await variacoes(a, (v) => v.corHex?.toLowerCase() === '#ffffff', 1))[0];
      await ler(a, [branca.codigoBarras, uma.codigoBarras]);
      await a.tecla('F3');
      await a.pagina.keyboard.type('3');
      await a.tecla('Enter');
      const cliente = await a.chamar('vendas.clientes.obter', { id: await devedor(a) });
      await a.tecla('F4');
      await escolher(a, /Cliente \(F4\)/, cliente.nome);
      await a.tecla('F8');
      await a.pagina.keyboard.type('10');
      await a.tecla('Enter');
      await a.texto(/Só tem 1 no estoque/);
    },
  },
  {
    nome: 'vender-valor-grande', endereco: '#/vendas/nova',
    passos: async (a) => {
      await clienteComprido(a);
      await lerPecas(a, 2);
      await a.tecla('F3');
      await a.pagina.keyboard.type('90');
      await a.tecla('Enter');
      await a.tecla('F4');
      await escolher(a, /Cliente \(F4\)/, 'Maria Aparecida dos');
    },
  },
  {
    nome: 'vender-busca', endereco: '#/vendas/nova',
    passos: async (a) => {
      await lerPecas(a, 2);
      await busca(a).pressSequentially('ca');
      await a.pagina.getByRole('listbox').getByRole('option').first().waitFor();
    },
  },
  {
    nome: 'vender-gravada', endereco: '#/vendas/nova', repetir: false,
    passos: async (a) => {
      await receber(a, 1);
      await a.tecla('F1');
      await a.pagina.keyboard.type('500');
      await a.tecla('Enter');
      const pergunta = a.pagina.getByRole('dialog').filter({ hasText: /assim mesmo/ });
      await a.pagina.getByText(/gravada/).or(pergunta).first().waitFor();
    },
  },
  { nome: 'vender-caixa-fechado', dados: 'vazia', endereco: '#/vendas/nova' },
  { nome: 'pagamento-vazio', endereco: '#/vendas/nova', passos: (a) => receber(a) },
  {
    nome: 'pagamento', endereco: '#/vendas/nova', escuro: true,
    passos: async (a) => {
      const cliente = await a.chamar('vendas.clientes.obter', { id: await devedor(a) });
      await a.tecla('F4');
      await escolher(a, /Cliente \(F4\)/, cliente.nome);
      await receber(a, 3);
      await a.tecla('F2');
      await a.dialogo().getByLabel('Valor', { exact: true }).fill('50');
      await a.tecla('F1');
      await a.dialogo().getByLabel('Valor a pagar em dinheiro').fill('40');
      await a.dialogo().getByLabel('Cliente entregou').fill('50');
      await a.tecla('F5');
      await a.dialogo().getByLabel('Parcelas').fill('3');
    },
  },
  {
    nome: 'pagamento-erro', endereco: '#/vendas/nova',
    passos: async (a) => {
      await receber(a);
      await a.tecla('F1');
      await a.pagina.keyboard.type('5');
      await a.tecla('F9');
      await a.dialogo().getByRole('alert').waitFor();
    },
  },
  {
    nome: 'dialogo-desconto', endereco: '#/vendas/nova', escuro: true,
    passos: async (a) => {
      await lerPecas(a, 3);
      await a.tecla('F8');
      await a.dialogo().waitFor();
      await a.pagina.keyboard.type('10');
    },
  },
  {
    nome: 'dialogo-tamanho-e-cor', endereco: '#/vendas/nova', escuro: true,
    passos: async (a) => {
      const produtos = (await a.chamar('estoque.produtos.listar', {})).filter((p) => p.disponivel > 0);
      let escolhido = null;
      for (const p of produtos) {
        const { variacoes: todas } = await a.chamar('estoque.produtos.ler', { id: p.id });
        const zeradas = todas.filter((v) => v.disponivel === 0).length;
        if (!escolhido || zeradas > escolhido.zeradas) escolhido = { zeradas, nome: p.nome };
      }
      await busca(a).fill(escolhido.nome);
      await a.tecla('Enter');
      await a.dialogo().getByRole('table').or(a.pagina.getByRole('listbox')).first().waitFor();
      if (await a.pagina.getByRole('listbox').count()) await a.tecla('Enter');
      await a.dialogo().getByRole('table').waitFor();
    },
  },
  {
    nome: 'dialogo-tamanho-ate-g3', endereco: '#/vendas/nova',
    passos: async (a) => {
      await busca(a).fill('Vestido midi floral');
      await a.tecla('Enter');
      await a.dialogo().getByRole('table').or(a.pagina.getByRole('listbox')).first().waitFor();
      if (await a.pagina.getByRole('listbox').count()) await a.tecla('Enter');
      await a.dialogo().getByRole('table').waitFor();
    },
  },
  {
    nome: 'dialogo-limpar', endereco: '#/vendas/nova', escuro: true,
    passos: async (a) => {
      await lerPecas(a, 2);
      await a.botao('Limpar venda').click();
      await a.dialogo().waitFor();
    },
  },
  {
    nome: 'dialogo-abrir-caixa', dados: 'vazia', endereco: '#/vendas/nova', passos: abrirBotao('Abrir o caixa'),
  },
  { nome: 'trocas', endereco: '#/vendas/trocas' },
  { nome: 'trocas-nada', endereco: '#/vendas/trocas', passos: async (a) => { await a.campo('Buscar a venda').fill('zzzz'); await a.texto('Nenhuma venda encontrada.'); } },
  { nome: 'trocas-feitas', endereco: '#/vendas/trocas', passos: async (a) => { await a.botao('Ver as já feitas').click(); await a.pagina.getByRole('table').waitFor(); } },
  { nome: 'trocar', endereco: async (a) => `#/vendas/trocas/${await venda(a, 3)}` },
  { nome: 'trocar-paga', escuro: true, endereco: async (a) => `#/vendas/trocas/${await venda(a, 2)}`, passos: (a) => montarTroca(a, 7) },
  {
    nome: 'trocar-volta', escuro: true, endereco: async (a) => `#/vendas/trocas/${await venda(a, 1)}`,
    passos: async (a) => {
      await montarTroca(a);
      await a.pagina.getByRole('checkbox', { name: 'Com defeito' }).check();
      const como = a.pagina.getByLabel(/^Como devolver/);
      if (await como.count()) await como.selectOption({ index: 1 });
    },
  },
  { nome: 'troca-feita', endereco: async (a) => `#/vendas/trocas/feita/${(await a.chamar('vendas.trocas.listar', TUDO)).find((d) => d.vendaNovaId)?.id ?? (await a.chamar('vendas.trocas.listar', TUDO))[0].id}` },
  { nome: 'devolucao-feita', endereco: async (a) => `#/vendas/trocas/feita/${(await a.chamar('vendas.trocas.listar', TUDO)).find((d) => !d.vendaNovaId).id}` },
  { nome: 'dialogo-cancelar-troca', endereco: async (a) => `#/vendas/trocas/feita/${(await a.chamar('vendas.trocas.listar', TUDO))[0].id}`, passos: async (a) => { await a.pagina.getByRole('button', { name: /^Cancelar (troca|devolução)/ }).click(); await a.dialogo().waitFor(); } },
  { nome: 'vendas-feitas', endereco: '#/vendas/feitas', passos: async (a) => { await a.campo('Período').selectOption('30dias'); await a.pagina.getByRole('row').nth(1).waitFor(); } },
  {
    nome: 'vendas-feitas-filtros', endereco: '#/vendas/feitas',
    passos: async (a) => {
      await a.campo('Período').selectOption('escolher');
      await a.campo('De').fill('2025-01-01');
      await a.pagina.getByText('Mais filtros').click();
      await a.campo('Situação').selectOption('cancelada');
      await a.pagina.waitForTimeout(300);
    },
  },
  { nome: 'vendas-feitas-nada', endereco: '#/vendas/feitas', passos: async (a) => { await a.campo('Buscar').fill('zzzz'); await a.texto('Nenhuma venda com esses filtros.'); } },
  { nome: 'venda', escuro: true, endereco: async (a) => `#/vendas/feitas/${await venda(a, 3)}` },
  { nome: 'venda-fiado', endereco: async (a) => `#/vendas/feitas/${(await validas(a)).find((v) => v.formas.includes('crediario')).id}` },
  { nome: 'venda-com-troca', endereco: async (a) => `#/vendas/feitas/${(await validas(a)).find((v) => v.temDevolucao).id}` },
  { nome: 'venda-cancelada', endereco: async (a) => `#/vendas/feitas/${(await a.chamar('vendas.feitas.listar', TUDO)).vendas.find((v) => v.situacao === 'cancelada').id}` },
  { nome: 'venda-nao-existe', endereco: '#/vendas/feitas/999999' },
  { nome: 'dialogo-cancelar-venda', escuro: true, endereco: async (a) => `#/vendas/feitas/${(await validas(a)).find((v) => v.formas.includes('crediario') && !v.temDevolucao).id}`, passos: abrirBotao('Cancelar venda') },
  { nome: 'caixa', escuro: true, endereco: '#/vendas/caixa' },
  { nome: 'caixa-fechado', dados: 'vazia', endereco: '#/vendas/caixa' },
  { nome: 'dialogo-sangria', endereco: '#/vendas/caixa', passos: async (a) => { await abrirBotao('Sangria (tirar dinheiro)')(a); await a.pagina.keyboard.type('50'); } },
  { nome: 'dialogo-suprimento', endereco: '#/vendas/caixa', passos: abrirBotao('Suprimento (pôr dinheiro)') },
  {
    nome: 'dialogo-fechar-caixa', escuro: true, endereco: '#/vendas/caixa',
    passos: async (a) => {
      await abrirBotao('Fechar o caixa')(a);
      const campos = a.dialogo().locator('.vendas-conferencia input');
      await campos.nth(0).fill('100');
      if ((await campos.count()) > 1) {
        const linha = a.dialogo().locator('.vendas-conferencia').nth(1);
        await campos.nth(1).fill(/No sistema: R\$\s([\d.,]+)/.exec(await linha.innerText())[1]);
      }
    },
  },
  { nome: 'caixas-anteriores', endereco: '#/vendas/caixa/anteriores' },
  { nome: 'caixa-de-um-dia', endereco: async (a) => `#/vendas/caixa/${await caixaCom(a, (d) => d === 0)}` },
  { nome: 'caixa-nao-bateu', endereco: async (a) => `#/vendas/caixa/${await caixaCom(a, (d) => d !== 0)}` },
  { nome: 'clientes', endereco: '#/vendas/clientes' },
  { nome: 'cliente', escuro: true, grande: true, endereco: async (a) => `#/vendas/clientes/${await devedor(a)}` },
  { nome: 'cliente-sem-divida', endereco: async (a) => `#/vendas/clientes/${await semDivida(a)}`, passos: (a) => a.pagina.getByText('Cadastro', { exact: true }).click() },
  { nome: 'dialogo-cliente-novo', endereco: '#/vendas/clientes', passos: abrirBotao('Novo cliente') },
  { nome: 'dialogo-cliente-editar', endereco: async (a) => `#/vendas/clientes/${await clienteComprido(a)}`, passos: async (a) => { await abrirBotao('Editar cadastro')(a); await a.pagina.getByText('Mais dados').click(); } },
  { nome: 'vendedores', endereco: '#/vendas/vendedores' },
  { nome: 'dialogo-vendedor', endereco: '#/vendas/vendedores', passos: abrirBotao('Novo vendedor') },
];
