import type { ConfigLoja } from '../../../compartilhado/config-loja';
import { gravarConfig, lerTodasConfig } from '../../../principal/nucleo/configuracoes';
import { nada, z } from '../../../principal/nucleo/validacao';
import { consulta, definirModulo, gravacao, tarefa } from '../../../principal/registro';
import type { ContratoConfiguracoes } from '../contrato';

export const configuracoes = definirModulo<ContratoConfiguracoes>({
  nome: 'configuracoes',
  operacoes: {
    'configuracoes.loja.ler': consulta(nada, lerTodasConfig),
    // gravarConfig confere chave e tipo contra CONFIG_PADRAO.
    'configuracoes.loja.gravar': gravacao(z.custom<Partial<ConfigLoja>>((v) => typeof v === 'object' && v !== null), (ctx, e) => {
      gravarConfig(ctx, e);
      return null;
    }),
    'configuracoes.backup.situacao': consulta(nada, (ctx) => ({
      versao: ctx.sistema.versao,
      problemaNosDados: ctx.sistema.problemaNosDados(),
      backup: ctx.backup.situacao(),
    })),
    'configuracoes.backup.copiarAgora': tarefa(nada, (ctx) => ctx.backup.copiar('manual')),
    'configuracoes.backup.adicionarPasta': tarefa(nada, async (ctx) => {
      const pasta = await ctx.plataforma.escolherPasta('Escolha onde guardar as cópias de segurança');
      return pasta === null ? null : ctx.backup.adicionarPasta(pasta);
    }),
    'configuracoes.backup.removerPasta': tarefa(z.object({ pasta: z.string() }), async (ctx, e) =>
      ctx.backup.removerPasta(e.pasta),
    ),
    'configuracoes.backup.listar': tarefa(nada, (ctx) => ctx.backup.listar()),
    'configuracoes.backup.escolherArquivo': tarefa(nada, async (ctx) => {
      const caminho = await ctx.plataforma.escolherCaminho({
        titulo: 'Escolha a cópia de segurança',
        filtros: [{ nome: 'Cópia de segurança', extensoes: ['db'] }],
      });
      return caminho === null ? null : { caminho, nome: caminho.split(/[\\/]/).pop() ?? caminho };
    }),
    'configuracoes.backup.restaurar': tarefa(z.object({ caminho: z.string().min(1) }), async (ctx, e) => {
      await ctx.backup.restaurar(e.caminho);
      return null;
    }),
  },
});
