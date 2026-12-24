import readXlsxFile from 'read-excel-file/node';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { popular } from '../../../../dev/dados-ficticios';
import { comCaixaAberto, criarContextoTeste, criarPeca, type ContextoTeste } from '../../../../testes/apoio';
import { esperadoNoCaixa, fecharCaixa } from '../../../principal/nucleo/caixa';
import { gravarConfig } from '../../../principal/nucleo/configuracoes';
import { registrarVenda } from '../../../principal/nucleo/vendas';
import { executarOperacao, montarRegistro } from '../../../principal/registro';
import { RELATORIOS, type Filtros, type IdRelatorio } from '../contrato';
import { relatorios } from '.';
import { cartao, comoOperacao, somaDaColuna } from './apoio-teste';
import { abrirExportado, exportar, html } from './exportar';
import { gerarRelatorio } from './gerar';

let ctx: ContextoTeste;
beforeEach(() => {
  ctx = criarContextoTeste('2026-12-23 10:00:00');
});
const ids = Object.keys(RELATORIOS) as IdRelatorio[];

function umaVenda() {
  gravarConfig(ctx, { 'loja.nome': 'Moda & Cia' });
  const p = criarPeca(ctx, { nome: 'Blusa <b>', preco: 123456, custo: 2000, saldo: 2 });
  comCaixaAberto(ctx);
  registrarVenda(ctx, { itens: [{ variacaoId: p, quantidade: 1 }], pagamentos: [{ forma: 'pix', valorCentavos: 123456 }] });
}

describe('exportar', () => {
  it('Excel: número é número, data é data, com loja, período e filtros', async () => {
    umaVenda();
    let arquivo: { nomeSugerido: string; dados: Uint8Array } | undefined;
    const op = comoOperacao(ctx, {
      plataforma: { salvarArquivo: async (o) => { arquivo = o; return `/pasta/${o.nomeSugerido}`; } },
    });
    expect(await exportar(op, 'vendas-periodo', { periodo: 'hoje' }, 'excel')).toEqual({ nome: 'Vendas por dia, semana ou mês 2026-12-23.xlsx' });
    const abas = await readXlsxFile(Buffer.from(arquivo?.dados ?? []));
    const linhas = abas[0]?.data ?? [];
    expect(linhas[0]?.[0]).toBe('Moda & Cia');
    expect(linhas[2]?.[0]).toBe('Período: 23/12/2026');
    expect(linhas[3]?.[0]).toBe('Filtros: Separado por: Dia');
    expect(linhas[6]?.slice(0, 3)).toEqual(['Dia', 'Dia da semana', 'Nº de vendas']);
    expect(linhas[7]).toEqual([new Date('2026-12-23T00:00:00Z'), 'Quarta', 1, 1, 1234.56, 0, 1234.56, 1234.56]);
    expect(linhas[8]?.[0]).toBe('Total');
    expect(abas[1]?.data.flat()).toContain('Peças vendidas menos as devolvidas.');
  });

  it('PDF: traz loja, período, filtros e total, com o texto protegido', async () => {
    umaVenda();
    const gerarPdf = vi.fn(async (_html: string) => new Uint8Array([1]));
    const abrirArquivo = vi.fn(async () => undefined);
    const op = comoOperacao(ctx, { plataforma: { gerarPdf, abrirArquivo, salvarArquivo: async () => '/pasta/r.pdf' } });
    expect(await exportar(op, 'lucro', {}, 'pdf')).toEqual({ nome: 'r.pdf' });
    const pagina = gerarPdf.mock.calls[0]?.[0] ?? '';
    for (const trecho of ['Moda &amp; Cia', '01/12/2026 a 31/12/2026', 'Separado por: Produto', 'Blusa &lt;b&gt;', '1.234,56', 'Total']) {
      expect(pagina).toContain(trecho);
    }
    await abrirExportado(op);
    expect(abrirArquivo).toHaveBeenCalledWith('/pasta/r.pdf');
  });

  it('cancelar a janela não é erro; lista vazia explica o que fazer', async () => {
    const op = comoOperacao(ctx);
    await expect(exportar(op, 'lucro', {}, 'excel')).rejects.toThrow(/Não há nada para exportar/);
    umaVenda();
    expect(await exportar(op, 'lucro', {}, 'excel')).toBeNull();
  });
});

it('caixa que faltou no dinheiro e sobrou no Pix não aparece como se tivesse batido, nem na planilha nem no PDF', async () => {
  const saia = criarPeca(ctx, { nome: 'Saia', preco: 5000, saldo: 5 });
  const caixaId = comCaixaAberto(ctx);
  for (const forma of ['dinheiro', 'pix'] as const) {
    registrarVenda(ctx, { itens: [{ variacaoId: saia, quantidade: 1 }], pagamentos: [{ forma, valorCentavos: 5000 }] });
  }
  const esperado = esperadoNoCaixa(ctx, caixaId);
  fecharCaixa(ctx, { contado: { dinheiro: (esperado.dinheiro ?? 0) - 2000, pix: 7000 } });
  const r = gerarRelatorio(ctx, 'caixas', { periodo: 'hoje' });
  const frase = 'Dinheiro: faltam R$ 20,00\nPix: sobram R$ 20,00';
  expect(String(r.linhas[0]?.valores['diferenca']).replace(/\u00a0/g, ' ')).toBe(frase);
  expect(cartao(r, 'Faltou na contagem')).toBe(2000);
  expect(cartao(r, 'Sobrou na contagem')).toBe(2000);
  expect(r.total).not.toHaveProperty('diferenca');
  expect(html(r, 'Loja').replace(/\u00a0/g, ' ')).toContain(frase);
});

describe('com a loja fictícia inteira', () => {
  const periodos: Filtros[] = [{ periodo: 'mes' }, { periodo: 'mes_passado' }, { periodo: 'semana' }, { periodo: 'escolher', inicio: '2026-09-01', fim: '2026-12-23' }];

  it('os totais batem entre si e com o caixa em qualquer período', { timeout: 30_000 }, () => {
    popular(ctx.banco, { hoje: '2026-12-23' });
    ctx.irPara('2026-12-23 23:00:00');
    for (const filtros of periodos) {
      const gerar = (id: IdRelatorio, mais: Filtros = {}) => gerarRelatorio(ctx, id, { ...filtros, ...mais });
      const base = gerar('vendas-periodo');
      const vendas = cartao(base, 'Vendas');
      const pecas = cartao(base, 'Peças vendidas');
      expect(Number(vendas)).toBeGreaterThan(0);
      for (const [id, agrupar] of [
        ['vendas-periodo', 'dia'], ['vendas-periodo', 'semana'], ['vendas-periodo', 'mes'],
        ...['categoria', 'marca', 'colecao', 'tamanho', 'cor', 'vendedor'].map((g) => ['vendas-por', g] as const),
        ['mais-vendidos', 'produto'], ['mais-vendidos', 'peca'], ['curva-abc', undefined],
        ...['produto', 'categoria', 'marca', 'colecao'].map((g) => ['lucro', g] as const),
      ] as const) {
        const r = gerar(id, { agrupar });
        expect([id, agrupar, somaDaColuna(r, 'receita'), somaDaColuna(r, 'pecas')]).toEqual([id, agrupar, vendas, pecas]);
      }
      const formas = gerar('vendas-formas');
      expect(somaDaColuna(formas, 'liquido')).toBe(vendas);
      expect(cartao(gerar('resultado'), 'Vendas')).toBe(vendas);
      expect(cartao(gerar('resultado'), 'Lucro bruto')).toBe(cartao(gerar('lucro'), 'Lucro bruto'));
      // Nestes dados a venda é cancelada no mesmo caixa: o recebido por forma é o que o livro do caixa tem.
      const fora = ['Fiado / crediário', 'Crédito da loja', 'Valor da troca'];
      const noCaixa = formas.linhas.filter((l) => !fora.includes(String(l.valores.nome))).reduce((s, l) => s + Number(l.valores.recebido), 0);
      const caixas = gerar('caixas');
      expect(noCaixa).toBe(somaDaColuna(caixas, 'vendas'));
      for (const { valores: c } of caixas.linhas) {
        const entrou = ['inicial', 'vendas', 'fiado', 'devolucoes', 'contas', 'retiradas'].reduce((s, k) => s + Number(c[k]), 0);
        expect(entrou).toBe(c.esperado);
        if (c.contado !== null) expect(c.diferenca === 'Bateu').toBe(c.contado === c.esperado);
      }
    }
  });

  it('todos geram, têm frase em cada número e viram PDF e planilha', { timeout: 30_000 }, async () => {
    popular(ctx.banco, { hoje: '2026-12-23' });
    ctx.irPara('2026-12-23 23:00:00');
    const op = comoOperacao(ctx, { plataforma: { salvarArquivo: async (o) => o.nomeSugerido } });
    const registro = montarRegistro([relatorios]);
    for (const id of ids) {
      const r = gerarRelatorio(ctx, id, id === 'pecas-paradas' ? { dias: 10, agrupar: 'peca' } : {});
      expect(r.linhas.length, id).toBeGreaterThan(0);
      expect(r.resumo.every((n) => n.significado.endsWith('.')), id).toBe(true);
      expect(html(r, 'Loja')).not.toMatch(/undefined|NaN|\[object/);
      expect(await executarOperacao(registro, op, 'relatorios.relatorio.exportar', { id, filtros: id === 'pecas-paradas' ? { dias: 10, agrupar: 'peca' } : {}, formato: 'excel' }, () => undefined)).toMatchObject({ ok: true });
    }
    const errado = await executarOperacao(registro, op, 'relatorios.relatorio.gerar', { id: 'lucro', filtros: { periodo: 'escolher', inicio: '2026-02-30' } }, () => undefined);
    expect(errado).toMatchObject({ ok: false, erro: { mensagem: 'Data inválida.' } });
  });
});
