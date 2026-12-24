// Cenas do lote 3A: Condicional e Fiado. Como escrever uma: veja o alto de ferramentas/janela-telas.mjs.
const devedor = async (a, atraso = true) => (await a.chamar('rotinas.fiado.devedores', {})).find((d) => d.atrasadoCentavos > 0 === atraso).clienteId;
const aberta = async (a) => `#/rotinas/condicional/${(await a.chamar('rotinas.condicional.listar', { situacao: 'abertas' }))[0].id}`;
const comSituacao = async (a, status) =>
  `#/rotinas/condicional/${(await a.chamar('rotinas.condicional.listar', { situacao: 'todas' })).find((c) => c.status === status).id}`;
const dia = (mais) => new Date(Date.now() + mais * 86_400_000).toISOString().slice(0, 10);

/** Uma condicional grande, de cliente com nome comprido: várias peças de quantidades diferentes. Criada uma vez só. */
async function grande(a, modelos = 8) {
  const nome = 'Maria das Graças de Albuquerque Cavalcanti';
  const lista = await a.chamar('rotinas.condicional.listar', { situacao: 'abertas' });
  const feita = lista.find((c) => c.clienteNome === nome);
  if (feita) return `#/rotinas/condicional/${feita.id}`;
  const clienteId = await a.chamar('vendas.clientes.salvar', { nome, telefone: '(00) 90000-1234', limiteFiadoCentavos: 50_000 });
  const pecas = (await a.chamar('comum.pecas.buscar', { texto: 'a', limite: 200 })).filter((p) => p.disponivel >= 3);
  const modelo = new Map(pecas.map((p) => [p.produtoId, p]));
  const [vendedor] = await a.chamar('comum.vendedores.listar');
  const id = await a.chamar('rotinas.condicional.criar', {
    pedido: `cena-${Date.now()}`, clienteId, vendedorId: vendedor.id, retornoPrevisto: dia(3), observacao: 'Vai provar para o casamento da filha',
    itens: [...modelo.values()].slice(0, modelos).map((p, i) => ({ variacaoId: p.variacaoId, quantidade: 1 + (i % 3) })),
  });
  return `#/rotinas/condicional/${id}`;
}
/** Põe peças na saída pelo leitor, uma de cada modelo. */
async function lerPecas(a, quantas) {
  const busca = a.pagina.getByRole('combobox', { name: 'Peças que o cliente vai levar' });
  const pecas = (await a.chamar('comum.pecas.buscar', { texto: 'a', limite: 200 })).filter((p) => p.disponivel > 0);
  for (const p of [...new Map(pecas.map((x) => [x.produtoId, x])).values()].slice(0, quantas)) {
    await busca.fill(p.codigoBarras);
    await busca.press('Enter');
  }
  await a.pagina.getByRole('textbox', { name: /^Quantidade: / }).nth(quantas - 1).waitFor();
}
const marcar = async (a, qual, linha, quantas) => {
  await a.pagina.getByRole('textbox', { name: new RegExp(`^${qual}: `) }).nth(linha).fill(String(quantas));
};
const perguntar = async (a) => {
  await a.botao('Gravar acerto').click();
  await a.dialogo().getByRole('button', { name: 'Voltar' }).waitFor();
};
const abrir = (nome) => async (a) => {
  await a.pagina.getByRole('button', { name: nome }).first().click();
  await a.dialogo().waitFor();
};

export const cenas = [
  { nome: 'condicionais', endereco: '#/rotinas/condicional' },
  {
    nome: 'condicionais-todas', endereco: '#/rotinas/condicional',
    passos: async (a) => {
      await a.campo('Mostrar as já encerradas').check();
      await a.texto('Encerrada');
    },
  },
  { nome: 'condicional-nova', endereco: '#/rotinas/condicional/nova' },
  { nome: 'condicional-nova-sem-cliente', endereco: '#/rotinas/condicional/nova', passos: async (a) => { await a.pagina.getByRole('combobox', { name: 'Cliente', exact: true }).fill('Josefa Pereira'); await a.texto('Nada encontrado.'); } },
  {
    nome: 'condicional-nova-cheia', endereco: '#/rotinas/condicional/nova',
    passos: async (a) => {
      await a.pagina.getByRole('combobox', { name: 'Cliente', exact: true }).fill('ana');
      await a.pagina.locator('.campo-busca-lista [role=option]').first().click();
      await lerPecas(a, 5);
    },
  },
  {
    nome: 'condicional-nova-erro', endereco: '#/rotinas/condicional/nova',
    passos: async (a) => {
      await lerPecas(a, 1);
      await a.pagina.getByRole('textbox', { name: /^Quantidade: / }).fill('99');
      await a.botao('Gravar saída').click();
      await a.pagina.getByRole('alert').first().waitFor();
    },
  },
  { nome: 'condicional', escuro: true, endereco: aberta },
  {
    nome: 'condicional-acerto', escuro: true, grande: true, endereco: (a) => grande(a),
    passos: async (a) => {
      await marcar(a, 'Voltaram', 0, 1);
      await marcar(a, 'Voltaram', 1, 1);
      await marcar(a, 'Comprou', 1, 1);
      await marcar(a, 'Comprou', 2, 2);
    },
  },
  {
    nome: 'condicional-tudo-resolvido', endereco: (a) => grande(a),
    passos: async (a) => {
      await marcar(a, 'Voltaram', 0, 1);
      await a.botao('Comprou o resto').click();
      await a.campo('Forma de pagamento').selectOption('crediario');
    },
  },
  {
    nome: 'condicional-so-voltou', endereco: aberta,
    passos: async (a) => {
      await a.botao('O resto voltou').click();
    },
  },
  {
    nome: 'condicional-demais', endereco: (a) => grande(a),
    passos: async (a) => {
      await marcar(a, 'Voltaram', 0, 2);
      await marcar(a, 'Comprou', 0, 2);
      await a.botao('Dividir em mais uma forma').click();
    },
  },
  {
    nome: 'condicional-pergunta', escuro: true, endereco: (a) => grande(a),
    passos: async (a) => {
      await marcar(a, 'Voltaram', 0, 1);
      await marcar(a, 'Comprou', 1, 2);
      await perguntar(a);
    },
  },
  {
    nome: 'condicional-pergunta-leitor', endereco: (a) => grande(a),
    passos: async (a) => {
      await a.botao('Comprou o resto').click();
      await perguntar(a);
      await a.pagina.keyboard.type('2000000000510');
      await a.tecla('Enter');
      await a.dialogo().getByText(/não foi marcada/).waitFor();
    },
  },
  { nome: 'condicional-mudar-prazo', endereco: aberta, passos: abrir('Mudar prazo') },
  { nome: 'condicional-cancelar', endereco: aberta, passos: abrir('Cancelar condicional') },
  { nome: 'condicional-encerrada', endereco: (a) => comSituacao(a, 'encerrada') },
  { nome: 'fiado', endereco: '#/rotinas/fiado' },
  { nome: 'fiado-multa', endereco: '#/rotinas/fiado', passos: async (a) => {
    await abrir('Multa e juros')(a);
    await a.campo('Multa (%)').fill('2');
    await a.campo('Juros ao mês (%)').fill('1');
  } },
  { nome: 'fiado-caderno', endereco: '#/rotinas/fiado', passos: abrir('Lançar dívida do caderno') },
  { nome: 'fiado-caderno-sem-cliente', endereco: '#/rotinas/fiado', passos: async (a) => { await abrir('Lançar dívida do caderno')(a); await a.pagina.getByRole('combobox', { name: 'Cliente', exact: true }).fill('Josefa Pereira'); await a.texto('Nada encontrado.'); } },
  { nome: 'fiado-caderno-cheio', endereco: '#/rotinas/fiado', passos: async (a) => {
    await abrir('Lançar dívida do caderno')(a);
    await a.pagina.getByRole('combobox', { name: 'Cliente', exact: true }).fill('ana');
    await a.pagina.getByRole('option').first().click();
    await a.campo('Valor total que falta pagar').fill('12345,67');
    await a.campo('Parcelas').fill('5');
  } },
  { nome: 'fiado-do-cliente', escuro: true, grande: true, endereco: async (a) => `#/rotinas/fiado/${await devedor(a)}` },
  { nome: 'fiado-do-cliente-aberto', endereco: async (a) => `#/rotinas/fiado/${await devedor(a)}`, passos: async (a) => {
    await a.campo('Mostrar quitadas').check();
    await a.pagina.getByText('Carnê para o cliente').click();
    await a.pagina.getByText('Pagamentos que o cliente fez').click();
    await a.pagina.getByText('Carnê para o cliente').scrollIntoViewIfNeeded();
  } },
  { nome: 'fiado-em-dia', endereco: async (a) => `#/rotinas/fiado/${await devedor(a, false)}` },
  { nome: 'fiado-sem-divida', endereco: async (a) => `#/rotinas/fiado/${(await a.chamar('rotinas.fiado.devedores', { incluirQuitados: true })).find((d) => d.abertoCentavos === 0).clienteId}` },
  { nome: 'fiado-receber', escuro: true, endereco: async (a) => `#/rotinas/fiado/${await devedor(a)}`, passos: abrir(/^Receber \d/) },
  { nome: 'fiado-receber-dois', endereco: async (a) => `#/rotinas/fiado/${await devedor(a)}`, passos: async (a) => {
    await abrir(/^Receber \d/)(a);
    await a.campo('Quanto o cliente vai pagar agora').fill('300');
    await a.botao('Dividir em mais uma forma').click();
    await a.dialogo().getByLabel('Valor', { exact: true }).nth(1).fill('120');
    await a.campo('Cliente entregou').fill('200');
  } },
  { nome: 'fiado-mudar-vencimento', endereco: async (a) => `#/rotinas/fiado/${await devedor(a)}`, passos: abrir('Mudar vencimento') },
  { nome: 'fiado-perdoar', endereco: async (a) => `#/rotinas/fiado/${await devedor(a)}`, passos: abrir('Perdoar dívida') },
  { nome: 'fiado-loja-nova', dados: 'vazia', endereco: '#/rotinas/fiado' },
  { nome: 'condicionais-loja-nova', dados: 'vazia', endereco: '#/rotinas/condicional' },
];
