import type { ContratoCadastros } from './cadastros/contrato';
import type { ContratoComum } from './comum/contrato';
import type { ContratoConfiguracoes } from './configuracoes/contrato';
import type { ContratoEstoque } from './estoque/contrato';
import type { ContratoRelatorios } from './relatorios/contrato';
import type { ContratoRotinas } from './rotinas/contrato';
import type { ContratoVendas } from './vendas/contrato';

/** Todas as operações do programa. Módulo já listado aqui não precisa mexer neste arquivo. */
export type Contratos = ContratoComum &
  ContratoCadastros &
  ContratoConfiguracoes &
  ContratoEstoque &
  ContratoVendas &
  ContratoRotinas &
  ContratoRelatorios;
