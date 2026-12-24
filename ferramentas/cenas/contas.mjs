// Cenas do lote 3B: Contas a pagar e Balanço. Como escrever uma: veja o alto de ferramentas/janela-telas.mjs.
const CONTAS = '#/rotinas/contas';
const FIXAS = '#/rotinas/contas/fixas';
const BALANCO = '#/rotinas/balanco';
let pedidos = 0;
const pedido = () => `cena-${Date.now().toString(36)}-${(pedidos += 1)}`.padEnd(12, '0');
const dia = (mais) => {
  const d = new Date(Date.now() + mais * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const conta = (a, descricao, mais, partes = {}) =>
  a.chamar('rotinas.contas.criar', { pedido: pedido(), descricao, valorCentavos: 48000, parcelas: 1, primeiroVencimento: dia(mais), ...partes });

/** Uma conta de cada jeito. Cria uma vez por rodada. */
async function contas(a) {
  const antes = await a.chamar('rotinas.contas.listar', { visao: 'abertas', categoriaId: null });
  if (antes.some((c) => c.descricao === 'Conserto da vitrine')) return;
  const categorias = await a.chamar('rotinas.contas.categorias');
  const [fornecedor] = await a.chamar('comum.fornecedores.listar');
  const de = (i) => ({ categoriaId: categorias[i % categorias.length].id });
  await conta(a, 'Conserto da vitrine', -12, de(0));
  await conta(a, 'Conta de luz', -1, { ...de(1), valorCentavos: 31290 });
  await conta(a, 'Sacolas e etiquetas', 0, { ...de(2), valorCentavos: 18550 });
  await conta(a, 'Internet', 1, { ...de(3), valorCentavos: 11990 });
  await conta(a, 'Boleto da malharia, coleção de inverno com entrega em duas viagens', 5, {
    ...de(4), valorCentavos: 1234567, parcelas: 3, fornecedorId: fornecedor?.id, numeroDocumento: '34191.79001 01043.510047', observacao: 'Pedir desconto se pagar antes',
  });
  const [parte] = await conta(a, 'Reforma do provador', 9, { ...de(5), valorCentavos: 90000 });
  await a.chamar('rotinas.contas.pagar', { pedido: pedido(), id: parte, valorCentavos: 30000, forma: 'pix', doCaixa: false });
  const [paga] = await conta(a, 'Contador', -3, de(6));
  await a.chamar('rotinas.contas.pagar', { pedido: pedido(), id: paga, valorCentavos: 48000, forma: 'pix', doCaixa: false });
  const [cancelada] = await conta(a, 'Anúncio na rádio', 3);
  await a.chamar('rotinas.contas.cancelar', { id: cancelada, motivo: 'Lançada duas vezes' });
}
const comContas = (visao = 'abertas') => async (a) => { await contas(a); return `${CONTAS}?mostrar=${visao}`; };
const abrirConta = (nome) => async (a) => {
  await a.pagina.getByRole('table', { name: 'Contas', exact: true }).getByText(nome).first().click();
  await a.dialogo().getByRole('button', { name: 'Fechar' }).waitFor();
};

async function despesas(a) {
  const antes = await a.chamar('rotinas.contas.fixas');
  if (antes.some((d) => d.descricao === 'Sistema de som')) return FIXAS;
  const categorias = await a.chamar('rotinas.contas.categorias');
  const salvar = (descricao, valorCentavos, diaVencimento, i) =>
    a.chamar('rotinas.contas.salvarFixa', { pedido: pedido(), id: null, descricao, valorCentavos, diaVencimento, categoriaId: categorias[i]?.id ?? null });
  await salvar('Contador', 45000, 5, 1);
  await salvar('Internet e telefone', 18990, 20, 2);
  await salvar('Seguro da loja contra incêndio, roubo e quebra de vidro', 23575, 31, 3);
  await salvar('Sistema de som', 3990, 12);
  const som = (await a.chamar('rotinas.contas.fixas')).find((d) => d.descricao === 'Sistema de som');
  await a.chamar('rotinas.contas.definirFixaAtiva', { id: som.id, ativa: false });
  return FIXAS;
}

const pecas = async (a) => {
  const vindas = [];
  for (const texto of ['vestido', 'cal', 'cam', 'saia']) vindas.push(...(await a.chamar('comum.pecas.buscar', { texto, limite: 6 })));
  return vindas.filter((p) => p.disponivel > 0);
};
const aberto = async (a) => (await a.chamar('rotinas.balanco.listar')).find((b) => b.status === 'em_andamento')?.id;
/** Balanço em andamento com faltas, sobras, certas e uma peça que mudou depois de contada. */
async function balanco(a) {
  const ja = await aberto(a);
  if (ja) return ja;
  const id = await a.chamar('rotinas.balanco.criar', {});
  const lista = await pecas(a);
  for (const [i, p] of lista.entries()) {
    await a.chamar('rotinas.balanco.definirQuantidade', { id, variacaoId: p.variacaoId, quantidade: Math.max(0, p.disponivel + [0, -1, 0, 2, 0, -2][i % 6]) });
  }
  return id;
}
/** Mexe no estoque de uma peça já contada. */
async function recontar(a) {
  const id = await balanco(a);
  const b = await a.chamar('rotinas.balanco.obter', { id });
  if (b.contagens.some((c) => c.recontar)) return id;
  const p = (await pecas(a))[1];
  await a.chamar('estoque.entradas.concluir', {
    data: dia(0), freteCentavos: 0, descontoCentavos: 0, parcelas: [], itens: [{ variacaoId: p.variacaoId, quantidade: 1, custoCentavos: 4000 }],
  });
  return id;
}
const ler = (codigos) => async (a) => {
  const campo = a.campo('Passe o leitor em cada peça');
  await campo.waitFor();
  const lista = typeof codigos === 'function' ? await codigos(a) : codigos;
  await campo.focus();
  for (const c of lista) { await a.pagina.keyboard.type(c); await a.tecla('Enter'); }
  await a.pagina.locator('.rotinas-ultima:not(.rotinas-ultima-espera)').waitFor();
  await a.pagina.waitForTimeout(400);
};
/** Cinco leituras seguidas, sem esperar: todas têm de entrar. */
const cincoLeituras = async (a) => {
  const id = await aberto(a);
  const antes = (await a.chamar('rotinas.balanco.obter', { id })).pecasContadas;
  const [p, q] = await pecas(a);
  await ler([p, p, q, p, p].map((x) => x.codigoBarras))(a);
  const depois = (await a.chamar('rotinas.balanco.obter', { id })).pecasContadas;
  if (depois !== antes + 5) throw new Error(`leituras perdidas: ${antes} -> ${depois}`);
};
/** Nome comprido, muita peça: a leitura não pode sair do quadro. */
const nomeComprido = async (a) => {
  const nome = 'Vestido longo de festa com manga bufante e renda guipir na barra';
  const { tamanhos, cores } = await a.chamar('comum.grade.listar');
  if (!(await a.chamar('estoque.produtos.listar', {})).some((p) => p.nome === nome)) await a.chamar('estoque.produtos.salvar', { nome, custoCentavos: 4000, precoCentavos: 9990, estoqueMinimo: 0, variacoes: [{ tamanhoId: tamanhos[3].id, corId: cores[2].id }] });
  const [peca] = await a.chamar('comum.pecas.buscar', { texto: nome, limite: 1 });
  await a.chamar('rotinas.balanco.definirQuantidade', { id: await aberto(a), variacaoId: peca.variacaoId, quantidade: 127 });
  return [peca.codigoBarras];
};
const contagem = (id) => `${BALANCO}/${id}`;
const semBalanco = async (a) => {
  const id = await aberto(a);
  if (id) await a.chamar('rotinas.balanco.cancelar', { id });
  return BALANCO;
};
const comecar = async (a) => { await a.botao('Começar balanço').click(); await a.dialogo().waitFor(); };

export const cenas = [
  { nome: 'contas', escuro: true, grande: true, endereco: comContas() },
  { nome: 'contas-atrasadas', endereco: comContas('atrasadas') },
  { nome: 'contas-pagas', endereco: comContas('pagas') },
  { nome: 'contas-canceladas', endereco: comContas('canceladas') },
  { nome: 'contas-por-categoria', endereco: comContas('atrasadas'), passos: (a) => a.pagina.getByText('Em aberto por categoria').first().click() },
  { nome: 'contas-nada-encontrado', endereco: comContas(), passos: async (a) => { await a.campo('Buscar em Contas').fill('xyz'); await a.texto('Nada encontrado'); } },
  { nome: 'conta-nova', endereco: CONTAS, passos: (a) => a.botao('Nova conta').click() },
  {
    nome: 'conta-nova-parcelada', endereco: CONTAS,
    passos: async (a) => {
      await a.botao('Nova conta').click();
      await a.campo('Descrição').fill('Boleto da malharia');
      await a.campo('Valor total').fill('12345,67');
      await a.campo('Em quantas parcelas').fill('6');
      await a.pagina.getByText('Mais dados').click();
    },
  },
  { nome: 'conta-nova-erro', endereco: CONTAS, passos: async (a) => { await a.botao('Nova conta').click(); await a.botao('Lançar conta').click(); await a.pagina.locator('.campo-erro').first().waitFor(); } },
  { nome: 'conta', escuro: true, endereco: comContas(), passos: abrirConta('Boleto da malharia') },
  { nome: 'conta-atrasada', endereco: comContas(), passos: abrirConta('Conserto da vitrine') },
  { nome: 'conta-paga-em-parte', endereco: comContas(), passos: abrirConta('Reforma do provador') },
  { nome: 'conta-paga', endereco: comContas('pagas'), passos: abrirConta('Contador') },
  { nome: 'conta-pagar', endereco: comContas(), passos: async (a) => { await abrirConta('Boleto da malharia')(a); await a.botao('Pagar').click(); } },
  { nome: 'conta-pagar-atrasada', endereco: comContas(), passos: async (a) => { await abrirConta('Conserto da vitrine')(a); await a.botao('Pagar').click(); } },
  { nome: 'conta-alterar', endereco: comContas(), passos: async (a) => { await abrirConta('Boleto da malharia')(a); await a.botao('Alterar').click(); } },
  { nome: 'conta-cancelar', endereco: comContas(), passos: async (a) => { await abrirConta('Boleto da malharia')(a); await a.botao('Cancelar conta').click(); } },
  { nome: 'despesas-fixas', endereco: despesas },
  { nome: 'despesa-fixa', endereco: despesas, passos: (a) => a.pagina.getByText('Internet e telefone').click() },
  { nome: 'despesa-fixa-nova', endereco: FIXAS, passos: (a) => a.botao('Nova despesa fixa').click() },
  { nome: 'balancos', endereco: BALANCO },
  { nome: 'balanco-novo', endereco: semBalanco, passos: comecar },
  { nome: 'balanco-novo-categoria', endereco: semBalanco, passos: async (a) => { await comecar(a); await a.pagina.getByLabel(/^Uma categoria/).check(); } },
  { nome: 'contagem-comeco', endereco: async (a) => { await semBalanco(a); return contagem(await a.chamar('rotinas.balanco.criar', {})); } },
  { nome: 'contagem', escuro: true, grande: true, endereco: async (a) => { await semBalanco(a); return contagem(await balanco(a)); }, passos: cincoLeituras },
  { nome: 'contagem-nome-comprido', endereco: async (a) => contagem(await balanco(a)), passos: ler(nomeComprido) },
  { nome: 'contagem-erro', endereco: async (a) => contagem(await balanco(a)), passos: ler(['99999999']) },
  { nome: 'contagem-quantidade', endereco: async (a) => contagem(await balanco(a)), passos: async (a) => { await a.pagina.getByRole('table', { name: 'Já contadas' }).locator('tbody tr').nth(2).click(); await a.dialogo().waitFor(); } },
  { nome: 'conferir-balanco', escuro: true, endereco: async (a) => `${contagem(await balanco(a))}/revisao` },
  { nome: 'contagem-contar-de-novo', escuro: true, endereco: async (a) => contagem(await recontar(a)), passos: ler(async (a) => [(await pecas(a))[1].codigoBarras]) },
  { nome: 'conferir-contar-de-novo', endereco: async (a) => `${contagem(await recontar(a))}/revisao` },
  { nome: 'conferir-nao-contadas', endereco: async (a) => `${contagem(await balanco(a))}/revisao`, passos: (a) => a.pagina.getByText('Peças que não foram contadas').click() },
  { nome: 'conferir-pergunta', endereco: async (a) => `${contagem(await balanco(a))}/revisao`, passos: async (a) => { await a.pagina.getByLabel(/^Zerar/).check(); await a.botao('Acertar estoque e terminar').click(); await a.dialogo().waitFor(); } },
  { nome: 'balancos-em-andamento', escuro: true, endereco: async (a) => { await balanco(a); return BALANCO; } },
  {
    nome: 'balanco-concluido',
    endereco: async (a) => {
      const id = await balanco(a);
      const { conferencia } = await a.chamar('rotinas.balanco.revisao', { id });
      await a.chamar('rotinas.balanco.aplicar', { id, naoContadas: 'manter', conferencia });
      return `${contagem(id)}/revisao`;
    },
  },
  { nome: 'contagem-ja-terminou', endereco: async (a) => contagem((await a.chamar('rotinas.balanco.listar'))[0].id) },
  { nome: 'contas-loja-nova', dados: 'vazia', endereco: CONTAS },
  { nome: 'despesas-loja-nova', dados: 'vazia', endereco: FIXAS },
  { nome: 'balancos-loja-nova', dados: 'vazia', endereco: BALANCO },
];
