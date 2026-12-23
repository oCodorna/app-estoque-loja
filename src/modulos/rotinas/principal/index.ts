import { FORMAS_PAGAMENTO, type FormaPagamento } from '../../../compartilhado/dominio';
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
import { VISOES_CONTAS, type ContratoRotinas, type VisaoContas } from '../contrato';
import * as balanco from './balanco';
import * as condicional from './condicional';
import * as contas from './contas';
import * as fiado from './fiado';
import { migracoesRotinas } from './migracoes';
import { entregarPdf } from './pdf';

const pedido = z.string().min(8).max(80);
const soId = z.object({ id });
const pecas = z.number('Informe a quantidade.').int().min(0, 'A quantidade não pode ser negativa.').max(1_000_000);
const forma = z.enum(Object.keys(FORMAS_PAGAMENTO) as [FormaPagamento, ...FormaPagamento[]]);
const pagamentos = z
  .array(
    z.object({
      forma,
      valorCentavos: centavosPositivos,
      parcelasCartao: z.number().int().min(1).max(24).optional(),
      entregueCentavos: centavos.nullish(),
    }),
  )
  .max(10);
const parcelas = z
  .number('Informe o número de parcelas.')
  .int()
  .min(1, 'Informe pelo menos 1 parcela.')
  .max(120, 'São parcelas demais.');
const parcelaIds = z.array(id).min(1, 'Escolha pelo menos uma parcela.').max(500);
const motivo = textoObrigatorio('Motivo');

export const rotinas = definirModulo<ContratoRotinas>({
  nome: 'rotinas',
  migracoes: migracoesRotinas,
  operacoes: {
    'rotinas.condicional.listar': consulta(z.object({ situacao: z.enum(['abertas', 'todas']) }), (ctx, e) =>
      condicional.listarCondicionais(ctx, e.situacao),
    ),
    'rotinas.condicional.obter': consulta(soId, (ctx, e) => condicional.obterCondicional(ctx, e.id)),
    'rotinas.condicional.criar': gravacao(
      z.object({
        pedido,
        clienteId: z.number('Escolha o cliente que vai levar as peças.').int().positive(),
        vendedorId: idOpcional,
        retornoPrevisto: dia,
        observacao: textoOpcional,
        itens: z.array(z.object({ variacaoId: id, quantidade })).min(1, 'Inclua pelo menos uma peça.').max(500),
      }),
      condicional.criarCondicional,
    ),
    'rotinas.condicional.acertar': gravacao(
      z.object({
        pedido,
        id,
        itens: z.array(z.object({ itemId: id, devolver: pecas, vender: pecas })).max(500),
        descontoCentavos: centavos.optional(),
        pagamentos,
        fiado: z.object({ parcelas, primeiroVencimento: dia, ignorarLimite: z.boolean().optional() }).optional(),
        novoRetorno: dia.nullish(),
      }),
      condicional.acertarCondicional,
    ),
    'rotinas.condicional.mudarPrazo': gravacao(z.object({ id, retornoPrevisto: dia }), (ctx, e) => {
      condicional.mudarPrazo(ctx, e.id, e.retornoPrevisto);
      return null;
    }),
    'rotinas.condicional.cancelar': gravacao(soId, (ctx, e) => {
      condicional.cancelarCondicional(ctx, e.id);
      return null;
    }),
    'rotinas.condicional.comprovante': tarefa(soId, (ctx, e) =>
      entregarPdf(ctx, `Condicional ${e.id}`, condicional.htmlComprovante(ctx, e.id)),
    ),

    'rotinas.fiado.devedores': consulta(z.object({ incluirQuitados: z.boolean().optional() }), (ctx, e) =>
      fiado.listarDevedores(ctx, e.incluirQuitados ?? false),
    ),
    'rotinas.fiado.ficha': consulta(z.object({ clienteId: id }), (ctx, e) => fiado.obterFicha(ctx, e.clienteId)),
    'rotinas.fiado.receber': gravacao(
      z.object({
        pedido,
        clienteId: id,
        parcelaIds,
        descontoCentavos: centavos.optional(),
        jurosCentavos: centavos.optional(),
        pagamentos,
        observacao: textoOpcional,
      }),
      fiado.receberFiado,
    ),
    'rotinas.fiado.estornar': gravacao(z.object({ recebimentoId: id, motivo }), (ctx, e) => {
      fiado.estornarRecebimento(ctx, e.recebimentoId, e.motivo);
      return null;
    }),
    'rotinas.fiado.renegociar': gravacao(
      z.object({ pedido, clienteId: id, parcelaIds, primeiroVencimento: dia, motivo: textoOpcional }),
      fiado.renegociar,
    ),
    'rotinas.fiado.perdoar': gravacao(z.object({ clienteId: id, parcelaIds, motivo }), (ctx, e) => {
      fiado.perdoarParcelas(ctx, e);
      return null;
    }),
    'rotinas.fiado.lancarDivida': gravacao(
      z.object({
        pedido,
        clienteId: z.number('Escolha o cliente.').int().positive(),
        valorCentavos: centavosPositivos,
        parcelas,
        primeiroVencimento: dia,
        observacao: textoOpcional,
      }),
      fiado.lancarDividaAntiga,
    ),
    'rotinas.fiado.recibo': tarefa(z.object({ recebimentoId: id }), (ctx, e) => {
      const { html, nome } = fiado.htmlRecibo(ctx, e.recebimentoId);
      return entregarPdf(ctx, nome, html);
    }),
    'rotinas.fiado.carne': tarefa(z.object({ crediarioId: id }), (ctx, e) => {
      const { html, nome } = fiado.htmlCarne(ctx, e.crediarioId);
      return entregarPdf(ctx, nome, html);
    }),

    'rotinas.contas.gerarFixas': gravacao(nada, contas.gerarFixas),
    'rotinas.contas.listar': consulta(
      z.object({
        visao: z.enum(Object.keys(VISOES_CONTAS) as [VisaoContas, ...VisaoContas[]]),
        categoriaId: idOpcional,
      }),
      (ctx, e) => contas.listarContas(ctx, e.visao, e.categoriaId),
    ),
    'rotinas.contas.resumo': consulta(nada, contas.resumirContas),
    'rotinas.contas.obter': consulta(soId, (ctx, e) => contas.obterConta(ctx, e.id)),
    'rotinas.contas.criar': gravacao(
      z.object({
        pedido,
        descricao: textoObrigatorio('Descrição'),
        valorCentavos: centavosPositivos,
        parcelas,
        primeiroVencimento: dia,
        categoriaId: idOpcional,
        fornecedorId: idOpcional,
        numeroDocumento: textoOpcional,
        observacao: textoOpcional,
      }),
      contas.criarConta,
    ),
    'rotinas.contas.alterar': gravacao(
      z.object({
        id,
        descricao: textoObrigatorio('Descrição'),
        valorCentavos: centavosPositivos,
        vencimento: dia,
        categoriaId: idOpcional,
        fornecedorId: idOpcional,
        numeroDocumento: textoOpcional,
        observacao: textoOpcional,
      }),
      (ctx, e) => {
        contas.alterarConta(ctx, e);
        return null;
      },
    ),
    'rotinas.contas.cancelar': gravacao(z.object({ id, motivo }), (ctx, e) => {
      contas.cancelarConta(ctx, e.id, e.motivo);
      return null;
    }),
    'rotinas.contas.pagar': gravacao(
      z.object({
        pedido,
        id,
        valorCentavos: centavosPositivos,
        jurosCentavos: centavos.optional(),
        descontoCentavos: centavos.optional(),
        forma: forma.refine((f) => FORMAS_PAGAMENTO[f].noCaixa, 'Escolha outra forma de pagamento.'),
        doCaixa: z.boolean(),
      }),
      contas.pagarConta,
    ),
    'rotinas.contas.estornar': gravacao(soId, (ctx, e) => {
      contas.estornarConta(ctx, e.id);
      return null;
    }),
    'rotinas.contas.categorias': consulta(nada, contas.listarCategorias),
    'rotinas.contas.salvarCategoria': gravacao(z.object({ nome: textoObrigatorio('Nome', 60) }), (ctx, e) =>
      contas.salvarCategoria(ctx, e.nome),
    ),
    'rotinas.contas.fixas': consulta(nada, contas.listarFixas),
    'rotinas.contas.salvarFixa': gravacao(
      z.object({
        pedido,
        id: idOpcional,
        descricao: textoObrigatorio('Descrição'),
        valorCentavos: centavosPositivos,
        diaVencimento: z
          .number('Informe o dia do vencimento.')
          .int()
          .min(1, 'O dia vai de 1 a 31.')
          .max(31, 'O dia vai de 1 a 31.'),
        categoriaId: idOpcional,
        fornecedorId: idOpcional,
        comecarNoProximoMes: z.boolean().optional(),
      }),
      contas.salvarFixa,
    ),
    'rotinas.contas.definirFixaAtiva': gravacao(z.object({ id, ativa: z.boolean() }), (ctx, e) => {
      contas.definirFixaAtiva(ctx, e.id, e.ativa);
      return null;
    }),

    'rotinas.balanco.listar': consulta(nada, balanco.listarBalancos),
    'rotinas.balanco.filtros': consulta(nada, balanco.listarFiltros),
    'rotinas.balanco.criar': gravacao(z.object({ categoriaId: idOpcional, marcaId: idOpcional }), balanco.criarBalanco),
    'rotinas.balanco.obter': consulta(soId, (ctx, e) => balanco.obterBalanco(ctx, e.id)),
    'rotinas.balanco.contarCodigo': gravacao(z.object({ id, codigo: textoObrigatorio('Código') }), (ctx, e) =>
      balanco.contarCodigo(ctx, e.id, e.codigo),
    ),
    'rotinas.balanco.definirQuantidade': gravacao(z.object({ id, variacaoId: id, quantidade: pecas }), (ctx, e) =>
      balanco.definirQuantidade(ctx, e.id, e.variacaoId, e.quantidade),
    ),
    'rotinas.balanco.apagarContagem': gravacao(z.object({ id, variacaoId: id }), (ctx, e) => {
      balanco.apagarContagem(ctx, e.id, e.variacaoId);
      return null;
    }),
    'rotinas.balanco.revisao': consulta(soId, (ctx, e) => balanco.revisarBalanco(ctx, e.id)),
    'rotinas.balanco.aplicar': gravacao(
      z.object({ id, naoContadas: z.enum(['manter', 'zerar']), conferencia: z.string() }),
      (ctx, e) => {
        balanco.aplicarBalanco(ctx, e);
        return null;
      },
    ),
    'rotinas.balanco.cancelar': gravacao(soId, (ctx, e) => {
      balanco.cancelarBalanco(ctx, e.id);
      return null;
    }),
    'rotinas.balanco.relatorio': tarefa(soId, (ctx, e) =>
      entregarPdf(ctx, `Balanço ${e.id}`, balanco.htmlRelatorio(ctx, e.id)),
    ),
  },
});
