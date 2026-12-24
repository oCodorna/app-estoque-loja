// Cenas do lote zero: menu, diálogos comuns e estados. Como escrever uma: veja o alto de ferramentas/janela-telas.mjs.
import { lerPecas } from './vendas.mjs';

const gaveta = (nome) => ({
  nome: `gaveta-${nome.toLowerCase()}`, escuro: nome === 'Estoque', endereco: '#/vendas/clientes', repetir: true,
  passos: (a) => a.pagina.getByRole('navigation').getByRole('button', { name: nome }).click(),
});

const buscar = (texto) => async (a) => {
  await a.pagina.locator('h1').waitFor();
  await a.tecla('Control+k');
  if (!texto) return;
  await a.pagina.getByRole('combobox', { name: 'Tela, produto ou cliente' }).fill(texto);
  await a.pagina.locator('.procurar-achado, .procurar-achados [role=status]').first().waitFor();
};

export const cenas = [
  { nome: 'buscar-vazio', endereco: '#/', passos: buscar('') },
  { nome: 'buscar', escuro: true, endereco: '#/vendas/clientes', passos: buscar('ca') },
  { nome: 'buscar-nada', endereco: '#/', passos: buscar('xyz') },
  { nome: 'pergunta', escuro: true, endereco: '#/vendas/nova', passos: async (a) => { await lerPecas(a, 2); await a.botao('Limpar venda').click(); await a.dialogo().waitFor(); } },
  { nome: 'aviso-em-vender', endereco: '#/vendas/nova', passos: async (a) => { await lerPecas(a, 4); await a.pagina.getByRole('combobox', { name: 'Peça (F2)' }).fill('99999999'); await a.tecla('Enter'); await a.texto('não está cadastrado'); } },
  { nome: 'dica', escuro: true, endereco: '#/', passos: async (a) => { const i = a.botao('O que é: Ticket médio do mês'); await i.focus(); await a.tecla('Enter'); } },
  { nome: 'fechando', escuro: true, endereco: '#/', passos: async (a) => { await a.evento('programa:fechando', true); await a.dialogo().waitFor(); } },
  gaveta('Estoque'),
  gaveta('Cadastros'),
  gaveta('Rotinas'),
  {
    // Com o menu rolado a gaveta já ficou escondida uma vez: o clique só passa se ela estiver à vista.
    nome: 'gaveta-menu-rolado', repetir: true, endereco: '#/rotinas/contas',
    passos: async (a) => {
      await a.pagina.locator('.menu-rolou').waitFor();
      const nav = a.pagina.getByRole('navigation');
      await nav.getByRole('button', { name: 'Rotinas' }).click();
      await nav.getByRole('link', { name: 'Balanço' }).click({ trial: true });
    },
  },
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
