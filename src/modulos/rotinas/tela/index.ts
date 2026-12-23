import { definirTelas } from '../../../tela/modulo';
import { TelaBalancos } from './TelaBalancos';
import { TelaCondicionais, TelaNovaCondicional } from './TelaCondicionais';
import { TelaCondicional } from './TelaCondicional';
import { TelaContagem } from './TelaContagem';
import { TelaContas } from './TelaContas';
import { TelaDespesasFixas } from './TelaDespesasFixas';
import { TelaFiado } from './TelaFiado';
import { TelaFichaFiado } from './TelaFichaFiado';
import { TelaRevisao } from './TelaRevisao';

export const rotinas = definirTelas({
  grupo: 'Rotinas',
  rotas: [
    { caminho: '/rotinas/condicional', titulo: 'Condicional', componente: TelaCondicionais },
    { caminho: '/rotinas/condicional/nova', titulo: 'Nova condicional', componente: TelaNovaCondicional, foraDoMenu: true },
    { caminho: '/rotinas/condicional/:id', titulo: 'Condicional', componente: TelaCondicional, foraDoMenu: true },
    { caminho: '/rotinas/fiado', titulo: 'Fiado', componente: TelaFiado },
    { caminho: '/rotinas/fiado/:id', titulo: 'Fiado do cliente', componente: TelaFichaFiado, foraDoMenu: true },
    { caminho: '/rotinas/contas', titulo: 'Contas a pagar', componente: TelaContas },
    { caminho: '/rotinas/contas/fixas', titulo: 'Despesas de todo mês', componente: TelaDespesasFixas, foraDoMenu: true },
    { caminho: '/rotinas/balanco', titulo: 'Balanço', componente: TelaBalancos },
    { caminho: '/rotinas/balanco/:id', titulo: 'Contagem', componente: TelaContagem, foraDoMenu: true },
    { caminho: '/rotinas/balanco/:id/revisao', titulo: 'Conferir balanço', componente: TelaRevisao, foraDoMenu: true },
  ],
});
