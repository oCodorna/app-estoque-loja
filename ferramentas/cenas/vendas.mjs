// Cenas do lote 1. Como escrever uma: veja o alto de ferramentas/janela-telas.mjs.
const TUDO = { de: '2020-01-01', ate: '2099-12-31' };
const venda = async (a) => (await a.chamar('vendas.feitas.listar', TUDO)).vendas.find((v) => v.situacao !== 'cancelada').id;

/** Põe peças na venda pelo leitor, uma de cada produto com estoque. */
export async function lerPecas(a, quantas) {
  const busca = a.pagina.getByRole('combobox', { name: 'Peça (F2)' });
  const produtos = (await a.chamar('estoque.produtos.listar', {})).filter((p) => p.disponivel > 0);
  const codigos = [];
  for (const p of produtos) {
    const { variacoes } = await a.chamar('estoque.produtos.ler', { id: p.id });
    codigos.push(...variacoes.filter((v) => v.ativo && v.disponivel > 0).slice(0, 2).map((v) => v.codigoBarras));
  }
  for (const codigo of codigos.slice(0, quantas)) {
    await busca.fill(codigo);
    await busca.press('Enter');
  }
  await a.pagina.getByRole('spinbutton', { name: /^Quantidade de/ }).or(a.pagina.getByLabel(/^Quantidade de/)).nth(quantas - 1).waitFor();
}

export const cenas = [
  { nome: 'vender-vazia', endereco: '#/vendas/nova' },
  { nome: 'vender-1', endereco: '#/vendas/nova', passos: (a) => lerPecas(a, 1) },
  { nome: 'vender-4', endereco: '#/vendas/nova', escuro: true, grande: true, passos: (a) => lerPecas(a, 4) },
  { nome: 'vender-15', endereco: '#/vendas/nova', passos: (a) => lerPecas(a, 15) },
  {
    nome: 'pagamento', endereco: '#/vendas/nova', escuro: true,
    passos: async (a) => {
      await lerPecas(a, 2);
      await a.pagina.getByLabel('Vendedor (F6)').selectOption({ index: 1 });
      await a.tecla('F9');
      await a.dialogo().waitFor();
      await a.tecla('F1');
    },
  },
  { nome: 'trocas', endereco: '#/vendas/trocas' },
  { nome: 'trocar', escuro: true, endereco: async (a) => `#/vendas/trocas/${await venda(a)}` },
  { nome: 'troca-feita', endereco: async (a) => `#/vendas/trocas/feita/${(await a.chamar('vendas.trocas.listar', TUDO))[0].id}` },
  { nome: 'vendas-feitas', endereco: '#/vendas/feitas' },
  { nome: 'venda', endereco: async (a) => `#/vendas/feitas/${await venda(a)}` },
  { nome: 'caixa', escuro: true, endereco: '#/vendas/caixa' },
  { nome: 'caixas-anteriores', endereco: '#/vendas/caixa/anteriores' },
  { nome: 'caixa-de-um-dia', endereco: async (a) => `#/vendas/caixa/${(await a.chamar('vendas.caixa.listar', TUDO)).find((c) => c.fechadoEm).id}` },
  { nome: 'clientes', endereco: '#/vendas/clientes' },
  { nome: 'cliente', grande: true, endereco: async (a) => `#/vendas/clientes/${(await a.chamar('rotinas.fiado.devedores', {}))[0].clienteId}` },
  { nome: 'vendedores', endereco: '#/vendas/vendedores' },
  { nome: 'vender-caixa-fechado', dados: 'vazia', endereco: '#/vendas/nova' },
];
