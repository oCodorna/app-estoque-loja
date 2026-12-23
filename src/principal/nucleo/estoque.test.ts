import { beforeEach, describe, expect, it } from 'vitest';
import { criarContextoTeste, criarPeca, type ContextoTeste } from '../../../testes/apoio';
import type { TipoMovimentacao } from '../../compartilhado/dominio';
import { gravarConfig } from './configuracoes';
import { conferirSaldos, estornarMovimentacao, estornarMovimentacoes, movimentar, obterSaldo } from './estoque';

let ctx: ContextoTeste;
beforeEach(() => {
  ctx = criarContextoTeste();
});
const mover = (variacaoId: number, tipo: TipoMovimentacao, quantidade: number, id = 1) =>
  movimentar(ctx, { variacaoId, tipo, quantidade, motivo: 'teste', origem: { tipo: 'condicional', id } });

describe('movimentar', () => {
  it('peça em condicional sai do disponível e continua sendo da loja', () => {
    const p = criarPeca(ctx, { saldo: 5 });
    mover(p, 'condicional_saida', 3);
    expect(obterSaldo(ctx, p)).toEqual({ disponivel: 2, condicional: 3 });
    expect(ctx.banco.valor('SELECT total_da_loja FROM v_variacoes WHERE variacao_id = ?', [p])).toBe(5);
    mover(p, 'condicional_retorno', 1);
    mover(p, 'venda_condicional', 2);
    expect(obterSaldo(ctx, p)).toEqual({ disponivel: 3, condicional: 0 });
  });

  it('não deixa faltar estoque, e diz qual peça', () => {
    const p = criarPeca(ctx, { nome: 'Vestido floral', saldo: 1 });
    expect(() => mover(p, 'venda', 2)).toThrow('Estoque insuficiente de "Vestido floral Azul M": disponível 1, pedido 2.');
    expect(obterSaldo(ctx, p).disponivel).toBe(1);
    gravarConfig(ctx, { 'estoque.permitir_negativo': true });
    mover(p, 'venda', 2);
    expect(obterSaldo(ctx, p).disponivel).toBe(-1);
    expect(() => mover(p, 'venda_condicional', 1)).toThrow(/em condicional/);
  });

  it.each([0, -1, 1.5, Number.NaN])('recusa quantidade %s', (q) => {
    expect(() => mover(criarPeca(ctx), 'entrada', q)).toThrow(/quantidade/);
  });

  it('entrada atualiza o custo da peça; custo igual ao do produto segue o cadastro', () => {
    const p = criarPeca(ctx, { custo: 2000 });
    const entrar = (custo: number) =>
      movimentar(ctx, {
        variacaoId: p,
        tipo: 'entrada',
        quantidade: 1,
        motivo: 'compra',
        origem: { tipo: 'entrada', id: 1 },
        custoUnitarioCentavos: custo,
      });
    const custo = () => ctx.banco.um('SELECT custo_centavos AS c FROM variacoes WHERE id = ?', [p]);
    entrar(2500);
    expect(custo()).toEqual({ c: 2500 });
    entrar(2000);
    expect(custo()).toEqual({ c: null });
  });

  it('uma falha no meio de uma transação maior desfaz tudo', () => {
    const [a, b] = [criarPeca(ctx, { saldo: 5 }), criarPeca(ctx, { saldo: 0 })];
    expect(() =>
      ctx.banco.transacao(() => {
        mover(a, 'venda', 1);
        mover(b, 'venda', 1);
      }),
    ).toThrow();
    expect(obterSaldo(ctx, a).disponivel).toBe(5);
    expect(ctx.banco.valor("SELECT COUNT(*) FROM movimentacoes WHERE tipo = 'venda'")).toBe(0);
  });
});

describe('histórico', () => {
  it('movimentação não pode ser alterada nem apagada', () => {
    criarPeca(ctx, { saldo: 1 });
    expect(() => ctx.banco.executar('UPDATE movimentacoes SET delta_disponivel = 9')).toThrow(/definitivo/);
    expect(() => ctx.banco.executar('DELETE FROM movimentacoes')).toThrow(/histórico/);
  });

  it('estorno desfaz o documento uma vez só', () => {
    const p = criarPeca(ctx, { saldo: 5 });
    mover(p, 'condicional_saida', 2, 8);
    mover(p, 'condicional_saida', 1, 9);
    expect(estornarMovimentacoes(ctx, { tipo: 'condicional', id: 8 }, 'engano')).toBe(1);
    expect(obterSaldo(ctx, p)).toEqual({ disponivel: 4, condicional: 1 });
    expect(estornarMovimentacoes(ctx, { tipo: 'condicional', id: 8 }, 'engano')).toBe(0);
    const id = ctx.banco.valor<number>('SELECT id FROM movimentacoes WHERE origem_id = 8 LIMIT 1');
    expect(() => estornarMovimentacao(ctx, id, 'de novo')).toThrow(/já foi estornada/);
  });
});

describe('saldo guardado', () => {
  it('é igual à soma das movimentações depois de muitas operações', () => {
    const pecas = Array.from({ length: 6 }, () => criarPeca(ctx, { saldo: 20 }));
    const tipos: TipoMovimentacao[] = ['entrada', 'venda', 'condicional_saida', 'condicional_retorno', 'venda_condicional',
      'devolucao', 'ajuste_saida', 'ajuste_entrada', 'balanco_saida', 'balanco_entrada'];
    let x = 7;
    const sorteio = (n: number) => (x = (x * 48271) % 2147483647) % n;
    let feitas = 0;
    for (let i = 0; i < 600; i++) {
      try {
        const id = mover(pecas[sorteio(6)] ?? 1, tipos[sorteio(tipos.length)] ?? 'entrada', 1 + sorteio(4), i);
        feitas += 1;
        if (sorteio(5) === 0) estornarMovimentacao(ctx, id, 'estorno');
      } catch {
        // sem saldo: a operação é recusada inteira
      }
    }
    expect(feitas).toBeGreaterThan(300);
    expect(conferirSaldos(ctx)).toEqual([]);
  });

  it('a conferência acusa saldo mexido por fora', () => {
    const p = criarPeca(ctx, { saldo: 3 });
    ctx.banco.executar('UPDATE saldos SET disponivel = 99 WHERE variacao_id = ?', [p]);
    expect(conferirSaldos(ctx)).toEqual([
      { variacaoId: p, guardado: { disponivel: 99, condicional: 0 }, somado: { disponivel: 3, condicional: 0 } },
    ]);
  });
});
