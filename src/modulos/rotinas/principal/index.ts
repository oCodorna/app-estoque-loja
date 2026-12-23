import { definirModulo } from '../../../principal/registro';
import type { ContratoRotinas } from '../contrato';

export const rotinas = definirModulo<ContratoRotinas>({
  nome: 'rotinas',
  operacoes: {},
  migracoes: [],
});
