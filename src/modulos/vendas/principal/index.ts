import { definirModulo } from '../../../principal/registro';
import type { ContratoVendas } from '../contrato';

export const vendas = definirModulo<ContratoVendas>({
  nome: 'vendas',
  operacoes: {},
  migracoes: [],
});
