import { definirTelas } from '../../../tela/modulo';
import { TelaLista } from './TelaLista';
import { TelaPainel } from './TelaPainel';
import { TelaRelatorio } from './TelaRelatorio';

export const relatorios = definirTelas({
  grupo: 'Relatórios',
  rotas: [
    // A rota '/' é o painel inicial, que abre com o programa. O item dela fica no topo do menu, fora do grupo.
    { caminho: '/', titulo: 'Início', componente: TelaPainel },
    { caminho: '/relatorios', titulo: 'Relatórios', componente: TelaLista },
    { caminho: '/relatorios/:id', titulo: 'Relatório', componente: TelaRelatorio, foraDoMenu: true },
  ],
});
