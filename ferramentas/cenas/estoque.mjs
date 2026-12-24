// Cenas do lote 2. Como escrever uma: veja o alto de ferramentas/janela-telas.mjs.
const produto = async (a, nome = 'Vestido midi floral') => (await a.chamar('estoque.produtos.listar', {})).find((p) => p.nome === nome).id;

export const cenas = [
  { nome: 'produtos', escuro: true, grande: true, endereco: '#/estoque/produtos' },
  { nome: 'produtos-nada-encontrado', endereco: '#/estoque/produtos', passos: (a) => a.campo('Nome, referência ou código de barras').fill('xyz') },
  { nome: 'produto-novo', endereco: '#/estoque/produtos/novo' },
  { nome: 'produto', endereco: async (a) => `#/estoque/produtos/${await produto(a)}` },
  { nome: 'consulta', endereco: '#/estoque/consulta' },
  { nome: 'peca', escuro: true, endereco: async (a) => `#/estoque/consulta/${await produto(a)}` },
  { nome: 'entradas', endereco: '#/estoque/entradas' },
  { nome: 'entrada-nova', escuro: true, endereco: '#/estoque/entradas/nova' },
  { nome: 'entrada-feita', endereco: async (a) => `#/estoque/entradas/${(await a.chamar('estoque.entradas.listar')).find((e) => e.status === 'confirmada').id}` },
  { nome: 'ajustes', endereco: '#/estoque/ajustes' },
  { nome: 'remarcacao', endereco: '#/estoque/remarcacao' },
  { nome: 'etiquetas', escuro: true, endereco: async (a) => `#/estoque/etiquetas?produto=${await produto(a)}` },
  { nome: 'fornecedores', endereco: '#/estoque/fornecedores' },
  { nome: 'importar', endereco: '#/estoque/importar' },
  { nome: 'produtos-loja-nova', dados: 'vazia', endereco: '#/estoque/produtos' },
];
