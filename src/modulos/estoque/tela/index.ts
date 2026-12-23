import { EmConstrucao } from '../../../tela/componentes/EmConstrucao';
import { definirTelas } from '../../../tela/modulo';

export const estoque = definirTelas({
  grupo: 'Estoque',
  rotas: [
    { caminho: '/estoque/produtos', titulo: 'Produtos', componente: EmConstrucao },
    { caminho: '/estoque/entradas', titulo: 'Entrada de mercadoria', componente: EmConstrucao },
    { caminho: '/estoque/consulta', titulo: 'Consultar estoque', componente: EmConstrucao },
    { caminho: '/estoque/ajustes', titulo: 'Ajustes', componente: EmConstrucao },
    { caminho: '/estoque/etiquetas', titulo: 'Etiquetas', componente: EmConstrucao },
    { caminho: '/estoque/fornecedores', titulo: 'Fornecedores', componente: EmConstrucao },
    { caminho: '/estoque/importar', titulo: 'Importar planilha', componente: EmConstrucao },
  ],
});
