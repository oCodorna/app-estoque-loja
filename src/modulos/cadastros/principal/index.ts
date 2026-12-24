import { id, idOpcional, textoObrigatorio, z } from '../../../principal/nucleo/validacao';
import { consulta, definirModulo, gravacao } from '../../../principal/registro';
import type { ContratoCadastros } from '../contrato';
import { definirGradeAtiva, listarCores, listarTamanhos, ordenarTamanhos, salvarCor, salvarTamanho } from './grade';
import { migracoesCadastros } from './migracoes';
import { definirAtivo, listarItens, salvarItem } from './servico';

const lista = z.enum(['categorias', 'marcas', 'colecoes']);
const comInativos = z.object({ incluirInativos: z.boolean().optional() });
const ativar = z.object({ id, ativo: z.boolean() });

/** Aqui só entram validação e ligação com o serviço. A regra fica em servico.ts e grade.ts, onde os testes chamam direto. */
export const cadastros = definirModulo<ContratoCadastros>({
  nome: 'cadastros',
  migracoes: migracoesCadastros,
  operacoes: {
    'cadastros.itens.listar': consulta(z.object({ lista, incluirInativos: z.boolean().optional() }), (ctx, e) =>
      listarItens(ctx, e.lista, e.incluirInativos ?? false),
    ),
    'cadastros.itens.salvar': gravacao(z.object({ lista, id: idOpcional, nome: textoObrigatorio('Nome', 60) }), (ctx, e) =>
      salvarItem(ctx, e.lista, { id: e.id ?? null, nome: e.nome }),
    ),
    'cadastros.itens.definirAtivo': gravacao(z.object({ lista, id, ativo: z.boolean() }), (ctx, e) => {
      definirAtivo(ctx, e.lista, e.id, e.ativo);
      return null;
    }),

    'cadastros.tamanhos.listar': consulta(comInativos, (ctx, e) => listarTamanhos(ctx, e.incluirInativos ?? false)),
    'cadastros.tamanhos.salvar': gravacao(z.object({ id: idOpcional, nome: textoObrigatorio('Nome', 20) }), (ctx, e) =>
      salvarTamanho(ctx, { id: e.id ?? null, nome: e.nome }),
    ),
    'cadastros.tamanhos.definirAtivo': gravacao(ativar, (ctx, e) => {
      definirGradeAtiva(ctx, 'tamanhos', e.id, e.ativo);
      return null;
    }),
    'cadastros.tamanhos.ordenar': gravacao(z.object({ ids: z.array(id).max(1000) }), (ctx, e) => {
      ordenarTamanhos(ctx, e.ids);
      return null;
    }),

    'cadastros.cores.listar': consulta(comInativos, (ctx, e) => listarCores(ctx, e.incluirInativos ?? false)),
    'cadastros.cores.salvar': gravacao(
      z.object({
        id: idOpcional,
        nome: textoObrigatorio('Nome', 40),
        hex: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Escolha uma cor da paleta.').nullish(),
      }),
      (ctx, e) => salvarCor(ctx, { id: e.id ?? null, nome: e.nome, hex: e.hex ?? null }),
    ),
    'cadastros.cores.definirAtivo': gravacao(ativar, (ctx, e) => {
      definirGradeAtiva(ctx, 'cores', e.id, e.ativo);
      return null;
    }),
  },
});
