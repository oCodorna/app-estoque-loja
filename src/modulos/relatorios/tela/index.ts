import { EmConstrucao } from '../../../tela/componentes/EmConstrucao';
import { definirTelas } from '../../../tela/modulo';

export const relatorios = definirTelas({
  grupo: 'Relatórios',
  rotas: [
    // A rota '/' é o painel inicial, que abre com o programa. O item dela fica no topo do menu, fora do grupo.
    { caminho: '/', titulo: 'Início', componente: EmConstrucao },
    { caminho: '/relatorios', titulo: 'Relatórios', componente: EmConstrucao },
  ],
});
