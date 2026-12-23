import { definirTelas } from '../../../tela/modulo';
import { TelaCores } from './TelaCores';
import { TelaCategorias, TelaColecoes, TelaMarcas } from './TelaItens';
import { TelaTamanhos } from './TelaTamanhos';

export const cadastros = definirTelas({
  grupo: 'Cadastros',
  rotas: [
    { caminho: '/cadastros/categorias', titulo: 'Categorias', componente: TelaCategorias },
    { caminho: '/cadastros/marcas', titulo: 'Marcas', componente: TelaMarcas },
    { caminho: '/cadastros/colecoes', titulo: 'Coleções', componente: TelaColecoes },
    { caminho: '/cadastros/tamanhos', titulo: 'Tamanhos', componente: TelaTamanhos },
    { caminho: '/cadastros/cores', titulo: 'Cores', componente: TelaCores },
  ],
});
