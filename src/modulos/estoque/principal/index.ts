import { definirModulo } from '../../../principal/registro';
import type { ContratoEstoque } from '../contrato';

export const estoque = definirModulo<ContratoEstoque>({
  nome: 'estoque',
  operacoes: {},
  migracoes: [],
});
