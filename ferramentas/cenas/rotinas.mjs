// Cenas do lote 3. Como escrever uma: veja o alto de ferramentas/janela-telas.mjs.
const cliente = async (a) => (await a.chamar('rotinas.fiado.devedores', {}))[0].clienteId;
/** Um balanço em andamento, com algumas peças contadas. */
async function balanco(a) {
  const aberto = (await a.chamar('rotinas.balanco.listar')).find((b) => b.status === 'em_andamento');
  const id = aberto?.id ?? (await a.chamar('rotinas.balanco.criar', {}));
  const [p] = (await a.chamar('estoque.produtos.listar', {})).filter((x) => x.disponivel > 0);
  const { variacoes } = await a.chamar('estoque.produtos.ler', { id: p.id });
  for (const v of variacoes.slice(0, 3)) await a.chamar('rotinas.balanco.contarCodigo', { id, codigo: v.codigoBarras });
  return id;
}

export const cenas = [
  { nome: 'condicionais', endereco: '#/rotinas/condicional' },
  { nome: 'condicional-nova', endereco: '#/rotinas/condicional/nova' },
  { nome: 'condicional', escuro: true, endereco: async (a) => `#/rotinas/condicional/${(await a.chamar('rotinas.condicional.listar', { situacao: 'abertas' }))[0].id}` },
  { nome: 'fiado', endereco: '#/rotinas/fiado' },
  { nome: 'fiado-do-cliente', escuro: true, endereco: async (a) => `#/rotinas/fiado/${await cliente(a)}` },
  { nome: 'contas', endereco: '#/rotinas/contas' },
  { nome: 'despesas-fixas', endereco: '#/rotinas/contas/fixas' },
  { nome: 'balancos', endereco: '#/rotinas/balanco' },
  { nome: 'contagem', escuro: true, endereco: async (a) => `#/rotinas/balanco/${await balanco(a)}` },
  { nome: 'conferir-balanco', endereco: async (a) => `#/rotinas/balanco/${await balanco(a)}/revisao` },
  { nome: 'fiado-loja-nova', dados: 'vazia', endereco: '#/rotinas/fiado' },
];
