/** Só para os testes deste módulo: documentos que as telas dos outros módulos gravam, montados com os serviços centrais. */
import { criarPeca, plataformaFalsa, type ContextoTeste } from '../../../../testes/apoio';
import type { SituacaoBackup } from '../../../compartilhado/backup';
import type { FormaPagamento } from '../../../compartilhado/dominio';
import { estornarPagamentos, registrarPagamento } from '../../../principal/nucleo/caixa';
import type { ContextoOperacao } from '../../../principal/nucleo/contexto';
import { estornarMovimentacoes, movimentar } from '../../../principal/nucleo/estoque';
import type { Plataforma } from '../../../principal/plataforma';
import type { Linha, Relatorio } from '../contrato';

export const BACKUP_OK: SituacaoBackup = {
  nivel: 'ok',
  mensagem: null,
  ultimoSucessoEm: '2026-12-23 09:00:00',
  pastaLocal: '/x',
  pastasExtras: [],
  ultimosResultados: [],
};

export function comoOperacao(
  ctx: ContextoTeste,
  partes: { backup?: Partial<SituacaoBackup>; plataforma?: Partial<Plataforma> } = {},
): ContextoOperacao {
  return {
    ...ctx,
    plataforma: plataformaFalsa(partes.plataforma),
    backup: { emManutencao: () => false, situacao: () => ({ ...BACKUP_OK, ...partes.backup }) } as unknown as ContextoOperacao['backup'],
    sistema: { versao: '0', problemaNosDados: () => null },
  };
}

export function cadastro(ctx: ContextoTeste, tabela: 'categorias' | 'marcas' | 'colecoes' | 'fornecedores' | 'vendedores', nome: string): number {
  return ctx.banco.executar(`INSERT INTO ${tabela} (nome, criado_em) VALUES (?, ?)`, [nome, ctx.agora()]).id;
}

export function pecaEm(ctx: ContextoTeste, categoriaId: number, dados: Parameters<typeof criarPeca>[1]): number {
  const peca = criarPeca(ctx, dados);
  ctx.banco.executar('UPDATE produtos SET categoria_id = ? WHERE id = (SELECT produto_id FROM variacoes WHERE id = ?)', [categoriaId, peca]);
  return peca;
}

/** Outra cor ou tamanho do mesmo produto. */
export function outraVariacao(ctx: ContextoTeste, peca: number, tamanhoId: number, corId: number, saldo = 0): number {
  const id = ctx.banco.executar(
    `INSERT INTO variacoes (produto_id, tamanho_id, cor_id, codigo_barras, criado_em)
     SELECT produto_id, ?, ?, codigo_barras || '-' || ? || '-' || ?, ? FROM variacoes WHERE id = ?`,
    [tamanhoId, corId, tamanhoId, corId, ctx.agora(), peca],
  ).id;
  if (saldo > 0) movimentar(ctx, { variacaoId: id, tipo: 'saldo_inicial', quantidade: saldo, motivo: 'Saldo', origem: { tipo: 'ajuste', id: null } });
  return id;
}

export function cancelarVenda(ctx: ContextoTeste, vendaId: number): void {
  ctx.banco.executar("UPDATE vendas SET status = 'cancelada', cancelada_em = ?, motivo_cancelamento = 'Desistiu' WHERE id = ?", [ctx.agora(), vendaId]);
  estornarMovimentacoes(ctx, { tipo: 'venda', id: vendaId }, 'Cancelada');
  estornarPagamentos(ctx, { tipo: 'venda', id: vendaId });
}

/** Devolve peças da primeira linha da venda, pelo valor informado. Com vendaNova, é troca. */
export function devolver(
  ctx: ContextoTeste,
  d: {
    vendaId: number;
    valor: number;
    destino: { vendaNova: number } | { reembolso: FormaPagamento } | { creditoDe: number };
    vendedorId?: number;
  },
): number {
  const item = ctx.banco.um<{ id: number; variacao_id: number; custo: number }>(
    'SELECT id, variacao_id, custo_unitario_centavos AS custo FROM venda_itens WHERE venda_id = ? ORDER BY id LIMIT 1',
    [d.vendaId],
  );
  if (!item) throw new Error('Venda sem itens.');
  const { destino } = d;
  const id = ctx.banco.executar(
    `INSERT INTO devolucoes (venda_id, venda_nova_id, cliente_id, vendedor_id, caixa_id, total_centavos, abatido_venda_centavos,
       reembolsado_centavos, credito_centavos, motivo, criado_em)
     VALUES (?, ?, ?, ?, (SELECT id FROM caixas WHERE status = 'aberto'), ?, ?, ?, ?, 'Não serviu', ?)`,
    [
      d.vendaId,
      'vendaNova' in destino ? destino.vendaNova : null,
      'creditoDe' in destino ? destino.creditoDe : null,
      d.vendedorId ?? null,
      d.valor,
      'vendaNova' in destino ? d.valor : 0,
      'reembolso' in destino ? d.valor : 0,
      'creditoDe' in destino ? d.valor : 0,
      ctx.agora(),
    ],
  ).id;
  ctx.banco.executar(
    `INSERT INTO devolucao_itens (devolucao_id, venda_item_id, variacao_id, quantidade, total_centavos, custo_unitario_centavos)
     VALUES (?, ?, ?, 1, ?, ?)`,
    [id, item.id, item.variacao_id, d.valor, item.custo],
  );
  movimentar(ctx, { variacaoId: item.variacao_id, tipo: 'devolucao', quantidade: 1, motivo: 'Não serviu', origem: { tipo: 'devolucao', id } });
  if ('reembolso' in destino) {
    registrarPagamento(ctx, { documento: { tipo: 'devolucao', id }, forma: destino.reembolso, valorCentavos: -d.valor });
  }
  return id;
}

export const cartao = (r: Relatorio, rotulo: string) => {
  const numero = r.resumo.find((n) => n.rotulo === rotulo);
  if (!numero) throw new Error(`Sem o número "${rotulo}".`);
  return numero.valor;
};
export const linhaDe = (r: Relatorio, coluna: string, valor: string | number): Linha['valores'] => {
  const linha = r.linhas.find((l) => l.valores[coluna] === valor);
  if (!linha) throw new Error(`Sem linha com ${coluna} = ${valor}.`);
  return linha.valores;
};
export const somaDaColuna = (r: Relatorio, coluna: string) => r.linhas.reduce((s, l) => s + Number(l.valores[coluna] ?? 0), 0);
