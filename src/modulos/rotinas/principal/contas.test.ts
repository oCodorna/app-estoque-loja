import { beforeEach, describe, expect, it } from 'vitest';
import { comCaixaAberto, criarContextoTeste, type ContextoTeste } from '../../../../testes/apoio';
import { esperadoNoCaixa } from '../../../principal/nucleo/caixa';
import type { NovaConta, PagamentoConta, VisaoContas } from '../contrato';
import {
  alterarConta,
  cancelarConta,
  criarConta,
  definirFixaAtiva,
  estornarConta,
  gerarFixas,
  listarContas,
  listarFixas,
  obterConta,
  pagarConta,
  resumirContas,
  salvarCategoria,
  salvarFixa,
} from './contas';

let ctx: ContextoTeste;
let n = 0;
const pedido = () => `pedido-${++n}`;
beforeEach(() => {
  ctx = criarContextoTeste();
});
const criar = (dados: Partial<NovaConta> = {}) =>
  criarConta(ctx, { pedido: pedido(), descricao: 'Luz', valorCentavos: 10000, parcelas: 1, primeiroVencimento: '2026-12-28', ...dados });
const uma = (dados: Partial<NovaConta> = {}) => criar(dados)[0] ?? 0;
const pagar = (id: number, dados: Partial<PagamentoConta> = {}) =>
  pagarConta(ctx, { pedido: pedido(), id, valorCentavos: 10000, forma: 'dinheiro', doCaixa: false, ...dados });

describe('contas', () => {
  it('parcelada: a soma fecha e o dia 31 respeita os meses curtos', () => {
    criar({ valorCentavos: 10000, parcelas: 3, primeiroVencimento: '2027-01-31' });
    const contas = listarContas(ctx, 'abertas');
    expect(contas.map((c) => [c.vencimento, c.valorCentavos, c.parcela, c.totalParcelas])).toEqual([
      ['2027-01-31', 3334, 1, 3], ['2027-02-28', 3333, 2, 3], ['2027-03-31', 3333, 3, 3],
    ]);
  });

  it('visões por vencimento e por categoria', () => {
    const agua = salvarCategoria(ctx, 'Água');
    criar({ descricao: 'atrasada', primeiroVencimento: '2026-12-22', categoriaId: agua });
    criar({ descricao: 'hoje', primeiroVencimento: '2026-12-23' });
    criar({ descricao: 'sexto dia', primeiroVencimento: '2026-12-29' });
    criar({ descricao: 'fim do mês', primeiroVencimento: '2026-12-31' });
    criar({ descricao: 'janeiro', primeiroVencimento: '2027-01-02', categoriaId: agua });
    const ver = (v: VisaoContas) => listarContas(ctx, v).map((c) => c.descricao);
    expect(ver('atrasadas')).toEqual(['atrasada']);
    expect(ver('semana')).toEqual(['hoje', 'sexto dia']);
    expect(ver('mes')).toEqual(['atrasada', 'hoje', 'sexto dia', 'fim do mês']);
    expect(listarContas(ctx, 'abertas', agua)).toHaveLength(2);
    expect(resumirContas(ctx)).toMatchObject({
      atrasadas: { quantidade: 1, totalCentavos: 10000 },
      abertas: { quantidade: 5, totalCentavos: 50000 },
      porCategoria: [{ nome: 'Sem categoria', totalCentavos: 30000 }, { nome: 'Água', totalCentavos: 20000 }],
    });
    expect(salvarCategoria(ctx, 'AGUA')).toBe(agua);
  });

  it('paga em partes, com juros e desconto, do caixa e de fora, e o estorno volta tudo', () => {
    const caixa = comCaixaAberto(ctx, 5000);
    const id = uma();
    pagar(id, { valorCentavos: 4000, doCaixa: true });
    expect(obterConta(ctx, id)).toMatchObject({ status: 'aberta', pagoCentavos: 4000, abertoCentavos: 6000 });
    expect(esperadoNoCaixa(ctx, caixa).dinheiro).toBe(1000);
    pagar(id, { valorCentavos: 6200, jurosCentavos: 300, descontoCentavos: 100, forma: 'pix' });
    expect(obterConta(ctx, id)).toMatchObject({ status: 'paga', pagoCentavos: 10200, abertoCentavos: 0 });
    expect(esperadoNoCaixa(ctx, caixa)).toEqual({ dinheiro: 1000 });
    expect(() => pagar(id)).toThrow(/já foi paga/);
    estornarConta(ctx, id);
    expect(obterConta(ctx, id)).toMatchObject({ status: 'aberta', pagoCentavos: 0, abertoCentavos: 10000, jurosCentavos: 0 });
    expect(obterConta(ctx, id).pagamentos).toHaveLength(4);
    expect(esperadoNoCaixa(ctx, caixa)).toEqual({ dinheiro: 5000 });
    expect(() => { estornarConta(ctx, id); }).toThrow(/não tem pagamento/);
    pagar(id);
    expect(obterConta(ctx, id).status).toBe('paga');
  });

  it('clique duplo paga e cria uma vez só', () => {
    const id = uma();
    pagar(id, { pedido: 'pagar-uma-vez', valorCentavos: 3000 });
    pagar(id, { pedido: 'pagar-uma-vez', valorCentavos: 3000 });
    expect(obterConta(ctx, id).pagoCentavos).toBe(3000);
    expect(criar({ pedido: 'criar-uma-vez' })).toEqual(criar({ pedido: 'criar-uma-vez' }));
    expect(listarContas(ctx, 'abertas')).toHaveLength(2);
  });

  it('recusa valor maior, desconto total, caixa fechado e falta de dinheiro no caixa', () => {
    const id = uma();
    expect(() => pagar(id, { valorCentavos: 10001 })).toThrow(/passa do que falta/);
    expect(() => pagar(id, { valorCentavos: 1, descontoCentavos: 10000 })).toThrow(/desconto precisa ser menor/);
    expect(() => pagar(id, { doCaixa: true })).toThrow(/caixa está fechado/);
    comCaixaAberto(ctx, 9999);
    expect(() => pagar(id, { doCaixa: true })).toThrow(/Não há esse valor em dinheiro/);
    expect(obterConta(ctx, id)).toMatchObject({ pagoCentavos: 0, status: 'aberta' });
  });

  it('altera e cancela só sem pagamento', () => {
    const id = uma();
    const mudar = (valorCentavos: number) => { alterarConta(ctx, { id, descricao: 'Luz dez', valorCentavos, vencimento: '2026-12-30' }); };
    mudar(12000);
    pagar(id, { valorCentavos: 1000 });
    expect(() => { mudar(9000); }).toThrow(/já tem pagamento/);
    mudar(12000);
    expect(() => { cancelarConta(ctx, id, 'Engano'); }).toThrow(/já tem pagamento/);
    estornarConta(ctx, id);
    cancelarConta(ctx, id, 'Engano');
    expect(listarContas(ctx, 'canceladas')).toHaveLength(1);
    expect(() => { mudar(1); }).toThrow(/já foi cancelada/);
  });
});

describe('despesas fixas', () => {
  const fixa = (dados = {}) =>
    salvarFixa(ctx, { pedido: pedido(), descricao: 'Aluguel', valorCentavos: 180000, diaVencimento: 31, ...dados });
  const vencimentos = (v: VisaoContas = 'abertas') => listarContas(ctx, v).map((c) => c.vencimento);

  it('gera este mês e o próximo, sem duplicar, e recupera meses sem abrir o programa', () => {
    fixa();
    expect(vencimentos()).toEqual(['2026-12-31', '2027-01-31']);
    expect(gerarFixas(ctx)).toBe(0);
    ctx.irPara('2027-04-10 08:00:00');
    expect(gerarFixas(ctx)).toBe(4);
    expect(gerarFixas(ctx)).toBe(0);
    expect(vencimentos()).toEqual(['2026-12-31', '2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31']);
  });

  it('conta do mês cancelada ou paga não volta', () => {
    fixa({ comecarNoProximoMes: true });
    const [conta] = listarContas(ctx, 'abertas');
    expect(conta?.vencimento).toBe('2027-01-31');
    cancelarConta(ctx, conta?.id ?? 0, 'Dono liberou');
    expect(gerarFixas(ctx)).toBe(0);
    expect(vencimentos()).toEqual([]);
  });

  it('mudar a despesa muda só as contas por vencer que não foram mexidas', () => {
    const id = fixa({ diaVencimento: 10 });
    expect(vencimentos()).toEqual(['2026-12-10', '2027-01-10']);
    salvarFixa(ctx, { pedido: pedido(), id, descricao: 'Aluguel novo', valorCentavos: 200000, diaVencimento: 15 });
    expect(listarContas(ctx, 'abertas').map((c) => [c.descricao, c.vencimento, c.valorCentavos])).toEqual([
      ['Aluguel', '2026-12-10', 180000], ['Aluguel novo', '2027-01-15', 200000],
    ]);
  });

  it('N3: alterada enquanto parada, volta com os dados novos; o que foi ajustado à mão fica', () => {
    const id = fixa({ diaVencimento: 5 });
    const mudar = (valorCentavos: number) => {
      definirFixaAtiva(ctx, id, false);
      salvarFixa(ctx, { pedido: pedido(), id, descricao: 'Aluguel novo', valorCentavos, diaVencimento: 10 });
      definirFixaAtiva(ctx, id, true);
      return listarContas(ctx, 'abertas').find((c) => c.vencimento.startsWith('2027-01'));
    };
    const conta = mudar(200000);
    expect(conta).toMatchObject({ descricao: 'Aluguel novo', vencimento: '2027-01-10', valorCentavos: 200000 });
    ctx.banco.executar('UPDATE contas_pagar SET valor_centavos = 150000 WHERE id = ?', [conta?.id ?? 0]);
    expect(mudar(220000)?.valorCentavos).toBe(150000);
  });

  it.each([['parada e retomada', true], ['sem parar', false]])('conta com pagamento desfeito acompanha a despesa: %s', (_nome, parar) => {
    const id = fixa({ diaVencimento: 5 });
    const conta = () => listarContas(ctx, 'abertas').find((c) => c.vencimento.startsWith('2027-01'));
    const contaId = conta()?.id ?? 0;
    pagarConta(ctx, { pedido: pedido(), id: contaId, valorCentavos: 180000, forma: 'pix', doCaixa: false });
    estornarConta(ctx, contaId);
    const categoriaId = salvarCategoria(ctx, 'Loja');
    if (parar) definirFixaAtiva(ctx, id, false);
    salvarFixa(ctx, { pedido: pedido(), id, descricao: 'Aluguel novo', valorCentavos: 200000, diaVencimento: 10, categoriaId });
    if (parar) definirFixaAtiva(ctx, id, true);
    expect(conta()).toMatchObject({ id: contaId, descricao: 'Aluguel novo', vencimento: '2027-01-10', valorCentavos: 200000, categoriaId });
  });

  it('conta paga em parte continua sem acompanhar', () => {
    const id = fixa({ diaVencimento: 5 });
    const conta = () => listarContas(ctx, 'abertas').find((c) => c.vencimento.startsWith('2027-01'));
    pagarConta(ctx, { pedido: pedido(), id: conta()?.id ?? 0, valorCentavos: 1000, forma: 'pix', doCaixa: false });
    fixa({ id, valorCentavos: 200000, diaVencimento: 5 });
    expect(conta()?.valorCentavos).toBe(180000);
  });

  it('desativar tira a do mês que vem; reativar traz de volta sem criar os meses parados', () => {
    const id = fixa();
    definirFixaAtiva(ctx, id, false);
    expect(vencimentos()).toEqual(['2026-12-31']);
    definirFixaAtiva(ctx, id, true);
    expect(vencimentos()).toEqual(['2026-12-31', '2027-01-31']);
    definirFixaAtiva(ctx, id, false);
    ctx.irPara('2027-06-01 08:00:00');
    expect(gerarFixas(ctx)).toBe(0);
    definirFixaAtiva(ctx, id, true);
    expect(vencimentos()).toEqual(['2026-12-31', '2027-06-30', '2027-07-31']);
    expect(listarFixas(ctx)).toMatchObject([{ descricao: 'Aluguel', ativa: true }]);
  });
});
