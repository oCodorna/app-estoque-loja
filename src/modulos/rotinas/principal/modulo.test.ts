import { expect, it, vi } from 'vitest';
import { criarCliente, criarContextoTeste, criarPeca, plataformaFalsa } from '../../../../testes/apoio';
import type { ServicoBackup } from '../../../principal/backup/servico';
import type { ContextoOperacao } from '../../../principal/nucleo/contexto';
import { executarOperacao, montarRegistro } from '../../../principal/registro';
import { rotinas } from '.';

function montar(caminho: string | null) {
  const base = criarContextoTeste();
  const abrirArquivo = vi.fn(async () => undefined);
  const salvarArquivo = vi.fn(async (_o: { nomeSugerido: string }) => caminho);
  const ctx: ContextoOperacao = {
    ...base,
    plataforma: plataformaFalsa({ abrirArquivo, salvarArquivo }),
    backup: { emManutencao: () => false } as unknown as ServicoBackup,
    sistema: { versao: 'teste', problemaNosDados: () => null },
  };
  const registro = montarRegistro([rotinas]);
  const chamar = (nome: string, entrada?: unknown) => executarOperacao(registro, ctx, nome, entrada, vi.fn());
  return { ctx, chamar, abrirArquivo, salvarArquivo };
}

it('valida a entrada e devolve mensagem no campo certo', async () => {
  const { chamar } = montar(null);
  expect(await chamar('rotinas.contas.criar', { pedido: 'pedido-1', descricao: ' ', valorCentavos: 1, parcelas: 1, primeiroVencimento: '2027-01-01' })).toEqual({
    ok: false,
    erro: { codigo: 'validacao', mensagem: 'Preencha o campo Descrição.', campo: 'descricao' },
  });
  expect(await chamar('rotinas.contas.criar', { pedido: 'pedido-1', descricao: 'Luz', valorCentavos: null, parcelas: 1, primeiroVencimento: '2027-02-30' })).toMatchObject({
    ok: false,
    erro: { campo: 'valorCentavos', mensagem: 'Informe um valor em dinheiro.' },
  });
});

it('comprovante salva com nome claro e abre; desistir de salvar não é erro', async () => {
  const { ctx, chamar, abrirArquivo, salvarArquivo } = montar('/tmp/c.pdf');
  const id = await chamar('rotinas.condicional.criar', {
    pedido: 'pedido-1',
    clienteId: criarCliente(ctx),
    retornoPrevisto: '2026-12-26',
    itens: [{ variacaoId: criarPeca(ctx, { saldo: 1 }), quantidade: 1 }],
  });
  expect(id).toEqual({ ok: true, valor: 1 });
  expect(await chamar('rotinas.condicional.comprovante', { id: 1 })).toEqual({ ok: true, valor: '/tmp/c.pdf' });
  expect(salvarArquivo.mock.calls[0]?.[0].nomeSugerido).toBe('Condicional 1.pdf');
  expect(abrirArquivo).toHaveBeenCalledWith('/tmp/c.pdf');
  salvarArquivo.mockResolvedValueOnce(null);
  expect(await chamar('rotinas.condicional.comprovante', { id: 1 })).toEqual({ ok: true, valor: null });
  expect(abrirArquivo).toHaveBeenCalledTimes(1);
});
