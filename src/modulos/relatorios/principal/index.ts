import { dia, id as idCadastro, nada, z } from '../../../principal/nucleo/validacao';
import { consulta, definirModulo, tarefa } from '../../../principal/registro';
import { PERIODOS, RELATORIOS, type ContratoRelatorios, type IdRelatorio, type TipoPeriodo } from '../contrato';
import { abrirExportado, exportar } from './exportar';
import { gerarRelatorio, listarFiltros } from './gerar';
import { lerPainel } from './painel';

const chaves = <K extends string>(objeto: Record<K, unknown>) => Object.keys(objeto) as [K, ...K[]];
const dias = z
  .number('Informe quantos dias.')
  .int('Informe um número inteiro de dias.')
  .min(1, 'Informe pelo menos 1 dia.')
  .max(3650, 'Informe até 3650 dias.')
  .optional();
const filtros = z
  .object({
    periodo: z.enum(chaves<TipoPeriodo>(PERIODOS)).optional(),
    inicio: dia.optional(),
    fim: dia.optional(),
    agrupar: z.string().max(40).optional(),
    situacao: z.string().max(40).optional(),
    dias,
    cobrir: dias,
    busca: z.string().max(200).optional(),
    categoriaId: idCadastro.optional(),
    marcaId: idCadastro.optional(),
    colecaoId: idCadastro.optional(),
    fornecedorId: idCadastro.optional(),
    vendedorId: idCadastro.optional(),
  })
  .optional();
const id = z.enum(chaves<IdRelatorio>(RELATORIOS), 'Este relatório não existe. Escolha outro na lista.');

export const relatorios = definirModulo<ContratoRelatorios>({
  nome: 'relatorios',
  operacoes: {
    'relatorios.painel.ler': consulta(nada, lerPainel),
    'relatorios.filtros.listar': consulta(nada, listarFiltros),
    'relatorios.relatorio.gerar': consulta(z.object({ id, filtros }), (ctx, e) => gerarRelatorio(ctx, e.id, e.filtros)),
    'relatorios.relatorio.exportar': tarefa(z.object({ id, filtros, formato: z.enum(['excel', 'pdf']) }), (ctx, e) =>
      exportar(ctx, e.id, e.filtros ?? {}, e.formato),
    ),
    'relatorios.relatorio.abrirExportado': tarefa(nada, async (ctx) => {
      await abrirExportado(ctx);
      return null;
    }),
  },
});
