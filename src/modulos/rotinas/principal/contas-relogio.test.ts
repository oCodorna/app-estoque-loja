import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { plataformaFalsa } from '../../../../testes/apoio';
import { criarAplicacao } from '../../../principal/aplicacao';
import { gerarFixas, listarContas, salvarFixa } from './contas';

it('relógio em 2036 não cria dez anos de aluguel; confirmada a data, as despesas voltam a nascer', async () => {
  const raiz = mkdtempSync(join(tmpdir(), 'fixas-teste-'));
  let momento = '2026-12-23 10:00:00';
  const app = await criarAplicacao({
    pastaDados: join(raiz, 'dados'), pastaBackup: join(raiz, 'copias'), versao: '0', plataforma: plataformaFalsa(), agora: () => momento,
  });
  try {
    salvarFixa(app.ctx, { pedido: 'pedido-fixa-1', descricao: 'Aluguel', valorCentavos: 100000, diaVencimento: 5 });
    const antes = listarContas(app.ctx, 'abertas').length;
    momento = '2036-12-23 10:00:00';
    expect(gerarFixas(app.ctx)).toBe(0);
    expect(listarContas(app.ctx, 'abertas')).toHaveLength(antes);
    momento = '2027-02-23 10:00:00'; // dois meses fechada: a pessoa confirma e o programa segue
    expect(gerarFixas(app.ctx)).toBe(0);
    app.relogio.confirmar();
    expect(gerarFixas(app.ctx)).toBeGreaterThan(0);
  } finally {
    app.gerente.fechar();
    rmSync(raiz, { recursive: true, force: true });
  }
});
