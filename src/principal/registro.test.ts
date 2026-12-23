import { beforeEach, describe, expect, it, vi } from 'vitest';
import { criarContextoTeste, criarPeca, plataformaFalsa } from '../../testes/apoio';
import type { Operacao } from '../compartilhado/contrato';
import type { ContextoOperacao } from './nucleo/contexto';
import { ErroNegocio } from './nucleo/erros';
import { movimentar } from './nucleo/estoque';
import { quantidade, z } from './nucleo/validacao';
import { consulta, definirModulo, executarOperacao, gravacao, montarRegistro } from './registro';

interface ContratoTeste {
  'teste.dobrar': Operacao<{ quantidade: number }, number>;
  'teste.gravarEFalhar': Operacao<undefined, null>;
  'teste.repetir': Operacao<undefined, null>;
  'teste.defeito': Operacao<undefined, null>;
}
let ctx: ContextoOperacao;
let peca: number;
let manutencao: boolean;
const registrarErro = vi.fn();
const pecaAjuste = () => ({ variacaoId: peca, tipo: 'ajuste_entrada', quantidade: 1, motivo: 'x', origem: { tipo: 'ajuste', id: null } }) as const;

const modulo = definirModulo<ContratoTeste>({
  nome: 'teste',
  operacoes: {
    'teste.dobrar': consulta(z.object({ quantidade }), (_ctx, e) => e.quantidade * 2),
    'teste.gravarEFalhar': gravacao(z.undefined(), (c) => {
      movimentar(c, pecaAjuste());
      throw new ErroNegocio('Deu errado.', 'conflito', 'campo');
    }),
    'teste.repetir': gravacao(z.undefined(), (c) => {
      for (let i = 0; i < 2; i++) c.banco.executar("INSERT INTO marcas (nome, criado_em) VALUES ('A', 'x')");
      return null;
    }),
    'teste.defeito': consulta(z.undefined(), () => {
      throw new TypeError('x is not a function');
    }),
  },
});
const executar = (nome: string, entrada?: unknown) =>
  executarOperacao(montarRegistro([modulo]), ctx, nome, entrada, registrarErro);

beforeEach(() => {
  registrarErro.mockClear();
  manutencao = false;
  const base = criarContextoTeste();
  peca = criarPeca(base);
  ctx = {
    ...base,
    plataforma: plataformaFalsa(),
    backup: { emManutencao: () => manutencao } as ContextoOperacao['backup'],
    sistema: { versao: '0', problemaNosDados: () => null },
  };
});

describe('executarOperacao', () => {
  it('valida a entrada com mensagem em português e aponta o campo', async () => {
    expect(await executar('teste.dobrar', { quantidade: 4 })).toEqual({ ok: true, valor: 8 });
    expect(await executar('teste.dobrar', { quantidade: 0 })).toEqual({
      ok: false,
      erro: { codigo: 'validacao', mensagem: 'A quantidade precisa ser pelo menos 1.', campo: 'quantidade' },
    });
  });

  it('gravacao desfaz tudo quando falha', async () => {
    expect(await executar('teste.gravarEFalhar')).toEqual({
      ok: false,
      erro: { codigo: 'conflito', mensagem: 'Deu errado.', campo: 'campo' },
    });
    expect(ctx.banco.valor('SELECT COUNT(*) FROM movimentacoes')).toBe(0);
  });

  it('traduz erro do banco e esconde defeito do programa, que vai para o log', async () => {
    expect(await executar('teste.repetir')).toMatchObject({ erro: { mensagem: 'Já existe um cadastro com esses dados.' } });
    expect(registrarErro).not.toHaveBeenCalled();
    const r = await executar('teste.defeito');
    expect(r).toMatchObject({ ok: false, erro: { codigo: 'interno' } });
    expect(JSON.stringify(r)).not.toContain('function');
    expect(await executar('teste.inexistente')).toMatchObject({ erro: { codigo: 'interno' } });
    expect(registrarErro).toHaveBeenCalledTimes(2);
  });

  it('segura as operações durante a restauração', async () => {
    manutencao = true;
    expect(await executar('teste.dobrar', { quantidade: 1 })).toMatchObject({ erro: { codigo: 'manutencao' } });
  });

  it('recusa nome fora do módulo ou repetido', () => {
    expect(() => montarRegistro([modulo, modulo])).toThrow(/duas vezes/);
    expect(() => montarRegistro([{ ...modulo, nome: 'outro' }])).toThrow(/precisa começar/);
  });
});
