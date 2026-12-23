/** Medição com volume de alguns anos de loja. Só roda quando pedido: MEDIR=1 npx vitest run src/modulos/relatorios/principal/desempenho */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import type { ContextoTeste } from '../../../../testes/apoio';
import { modulos } from '../../principal';
import { somarDias } from '../../../compartilhado/datas';
import { abrirBanco } from '../../../principal/banco/driver';
import { migracoesDoPrograma } from '../../../principal/banco/migracoes';
import { migrar } from '../../../principal/banco/migrador';
import { RELATORIOS, definicao, type Filtros, type IdRelatorio } from '../contrato';
import { comoOperacao } from './apoio-teste';
import { planilha } from './exportar';
import { gerarRelatorio } from './gerar';
import { lerPainel } from './painel';

const LIMITE_MS = 1000;

it.runIf(process.env.MEDIR)('3 mil variações e 50 mil itens vendidos', { timeout: 120_000 }, async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'medir-relatorios-'));
  const banco = abrirBanco(join(pasta, 'loja.db'));
  try {
    const agora = '2026-12-23 18:00:00';
    migrar(banco, migracoesDoPrograma(modulos), () => agora);
    const ctx: ContextoTeste = { banco, agora: () => agora, irPara: () => undefined };
    encher(ctx);
    const itens = banco.valor<number>('SELECT COUNT(*) FROM venda_itens');
    const medidas: [string, number][] = [];
    const medir = <T>(nome: string, fn: () => T): T => {
      // Tempo de processador, não de relógio: a máquina de desenvolvimento é dividida com outros trabalhos.
      const inicio = process.cpuUsage();
      const saida = fn();
      const { user, system } = process.cpuUsage(inicio);
      medidas.push([nome, Math.round((user + system) / 1000)]);
      return saida;
    };
    medir('painel', () => lerPainel(comoOperacao(ctx)));
    const tudo: Filtros = { periodo: 'escolher', inicio: '2024-01-01', fim: '2026-12-31' };
    for (const id of Object.keys(RELATORIOS) as IdRelatorio[]) {
      for (const { valor: agrupar } of definicao(id).agrupar ?? [{ valor: undefined }]) {
        medir(`${id} ${agrupar ?? ''} (3 anos)`, () => gerarRelatorio(ctx, id, { ...tudo, agrupar }));
      }
      if (definicao(id).periodo) medir(`${id} (mês)`, () => gerarRelatorio(ctx, id));
    }
    const estoque = gerarRelatorio(ctx, 'estoque-posicao', { situacao: 'todos' });
    const inicio = performance.now();
    await planilha(estoque, 'Loja');
    const msPlanilha = Math.round(performance.now() - inicio);
    process.stdout.write(`${itens} itens; planilha com ${estoque.linhas.length} linhas em ${msPlanilha} ms\n${medidas.sort((a, b) => b[1] - a[1]).map(([n, ms]) => `${String(ms).padStart(6)} ms  ${n}`).join('\n')}`);
    expect(itens).toBeGreaterThanOrEqual(50_000);
    expect(estoque.linhas).toHaveLength(3000);
    expect(medidas.filter(([, ms]) => ms > LIMITE_MS)).toEqual([]);
  } finally {
    banco.fechar();
    rmSync(pasta, { recursive: true, force: true });
  }
});

/** 250 produtos x 3 cores x 4 tamanhos; 20,5 mil vendas de 2 ou 3 itens em 3 anos. Grava direto nas tabelas, por ser rápido. */
function encher({ banco }: ContextoTeste): void {
  let x = 7;
  const sorteio = (n: number) => (x = (x * 48271) % 2147483647) % n;
  const DIAS = 1080;
  const inicio = somarDias('2026-12-23', -DIAS);
  banco.transacao(() => {
    for (const t of ['categorias', 'marcas', 'colecoes', 'fornecedores', 'vendedores', 'clientes']) {
      for (let i = 1; i <= 10; i++) banco.executar(`INSERT INTO ${t} (nome, criado_em) VALUES (?, ?)`, [`${t} ${i}`, inicio]);
    }
    for (let p = 1; p <= 250; p++) {
      banco.executar(
        `INSERT INTO produtos (id, nome, categoria_id, marca_id, colecao_id, fornecedor_id, custo_centavos, preco_centavos, estoque_minimo, criado_em, atualizado_em)
         VALUES (?, ?, ?, ?, ?, ?, 3000, 8000, 2, ?, ?)`,
        [p, `Produto ${p}`, 1 + (p % 10), 1 + (p % 7), 1 + (p % 3), 1 + (p % 5), inicio, inicio],
      );
      for (let k = 0; k < 12; k++) {
        const id = (p - 1) * 12 + k + 1;
        banco.executar('INSERT INTO variacoes (id, produto_id, tamanho_id, cor_id, codigo_barras, criado_em) VALUES (?, ?, ?, ?, ?, ?)', [
          id, p, 3 + (k % 4), 2 + Math.floor(k / 4), String(id), inicio,
        ]);
        banco.executar(
          `INSERT INTO movimentacoes (variacao_id, tipo, delta_disponivel, delta_condicional, custo_unitario_centavos, motivo, origem_tipo, criado_em)
           VALUES (?, 'saldo_inicial', ?, 0, 3000, 'x', 'importacao', ?)`,
          [id, 10 + sorteio(25), `${inicio} 08:00:00`],
        );
      }
    }
    let venda = 0;
    for (let d = 0; d < DIAS; d++) {
      const dia = somarDias(inicio, d + 1);
      const caixa = banco.executar("INSERT INTO caixas (status, aberto_em, fechado_em, saldo_inicial_centavos) VALUES ('fechado', ?, ?, 0)", [`${dia} 08:00:00`, `${dia} 19:00:00`]).id;
      for (let i = 0; i < 19; i++) {
        venda += 1;
        const momento = `${dia} ${String(9 + (i % 9)).padStart(2, '0')}:00:00`;
        const itens = 2 + (venda % 2);
        const total = itens * 8000;
        banco.executar('INSERT INTO vendas (id, vendedor_id, caixa_id, subtotal_centavos, total_centavos, criado_em) VALUES (?, ?, ?, ?, ?, ?)', [
          venda, 1 + sorteio(10), caixa, total, total, momento,
        ]);
        for (let k = 0; k < itens; k++) {
          const variacao = 1 + sorteio(3000);
          banco.executar(
            `INSERT INTO venda_itens (venda_id, variacao_id, descricao, quantidade, preco_unitario_centavos, custo_unitario_centavos, total_centavos)
             VALUES (?, ?, 'x', 1, 8000, 3000, 8000)`,
            [venda, variacao],
          );
          banco.executar(
            `INSERT INTO movimentacoes (variacao_id, tipo, delta_disponivel, delta_condicional, custo_unitario_centavos, motivo, origem_tipo, origem_id, criado_em)
             VALUES (?, 'venda', -1, 0, 3000, 'x', 'venda', ?, ?)`,
            [variacao, venda, momento],
          );
        }
        banco.executar("INSERT INTO pagamentos (venda_id, forma, valor_centavos, criado_em) VALUES (?, ?, ?, ?)", [venda, i % 5 === 0 ? 'crediario' : 'pix', total, momento]);
        if (i % 5 === 0) {
          const c = banco.executar('INSERT INTO crediarios (cliente_id, venda_id, valor_centavos, criado_em) VALUES (?, ?, ?, ?)', [1 + sorteio(10), venda, total, momento]).id;
          const parcela = banco.executar('INSERT INTO crediario_parcelas (crediario_id, numero, vencimento, valor_centavos) VALUES (?, 1, ?, ?)', [c, somarDias(dia, 30), total]).id;
          if (sorteio(10) > 0) banco.executar("INSERT INTO parcela_baixas (parcela_id, tipo, valor_centavos, criado_em) VALUES (?, 'perda', ?, ?)", [parcela, total, momento]);
        }
      }
    }
  });
}
