import { readFile } from 'node:fs/promises';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { comCaixaAberto, criarCliente, criarContextoTeste, criarPeca, plataformaFalsa, type ContextoTeste } from '../../../../testes/apoio';
import { lancarCredito, lancarSangriaOuSuprimento } from '../../../principal/nucleo/caixa';
import type { ContextoOperacao } from '../../../principal/nucleo/contexto';
import { registrarVenda } from '../../../principal/nucleo/vendas';
import { executarOperacao, montarRegistro } from '../../../principal/registro';
import { vendas } from '.';
import { fecharCaixaConferido, listarCaixas, obterCaixa, situacaoDoCaixa } from './caixa';
import { definirClienteAtivo, listarClientes, obterCliente, salvarCliente } from './clientes';
import { alturaDoCupom, comprovanteDaVenda, montarHtml, resumoDoCaixa } from './documentos';
import { cancelarVenda, obterVenda } from './feitas';
import { definirVendedorAtivo, listarVendedores, salvarVendedor } from './vendedores';

let ctx: ContextoTeste;
beforeEach(() => {
  ctx = criarContextoTeste();
});
const vender = (forma: 'dinheiro' | 'credito' | 'crediario', resto: Partial<Parameters<typeof registrarVenda>[1]> = {}) =>
  registrarVenda(ctx, {
    itens: [{ variacaoId: criarPeca(ctx, { nome: 'Saia <longa>', preco: 5000, saldo: 1 }), quantidade: 1 }],
    pagamentos: [{ forma, valorCentavos: 5000 }],
    ...resto,
  }).vendaId;

describe('caixa', () => {
  it('fecha com contagem por forma, pede confirmação da diferença e guarda', () => {
    const caixaId = comCaixaAberto(ctx, 10000);
    vender('dinheiro');
    vender('credito');
    lancarSangriaOuSuprimento(ctx, { tipo: 'sangria', valorCentavos: 2000, descricao: 'Depósito' });
    const fechar = (contado: object, confirmacoes: 'diferenca_caixa'[] = []) =>
      fecharCaixaConferido(ctx, { caixaId, contado, confirmacoes, observacao: 'faltou troco' });
    expect(() => fechar({ dinheiro: 13000 })).toThrow(expect.objectContaining({ campo: 'contado.credito' }));
    expect(() => fechar({ dinheiro: 12500, credito: 5000 })).toThrow(/Dinheiro: faltam R\$\s5,00/);
    expect(situacaoDoCaixa(ctx).aberto?.id).toBe(caixaId);
    fechar({ dinheiro: 12500, credito: 5000 }, ['diferenca_caixa']);
    expect(obterCaixa(ctx, caixaId)).toMatchObject({
      diferencaCentavos: -500,
      movimentoCentavos: 10000,
      vendas: 2,
      observacao: 'faltou troco',
      formas: [
        { forma: 'dinheiro', esperadoCentavos: 13000, contadoCentavos: 12500 },
        { forma: 'credito', esperadoCentavos: 5000, contadoCentavos: 5000 },
      ],
    });
    expect(situacaoDoCaixa(ctx)).toEqual({ aberto: null, esquecido: false, sugestaoTrocoCentavos: 12500 });
    expect(listarCaixas(ctx, '2026-12-23', '2026-12-23')).toHaveLength(1);
    expect(() => fechar({ dinheiro: 0 })).toThrow(/caixa está fechado/);
  });

  it('avisa caixa esquecido de outro dia e não fecha o caixa errado', () => {
    const ontem = comCaixaAberto(ctx, 0);
    expect(situacaoDoCaixa(ctx).esquecido).toBe(false);
    ctx.irPara('2026-12-24 08:00:00');
    expect(situacaoDoCaixa(ctx).esquecido).toBe(true);
    fecharCaixaConferido(ctx, { caixaId: ontem, contado: { dinheiro: 0 } });
    const hoje = comCaixaAberto(ctx, 0);
    expect(() => fecharCaixaConferido(ctx, { caixaId: ontem, contado: { dinheiro: 0 } })).toThrow(/já foi fechado/);
    expect(situacaoDoCaixa(ctx).aberto?.id).toBe(hoje);
  });

  it('resumo impresso diz cada forma que não bateu, em vez de uma soma que se anula', () => {
    const caixaId = comCaixaAberto(ctx, 10000);
    vender('dinheiro');
    vender('credito');
    const resumo = () => JSON.stringify(resumoDoCaixa(ctx, obterCaixa(ctx, caixaId))).replace(/\u00a0/g, ' ');
    expect(resumo()).not.toMatch(/bateu/);
    fecharCaixaConferido(ctx, { caixaId, contado: { dinheiro: 13000, credito: 7000 }, confirmacoes: ['diferenca_caixa'] });
    expect(resumo()).toContain('{"esquerda":"Não bateu: Dinheiro","direita":"faltam R$ 20,00","forte":true}');
    expect(resumo()).toContain('{"esquerda":"Não bateu: Cartão de crédito","direita":"sobram R$ 20,00","forte":true}');
    expect(resumo()).not.toContain('Diferença total');
  });

  it('estorno de cartão de outro dia fecha sem diferença falsa', () => {
    comCaixaAberto(ctx, 0);
    const venda = vender('credito');
    fecharCaixaConferido(ctx, { caixaId: 1, contado: { dinheiro: 0, credito: 5000 } });
    ctx.irPara('2026-12-24 08:00:00');
    const hoje = comCaixaAberto(ctx, 0);
    cancelarVenda(ctx, { vendaId: venda, motivo: 'x' });
    fecharCaixaConferido(ctx, { caixaId: hoje, contado: { dinheiro: 0, credito: -5000 } });
    expect(obterCaixa(ctx, hoje).diferencaCentavos).toBe(0);
  });
});

describe('clientes', () => {
  it('mostra dívida, vencido, crédito e compras; não desativa quem deve ou tem crédito', () => {
    comCaixaAberto(ctx);
    const id = salvarCliente(ctx, { nome: 'Maria', telefone: '(11) 9999-0000', documento: '123.456.789-09' });
    vender('crediario', { clienteId: id, fiado: { parcelas: 2, primeiroVencimento: '2026-12-24' } });
    ctx.irPara('2026-12-26 10:00:00');
    expect(obterCliente(ctx, id)).toMatchObject({ dividaCentavos: 5000, vencidoCentavos: 2500, compradoCentavos: 5000, compras: [{ pecas: 1 }], parcelas: [{}, {}] });
    expect(() => {
      definirClienteAtivo(ctx, id, false);
    }).toThrow(/ainda deve/);
    const outro = criarCliente(ctx, 'Zeca');
    lancarCredito(ctx, { clienteId: outro, valorCentavos: 100, motivo: 'troca' });
    expect(() => {
      definirClienteAtivo(ctx, outro, false);
    }).toThrow(/crédito/);
    lancarCredito(ctx, { clienteId: outro, valorCentavos: -100, motivo: 'uso' });
    definirClienteAtivo(ctx, outro, false);
    expect(listarClientes(ctx, false).map((c) => c.nome)).toEqual(['Maria']);
    expect(listarClientes(ctx, true)).toHaveLength(2);
  });

  it('recusa CPF repetido e mesmo nome com mesmo telefone, mas aceita xará', () => {
    const id = salvarCliente(ctx, { nome: 'José', telefone: '11 1111', documento: '12345678909' });
    expect(() => salvarCliente(ctx, { nome: 'Outro', documento: '123.456.789-09' })).toThrow(/já é do cliente "José"/);
    expect(() => salvarCliente(ctx, { nome: 'jose', telefone: '(11) 11-11' })).toThrow(/nome e telefone/);
    salvarCliente(ctx, { nome: 'José', telefone: '22 2222' });
    salvarCliente(ctx, { id, nome: 'José Silva', telefone: '11 1111', documento: '12345678909', limiteFiadoCentavos: 0 });
    expect(obterCliente(ctx, id)).toMatchObject({ nome: 'José Silva', limiteFiadoCentavos: 0 });
  });
});

it('vendedores: cadastra, recusa repetido, desativa e soma o mês', () => {
  comCaixaAberto(ctx);
  const id = salvarVendedor(ctx, { nome: 'Ana', comissaoPontos: 250 });
  vender('dinheiro', { vendedorId: id });
  expect(listarVendedores(ctx, false)).toMatchObject([{ nome: 'Ana', comissaoPontos: 250, vendasNoMes: 1, vendidoNoMesCentavos: 5000 }]);
  expect(() => salvarVendedor(ctx, { nome: 'ANA', comissaoPontos: 0 })).toThrow(/Já existe um vendedor/);
  definirVendedorAtivo(ctx, id, false);
  expect(listarVendedores(ctx, false)).toEqual([]);
  expect(() => salvarVendedor(ctx, { nome: 'Ana', comissaoPontos: 0 })).toThrow(/inativo com esse nome/);
});

describe('documentos e operações', () => {
  const executar = (nome: string, entrada: unknown, plataforma = plataformaFalsa()) =>
    executarOperacao(
      montarRegistro([vendas]),
      { ...ctx, plataforma, backup: { emManutencao: () => false } as ContextoOperacao['backup'], sistema: { versao: '0', problemaNosDados: () => null } },
      nome,
      entrada,
      (_nome, erro) => {
        throw erro;
      },
    );

  it('comprovante traz itens, troco e o aviso de que não é fiscal, com texto protegido', () => {
    comCaixaAberto(ctx);
    const id = vender('dinheiro', { pagamentos: [{ forma: 'dinheiro', valorCentavos: 5000, entregueCentavos: 10000 }] });
    const linhas = comprovanteDaVenda(ctx, obterVenda(ctx, id));
    for (const formato of ['cupom', 'a4'] as const) {
      const html = montarHtml('venda', linhas, formato);
      expect(html).toContain('NÃO É DOCUMENTO FISCAL');
      expect(html).toContain('Saia &lt;longa&gt; Azul M');
      expect(html).toMatch(/Troco<\/span><span>R\$\s50,00/);
    }
    expect(alturaDoCupom([...linhas, ...linhas])).toBeGreaterThan(alturaDoCupom(linhas));
  });

  it('gera o PDF e abre no leitor, no tamanho do cupom ou em A4', async () => {
    comCaixaAberto(ctx);
    const vendaId = vender('dinheiro');
    const gerarPdf = vi.fn(async () => new TextEncoder().encode('pdf'));
    const abrirArquivo = vi.fn(async (caminho: string) => {
      expect(await readFile(caminho, 'utf8')).toBe('pdf');
    });
    const plataforma = plataformaFalsa({ gerarPdf, abrirArquivo });
    expect(await executar('vendas.feitas.comprovante', { vendaId, formato: 'cupom' }, plataforma)).toEqual({ ok: true, valor: null });
    expect(gerarPdf).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ larguraMm: 80 }));
    await executar('vendas.caixa.resumo', { caixaId: 1, formato: 'a4' }, plataforma);
    expect(gerarPdf).toHaveBeenLastCalledWith(expect.stringContaining('Resumo do caixa nº 1'), {});
    expect(abrirArquivo).toHaveBeenCalledTimes(2);
  });

  it('valida a entrada com mensagem simples', async () => {
    expect(await executar('vendas.clientes.salvar', { nome: ' ' })).toMatchObject({ erro: { campo: 'nome', mensagem: 'Preencha o campo Nome.' } });
    expect(await executar('vendas.caixa.fechar', { caixaId: 1, contado: {} })).toMatchObject({ erro: { codigo: 'caixa_fechado' } });
    expect(await executar('vendas.caixa.lancar', { tipo: 'sangria', valorCentavos: 0, descricao: 'x' })).toMatchObject({ erro: { campo: 'valorCentavos' } });
  });
});
