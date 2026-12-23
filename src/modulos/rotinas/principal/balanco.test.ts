import { beforeEach, describe, expect, it } from 'vitest';
import { comCaixaAberto, criarCliente, criarContextoTeste, criarPeca, type ContextoTeste } from '../../../../testes/apoio';
import { conferirSaldos, movimentar, obterSaldo } from '../../../principal/nucleo/estoque';
import { registrarVenda } from '../../../principal/nucleo/vendas';
import {
  aplicarBalanco,
  apagarContagem,
  cancelarBalanco,
  contarCodigo,
  criarBalanco,
  definirQuantidade,
  htmlRelatorio,
  listarBalancos,
  obterBalanco,
  revisarBalanco,
} from './balanco';
import { criarCondicional } from './condicional';

let ctx: ContextoTeste;
let blusa: number;
let saia: number;
let id: number;
const codigo = (v: number) => ctx.banco.valor<string>('SELECT codigo_barras FROM variacoes WHERE id = ?', [v]);
const contar = (v: number, vezes = 1) => {
  for (let i = 0; i < vezes; i++) contarCodigo(ctx, id, codigo(v));
};
const vender = (variacaoId: number, quantidade = 1) =>
  registrarVenda(ctx, { itens: [{ variacaoId, quantidade }], pagamentos: [{ forma: 'pix', valorCentavos: 5000 * quantidade }] });
const aplicar = (naoContadas: 'manter' | 'zerar' = 'manter') => {
  aplicarBalanco(ctx, { id, naoContadas, conferencia: revisarBalanco(ctx, id).conferencia });
};
const disponivel = (v: number) => obterSaldo(ctx, v).disponivel;

beforeEach(() => {
  ctx = criarContextoTeste();
  comCaixaAberto(ctx);
  blusa = criarPeca(ctx, { nome: 'Blusa', custo: 2000, preco: 5000, saldo: 5 });
  saia = criarPeca(ctx, { nome: 'Saia', custo: 3000, preco: 5000, saldo: 3 });
  id = criarBalanco(ctx, {});
});

describe('contagem', () => {
  it('leitor soma peça a peça, digitar substitui, e dá para continuar outro dia', () => {
    contar(blusa, 2);
    ctx.irPara('2026-12-26 09:00:00');
    contar(blusa);
    expect(obterBalanco(ctx, id)).toMatchObject({ pecasContadas: 3, modelosContados: 1, naoContados: 1 });
    expect(definirQuantidade(ctx, id, blusa, 5)).toMatchObject({ quantidade: 5, recontar: false });
    apagarContagem(ctx, id, blusa);
    expect(obterBalanco(ctx, id).naoContados).toBe(2);
  });

  it('recusa código que não existe, peça fora do filtro e segundo balanço ao mesmo tempo', () => {
    expect(() => contarCodigo(ctx, id, '000')).toThrow(/não está cadastrado/);
    expect(() => criarBalanco(ctx, {})).toThrow(/Já existe um balanço/);
    cancelarBalanco(ctx, id);
    expect(() => { contar(blusa); }).toThrow(/já foi cancelado/);
    const categoria = ctx.banco.executar("INSERT INTO categorias (nome, criado_em) VALUES ('Saias', 'x')").id;
    ctx.banco.executar("UPDATE produtos SET categoria_id = ? WHERE nome = 'Saia'", [categoria]);
    id = criarBalanco(ctx, { categoriaId: categoria });
    expect(() => { contar(blusa); }).toThrow(/não faz parte deste balanço/);
    contar(saia, 3);
    expect(revisarBalanco(ctx, id)).toMatchObject({ descricao: 'Saias', diferencas: [], certas: 1, naoContadas: [] });
  });
});

describe('vendas durante o balanço', () => {
  it('venda depois de contar não vira diferença', () => {
    contar(blusa, 5);
    vender(blusa, 2);
    aplicar();
    expect(disponivel(blusa)).toBe(3);
  });

  it('venda antes de contar não vira diferença', () => {
    vender(blusa, 2);
    contar(blusa, 3);
    aplicar();
    expect(disponivel(blusa)).toBe(3);
  });

  it('falta de verdade continua certa mesmo com venda depois', () => {
    contar(blusa, 4);
    vender(blusa, 2);
    aplicar();
    expect(disponivel(blusa)).toBe(2);
  });

  it('venda no meio da contagem da mesma peça pede para contar de novo e não acerta sozinha', () => {
    contar(blusa, 2);
    vender(blusa);
    contar(blusa, 2);
    expect(revisarBalanco(ctx, id)).toMatchObject({ diferencas: [], recontar: [{ variacaoId: blusa }] });
    definirQuantidade(ctx, id, blusa, 4);
    expect(revisarBalanco(ctx, id)).toMatchObject({ diferencas: [], recontar: [], certas: 1 });
  });

  it('terminar sem recontar deixa o estoque da peça como está', () => {
    contar(blusa, 2);
    vender(blusa);
    contar(blusa);
    aplicar('zerar');
    expect(disponivel(blusa)).toBe(4);
    expect(revisarBalanco(ctx, id).recontar).toMatchObject([{ variacaoId: blusa, contada: 3 }]);
  });

  it('venda de peça que a contagem não achou pede para contar de novo', () => {
    contar(blusa, 1);
    vender(blusa, 3);
    expect(revisarBalanco(ctx, id)).toMatchObject({ diferencas: [], recontar: [{ variacaoId: blusa }] });
  });
});

describe('condicional', () => {
  it('peça com o cliente fica fora da conta', () => {
    criarCondicional(ctx, { pedido: 'condicional-1', clienteId: criarCliente(ctx), retornoPrevisto: '2026-12-26', itens: [{ variacaoId: blusa, quantidade: 2 }] });
    contar(blusa, 3);
    aplicar();
    expect(obterSaldo(ctx, blusa)).toEqual({ disponivel: 3, condicional: 2 });
  });
});

describe('revisão e aplicação', () => {
  it('mostra valor, trata o não contado à parte, aplica uma vez só', () => {
    contar(blusa, 3);
    const revisao = revisarBalanco(ctx, id);
    expect(revisao).toMatchObject({
      diferencas: [{ variacaoId: blusa, sistema: 5, contada: 3, diferenca: -2 }],
      naoContadas: [{ variacaoId: saia, sistema: 3, diferenca: -3 }],
      falta: { pecas: 2, custoCentavos: 4000, vendaCentavos: 10000 },
      sobra: { pecas: 0 },
    });
    aplicar('manter');
    expect([disponivel(blusa), disponivel(saia)]).toEqual([3, 3]);
    expect(() => { aplicar(); }).toThrow(/já foi concluído/);
    expect(disponivel(blusa)).toBe(3);
    expect(conferirSaldos(ctx)).toEqual([]);
    expect(revisarBalanco(ctx, id)).toMatchObject({ falta: { pecas: 2, custoCentavos: 4000 }, naoContadas: [{ variacaoId: saia }], zerouNaoContadas: false });
    expect(listarBalancos(ctx)).toMatchObject([{ status: 'concluido', pecasContadas: 3 }]);
  });

  it('zerar o não contado, e o resultado não muda depois', () => {
    contar(blusa, 6);
    aplicar('zerar');
    expect([disponivel(blusa), disponivel(saia)]).toEqual([6, 0]);
    ctx.banco.executar('UPDATE produtos SET custo_centavos = 1');
    vender(blusa);
    expect(revisarBalanco(ctx, id)).toMatchObject({
      diferencas: [{ variacaoId: blusa, diferenca: 1 }],
      naoContadas: [{ variacaoId: saia, diferenca: -3 }],
      sobra: { pecas: 1, custoCentavos: 2000 },
      falta: { pecas: 3, custoCentavos: 9000 },
      certas: 0,
    });
  });

  it('se algo mudou depois da revisão, pede para conferir de novo', () => {
    contar(blusa, 3);
    const { conferencia } = revisarBalanco(ctx, id);
    movimentar(ctx, { variacaoId: saia, tipo: 'ajuste_saida', quantidade: 1, motivo: 'furto', origem: { tipo: 'ajuste', id: null } });
    expect(() => { aplicarBalanco(ctx, { id, naoContadas: 'zerar', conferencia }); }).toThrow(/Confira as diferenças de novo/);
    expect(disponivel(blusa)).toBe(5);
  });

  it('não termina balanço sem nenhuma contagem', () => {
    expect(() => { aplicar('zerar'); }).toThrow(/Nenhuma peça foi contada/);
    expect(disponivel(blusa)).toBe(5);
  });

  it('relatório em andamento e concluído', () => {
    contar(blusa, 3);
    expect(htmlRelatorio(ctx, id)).toMatch(/ainda não foi acertado[\s\S]*Blusa Azul M[\s\S]*-2[\s\S]*Não contadas/);
    aplicar();
    expect(htmlRelatorio(ctx, id)).toMatch(/estoque foi acertado/);
  });
});
