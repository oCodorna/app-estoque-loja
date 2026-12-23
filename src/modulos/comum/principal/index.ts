import { caixaAberto } from '../../../principal/nucleo/caixa';
import { nada, z } from '../../../principal/nucleo/validacao';
import { consulta, definirModulo } from '../../../principal/registro';
import type { ContratoComum } from '../contrato';
import { buscarClientes, buscarPecas, listarFornecedores, listarGrade, listarVendedores, pecaPorCodigo } from './servico';

const busca = z.object({ texto: z.string().max(200), limite: z.number().int().min(1).max(500).optional() });

export const comum = definirModulo<ContratoComum>({
  nome: 'comum',
  operacoes: {
    'comum.pecas.buscar': consulta(busca, (ctx, e) => buscarPecas(ctx, e.texto, e.limite)),
    'comum.pecas.porCodigo': consulta(z.object({ codigo: z.string() }), (ctx, e) => pecaPorCodigo(ctx, e.codigo)),
    'comum.clientes.buscar': consulta(busca, (ctx, e) => buscarClientes(ctx, e.texto, e.limite)),
    'comum.vendedores.listar': consulta(nada, listarVendedores),
    'comum.fornecedores.listar': consulta(nada, listarFornecedores),
    'comum.grade.listar': consulta(nada, listarGrade),
    'comum.caixa.atual': consulta(nada, (ctx) => {
      const caixa = caixaAberto(ctx);
      return caixa && { id: caixa.id, abertoEm: caixa.aberto_em };
    }),
  },
});
