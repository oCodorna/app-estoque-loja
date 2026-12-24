// Cenas do lote zero: menu, diálogos comuns e estados. Como escrever uma: veja o alto de ferramentas/janela-telas.mjs.
const gaveta = (nome) => ({
  nome: `gaveta-${nome.toLowerCase()}`, escuro: nome === 'Estoque', endereco: '#/vendas/clientes', repetir: true,
  passos: (a) => a.pagina.getByRole('navigation').getByRole('button', { name: nome }).click(),
});

export const cenas = [
  gaveta('Estoque'),
  gaveta('Cadastros'),
  gaveta('Rotinas'),
  { nome: 'menu-na-gaveta', escuro: true, endereco: '#/cadastros/cores' },
  { nome: 'menu-ultimo', escuro: true, endereco: '#/configuracoes/backup' },
  {
    nome: 'aviso', endereco: '#/configuracoes/loja',
    passos: async (a) => {
      await a.botao('Salvar').click();
      await a.texto('Dados da loja salvos.');
    },
  },
  { nome: 'tela-nao-encontrada', endereco: '#/nada-aqui' },
];
