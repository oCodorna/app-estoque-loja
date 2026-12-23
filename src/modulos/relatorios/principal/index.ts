import { definirModulo } from '../../../principal/registro';
import type { ContratoRelatorios } from '../contrato';

export const relatorios = definirModulo<ContratoRelatorios>({
  nome: 'relatorios',
  operacoes: {},
  migracoes: [],
});
