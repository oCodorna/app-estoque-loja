// Cenas do lote 4: Início, Relatórios, Cadastros e Configurações. Como escrever uma: veja o alto de ferramentas/janela-telas.mjs.
const RELATORIOS = [
  'vendas-periodo', 'vendas-por', 'vendas-formas', 'mais-vendidos', 'curva-abc', 'estoque-posicao', 'pecas-paradas', 'grade-furada', 'reposicao',
  'resultado', 'lucro', 'caixas', 'fiado', 'contas', 'condicionais',
];

export const cenas = [
  { nome: 'inicio', escuro: true, grande: true, endereco: '#/' },
  { nome: 'relatorios', grande: true, endereco: '#/relatorios' },
  ...RELATORIOS.map((id) => ({ nome: `relatorio-${id}`, escuro: id === 'vendas-periodo', endereco: `#/relatorios/${id}` })),
  { nome: 'categorias', grande: true, endereco: '#/cadastros/categorias' },
  { nome: 'marcas', endereco: '#/cadastros/marcas' },
  { nome: 'colecoes', endereco: '#/cadastros/colecoes' },
  { nome: 'tamanhos', endereco: '#/cadastros/tamanhos' },
  { nome: 'cores', endereco: '#/cadastros/cores' },
  { nome: 'loja', endereco: '#/configuracoes/loja' },
  { nome: 'copias', escuro: true, endereco: '#/configuracoes/backup' },
  { nome: 'primeiros-passos', dados: 'vazia', endereco: '#/' },
];
