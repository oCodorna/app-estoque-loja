import { definirTelas } from '../../../tela/modulo';
import './estoque.css';
import { TelaAjustes } from './TelaAjustes';
import { TelaConsulta, TelaPeca } from './TelaConsulta';
import { TelaEntrada, TelaEntradas } from './TelaEntradas';
import { TelaEtiquetas } from './TelaEtiquetas';
import { TelaFornecedores } from './TelaFornecedores';
import { TelaImportar } from './TelaImportar';
import { TelaProduto, TelaProdutos } from './TelaProdutos';
import { TelaRemarcacao } from './TelaRemarcacao';

export const estoque = definirTelas({
  grupo: 'Estoque',
  rotas: [
    { caminho: '/estoque/produtos', titulo: 'Produtos', componente: TelaProdutos },
    { caminho: '/estoque/produtos/:id', titulo: 'Produto', componente: TelaProduto, foraDoMenu: true },
    { caminho: '/estoque/entradas', titulo: 'Entrada de mercadoria', componente: TelaEntradas },
    { caminho: '/estoque/entradas/:id', titulo: 'Entrada', componente: TelaEntrada, foraDoMenu: true },
    { caminho: '/estoque/consulta', titulo: 'Consultar estoque', componente: TelaConsulta },
    { caminho: '/estoque/consulta/:id', titulo: 'Peça', componente: TelaPeca, foraDoMenu: true },
    { caminho: '/estoque/ajustes', titulo: 'Ajustes', componente: TelaAjustes },
    { caminho: '/estoque/remarcacao', titulo: 'Remarcar preços', componente: TelaRemarcacao },
    { caminho: '/estoque/etiquetas', titulo: 'Etiquetas', componente: TelaEtiquetas },
    { caminho: '/estoque/fornecedores', titulo: 'Fornecedores', componente: TelaFornecedores },
    { caminho: '/estoque/importar', titulo: 'Importar planilha', componente: TelaImportar },
  ],
});
