import { id, idOpcional, textoObrigatorio, z } from '../../../principal/nucleo/validacao';
import { consulta, definirModulo, gravacao } from '../../../principal/registro';
import type { ContratoCadastros } from '../contrato';
import { definirAtivo, listarItens, salvarItem } from './servico';

const lista = z.enum(['categorias', 'marcas']);

/** Aqui só entram validação e ligação com o serviço. A regra fica em servico.ts, onde os testes chamam direto. */
export const cadastros = definirModulo<ContratoCadastros>({
  nome: 'cadastros',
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
  },
});
