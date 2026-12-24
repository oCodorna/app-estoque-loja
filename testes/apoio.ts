/** Apoio aos testes de serviço: banco de verdade, em memória, com todas as migrações. */
import { modulos } from '../src/modulos/principal';
import { abrirBanco } from '../src/principal/banco/driver';
import { migrar } from '../src/principal/banco/migrador';
import { migracoesDoPrograma } from '../src/principal/banco/migracoes';
import { abrirCaixa } from '../src/principal/nucleo/caixa';
import type { Contexto } from '../src/principal/nucleo/contexto';
import { movimentar } from '../src/principal/nucleo/estoque';
import type { Plataforma } from '../src/principal/plataforma';
import { gerarEan13Interno } from '../src/compartilhado/codigo-barras';

export interface ContextoTeste extends Contexto {
  /** Muda a hora que os serviços enxergam. */
  irPara(momento: string): void;
}

export function criarContextoTeste(momento = '2026-12-23 10:00:00'): ContextoTeste {
  let atual = momento;
  const banco = abrirBanco(':memory:');
  migrar(banco, migracoesDoPrograma(modulos), () => atual);
  return {
    banco,
    agora: () => atual,
    irPara: (m) => {
      atual = m;
    },
  };
}

let sequencia = 0;

/** Cria um produto com uma variação e devolve o id da variação. */
export function criarPeca(
  ctx: Contexto,
  dados: { nome?: string; custo?: number; preco?: number; saldo?: number; tamanhoId?: number; corId?: number } = {},
): number {
  sequencia += 1;
  const produto = ctx.banco.executar(
    'INSERT INTO produtos (nome, custo_centavos, preco_centavos, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?)',
    [dados.nome ?? `Camiseta ${sequencia}`, dados.custo ?? 2000, dados.preco ?? 5000, ctx.agora(), ctx.agora()],
  ).id;
  const variacaoId = ctx.banco.executar(
    'INSERT INTO variacoes (produto_id, tamanho_id, cor_id, codigo_barras, criado_em) VALUES (?, ?, ?, ?, ?)',
    [produto, dados.tamanhoId ?? 4, dados.corId ?? 5, gerarEan13Interno(sequencia), ctx.agora()],
  ).id;
  if (dados.saldo) {
    movimentar(ctx, {
      variacaoId,
      tipo: 'saldo_inicial',
      quantidade: dados.saldo,
      motivo: 'Saldo inicial',
      origem: { tipo: 'ajuste', id: null },
    });
  }
  return variacaoId;
}

export function criarCliente(ctx: Contexto, nome = 'Maria', limite: number | null = null): number {
  return ctx.banco.executar('INSERT INTO clientes (nome, limite_fiado_centavos, criado_em) VALUES (?, ?, ?)', [
    nome,
    limite,
    ctx.agora(),
  ]).id;
}

export function comCaixaAberto(ctx: Contexto, inicial = 10000): number {
  return abrirCaixa(ctx, inicial);
}

/** Plataforma sem janelas. Troque só a função que o teste usa. */
export function plataformaFalsa(partes: Partial<Plataforma> = {}): Plataforma {
  return {
    escolherPasta: async () => null,
    escolherCaminho: async () => null,
    escolherArquivo: async () => null,
    salvarArquivo: async () => null,
    gerarPdf: async () => new Uint8Array(),
    reduzirImagem: () => null,
    abrirArquivo: async () => undefined,
    ...partes,
  };
}
