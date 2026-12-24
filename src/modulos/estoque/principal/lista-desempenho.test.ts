/** Lista de produtos com volume. Só roda quando pedido: MEDIR=1 npx vitest run src/modulos/estoque/principal/lista-desempenho */
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { abrirBanco } from '../../../principal/banco/driver';
import { migracoesDoPrograma } from '../../../principal/banco/migracoes';
import { migrar } from '../../../principal/banco/migrador';
import { buscarPecas, pecaPorCodigo } from '../../comum/principal/servico';
import { modulos } from '../../principal';
import { ORDENS_PRODUTOS, type FiltroProdutos } from '../contrato';
import { lerProduto, listarProdutos, totaisDosProdutos } from './produtos';

it.runIf(process.env.MEDIR)('2.000 produtos com foto e 20.000 variações', { timeout: 120_000 }, () => {
  const pasta = mkdtempSync(join(tmpdir(), 'medir-lista-'));
  const banco = abrirBanco(join(pasta, 'loja.db'));
  try {
    const agora = '2026-12-23 18:00:00';
    migrar(banco, migracoesDoPrograma(modulos), () => agora);
    const ctx = { banco, agora: () => agora };
    banco.transacao(() => {
      for (let p = 1; p <= 2000; p++) {
        banco.executar(
          'INSERT INTO produtos (id, nome, custo_centavos, preco_centavos, estoque_minimo, criado_em, atualizado_em) VALUES (?, ?, 2000, 5000, 2, ?, ?)',
          [p, `Produto ${(p * 7919) % 2000}`, agora, agora],
        );
        banco.executar("INSERT INTO produto_fotos VALUES (?, 'image/jpeg', ?)", [p, randomBytes(90_000)]);
        banco.executar('INSERT INTO produto_miniaturas VALUES (?, ?)', [p, randomBytes(3000)]);
        for (let v = 0; v < 10; v++) {
          const { id } = banco.executar('INSERT INTO variacoes (produto_id, tamanho_id, cor_id, codigo_barras, criado_em) VALUES (?, ?, ?, ?, ?)', [
            p, 2 + (v % 5), 2 + Math.floor(v / 5), `${p}-${v}`, agora,
          ]);
          banco.executar(
            `INSERT INTO movimentacoes (variacao_id, tipo, delta_disponivel, delta_condicional, custo_unitario_centavos, motivo, origem_tipo, criado_em)
             VALUES (?, 'saldo_inicial', ?, 0, 2000, 'x', 'ajuste', ?)`, [id, 1 + (v % 4), agora]);
        }
      }
    });
    /** Mediana de 9 vezes, já em texto, como vai para a tela. Tempo de processador: a máquina é dividida com outros trabalhos. */
    const medir = (nome: string, fn: () => unknown) => {
      let bytes = 0;
      const tempos = Array.from({ length: 9 }, () => {
        const inicio = process.cpuUsage();
        bytes = JSON.stringify(fn()).length;
        const { user, system } = process.cpuUsage(inicio);
        return (user + system) / 1000;
      }).sort((a, b) => a - b);
      const ms = tempos[4] ?? 0;
      process.stdout.write(`${ms.toFixed(0).padStart(6)} ms ${(bytes / 1024).toFixed(0).padStart(7)} KB  ${nome}\n`);
      return ms;
    };
    const pagina: FiltroProdutos = { limite: 50 };
    const ids = listarProdutos(ctx, pagina).map((p) => p.id);
    medir('ler() de 50 produtos (o que a tela fazia por linha)', () => ids.map((id) => lerProduto(ctx, id)));
    medir('lista inteira, sem página', () => listarProdutos(ctx, {}));
    const depois = medir('página de 50', () => listarProdutos(ctx, pagina));
    medir('última página', () => listarProdutos(ctx, { ...pagina, inicio: 1950 }));
    medir('página de 50 com busca', () => listarProdutos(ctx, { ...pagina, texto: 'produto 12' }));
    for (const ordem of ORDENS_PRODUTOS) medir(`página de 50 por ${ordem}, decrescente`, () => listarProdutos(ctx, { ...pagina, ordem, sentido: 'decrescente' }));
    const codigos = Array.from({ length: 1000 }, (_, i) => `${1 + ((i * 37) % 2000)}-${i % 10}`);
    medir('mil leituras por código', () => codigos.map((c) => pecaPorCodigo(ctx, c)));
    medir('busca de peças, 20', () => buscarPecas(ctx, 'produto 12', 20));
    medir('busca de peças, 200', () => buscarPecas(ctx, 'produto 12', 200));
    medir('totais', () => totaisDosProdutos(ctx, {}));
    expect(ids).toHaveLength(50);
    expect(depois).toBeLessThan(1000);
  } finally {
    banco.fechar();
    rmSync(pasta, { recursive: true, force: true });
  }
});
