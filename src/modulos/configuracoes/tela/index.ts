import { definirTelas } from '../../../tela/modulo';
import { TelaBackup } from './TelaBackup';
import { TelaLoja } from './TelaLoja';

export const configuracoes = definirTelas({
  grupo: 'Configurações',
  rotas: [
    { caminho: '/configuracoes/loja', titulo: 'Dados da loja', componente: TelaLoja },
    { caminho: '/configuracoes/backup', titulo: 'Cópias de segurança', componente: TelaBackup },
  ],
});
