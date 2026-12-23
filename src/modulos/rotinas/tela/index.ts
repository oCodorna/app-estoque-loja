import { EmConstrucao } from '../../../tela/componentes/EmConstrucao';
import { definirTelas } from '../../../tela/modulo';

export const rotinas = definirTelas({
  grupo: 'Rotinas',
  rotas: [
    { caminho: '/rotinas/condicional', titulo: 'Condicional', componente: EmConstrucao },
    { caminho: '/rotinas/fiado', titulo: 'Fiado', componente: EmConstrucao },
    { caminho: '/rotinas/contas', titulo: 'Contas a pagar', componente: EmConstrucao },
    { caminho: '/rotinas/balanco', titulo: 'Balanço', componente: EmConstrucao },
  ],
});
