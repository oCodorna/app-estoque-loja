/**
 * Um dia inteiro de loja, com as operações reais de todos os módulos (as mesmas que as telas chamam) e o mesmo banco.
 * Os valores esperados foram calculados à mão, em centavos. Depois de cada passo, conferir() cruza três coisas:
 * saldo = soma das movimentações, caixa = soma dos pagamentos, e os relatórios contra as contas daqui.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Entrada, Saida } from '../src/compartilhado/contrato';
import type { FormaPagamento } from '../src/compartilhado/dominio';
import type { Contratos } from '../src/modulos/contratos';
import { modulos } from '../src/modulos/principal';
import type { IdRelatorio } from '../src/modulos/relatorios/contrato';
import type { ServicoBackup } from '../src/principal/backup/servico';
import { conferirSaldos } from '../src/principal/nucleo/estoque';
import { executarOperacao, montarRegistro } from '../src/principal/registro';
import { criarContextoTeste, plataformaFalsa } from './apoio';

vi.setConfig({ testTimeout: 60_000 }); // a VPS é compartilhada

const ctx = criarContextoTeste('2026-12-21 08:30:00');
const pdfs: string[] = [];
const registro = montarRegistro(modulos);
const operacao = {
  banco: ctx.banco,
  agora: ctx.agora,
  plataforma: plataformaFalsa({
    gerarPdf: async (html) => {
      pdfs.push(html);
      return new Uint8Array([1]);
    },
    salvarArquivo: async (a) => a.nomeSugerido,
  }),
  backup: {
    emManutencao: () => false,
    situacao: () => ({ nivel: 'ok', mensagem: null, pastasExtras: [] }),
  } as unknown as ServicoBackup,
  sistema: { versao: 'teste', problemaNosDados: () => null },
};
type Nome = keyof Contratos & string;
async function pedir<K extends Nome>(nome: K, entrada: Entrada<Contratos, K>): Promise<Saida<Contratos, K>> {
  const r = await executarOperacao(registro, operacao, nome, entrada, (n, erro) => {
    throw new Error(`Erro interno em ${n}: ${String(erro)}`);
  });
  if (!r.ok) throw new Error(`${nome}: ${r.erro.mensagem} [${r.erro.campo ?? r.erro.codigo}]`);
  return r.valor as Saida<Contratos, K>;
}
const recusa = async <K extends Nome>(nome: K, entrada: Entrada<Contratos, K>, mensagem: RegExp) => {
  await expect(pedir(nome, entrada)).rejects.toThrow(mensagem);
};
let sequencia = 0;
const chave = () => `ponta-a-ponta-${String((sequencia += 1)).padStart(4, '0')}`;

/** O que deve ser verdade agora. Cada passo muda só o que ele mexe. */
const certo = {
  /** peça → [na loja, em condicional] */
  saldos: {} as Record<string, [number, number]>,
  caixa: {} as Partial<Record<FormaPagamento, number>>,
  vendas: 0,
  custoVendido: 0,
  fiado: 0,
  contas: 0,
  numeroVendas: 0,
  credito: 0,
  estoqueCusto: 0,
};
const PECAS = ['camP', 'camM', 'calca'];
const ids: Record<string, number> = {};
const doRelatorio = async (id: IdRelatorio, rotulo: string, filtros = {}) => {
  const r = await pedir('relatorios.relatorio.gerar', { id, filtros });
  const numero = r.resumo.find((n) => n.rotulo === rotulo);
  if (!numero) throw new Error(`O relatório ${id} não tem "${rotulo}": ${r.resumo.map((n) => n.rotulo).join(', ')}`);
  return numero.valor;
};
const NO_CAIXA = "('dinheiro', 'pix', 'debito', 'credito', 'transferencia')";

async function conferir() {
  // Estoque
  expect(conferirSaldos(ctx)).toEqual([]);
  const saldos = Object.fromEntries(
    ctx.banco
      .todos<{ variacao_id: number; disponivel: number; condicional: number }>('SELECT variacao_id, disponivel, condicional FROM v_variacoes')
      .map((v) => [PECAS.find((k) => ids[k] === v.variacao_id) ?? '?', [v.disponivel, v.condicional]]),
  );
  expect(saldos).toEqual(certo.saldos);

  // Caixa: todo pagamento em forma que passa pelo caixa tem o seu lançamento, no mesmo valor, e nada mais.
  expect(
    ctx.banco.todos(
      `SELECT p.id FROM pagamentos p LEFT JOIN caixa_lancamentos l ON l.pagamento_id = p.id
       WHERE p.forma IN ${NO_CAIXA} AND (l.id IS NULL OR l.valor_centavos <> p.valor_centavos OR l.forma <> p.forma)`,
    ),
  ).toEqual([]);
  expect(ctx.banco.valor(`SELECT COUNT(*) FROM caixa_lancamentos l JOIN pagamentos p ON p.id = l.pagamento_id WHERE p.forma NOT IN ${NO_CAIXA}`)).toBe(0);
  const { aberto } = await pedir('vendas.caixa.situacao', undefined);
  if (aberto) {
    expect(Object.fromEntries(aberto.formas.map((f) => [f.forma, f.esperadoCentavos]))).toEqual(certo.caixa);
  }

  // Relatórios contra as contas feitas à mão
  expect(await doRelatorio('resultado', 'Vendas')).toBe(certo.vendas);
  expect(await doRelatorio('resultado', 'Lucro bruto')).toBe(certo.vendas - certo.custoVendido);
  expect(await doRelatorio('lucro', 'Custo das peças')).toBe(certo.custoVendido);
  expect(await doRelatorio('vendas-periodo', 'Vendas')).toBe(certo.vendas);
  expect(await doRelatorio('vendas-periodo', 'Número de vendas')).toBe(certo.numeroVendas);
  expect(await doRelatorio('vendas-por', 'Vendas', { agrupar: 'vendedor' })).toBe(certo.vendas);
  expect(await doRelatorio('fiado', 'Falta receber')).toBe(certo.fiado);
  expect(await doRelatorio('contas', 'Total a pagar')).toBe(certo.contas);
  expect(await doRelatorio('estoque-posicao', 'Valor a custo', { situacao: 'todos' })).toBe(certo.estoqueCusto);
  expect(await doRelatorio('condicionais', 'Peças com clientes')).toBe(Object.values(certo.saldos).reduce((s, [, c]) => s + c, 0));

  // As outras telas mostram os mesmos números
  const painel = await pedir('relatorios.painel.ler', undefined);
  expect(painel.vendasMes.valorCentavos).toBe(certo.vendas);
  expect(painel.lucroMesCentavos).toBe(certo.vendas - certo.custoVendido);
  const devedores = await pedir('rotinas.fiado.devedores', {});
  expect(devedores.reduce((s, d) => s + d.abertoCentavos, 0)).toBe(certo.fiado);
  if (ids.maria) {
    const maria = await pedir('vendas.clientes.obter', { id: ids.maria });
    expect(maria.dividaCentavos).toBe(certo.fiado);
    expect(maria.creditoCentavos).toBe(certo.credito);
  }
  expect((await pedir('rotinas.contas.resumo', undefined)).abertas.totalCentavos).toBe(certo.contas);
}
const pegar = (nome: string) => {
  const valor = ids[nome];
  if (valor === undefined) throw new Error(`Falta ${nome}`);
  return valor;
};

const semDesconto = { descontoCentavos: 0 };
const emAberto = async () =>
  (await pedir('rotinas.fiado.ficha', { clienteId: pegar('maria') })).parcelas.filter((p) => p.abertoCentavos > 0);

describe('um dia de loja, do cadastro ao fechamento', () => {
  beforeAll(async () => {
    const grade = await pedir('comum.grade.listar', undefined);
    const achar = (lista: { id: number; nome: string }[], nome: string) => {
      const item = lista.find((i) => i.nome === nome);
      if (!item) throw new Error(`Falta "${nome}" na grade padrão`);
      return item.id;
    };
    ids.tamP = achar(grade.tamanhos, 'P');
    ids.tamM = achar(grade.tamanhos, 'M');
    ids.azul = achar(grade.cores, 'Azul');
  });

  it('cadastra produto com grade e recebe mercadoria com conta a pagar e etiquetas', async () => {
    ids.fornecedor = await pedir('estoque.fornecedores.salvar', { nome: 'Atacado Modelo' });
    ids.ana = await pedir('vendas.vendedores.salvar', { nome: 'Ana', comissaoPontos: 500 });
    ids.maria = await pedir('vendas.clientes.salvar', { nome: 'Maria', telefone: '11 99999-0000' });
    const produto = async (nome: string, custoCentavos: number, precoCentavos: number, tamanhos: number[]) => {
      const id = await pedir('estoque.produtos.salvar', {
        nome, custoCentavos, precoCentavos, estoqueMinimo: 0, fornecedorId: pegar('fornecedor'),
        variacoes: tamanhos.map((tamanhoId) => ({ tamanhoId, corId: pegar('azul') })),
      });
      return pedir('estoque.produtos.ler', { id });
    };
    const camiseta = await produto('Camiseta', 2000, 5000, [pegar('tamP'), pegar('tamM')]);
    const calca = await produto('Calça', 6000, 12000, [pegar('tamM')]);
    const variacao = (p: typeof camiseta, tamanho: string) => p.variacoes.find((v) => v.tamanhoNome === tamanho)?.id ?? 0;
    ids.camP = variacao(camiseta, 'P');
    ids.camM = variacao(camiseta, 'M');
    ids.calca = variacao(calca, 'M');
    ids.produtoCamiseta = camiseta.id;
    certo.saldos = { camP: [0, 0], camM: [0, 0], calca: [0, 0] };
    await conferir();

    // 20 camisetas a 22,00 e 5 calças a 60,00 = 740,00; mais 10,00 de frete, menos 5,00 de desconto = 745,00
    const entradaId = await pedir('estoque.entradas.concluir', {
      fornecedorId: pegar('fornecedor'), numeroDocumento: '123', data: '2026-12-21', freteCentavos: 1000, descontoCentavos: 500,
      itens: [
        { variacaoId: ids.camP, quantidade: 10, custoCentavos: 2200 },
        { variacaoId: ids.camM, quantidade: 10, custoCentavos: 2200 },
        { variacaoId: ids.calca, quantidade: 5, custoCentavos: 6000 },
      ],
      parcelas: [
        { vencimento: '2027-01-20', valorCentavos: 37250 },
        { vencimento: '2027-02-20', valorCentavos: 37250 },
      ],
    });
    certo.saldos = { camP: [10, 0], camM: [10, 0], calca: [5, 0] };
    certo.contas = 74500;
    certo.estoqueCusto = 74000; // o frete não entra no custo da peça
    await conferir();

    const sugeridas = await pedir('estoque.etiquetas.sugerir', { entradaId });
    expect(sugeridas.map((s) => s.quantidade)).toEqual([5, 10, 10]);
    const [modelo] = await pedir('estoque.etiquetas.modelos', undefined);
    const feitas = await pedir('estoque.etiquetas.gerar', {
      modeloId: modelo?.id ?? 0,
      itens: sugeridas.map((s) => ({ variacaoId: s.peca.variacaoId, quantidade: s.quantidade })),
      posicaoInicial: 1, mostrarPreco: true, mostrarLoja: false, destino: 'salvar',
    });
    expect(feitas?.etiquetas).toBe(25);
    expect(pdfs.at(-1)).toContain('120,00');
  });

  it('vende com desconto e pagamento misto, e recebe parte do fiado', async () => {
    ctx.irPara('2026-12-21 09:00:00');
    const venda = {
      chave: chave(), clienteId: pegar('maria'), vendedorId: pegar('ana'),
      itens: [
        { variacaoId: pegar('camP'), quantidade: 2, precoUnitarioCentavos: 5000, descontoCentavos: 1000 },
        { variacaoId: pegar('calca'), quantidade: 1, precoUnitarioCentavos: 12000, descontoCentavos: 0 },
      ],
      // Peças: 90,00 + 120,00 = 210,00. Desconto na venda: 21,00 (9,00 das camisetas e 12,00 da calça). Total 189,00.
      descontoCentavos: 2100,
      pagamentos: [
        { forma: 'dinheiro' as const, valorCentavos: 5000, entregueCentavos: 10000 },
        { forma: 'pix' as const, valorCentavos: 7000 },
        { forma: 'crediario' as const, valorCentavos: 6900 },
      ],
      fiado: { parcelas: 2, primeiroVencimento: '2027-01-21' },
    };
    await recusa('vendas.venda.registrar', { ...venda, confirmacoes: ['desconto'] }, /caixa está fechado/);
    await pedir('vendas.caixa.abrir', { trocoInicialCentavos: 10000 });
    certo.caixa = { dinheiro: 10000 };
    await conferir();

    await recusa('vendas.venda.registrar', venda, /confirmar:desconto/); // 31,00 em 220,00 passa de 10%
    const feita = await pedir('vendas.venda.registrar', { ...venda, confirmacoes: ['desconto'] });
    expect(feita).toMatchObject({ totalCentavos: 18900, trocoCentavos: 5000 });
    expect(await pedir('vendas.venda.registrar', { ...venda, confirmacoes: ['desconto'] })).toEqual(feita); // clique duplo
    ids.venda1 = feita.vendaId;
    certo.saldos = { camP: [8, 0], camM: [10, 0], calca: [4, 0] };
    certo.caixa = { dinheiro: 15000, pix: 7000 };
    certo.vendas = 18900;
    certo.custoVendido = 2 * 2200 + 6000;
    certo.estoqueCusto = 74000 - 10400;
    certo.fiado = 6900;
    certo.numeroVendas = 1;
    await conferir();

    const parcelas = await emAberto();
    expect(parcelas.map((p) => p.abertoCentavos)).toEqual([3450, 3450]);
    ids.recebimento = (
      await pedir('rotinas.fiado.receber', {
        pedido: chave(), clienteId: pegar('maria'), parcelaIds: parcelas.map((p) => p.parcelaId),
        pagamentos: [{ forma: 'dinheiro', valorCentavos: 4000 }],
      })
    ).recebimentoId;
    expect((await emAberto()).map((p) => p.abertoCentavos)).toEqual([2900]); // quitou a primeira e 5,50 da segunda
    certo.caixa.dinheiro = 19000;
    certo.fiado = 2900;
    await conferir();
  });

  it('condicional: sai, acerta em partes, cancela a venda do acerto e encerra', async () => {
    ctx.irPara('2026-12-21 10:00:00');
    const nova = {
      pedido: chave(), clienteId: pegar('maria'), retornoPrevisto: '2026-12-24',
      itens: [{ variacaoId: pegar('camM'), quantidade: 3 }, { variacaoId: pegar('calca'), quantidade: 2 }],
    };
    await recusa('rotinas.condicional.criar', nova, /Escolha o vendedor/); // a venda do acerto precisa de um
    const id = await pedir('rotinas.condicional.criar', { ...nova, vendedorId: pegar('ana') });
    certo.saldos = { camP: [8, 0], camM: [7, 3], calca: [2, 2] };
    await conferir(); // continua no valor do estoque: a peça ainda é da loja
    await recusa('vendas.clientes.definirAtivo', { id: pegar('maria'), ativo: false }, /deve fiado/);

    const itens = (await pedir('rotinas.condicional.obter', { id })).itens;
    const [cam, calca] = [itens[0]?.id ?? 0, itens[1]?.id ?? 0];
    const acerto = {
      pedido: chave(), id,
      itens: [{ itemId: cam, devolver: 1, vender: 1 }, { itemId: calca, devolver: 1, vender: 0 }],
      descontoCentavos: 500, novoRetorno: '2026-12-26',
    };
    await recusa(
      'rotinas.condicional.acertar',
      { ...acerto, pagamentos: [{ forma: 'crediario', valorCentavos: 4500 }], fiado: { parcelas: 1, primeiroVencimento: '2026-12-20' } },
      /antes de hoje/, // a mesma regra da tela Vender
    );
    const r = await pedir('rotinas.condicional.acertar', { ...acerto, pagamentos: [{ forma: 'debito', valorCentavos: 4500 }] });
    expect(r).toMatchObject({ totalCentavos: 4500, encerrada: false });
    certo.saldos = { camP: [8, 0], camM: [8, 1], calca: [3, 1] };
    certo.caixa.debito = 4500;
    certo.vendas += 4500;
    certo.custoVendido += 2200;
    certo.estoqueCusto -= 2200;
    certo.numeroVendas = 2;
    await conferir();

    // Cancelou a venda com a condicional aberta: a peça continua com a cliente.
    await pedir('vendas.feitas.cancelar', { vendaId: r.vendaId ?? 0, motivo: 'Lancei errado' });
    certo.saldos.camM = [8, 2];
    certo.caixa.debito = 0;
    certo.vendas -= 4500;
    certo.custoVendido -= 2200;
    certo.estoqueCusto += 2200;
    certo.numeroVendas = 1;
    await conferir();

    const fim = await pedir('rotinas.condicional.acertar', {
      pedido: chave(), id,
      itens: [{ itemId: cam, devolver: 2, vender: 0 }, { itemId: calca, devolver: 0, vender: 1 }],
      pagamentos: [{ forma: 'credito', valorCentavos: 12000, parcelasCartao: 3 }],
    });
    expect(fim.encerrada).toBe(true);
    certo.saldos = { camP: [8, 0], camM: [10, 0], calca: [3, 0] };
    certo.caixa.credito = 12000;
    certo.vendas += 12000;
    certo.custoVendido += 6000;
    certo.estoqueCusto -= 6000;
    certo.numeroVendas = 2;
    await conferir();
  });

  it('troca com diferença, e devolução com defeito', async () => {
    ctx.irPara('2026-12-21 11:00:00');
    const venda = await pedir('vendas.feitas.obter', { vendaId: pegar('venda1') });
    const camisetas = venda.itens[0];
    expect(camisetas?.pagoCentavos).toBe(8100); // 90,00 menos 9,00 do desconto da venda
    // Volta 1 camiseta (40,50) e sai 1 calça (120,00): a cliente completa 79,50.
    const troca = await pedir('vendas.trocas.registrar', {
      chave: chave(), vendaId: venda.id, motivo: 'Tamanho', manterValorPago: true, vendedorId: pegar('ana'),
      itens: [{ vendaItemId: camisetas?.id ?? 0, quantidade: 1, comDefeito: false }],
      novas: [{ variacaoId: pegar('calca'), quantidade: 1 }],
      pagamentos: [{ forma: 'pix', valorCentavos: 7950 }], diferencaCentavos: 7950,
    });
    ids.troca = troca.devolucaoId;
    certo.saldos = { camP: [9, 0], camM: [10, 0], calca: [2, 0] };
    certo.caixa.pix = 14950;
    certo.vendas += 12000 - 4050;
    certo.custoVendido += 6000 - 2200;
    certo.estoqueCusto -= 6000 - 2200;
    certo.numeroVendas = 3; // a diferença paga conta como venda
    await conferir();
    expect(await doRelatorio('vendas-periodo', 'Ticket médio')).toBe(Math.round((18900 + 12000 + 7950) / 3));

    // Outra camiseta volta com defeito: 40,50 abatem os 29,00 de fiado e 11,50 viram crédito. A peça não volta à venda.
    const devolucao = await pedir('vendas.trocas.registrar', {
      chave: chave(), vendaId: venda.id, motivo: 'Defeito', manterValorPago: true,
      itens: [{ vendaItemId: camisetas?.id ?? 0, quantidade: 1, comDefeito: true }],
      novas: [], pagamentos: [], destinoSobra: { tipo: 'credito' }, diferencaCentavos: -4050,
    });
    ids.devolucao = devolucao.devolucaoId;
    expect(devolucao).toMatchObject({ abatidoFiadoCentavos: 2900, creditoCentavos: 1150 });
    certo.fiado = 0;
    certo.credito = 1150;
    certo.vendas -= 4050;
    certo.custoVendido -= 2200; // a perda aparece à parte, em peças perdidas
    await conferir();
  });

  it('cancelamentos voltam tudo, e o recebimento da venda cancelada não reabre a dívida', async () => {
    ctx.irPara('2026-12-21 12:00:00');
    await recusa('vendas.feitas.cancelar', { vendaId: pegar('venda1'), motivo: 'x' }, /Cancele antes a troca/);
    await pedir('vendas.trocas.cancelar', { devolucaoId: pegar('devolucao'), motivo: 'Desistiu' });
    certo.fiado = 2900;
    certo.credito = 0;
    certo.vendas += 4050;
    certo.custoVendido += 2200;
    await conferir();
    await pedir('vendas.trocas.cancelar', { devolucaoId: pegar('troca'), motivo: 'Desistiu' });
    certo.saldos = { camP: [8, 0], camM: [10, 0], calca: [3, 0] };
    certo.caixa.pix = 7000;
    certo.vendas -= 7950;
    certo.custoVendido -= 3800;
    certo.estoqueCusto += 3800;
    certo.numeroVendas = 2;
    await conferir();

    const cancelar = { vendaId: pegar('venda1'), motivo: 'Desistiu de tudo' };
    await recusa('vendas.feitas.cancelar', cancelar, /devolverFiadoPagoEm/);
    await pedir('vendas.feitas.cancelar', { ...cancelar, devolverFiadoPagoEm: 'dinheiro' });
    certo.saldos = { camP: [10, 0], camM: [10, 0], calca: [4, 0] };
    certo.caixa = { ...certo.caixa, dinheiro: 10000, pix: 0 }; // 50,00 da venda e 40,00 do fiado já pago
    certo.vendas = 12000;
    certo.custoVendido = 6000;
    certo.estoqueCusto = 74000 - 6000;
    certo.fiado = 0;
    certo.numeroVendas = 1;
    await conferir();

    await recusa(
      'rotinas.fiado.estornar',
      { recebimentoId: pegar('recebimento'), motivo: 'Engano' },
      /A venda desta parcela foi cancelada, então o recebimento não pode mais ser desfeito/,
    );
    await conferir(); // nada mudou: dívida zerada e caixa igual
  });

  it('balanço com venda no meio acerta só a diferença contada', async () => {
    ctx.irPara('2026-12-21 14:00:00');
    const id = await pedir('rotinas.balanco.criar', {});
    const vender = async (peca: string) => {
      await pedir('vendas.venda.registrar', {
        chave: chave(), vendedorId: pegar('ana'), ...semDesconto,
        itens: [{ variacaoId: pegar(peca), quantidade: 1, precoUnitarioCentavos: 5000, descontoCentavos: 0 }],
        pagamentos: [{ forma: 'dinheiro', valorCentavos: 5000 }],
      });
      const [loja = 0, cond = 0] = certo.saldos[peca] ?? [];
      certo.saldos[peca] = [loja - 1, cond];
      certo.caixa.dinheiro = (certo.caixa.dinheiro ?? 0) + 5000;
      certo.vendas += 5000;
      certo.custoVendido += 2200;
      certo.estoqueCusto -= 2200;
      certo.numeroVendas += 1;
    };
    await pedir('rotinas.balanco.definirQuantidade', { id, variacaoId: pegar('camP'), quantidade: 9 }); // o sistema diz 10
    await vender('camP'); // depois de contada: também pede para contar de novo
    const codigo = ctx.banco.valor<string>('SELECT codigo_barras FROM variacoes WHERE id = ?', [pegar('camM')]);
    await pedir('rotinas.balanco.contarCodigo', { id, codigo });
    await vender('camM'); // no meio da contagem: pede para contar de novo
    expect((await pedir('rotinas.balanco.contarCodigo', { id, codigo })).recontar).toBe(true);
    await conferir();
    let revisao = await pedir('rotinas.balanco.revisao', { id });
    expect(revisao.recontar.map((l) => l.variacaoId).sort()).toEqual([pegar('camP'), pegar('camM')].sort());
    expect(revisao.diferencas).toEqual([]);
    await pedir('rotinas.balanco.definirQuantidade', { id, variacaoId: pegar('camP'), quantidade: 8 }); // o sistema diz 9
    await pedir('rotinas.balanco.definirQuantidade', { id, variacaoId: pegar('camM'), quantidade: 9 });
    revisao = await pedir('rotinas.balanco.revisao', { id });
    expect(revisao.recontar).toEqual([]);
    expect(revisao.diferencas.map((l) => [l.variacaoId, l.diferenca])).toEqual([[pegar('camP'), -1]]);
    await pedir('rotinas.balanco.aplicar', { id, naoContadas: 'manter', conferencia: revisao.conferencia });
    certo.saldos = { camP: [8, 0], camM: [9, 0], calca: [4, 0] };
    certo.estoqueCusto -= 2200;
    await conferir();
  });

  it('contas: a de todo mês nasce, a paga em parte segura o cancelamento da entrada', async () => {
    ctx.irPara('2026-12-21 16:00:00');
    await pedir('rotinas.contas.salvarFixa', { pedido: chave(), descricao: 'Aluguel', valorCentavos: 100000, diaVencimento: 27 });
    certo.contas += 200000; // este mês e o próximo
    await conferir();
    expect(await pedir('rotinas.contas.gerarFixas', undefined)).toBe(0);
    expect(await doRelatorio('resultado', 'Resultado')).toBe(certo.vendas - certo.custoVendido - 100000);
    // O painel e Contas a pagar contam os mesmos "próximos 7 dias": o dia 27 entra, o 28 não.
    const semana = async () => {
      const aviso = (await pedir('relatorios.painel.ler', undefined)).alertas.find((a) => a.tipo === 'contas');
      return [aviso?.destino, (await pedir('rotinas.contas.resumo', undefined)).semana.quantidade];
    };
    expect(await semana()).toEqual(['/rotinas/contas?mostrar=semana', 1]);
    ctx.irPara('2026-12-20 16:00:00');
    expect(await semana()).toEqual([undefined, 0]);
    ctx.irPara('2026-12-21 16:30:00');

    const entradaId = await pedir('estoque.entradas.concluir', {
      data: '2026-12-21', freteCentavos: 0, descontoCentavos: 0,
      itens: [{ variacaoId: pegar('calca'), quantidade: 1, custoCentavos: 6000 }],
      parcelas: [{ vencimento: '2027-01-21', valorCentavos: 6000 }],
    });
    const conta = (await pedir('estoque.entradas.ler', { id: entradaId })).contas[0]?.id ?? 0;
    await pedir('rotinas.contas.pagar', { pedido: chave(), id: conta, valorCentavos: 2000, forma: 'dinheiro', doCaixa: true });
    certo.saldos.calca = [5, 0];
    certo.estoqueCusto += 6000;
    certo.caixa.dinheiro = (certo.caixa.dinheiro ?? 0) - 2000;
    certo.contas += 4000;
    await conferir(); // o relatório e a tela de contas mostram só o que falta pagar
    await recusa('estoque.entradas.cancelar', { id: entradaId, motivo: 'Errei' }, /já tem conta paga/);
    await conferir();
    await pedir('rotinas.contas.estornar', { id: conta });
    await pedir('estoque.entradas.cancelar', { id: entradaId, motivo: 'Errei' });
    certo.saldos.calca = [4, 0];
    certo.estoqueCusto -= 6000;
    certo.caixa.dinheiro += 2000;
    certo.contas -= 4000;
    await conferir();
  });

  it('desfazer recebimento não deixa a gaveta negativa, como no cancelamento de venda', async () => {
    ctx.irPara('2026-12-21 17:00:00');
    const divida = await pedir('rotinas.fiado.lancarDivida', {
      pedido: chave(), clienteId: pegar('maria'), valorCentavos: 3000, parcelas: 1, primeiroVencimento: '2026-12-10',
    });
    expect(divida).toBeGreaterThan(0);
    const [parcela] = await emAberto();
    const { recebimentoId } = await pedir('rotinas.fiado.receber', {
      pedido: chave(), clienteId: pegar('maria'), parcelaIds: [parcela?.parcelaId ?? 0], pagamentos: [{ forma: 'dinheiro', valorCentavos: 3000 }],
    });
    // Gaveta: 100,00 de troco + 100,00 de vendas + 30,00 do fiado. Retira 210,00 e sobram 20,00.
    await pedir('vendas.caixa.lancar', { tipo: 'sangria', valorCentavos: 21000, descricao: 'Levei para o banco' });
    await recusa('rotinas.fiado.estornar', { recebimentoId, motivo: 'Engano' }, /Não há dinheiro suficiente no caixa/);
    certo.caixa.dinheiro = 2000;
    await conferir();
    await pedir('vendas.caixa.lancar', { tipo: 'suprimento', valorCentavos: 5000, descricao: 'Troco' });
    await pedir('rotinas.fiado.estornar', { recebimentoId, motivo: 'Engano' });
    certo.caixa.dinheiro = 4000;
    certo.fiado = 3000;
    await conferir();
  });

  it('fecha o caixa batendo, e o relatório de caixas repete a conta', async () => {
    ctx.irPara('2026-12-21 18:00:00');
    const { aberto } = await pedir('vendas.caixa.situacao', undefined);
    const caixaId = aberto?.id ?? 0;
    const contado = { ...certo.caixa };
    expect(contado).toEqual({ dinheiro: 4000, pix: 0, debito: 0, credito: 12000 });
    await recusa('vendas.caixa.fechar', { caixaId, contado: { ...contado, dinheiro: 3900 } }, /faltam R\$\s1,00/);
    await pedir('vendas.caixa.fechar', { caixaId, contado });
    expect(await doRelatorio('caixas', 'Diferença na contagem')).toBe(0);
    expect(await doRelatorio('caixas', 'Vendas recebidas')).toBe(12000 + 10000 - 4000); // cartão + 2 à vista - fiado devolvido
    expect(await doRelatorio('caixas', 'Fiado recebido')).toBe(4000); // o recebimento original; o outro foi desfeito
    const relatorio = await pedir('relatorios.relatorio.gerar', { id: 'caixas' });
    expect(relatorio.linhas[0]?.valores).toMatchObject({ esperado: 16000, contado: 16000, contas: 0, retiradas: -16000, inicial: 10000 });
    expect((await pedir('relatorios.painel.ler', undefined)).caixa).toBeNull();
    await conferir();
    await recusa('vendas.feitas.cancelar', { vendaId: pegar('venda1'), motivo: 'x' }, /já foi cancelada/);
  });
});
