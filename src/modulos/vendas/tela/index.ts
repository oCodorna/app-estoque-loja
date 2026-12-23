import { EmConstrucao } from '../../../tela/componentes/EmConstrucao';
import { definirTelas } from '../../../tela/modulo';

export const vendas = definirTelas({
  grupo: 'Vendas',
  rotas: [
    { caminho: '/vendas/nova', titulo: 'Vender', componente: EmConstrucao },
    { caminho: '/vendas/trocas', titulo: 'Trocas e devoluções', componente: EmConstrucao },
    { caminho: '/vendas/feitas', titulo: 'Vendas feitas', componente: EmConstrucao },
    { caminho: '/vendas/caixa', titulo: 'Caixa do dia', componente: EmConstrucao },
    { caminho: '/vendas/clientes', titulo: 'Clientes', componente: EmConstrucao },
    { caminho: '/vendas/vendedores', titulo: 'Vendedores', componente: EmConstrucao },
  ],
});
