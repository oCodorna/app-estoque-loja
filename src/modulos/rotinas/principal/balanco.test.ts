import { beforeEach, describe, expect, it } from 'vitest';
import { comCaixaAberto, criarCliente, criarContextoTeste, criarPeca, type ContextoTeste } from '../../../../testes/apoio';
import { gravarConfig } from '../../../principal/nucleo/configuracoes';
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
import { pecaPorCodigo } from '../../comum/principal/servico';
import { concluirEntrada } from '../../estoque/principal/entradas';
import { cancelarVenda, obterVenda } from '../../vendas/principal/feitas';
import { registrarTroca } from '../../vendas/principal/trocas';
import { cancelarCondicional, criarCondicional } from './condicional';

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
  it('venda antes de contar não vira diferença', () => {
    vender(blusa, 2);
    contar(blusa, 3);
    aplicar();
    expect(disponivel(blusa)).toBe(3);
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

describe('estoque que muda depois da última leitura', () => {
  const casos: [string, () => void][] = [
    ['venda', () => { vender(blusa); }],
    ['venda cancelada', () => { cancelarVenda(ctx, { vendaId: vender(blusa).vendaId, motivo: 'Desistiu' }); }],
    ['troca', () => { trocar(saiaVendida, blusa); }],
    ['peça devolvida na troca', () => { trocar(blusaVendida, saia); }],
    ['entrada', () => { concluirEntrada(ctx, { data: '2026-12-23', freteCentavos: 0, descontoCentavos: 0, itens: [{ variacaoId: blusa, quantidade: 2, custoCentavos: 2000 }], parcelas: [] }); }],
    ['saída em condicional', () => { levar(); }],
    ['volta de condicional', () => { cancelarCondicional(ctx, foraDaLoja); }],
  ];
  let saiaVendida: number;
  let blusaVendida: number;
  let foraDaLoja: number;
  const levar = () =>
    criarCondicional(ctx, {
      pedido: `condicional-${ctx.banco.valor<number>('SELECT COUNT(*) FROM condicionais')}`,
      clienteId: criarCliente(ctx), retornoPrevisto: '2026-12-26', itens: [{ variacaoId: blusa, quantidade: 1 }],
    });
  const trocar = (vendaId: number, nova: number) =>
    registrarTroca(ctx, {
      chave: 'troca-do-balanco', vendaId,
      itens: obterVenda(ctx, vendaId).itens.map((i) => ({ vendaItemId: i.id, quantidade: 1, comDefeito: false })),
      motivo: 'Tamanho', novas: [{ variacaoId: nova, quantidade: 1 }], manterValorPago: false, pagamentos: [], diferencaCentavos: 0,
    });
  beforeEach(() => {
    // Tudo isto é de antes do balanço: não pode pedir recontagem.
    cancelarBalanco(ctx, id);
    saiaVendida = vender(saia).vendaId;
    blusaVendida = vender(blusa).vendaId;
    foraDaLoja = levar();
    id = criarBalanco(ctx, {});
  });

  it.each(casos)('%s com a peça já lida: vai para recontagem e o estoque não é mexido', (_nome, mexer) => {
    contar(blusa, 2);
    mexer();
    const antes = disponivel(blusa);
    expect(obterBalanco(ctx, id).contagens).toMatchObject([{ variacaoId: blusa, recontar: true }]);
    expect(revisarBalanco(ctx, id).recontar.map((l) => l.variacaoId)).toContain(blusa);
    aplicar('zerar');
    expect(disponivel(blusa)).toBe(antes);
    expect(conferirSaldos(ctx)).toEqual([]);
  });

  it.each(casos)('%s com a peça ainda não lida: "zerar" não tira o que existe', (_nome, mexer) => {
    const outra = criarPeca(ctx, { nome: 'Lenço', saldo: 1 });
    contar(outra);
    mexer();
    const antes = disponivel(blusa);
    expect(revisarBalanco(ctx, id).recontar).toContainEqual(expect.objectContaining({ variacaoId: blusa, contada: 0 }));
    aplicar('zerar');
    expect(disponivel(blusa)).toBe(antes);
  });

  it('achado 2: há 2, conta 1, vende a outra: sobra 1 na loja, não 0', () => {
    const p = criarPeca(ctx, { preco: 5000, saldo: 2 });
    contar(p);
    vender(p);
    aplicar();
    expect(disponivel(p)).toBe(1);
  });

  it('contar de novo resolve, digitando ou apagando e lendo outra vez', () => {
    contar(blusa, 1);
    vender(blusa); // sobram 2
    definirQuantidade(ctx, id, blusa, 1);
    expect(revisarBalanco(ctx, id)).toMatchObject({ recontar: [], diferencas: [{ variacaoId: blusa, diferenca: -1 }] });
    vender(blusa);
    apagarContagem(ctx, id, blusa);
    contar(blusa);
    expect(revisarBalanco(ctx, id)).toMatchObject({ recontar: [], diferencas: [], certas: 1 });
  });

  it('venda no meio, sem nada contado, não deixa terminar', () => {
    vender(blusa);
    expect(() => { aplicar('zerar'); }).toThrow(/Nenhuma peça foi contada/);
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

  it('zerar com estoque negativo: o relatório não chama de falta', () => {
    gravarConfig(ctx, { 'estoque.permitir_negativo': true });
    vender(saia, 5);
    cancelarBalanco(ctx, id); // a venda tem de vir antes do balanço
    id = criarBalanco(ctx, {});
    contar(blusa, 5);
    aplicar('zerar');
    expect(disponivel(saia)).toBe(0);
    expect(htmlRelatorio(ctx, id)).toMatch(/<p>O estoque delas foi zerado\.<\/p>/);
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

  it('N1: peça achada de produto desativado reativa o produto; sem peça achada, ele continua desativado', () => {
    const [achada, sumida] = [criarPeca(ctx, { nome: 'Vestido' }), criarPeca(ctx, { nome: 'Lenço' })];
    ctx.banco.executar("UPDATE produtos SET ativo = 0 WHERE nome IN ('Vestido', 'Lenço')");
    contar(achada);
    definirQuantidade(ctx, id, sumida, 0);
    expect(aplicarBalanco(ctx, { id, naoContadas: 'manter', conferencia: revisarBalanco(ctx, id).conferencia })).toEqual({ reativados: ['Vestido'] });
    expect(pecaPorCodigo(ctx, codigo(achada))).toMatchObject({ variacaoId: achada, disponivel: 1 });
    expect(pecaPorCodigo(ctx, codigo(sumida))).toBeNull();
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
