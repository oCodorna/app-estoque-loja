import { definirTelas } from '../../../tela/modulo';
import { TelaCategorias, TelaMarcas } from './TelaItens';

export const cadastros = definirTelas({
  grupo: 'Cadastros',
  rotas: [
    { caminho: '/cadastros/categorias', titulo: 'Categorias', componente: TelaCategorias },
    { caminho: '/cadastros/marcas', titulo: 'Marcas', componente: TelaMarcas },
  ],
});
