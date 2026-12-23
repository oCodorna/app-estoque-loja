import type { FormaPagamento } from '../../../compartilhado/dominio';
import { abrirCaixa, lancarSangriaOuSuprimento } from '../../../principal/nucleo/caixa';
import {
  centavos,
  centavosPositivos,
  dia,
  id,
  idOpcional,
  nada,
  quantidade,
  textoObrigatorio,
  textoOpcional,
  z,
} from '../../../principal/nucleo/validacao';
import { consulta, definirModulo, gravacao, tarefa } from '../../../principal/registro';
import { FORMAS_VENDA, type ContratoVendas } from '../contrato';
import { fecharCaixaConferido, listarCaixas, obterCaixa, situacaoDoCaixa } from './caixa';
import { definirClienteAtivo, listarClientes, obterCliente, salvarCliente } from './clientes';
import { abrirDocumento, comprovanteDaTroca, comprovanteDaVenda, resumoDoCaixa } from './documentos';
import { cancelarVenda, listarVendas, obterVenda } from './feitas';
import { migracoes } from './migracoes';
import { cancelarDevolucao, listarDevolucoes, obterDevolucao, registrarTroca } from './trocas';
import { conferirPecas, gradeDoProduto, registrarVendaDaTela } from './vender';
import { definirVendedorAtivo, listarVendedores, salvarVendedor } from './vendedores';

const chave = z.string().min(10).max(100);
const confirmacoes = z
  .array(z.enum(['sem_saldo', 'desconto', 'limite_fiado', 'prazo_troca', 'diferenca_caixa']))
  .optional();
const pagamentos = z
  .array(
    z.object({
      forma: z.enum(FORMAS_VENDA),
      valorCentavos: centavosPositivos,
      parcelasCartao: z.number().int().min(1).max(24, 'O cartão aceita até 24 parcelas.').optional(),
      entregueCentavos: centavos.nullish(),
    }),
  )
  .max(20);
const fiado = z
  .object({ parcelas: z.number('Informe as parcelas do fiado.').int().min(1, 'Informe as parcelas do fiado.'), primeiroVencimento: dia })
  .nullish();
const formato = z.enum(['cupom', 'a4']);
const periodo = { de: dia, ate: dia };
const motivo = textoObrigatorio('Motivo');
const ativar = z.object({ id, ativo: z.boolean() });
const filtroInativos = z.object({ incluirInativos: z.boolean().optional() });
const FORMAS = ['dinheiro', 'pix', 'debito', 'credito', 'transferencia', 'boleto', 'crediario', 'credito_loja', 'troca'] as const satisfies readonly FormaPagamento[];
/** Cartão e Pix podem fechar negativos quando há estorno; a base confere o dinheiro. */
const contado = z.number('Informe um valor em dinheiro.').int().min(-100_000_000_00).max(100_000_000_00).optional();

export const vendas = definirModulo<ContratoVendas>({
  nome: 'vendas',
  migracoes,
  operacoes: {
    'vendas.pecas.grade': consulta(z.object({ produtoId: id }), (ctx, e) => gradeDoProduto(ctx, e.produtoId)),
    'vendas.pecas.conferir': consulta(z.object({ variacaoIds: z.array(id).max(500) }), (ctx, e) =>
      conferirPecas(ctx, e.variacaoIds),
    ),

    'vendas.venda.registrar': gravacao(
      z.object({
        chave,
        clienteId: idOpcional,
        vendedorId: idOpcional,
        itens: z
          .array(
            z.object({ variacaoId: id, quantidade, precoUnitarioCentavos: centavos, descontoCentavos: centavos }),
          )
          .min(1, 'Inclua pelo menos uma peça na venda.')
          .max(500),
        descontoCentavos: centavos,
        pagamentos,
        fiado,
        observacao: textoOpcional,
        confirmacoes,
      }),
      registrarVendaDaTela,
    ),
    'vendas.feitas.listar': consulta(
      z.object({
        ...periodo,
        texto: z.string().max(200).optional(),
        vendedorId: idOpcional,
        clienteId: idOpcional,
        forma: z.enum(FORMAS).nullish(),
        situacao: z.enum(['concluida', 'cancelada']).nullish(),
      }),
      listarVendas,
    ),
    'vendas.feitas.obter': consulta(z.object({ vendaId: id }), (ctx, e) => obterVenda(ctx, e.vendaId)),
    'vendas.feitas.cancelar': gravacao(
      z.object({ vendaId: id, motivo, devolverFiadoPagoEm: z.enum(['credito', 'dinheiro', 'pix']).nullish() }),
      (ctx, e) => {
        cancelarVenda(ctx, e);
        return null;
      },
    ),
    'vendas.feitas.comprovante': tarefa(z.object({ vendaId: id, formato }), (ctx, e) =>
      abrirDocumento(ctx, `venda-${e.vendaId}`, comprovanteDaVenda(ctx, obterVenda(ctx, e.vendaId)), e.formato),
    ),

    'vendas.trocas.listar': consulta(z.object(periodo), (ctx, e) => listarDevolucoes(ctx, e.de, e.ate)),
    'vendas.trocas.obter': consulta(z.object({ devolucaoId: id }), (ctx, e) => obterDevolucao(ctx, e.devolucaoId)),
    'vendas.trocas.registrar': gravacao(
      z.object({
        chave,
        vendaId: id,
        itens: z.array(z.object({ vendaItemId: id, quantidade, comDefeito: z.boolean() })).max(500),
        motivo,
        novas: z.array(z.object({ variacaoId: id, quantidade })).max(500),
        manterValorPago: z.boolean(),
        vendedorId: idOpcional,
        clienteId: idOpcional,
        pagamentos,
        fiado,
        destinoSobra: z
          .discriminatedUnion('tipo', [
            z.object({ tipo: z.literal('credito') }),
            z.object({ tipo: z.literal('reembolso'), forma: z.enum(['dinheiro', 'pix', 'debito', 'credito']) }),
          ])
          .nullish(),
        diferencaCentavos: z.number().int(),
        confirmacoes,
      }),
      registrarTroca,
    ),
    'vendas.trocas.cancelar': gravacao(z.object({ devolucaoId: id, motivo }), (ctx, e) => {
      cancelarDevolucao(ctx, e.devolucaoId, e.motivo);
      return null;
    }),
    'vendas.trocas.comprovante': tarefa(z.object({ devolucaoId: id, formato }), (ctx, e) =>
      abrirDocumento(ctx, `troca-${e.devolucaoId}`, comprovanteDaTroca(ctx, obterDevolucao(ctx, e.devolucaoId)), e.formato),
    ),

    'vendas.clientes.listar': consulta(filtroInativos, (ctx, e) => listarClientes(ctx, e.incluirInativos ?? false)),
    'vendas.clientes.obter': consulta(z.object({ id }), (ctx, e) => obterCliente(ctx, e.id)),
    'vendas.clientes.salvar': gravacao(
      z.object({
        id: idOpcional,
        nome: textoObrigatorio('Nome', 120),
        telefone: textoOpcional,
        documento: textoOpcional,
        email: textoOpcional,
        endereco: textoOpcional,
        nascimento: dia.nullish(),
        limiteFiadoCentavos: centavos.nullish(),
        observacao: textoOpcional,
      }),
      salvarCliente,
    ),
    'vendas.clientes.definirAtivo': gravacao(ativar, (ctx, e) => {
      definirClienteAtivo(ctx, e.id, e.ativo);
      return null;
    }),

    'vendas.vendedores.listar': consulta(filtroInativos, (ctx, e) => listarVendedores(ctx, e.incluirInativos ?? false)),
    'vendas.vendedores.salvar': gravacao(
      z.object({
        id: idOpcional,
        nome: textoObrigatorio('Nome', 120),
        telefone: textoOpcional,
        comissaoPontos: z
          .number('Digite a comissão, como 5 ou 2,5.')
          .int()
          .min(0, 'A comissão não pode ser negativa.')
          .max(10_000, 'A comissão vai até 100%.'),
      }),
      salvarVendedor,
    ),
    'vendas.vendedores.definirAtivo': gravacao(ativar, (ctx, e) => {
      definirVendedorAtivo(ctx, e.id, e.ativo);
      return null;
    }),

    'vendas.caixa.situacao': consulta(nada, situacaoDoCaixa),
    'vendas.caixa.abrir': gravacao(z.object({ trocoInicialCentavos: centavos }), (ctx, e) =>
      abrirCaixa(ctx, e.trocoInicialCentavos),
    ),
    'vendas.caixa.lancar': gravacao(
      z.object({ tipo: z.enum(['sangria', 'suprimento']), valorCentavos: centavosPositivos, descricao: motivo }),
      lancarSangriaOuSuprimento,
    ),
    'vendas.caixa.fechar': gravacao(
      z.object({
        caixaId: id,
        contado: z.object(Object.fromEntries(FORMAS.map((f) => [f, contado])) as Record<FormaPagamento, typeof contado>),
        observacao: textoOpcional,
        confirmacoes,
      }),
      fecharCaixaConferido,
    ),
    'vendas.caixa.listar': consulta(z.object(periodo), (ctx, e) => listarCaixas(ctx, e.de, e.ate)),
    'vendas.caixa.obter': consulta(z.object({ caixaId: id }), (ctx, e) => obterCaixa(ctx, e.caixaId)),
    'vendas.caixa.resumo': tarefa(z.object({ caixaId: id, formato }), (ctx, e) =>
      abrirDocumento(ctx, `caixa-${e.caixaId}`, resumoDoCaixa(ctx, obterCaixa(ctx, e.caixaId)), e.formato),
    ),
  },
});
