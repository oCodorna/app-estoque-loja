import { MOTIVOS_AJUSTE, type MotivoAjuste } from '../../../compartilhado/dominio';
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
import { fazerMiniatura } from '../../../principal/nucleo/miniaturas';
import { consulta, definirModulo, gravacao, tarefa } from '../../../principal/registro';
import { COLUNAS_PLANILHA, ORDENS_PRODUTOS, SITUACOES_ESTOQUE, type ColunaPlanilha, type ContratoEstoque, type SituacaoEstoque } from '../contrato';
import { desfazerAjuste, listarAjustes, registrarAjuste } from './ajustes';
import { apagarRascunho, cancelarEntrada, concluirEntrada, guardarRascunho, lerEntrada, listarEntradas } from './entradas';
import { apagarModelo, gerarEtiquetas, listarModelos, salvarModelo, sugerirEtiquetas } from './etiquetas';
import { definirFornecedorAtivo, listarFornecedores, salvarFornecedor } from './fornecedores';
import { aplicarImportacao, previaImportacao } from './importacao';
import { migracoesEstoque } from './migracoes';
import { gerarModeloPlanilha, lerPlanilha, MAXIMO_LINHAS } from './planilha';
import { definirProdutoAtivo, listarComMiniaturas, lerHistorico, lerProduto, listarOpcoes, salvarProduto, totaisDosProdutos } from './produtos';
import { aplicarRemarcacao, previaRemarcacao } from './remarcacao';

const chaves = <T extends string>(objeto: Record<T, unknown>) => Object.keys(objeto) as [T, ...T[]];
const quantidadeOuZero = z.number('Informe um número.').int('Informe um número inteiro.').min(0).max(1_000_000, 'Número grande demais.');
const codigoBarras = z
  .string()
  .trim()
  .max(40, 'O código de barras aceita até 40 letras e números.')
  .regex(/^[\x21-\x7e]*$/, 'O código de barras não pode ter espaço nem acento.')
  .nullish();
const motivo = textoObrigatorio('Motivo', 300);
const ativar = z.object({ id, ativo: z.boolean() });

const filtroProdutos = z.object({
  texto: z.string().max(200).optional(),
  categoriaId: idOpcional,
  marcaId: idOpcional,
  colecaoId: idOpcional,
  fornecedorId: idOpcional,
  tamanhoId: idOpcional,
  corId: idOpcional,
  situacao: z.enum(chaves<SituacaoEstoque>(SITUACOES_ESTOQUE)).optional(),
  incluirInativos: z.boolean().optional(),
  ordem: z.enum(ORDENS_PRODUTOS).optional(),
  sentido: z.enum(['crescente', 'decrescente']).optional(),
  inicio: z.number().int().min(0).optional(),
  limite: z.number().int().min(1).max(500).optional(),
});
const produto = z.object({
  id: idOpcional,
  nome: textoObrigatorio('Nome'),
  referencia: textoOpcional,
  descricao: textoOpcional,
  categoriaId: idOpcional,
  marcaId: idOpcional,
  colecaoId: idOpcional,
  fornecedorId: idOpcional,
  custoCentavos: centavos,
  precoCentavos: centavosPositivos,
  precoPromocionalCentavos: centavosPositivos.nullish(),
  estoqueMinimo: quantidadeOuZero,
  foto: z.string().max(600_000, 'A foto ficou grande demais. Escolha outra.').nullish(),
  variacoes: z
    .array(
      z.object({
        tamanhoId: id,
        corId: id,
        codigoBarras,
        precoCentavos: centavosPositivos.nullish(),
        estoqueMinimo: quantidadeOuZero.nullish(),
      }),
    )
    .max(1000, 'A grade ficou grande demais.'),
});
const entrada = z.object({
  id: idOpcional,
  fornecedorId: idOpcional,
  numeroDocumento: textoOpcional,
  data: dia,
  freteCentavos: centavos,
  descontoCentavos: centavos,
  observacao: textoOpcional,
  itens: z.array(z.object({ variacaoId: id, quantidade, custoCentavos: centavos })).max(5000),
  // Pode estar pela metade: a conferência é ao concluir.
  contas: z
    .object({
      vezes: z.number().int().min(1).max(60),
      primeiroVencimento: z.string().max(10),
      parcelas: z.array(z.object({ vencimento: z.string().max(10), valorCentavos: centavos })).max(60).nullable(),
    })
    .nullish(),
});
const sentidoPreco = z.enum(['desconto', 'aumento']);
const remarcacao = z.object({
  produtoIds: z.array(id).max(50_000),
  modo: z.enum(['promocao', 'definitivo']),
  regra: z.discriminatedUnion('tipo', [
    z.object({
      tipo: z.literal('percentual'),
      pontos: z.number('Informe a porcentagem.').int().min(1, 'Informe a porcentagem.').max(100_000, 'Porcentagem grande demais.'),
      sentido: sentidoPreco,
    }),
    z.object({ tipo: z.literal('valor'), centavos: centavosPositivos, sentido: sentidoPreco }),
    z.object({ tipo: z.literal('preco_fixo'), centavos: centavosPositivos }),
    z.object({ tipo: z.literal('encerrar') }),
  ]),
  arredondamento: z.enum(['nenhum', 'final_90', 'final_99', 'inteiro']),
});
const medida = (minimo: number, maximo: number) =>
  z
    .number('Informe a medida em milímetros.')
    .min(minimo, `A medida precisa ser de ${minimo} mm ou mais.`)
    .max(maximo, `A medida precisa ser de até ${maximo} mm.`);
const contagem = (maximo: number) =>
  z.number('Informe um número.').int('Informe um número inteiro.').min(1, 'Precisa ser pelo menos 1.').max(maximo, `Precisa ser até ${maximo}.`);
const importacao = z.object({
  nomeArquivo: z.string().trim().min(1).max(300),
  linhas: z
    .array(
      z.object({
        numero: z.number().int().positive(),
        celulas: z.partialRecord(z.enum(chaves<ColunaPlanilha>(COLUNAS_PLANILHA)), z.string().max(5000)),
      }),
    )
    .min(1, 'A planilha está vazia.')
    .max(MAXIMO_LINHAS),
  pularExistentes: z.boolean(),
});

export const estoque = definirModulo<ContratoEstoque>({
  nome: 'estoque',
  migracoes: migracoesEstoque,
  operacoes: {
    'estoque.opcoes.listar': consulta(nada, listarOpcoes),

    'estoque.produtos.listar': consulta(filtroProdutos, listarComMiniaturas),
    'estoque.produtos.totais': consulta(filtroProdutos, totaisDosProdutos),
    'estoque.produtos.ler': consulta(z.object({ id }), (ctx, e) => lerProduto(ctx, e.id)),
    'estoque.produtos.salvar': gravacao(produto, (ctx, e) => {
      const produtoId = salvarProduto(ctx, e);
      if (e.foto) fazerMiniatura(ctx, produtoId);
      return produtoId;
    }),
    'estoque.produtos.definirAtivo': gravacao(ativar, (ctx, e) => {
      definirProdutoAtivo(ctx, e.id, e.ativo);
      return null;
    }),
    'estoque.produtos.historico': consulta(
      z.object({ produtoId: id, variacaoId: idOpcional, limite: z.number().int().min(1).max(100_000) }),
      lerHistorico,
    ),

    'estoque.fornecedores.listar': consulta(z.object({ incluirInativos: z.boolean().optional() }), (ctx, e) =>
      listarFornecedores(ctx, e.incluirInativos ?? false),
    ),
    'estoque.fornecedores.salvar': gravacao(
      z.object({
        id: idOpcional,
        nome: textoObrigatorio('Nome'),
        documento: textoOpcional,
        telefone: textoOpcional,
        email: textoOpcional,
        contato: textoOpcional,
        endereco: textoOpcional,
        observacao: textoOpcional,
      }),
      salvarFornecedor,
    ),
    'estoque.fornecedores.definirAtivo': gravacao(ativar, (ctx, e) => {
      definirFornecedorAtivo(ctx, e.id, e.ativo);
      return null;
    }),

    'estoque.entradas.listar': consulta(nada, listarEntradas),
    'estoque.entradas.ler': consulta(z.object({ id }), (ctx, e) => lerEntrada(ctx, e.id)),
    'estoque.entradas.guardarRascunho': gravacao(entrada, guardarRascunho),
    'estoque.entradas.concluir': gravacao(
      entrada.extend({
        parcelas: z.array(z.object({ vencimento: dia, valorCentavos: centavosPositivos })).max(60, 'Use até 60 parcelas.'),
      }),
      concluirEntrada,
    ),
    'estoque.entradas.apagarRascunho': gravacao(z.object({ id }), (ctx, e) => {
      apagarRascunho(ctx, e.id);
      return null;
    }),
    'estoque.entradas.cancelar': gravacao(z.object({ id, motivo }), (ctx, e) => {
      cancelarEntrada(ctx, e.id, e.motivo);
      return null;
    }),

    'estoque.ajustes.registrar': gravacao(
      z.object({
        motivo: z.enum(chaves<MotivoAjuste>(MOTIVOS_AJUSTE), 'Escolha o motivo.'),
        sentido: z.enum(['entrada', 'saida']),
        observacao: textoOpcional,
        itens: z.array(z.object({ variacaoId: id, quantidade })).max(2000),
      }),
      registrarAjuste,
    ),
    'estoque.ajustes.listar': consulta(z.object({ de: dia, ate: dia }), (ctx, e) => listarAjustes(ctx, e.de, e.ate)),
    'estoque.ajustes.desfazer': gravacao(z.object({ id, motivo }), (ctx, e) => desfazerAjuste(ctx, e.id, e.motivo)),

    'estoque.remarcacao.previa': consulta(remarcacao, previaRemarcacao),
    'estoque.remarcacao.aplicar': gravacao(
      remarcacao.extend({
        conferidos: z.array(z.object({ produtoId: id, precoAtualCentavos: centavos, precoNovoCentavos: centavos })).max(50_000),
      }),
      aplicarRemarcacao,
    ),

    'estoque.etiquetas.modelos': consulta(nada, listarModelos),
    'estoque.etiquetas.salvarModelo': gravacao(
      z.object({
        id: idOpcional,
        nome: textoObrigatorio('Nome', 80),
        tipo: z.enum(['termica', 'folha']),
        larguraMm: medida(20, 210),
        alturaMm: medida(12, 297),
        colunas: contagem(10),
        linhas: contagem(30),
        margemEsquerdaMm: medida(0, 100),
        margemSuperiorMm: medida(0, 100),
        espacoHorizontalMm: medida(0, 50),
        espacoVerticalMm: medida(0, 50),
      }),
      salvarModelo,
    ),
    'estoque.etiquetas.apagarModelo': gravacao(z.object({ id }), (ctx, e) => {
      apagarModelo(ctx, e.id);
      return null;
    }),
    'estoque.etiquetas.sugerir': consulta(
      z.object({
        entradaId: id.optional(),
        produtoId: id.optional(),
        todas: z.object({ categoriaId: idOpcional, marcaId: idOpcional }).optional(),
      }),
      sugerirEtiquetas,
    ),
    'estoque.etiquetas.gerar': tarefa(
      z.object({
        modeloId: id,
        itens: z.array(z.object({ variacaoId: id, quantidade })).max(5000),
        posicaoInicial: contagem(300),
        mostrarPreco: z.boolean(),
        mostrarLoja: z.boolean(),
        destino: z.enum(['abrir', 'salvar']),
        parte: contagem(100_000).optional(),
      }),
      gerarEtiquetas,
    ),

    'estoque.importacao.baixarModelo': tarefa(nada, async (ctx) =>
      ctx.plataforma.salvarArquivo({
        nomeSugerido: 'modelo-estoque.xlsx',
        filtros: [{ nome: 'Excel', extensoes: ['xlsx'] }],
        dados: await gerarModeloPlanilha(),
      }),
    ),
    'estoque.importacao.escolher': tarefa(nada, async (ctx) => {
      const arquivo = await ctx.plataforma.escolherArquivo({
        titulo: 'Escolha a planilha',
        filtros: [{ nome: 'Planilha (Excel ou CSV)', extensoes: ['xlsx', 'csv', 'txt', 'xls'] }],
      });
      return arquivo && lerPlanilha(arquivo.nome, arquivo.dados);
    }),
    'estoque.importacao.conferir': consulta(importacao, previaImportacao),
    'estoque.importacao.aplicar': tarefa(importacao, async (ctx, e) => {
      await ctx.backup.copiar('manual');
      return aplicarImportacao(ctx, e);
    }),
  },
});
