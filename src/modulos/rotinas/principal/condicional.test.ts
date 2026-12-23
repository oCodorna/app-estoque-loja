import { beforeEach, describe, expect, it } from 'vitest';
import { comCaixaAberto, criarCliente, criarContextoTeste, criarPeca, type ContextoTeste } from '../../../../testes/apoio';
import { esperadoNoCaixa } from '../../../principal/nucleo/caixa';
import { gravarConfig } from '../../../principal/nucleo/configuracoes';
import { dividaDoCliente } from '../../../principal/nucleo/crediario';
import { conferirSaldos, obterSaldo } from '../../../principal/nucleo/estoque';
import type { AcertoCondicional } from '../contrato';
import {
  acertarCondicional,
  cancelarCondicional,
  criarCondicional,
  htmlComprovante,
  listarCondicionais,
  mudarPrazo,
  obterCondicional,
} from './condicional';

let ctx: ContextoTeste;
let cliente: number;
let blusa: number;
let saia: number;
let caixa: number;
let id: number;
let n = 0;
const pedido = () => `pedido-${++n}`;
const item = (variacaoId: number) => obterCondicional(ctx, id).itens.find((i) => i.variacaoId === variacaoId)?.id ?? 0;
const acertar = (dados: Partial<AcertoCondicional>) =>
  acertarCondicional(ctx, { pedido: pedido(), id, itens: [], pagamentos: [], ...dados });
const totalDaLoja = () => ctx.banco.valor<number>('SELECT SUM(total_da_loja) FROM v_variacoes');

beforeEach(() => {
  ctx = criarContextoTeste();
  cliente = criarCliente(ctx, 'Ana <b>');
  caixa = comCaixaAberto(ctx, 0);
  blusa = criarPeca(ctx, { nome: 'Blusa', preco: 5000, saldo: 3 });
  saia = criarPeca(ctx, { nome: 'Saia', preco: 8000, saldo: 1 });
  id = criarCondicional(ctx, {
    pedido: pedido(),
    clienteId: cliente,
    retornoPrevisto: '2026-12-26',
    itens: [{ variacaoId: blusa, quantidade: 1 }, { variacaoId: saia, quantidade: 1 }, { variacaoId: blusa, quantidade: 1 }],
  });
});

describe('saída', () => {
  it('tira do disponível, põe em condicional e o total da loja não muda', () => {
    expect(obterSaldo(ctx, blusa)).toEqual({ disponivel: 1, condicional: 2 });
    expect(totalDaLoja()).toBe(4);
    expect(obterCondicional(ctx, id)).toMatchObject({ pecas: 3, pecasPendentes: 3, valorPendenteCentavos: 18000, status: 'aberta' });
    expect(obterCondicional(ctx, id).itens).toHaveLength(2);
  });

  it('clique duplo não grava duas vezes', () => {
    const dados = { pedido: 'mesmo-pedido', clienteId: cliente, retornoPrevisto: '2026-12-26', itens: [{ variacaoId: blusa, quantidade: 1 }] };
    const primeira = criarCondicional(ctx, dados);
    expect(criarCondicional(ctx, dados)).toBe(primeira);
    expect(obterSaldo(ctx, blusa)).toEqual({ disponivel: 0, condicional: 3 });
  });

  it.each([
    ['sem estoque', { itens: [{ variacaoId: 0, quantidade: 9 }] }, /Estoque insuficiente/],
    ['prazo no passado', { retornoPrevisto: '2026-12-22' }, /hoje em diante/],
    ['sem peça', { itens: [] }, /pelo menos uma peça/],
    ['cliente que não existe', { clienteId: 999 }, /Escolha o cliente/],
  ])('recusa %s e não grava nada', (_nome, mudanca, mensagem) => {
    const base = { pedido: pedido(), clienteId: cliente, retornoPrevisto: '2026-12-26', itens: [{ variacaoId: blusa, quantidade: 1 }] };
    const dados = { ...base, ...mudanca };
    dados.itens = dados.itens.map((i) => ({ ...i, variacaoId: i.variacaoId || blusa }));
    expect(() => criarCondicional(ctx, dados)).toThrow(mensagem);
    expect(listarCondicionais(ctx, 'todas')).toHaveLength(1);
    expect(obterSaldo(ctx, blusa)).toEqual({ disponivel: 1, condicional: 2 });
  });

  it('mostra atrasadas primeiro, com os dias', () => {
    ctx.irPara('2026-12-29 09:00:00');
    criarCondicional(ctx, { pedido: pedido(), clienteId: cliente, retornoPrevisto: '2027-01-02', itens: [{ variacaoId: blusa, quantidade: 1 }] });
    expect(listarCondicionais(ctx, 'abertas').map((c) => c.diasAtraso)).toEqual([3, 0]);
    mudarPrazo(ctx, id, '2027-01-05');
    expect(listarCondicionais(ctx, 'abertas').map((c) => c.id)).toEqual([id + 1, id]);
    expect(() => { mudarPrazo(ctx, id, '2026-12-28'); }).toThrow(/hoje em diante/);
  });
});

describe('acerto', () => {
  it('parcial e depois total: devolvida volta, vendida sai, preço é o combinado e o estoque fecha a cada passo', () => {
    ctx.banco.executar('UPDATE produtos SET preco_centavos = 99900');
    const r = acertar({
      itens: [{ itemId: item(blusa), devolver: 1, vender: 1 }],
      descontoCentavos: 500,
      pagamentos: [{ forma: 'dinheiro', valorCentavos: 4500, entregueCentavos: 5000 }],
      novoRetorno: '2026-12-30',
    });
    expect(r).toMatchObject({ totalCentavos: 4500, trocoCentavos: 500, encerrada: false });
    expect(obterSaldo(ctx, blusa)).toEqual({ disponivel: 2, condicional: 0 });
    expect(totalDaLoja()).toBe(3);
    expect(conferirSaldos(ctx)).toEqual([]);
    expect(obterCondicional(ctx, id)).toMatchObject({ status: 'aberta', pecasPendentes: 1, retornoPrevisto: '2026-12-30' });

    expect(acertar({ itens: [{ itemId: item(saia), devolver: 1, vender: 0 }] })).toMatchObject({ vendaId: null, encerrada: true });
    expect(obterSaldo(ctx, saia)).toEqual({ disponivel: 1, condicional: 0 });
    expect(totalDaLoja()).toBe(3);
    expect(conferirSaldos(ctx)).toEqual([]);
    expect(esperadoNoCaixa(ctx, caixa).dinheiro).toBe(4500);
    expect(() => acertar({ itens: [{ itemId: item(saia), devolver: 1, vender: 0 }] })).toThrow(/já foi encerrada/);
  });

  it('só devolver não exige caixa aberto', () => {
    ctx.banco.executar("UPDATE caixas SET status = 'fechado', fechado_em = ?", [ctx.agora()]);
    acertar({ itens: [{ itemId: item(saia), devolver: 1, vender: 0 }] });
    expect(() => acertar({ itens: [{ itemId: item(blusa), devolver: 0, vender: 1 }], pagamentos: [{ forma: 'pix', valorCentavos: 5000 }] })).toThrow(/caixa está fechado/);
  });

  it('clique duplo no acerto vende uma vez só', () => {
    const dados: AcertoCondicional = {
      pedido: 'acerto-repetido', id,
      itens: [{ itemId: item(blusa), devolver: 0, vender: 1 }],
      pagamentos: [{ forma: 'pix', valorCentavos: 5000 }],
    };
    const primeiro = acertarCondicional(ctx, dados);
    expect(acertarCondicional(ctx, dados)).toEqual(primeiro);
    expect(ctx.banco.valor('SELECT COUNT(*) FROM vendas')).toBe(1);
    expect(obterSaldo(ctx, blusa)).toEqual({ disponivel: 1, condicional: 1 });
  });

  it('fiado cria parcelas e respeita limite e máximo de parcelas', () => {
    ctx.banco.executar('UPDATE clientes SET limite_fiado_centavos = 1000');
    const vender = (fiado: AcertoCondicional['fiado']) =>
      acertar({ itens: [{ itemId: item(blusa), devolver: 0, vender: 1 }], pagamentos: [{ forma: 'crediario', valorCentavos: 5000 }], fiado });
    expect(() => vender({ parcelas: 7, primeiroVencimento: '2027-01-31' })).toThrow(/até 6 parcelas/);
    expect(() => vender({ parcelas: 2, primeiroVencimento: '2027-01-31' })).toThrow(/limite de fiado/);
    vender({ parcelas: 2, primeiroVencimento: '2027-01-31', ignorarLimite: true });
    expect(dividaDoCliente(ctx, cliente)).toBe(5000);
  });

  it('erro no pagamento desfaz também as devoluções', () => {
    const tentar = () =>
      acertar({
        itens: [{ itemId: item(saia), devolver: 1, vender: 0 }, { itemId: item(blusa), devolver: 0, vender: 1 }],
        pagamentos: [{ forma: 'pix', valorCentavos: 1 }],
      });
    expect(tentar).toThrow(/soma dos pagamentos/);
    expect(obterSaldo(ctx, saia)).toEqual({ disponivel: 0, condicional: 1 });
  });

  it('recusa quantidade maior que a pendente, peça de outra condicional e acerto vazio', () => {
    expect(() => acertar({ itens: [{ itemId: item(blusa), devolver: 2, vender: 1 }] })).toThrow(/está com 2 e foram informadas 3/);
    expect(() => acertar({ itens: [{ itemId: 999, devolver: 1, vender: 0 }] })).toThrow(/não é desta condicional/);
    expect(() => acertar({ itens: [{ itemId: item(blusa), devolver: 0, vender: 0 }] })).toThrow(/Diga o que voltou/);
    // O mesmo item repetido não passa do que está com o cliente.
    const repetido = { itemId: item(blusa), devolver: 2, vender: 0 };
    expect(() => acertar({ itens: [repetido, repetido] })).toThrow(/não tem 2 peça/);
    expect(obterSaldo(ctx, blusa)).toEqual({ disponivel: 1, condicional: 2 });
  });
});

it('achado 14: acerto no fiado recusa primeiro vencimento no passado, e não grava nada', () => {
  const vender = (primeiroVencimento: string) =>
    acertar({
      itens: [{ itemId: item(blusa), devolver: 0, vender: 1 }],
      pagamentos: [{ forma: 'crediario', valorCentavos: 5000 }],
      fiado: { parcelas: 1, primeiroVencimento },
    });
  for (const dia of ['2016-12-26', '2026-12-22']) expect(() => vender(dia)).toThrow(/primeiro vencimento/);
  expect(dividaDoCliente(ctx, cliente)).toBe(0);
  vender('2026-12-23');
  expect(dividaDoCliente(ctx, cliente)).toBe(5000);
});

describe('cancelamento e comprovante', () => {
  it('cancelar traz tudo de volta, uma vez só', () => {
    acertar({ itens: [{ itemId: item(blusa), devolver: 1, vender: 0 }] });
    cancelarCondicional(ctx, id);
    expect(obterSaldo(ctx, blusa)).toEqual({ disponivel: 3, condicional: 0 });
    expect(obterSaldo(ctx, saia)).toEqual({ disponivel: 1, condicional: 0 });
    expect(conferirSaldos(ctx)).toEqual([]);
    expect(() => { cancelarCondicional(ctx, id); }).toThrow(/já foi cancelada/);
  });

  it('não cancela depois de vender', () => {
    acertar({ itens: [{ itemId: item(blusa), devolver: 0, vender: 1 }], pagamentos: [{ forma: 'pix', valorCentavos: 5000 }] });
    expect(() => { cancelarCondicional(ctx, id); }).toThrow(/Já houve venda/);
  });

  it('comprovante traz loja, peças, prazo e assinatura, com texto escapado', () => {
    gravarConfig(ctx, { 'loja.nome': 'Loja & Cia' });
    const html = htmlComprovante(ctx, id);
    for (const texto of ['Loja &amp; Cia', 'Ana &lt;b&gt;', '26/12/2026', 'Blusa Azul M', 'assinatura']) expect(html).toContain(texto);
    expect(html).not.toContain('Ana <b>');
  });
});
