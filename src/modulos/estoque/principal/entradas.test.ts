import { beforeEach, describe, expect, it } from 'vitest';
import { comCaixaAberto, criarContextoTeste, criarPeca, type ContextoTeste } from '../../../../testes/apoio';
import { registrarPagamento } from '../../../principal/nucleo/caixa';
import { conferirSaldos, movimentar, obterSaldo } from '../../../principal/nucleo/estoque';
import type { EntradaParaSalvar, ParcelaCompra } from '../contrato';
import { desfazerAjuste, listarAjustes, registrarAjuste } from './ajustes';
import { apagarRascunho, cancelarEntrada, concluirEntrada, guardarRascunho, lerEntrada, listarEntradas } from './entradas';
import { salvarFornecedor } from './fornecedores';
import { lerHistorico } from './produtos';

let ctx: ContextoTeste;
let a: number;
let b: number;
beforeEach(() => {
  ctx = criarContextoTeste();
  a = criarPeca(ctx, { nome: 'Camiseta', custo: 2000 });
  b = criarPeca(ctx, { nome: 'Calça', custo: 6000 });
});
const dados = (partes: Partial<EntradaParaSalvar & { parcelas: ParcelaCompra[] }> = {}) => ({
  data: '2026-12-22',
  numeroDocumento: '4521',
  freteCentavos: 1000,
  descontoCentavos: 500,
  itens: [
    { variacaoId: a, quantidade: 3, custoCentavos: 2100 },
    { variacaoId: b, quantidade: 2, custoCentavos: 6000 },
  ],
  parcelas: [],
  ...partes,
});
const custo = (id: number) => ctx.banco.valor<number>('SELECT custo_centavos FROM v_variacoes WHERE variacao_id = ?', [id]);

describe('entrada de mercadoria', () => {
  it('soma no estoque, atualiza o custo e cria as contas', () => {
    const fornecedorId = salvarFornecedor(ctx, { nome: 'Atacado Sol' });
    const total = 3 * 2100 + 2 * 6000 + 1000 - 500;
    const id = concluirEntrada(ctx, dados({
      fornecedorId,
      parcelas: [
        { vencimento: '2027-01-22', valorCentavos: 9400 },
        { vencimento: '2027-02-22', valorCentavos: total - 9400 },
      ],
    }));
    expect(obterSaldo(ctx, a).disponivel).toBe(3);
    expect(custo(a)).toBe(2100);
    const e = lerEntrada(ctx, id);
    expect(e).toMatchObject({ status: 'confirmada', totalCentavos: total, fornecedor: 'Atacado Sol' });
    expect(e.contas.map((c) => c.valorCentavos)).toEqual([9400, total - 9400]);
    expect(listarEntradas(ctx)).toMatchObject([{ id, pecas: 5, totalCentavos: total }]);
    const produtoId = e.itens[0]?.produtoId ?? 0;
    expect(lerHistorico(ctx, { produtoId, limite: 5 }).linhas[0]?.origem).toBe(`Entrada nº ${id} (Atacado Sol)`);
  });

  it('guarda pela metade com as contas a pagar e com desconto maior que a compra; concluir confere e esquece as contas', () => {
    const contas = { vezes: 2, primeiroVencimento: '', parcelas: null };
    const id = guardarRascunho(ctx, dados({ descontoCentavos: 9_000_000, contas }));
    expect(lerEntrada(ctx, id)).toMatchObject({ status: 'rascunho', descontoCentavos: 9_000_000, totalCentavos: 0, contasGuardadas: contas });
    expect(() => concluirEntrada(ctx, dados({ id, descontoCentavos: 9_000_000, contas }))).toThrow(/desconto é maior/);
    concluirEntrada(ctx, dados({ id, contas }));
    expect(lerEntrada(ctx, id)).toMatchObject({ status: 'confirmada', contasGuardadas: null });
  });

  it('recusa sem peça, data futura, peça repetida, parcela que não fecha e desconto maior, sem gravar nada', () => {
    expect(() => concluirEntrada(ctx, dados({ itens: [] }))).toThrow(/pelo menos uma peça/);
    expect(() => concluirEntrada(ctx, dados({ data: '2026-12-24' }))).toThrow(/futuro/);
    const item = { variacaoId: a, quantidade: 1, custoCentavos: 100 };
    expect(() => concluirEntrada(ctx, dados({ itens: [item, item] }))).toThrow(/duas vezes/);
    expect(() => concluirEntrada(ctx, dados({ parcelas: [{ vencimento: '2027-01-01', valorCentavos: 100 }] }))).toThrow(/parcelas somam/);
    expect(() => concluirEntrada(ctx, dados({ descontoCentavos: 9_000_000 }))).toThrow(/desconto é maior/);
    expect(listarEntradas(ctx)).toEqual([]);
    expect(obterSaldo(ctx, a).disponivel).toBe(0);
  });

  it('rascunho não mexe no estoque, pode mudar, ser apagado ou concluído uma vez só', () => {
    const id = guardarRascunho(ctx, dados());
    expect(obterSaldo(ctx, a).disponivel).toBe(0);
    guardarRascunho(ctx, { ...dados(), id, itens: [{ variacaoId: a, quantidade: 7, custoCentavos: 2000 }] });
    expect(lerEntrada(ctx, id).itens).toHaveLength(1);
    concluirEntrada(ctx, { ...dados(), id });
    expect(obterSaldo(ctx, a).disponivel).toBe(3);
    expect(() => concluirEntrada(ctx, { ...dados(), id })).toThrow(/já foi concluída/);
    expect(() => {
      apagarRascunho(ctx, id);
    }).toThrow(/já foi concluída/);
    const outro = guardarRascunho(ctx, dados());
    apagarRascunho(ctx, outro);
    expect(listarEntradas(ctx)).toHaveLength(1);
  });

  it('recusa peça que foi desativada depois do rascunho', () => {
    ctx.banco.executar('UPDATE variacoes SET ativo = 0 WHERE id = ?', [a]);
    expect(() => concluirEntrada(ctx, dados())).toThrow(/está desativada/);
  });

  it('cancelar tira as peças, volta o custo anterior e cancela as contas', () => {
    concluirEntrada(ctx, dados({ itens: [{ variacaoId: a, quantidade: 1, custoCentavos: 1900 }] }));
    const id = concluirEntrada(ctx, dados({
      freteCentavos: 0,
      descontoCentavos: 0,
      parcelas: [{ vencimento: '2027-01-22', valorCentavos: 18300 }],
    }));
    cancelarEntrada(ctx, id, 'Lançada duas vezes');
    expect(obterSaldo(ctx, a).disponivel).toBe(1);
    expect(custo(a)).toBe(1900);
    expect(custo(b)).toBe(6000);
    expect(lerEntrada(ctx, id)).toMatchObject({ status: 'cancelada', motivoCancelamento: 'Lançada duas vezes', contas: [{ status: 'cancelada' }] });
    expect(() => {
      cancelarEntrada(ctx, id, 'de novo');
    }).toThrow('Esta entrada já foi cancelada.');
    expect(conferirSaldos(ctx)).toEqual([]);
  });

  it('cancelar não mexe no custo se já houve compra mais nova', () => {
    const id = concluirEntrada(ctx, dados());
    concluirEntrada(ctx, dados({ itens: [{ variacaoId: a, quantidade: 1, custoCentavos: 2500 }] }));
    cancelarEntrada(ctx, id, 'Erro');
    expect(custo(a)).toBe(2500);
  });

  it('não cancela se a peça já saiu ou se a conta já foi paga', () => {
    const id = concluirEntrada(ctx, dados({ freteCentavos: 0, descontoCentavos: 0, parcelas: [{ vencimento: '2027-01-22', valorCentavos: 18300 }] }));
    movimentar(ctx, { variacaoId: a, tipo: 'ajuste_saida', quantidade: 1, motivo: 'furto', origem: { tipo: 'ajuste', id: null } });
    expect(() => {
      cancelarEntrada(ctx, id, 'Erro');
    }).toThrow(/já saiu da loja/);
    expect(lerEntrada(ctx, id).status).toBe('confirmada');
    expect(obterSaldo(ctx, b).disponivel).toBe(2);

    const conta = lerEntrada(ctx, id).contas[0]?.id ?? 0;
    comCaixaAberto(ctx);
    registrarPagamento(ctx, { documento: { tipo: 'conta_pagar', id: conta }, forma: 'boleto', valorCentavos: -18300 });
    ctx.banco.executar("UPDATE contas_pagar SET status = 'paga', paga_em = ? WHERE id = ?", [ctx.agora(), conta]);
    expect(() => {
      cancelarEntrada(ctx, id, 'Erro');
    }).toThrow(/já tem conta paga/);
  });

  it('não cancela com a conta paga só em parte', () => {
    const id = concluirEntrada(ctx, dados({ freteCentavos: 0, descontoCentavos: 0, parcelas: [{ vencimento: '2027-01-22', valorCentavos: 18300 }] }));
    comCaixaAberto(ctx);
    registrarPagamento(ctx, {
      documento: { tipo: 'conta_pagar', id: lerEntrada(ctx, id).contas[0]?.id ?? 0 },
      forma: 'boleto',
      valorCentavos: -4000,
    });
    expect(() => {
      cancelarEntrada(ctx, id, 'Erro');
    }).toThrow(/Desfaça o pagamento/);
    expect(lerEntrada(ctx, id).status).toBe('confirmada');
  });
});

describe('ajustes', () => {
  it('tira com motivo, soma na correção e pode ser desfeito uma vez', () => {
    registrarAjuste(ctx, { motivo: 'correcao', sentido: 'entrada', itens: [{ variacaoId: a, quantidade: 5 }] });
    expect(registrarAjuste(ctx, { motivo: 'furto', sentido: 'saida', itens: [{ variacaoId: a, quantidade: 2 }] })).toBe(2);
    const [furto] = listarAjustes(ctx, '2026-12-23', '2026-12-23');
    expect(furto).toMatchObject({ motivo: 'Furto', quantidade: -2, custoTotalCentavos: -4000, desfeito: false });
    desfazerAjuste(ctx, furto?.id ?? 0, 'Achei a peça');
    expect(obterSaldo(ctx, a).disponivel).toBe(5);
    expect(listarAjustes(ctx, '2026-12-23', '2026-12-23')[0]?.desfeito).toBe(true);
    expect(() => {
      desfazerAjuste(ctx, furto?.id ?? 0, 'de novo');
    }).toThrow(/já foi estornada/);
    expect(listarAjustes(ctx, '2026-12-01', '2026-12-22')).toEqual([]);
  });

  it('recusa perda que soma, "outro" sem explicação, falta de saldo e desfazer o que não é ajuste', () => {
    const itens = [{ variacaoId: a, quantidade: 1 }];
    expect(() => registrarAjuste(ctx, { motivo: 'perda', sentido: 'entrada', itens })).toThrow(/só pode tirar/);
    expect(() => registrarAjuste(ctx, { motivo: 'outro', sentido: 'saida', itens })).toThrow(/Escreva o que aconteceu/);
    expect(() => registrarAjuste(ctx, { motivo: 'perda', sentido: 'saida', itens: [] })).toThrow(/pelo menos uma peça/);
    movimentar(ctx, { variacaoId: b, tipo: 'saldo_inicial', quantidade: 5, motivo: 'x', origem: { tipo: 'ajuste', id: null } });
    expect(() =>
      registrarAjuste(ctx, { motivo: 'perda', sentido: 'saida', itens: [{ variacaoId: b, quantidade: 1 }, ...itens] }),
    ).toThrow(/Estoque insuficiente/);
    expect(obterSaldo(ctx, b).disponivel).toBe(5);
    concluirEntrada(ctx, dados());
    const entrada = ctx.banco.valor<number>("SELECT MIN(id) FROM movimentacoes WHERE tipo = 'entrada'");
    expect(() => {
      desfazerAjuste(ctx, entrada, 'x');
    }).toThrow('Ajuste não encontrado.');
  });
});
