import { definirTelas } from '../../../tela/modulo';
import { TelaCaixa, TelaCaixaDetalhe, TelaCaixasAnteriores } from './TelaCaixa';
import { TelaCliente, TelaClientes } from './TelaClientes';
import { TelaTroca, TelaTrocaFeita, TelaTrocas } from './TelaTrocas';
import { TelaVendaDetalhe, TelaVendas } from './TelaVendas';
import { TelaVendedores } from './TelaVendedores';
import { TelaVender } from './TelaVender';
import './vendas.css';

export const vendas = definirTelas({
  grupo: 'Vendas',
  rotas: [
    { caminho: '/vendas/nova', titulo: 'Vender', componente: TelaVender },
    { caminho: '/vendas/trocas', titulo: 'Trocas e devoluções', componente: TelaTrocas },
    { caminho: '/vendas/feitas', titulo: 'Vendas feitas', componente: TelaVendas },
    { caminho: '/vendas/caixa', titulo: 'Caixa do dia', componente: TelaCaixa },
    { caminho: '/vendas/clientes', titulo: 'Clientes', componente: TelaClientes },
    { caminho: '/vendas/vendedores', titulo: 'Vendedores', componente: TelaVendedores },
    { caminho: '/vendas/feitas/:id', titulo: 'Venda', componente: TelaVendaDetalhe, foraDoMenu: true },
    { caminho: '/vendas/trocas/:id', titulo: 'Trocar ou devolver', componente: TelaTroca, foraDoMenu: true },
    { caminho: '/vendas/trocas/feita/:id', titulo: 'Troca feita', componente: TelaTrocaFeita, foraDoMenu: true },
    { caminho: '/vendas/caixa/anteriores', titulo: 'Caixas anteriores', componente: TelaCaixasAnteriores, foraDoMenu: true },
    { caminho: '/vendas/caixa/:id', titulo: 'Caixa', componente: TelaCaixaDetalhe, foraDoMenu: true },
    { caminho: '/vendas/clientes/:id', titulo: 'Cliente', componente: TelaCliente, foraDoMenu: true },
  ],
});
