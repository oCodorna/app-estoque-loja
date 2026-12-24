import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { criarContextoTeste, criarPeca, plataformaFalsa, type ContextoTeste } from '../../../../testes/apoio';
import { abrirBanco } from '../../../principal/banco/driver';
import { migracoesDoPrograma } from '../../../principal/banco/migracoes';
import { migrar } from '../../../principal/banco/migrador';
import type { ContextoOperacao } from '../../../principal/nucleo/contexto';
import { movimentar } from '../../../principal/nucleo/estoque';
import { fazerMiniatura } from '../../../principal/nucleo/miniaturas';
import { executarOperacao, montarRegistro } from '../../../principal/registro';
import type { Peca } from '../../comum/contrato';
import { modulos } from '../../principal';
import { ORDENS_PRODUTOS, type ProdutoLinha, type ProdutoParaSalvar } from '../contrato';
import { listarComMiniaturas, listarProdutos, salvarProduto, totaisDosProdutos } from './produtos';

let ctx: ContextoTeste;
/** "Reduz" para o primeiro byte da foto: dá para saber de qual foto a miniatura veio. */
const reduzirImagem = vi.fn((dados: Uint8Array): Uint8Array | null => dados.slice(0, 1));
const op = () => ({ ...ctx, plataforma: plataformaFalsa({ reduzirImagem }), backup: { emManutencao: () => false } }) as unknown as ContextoOperacao;
beforeEach(() => {
  ctx = criarContextoTeste();
  reduzirImagem.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
});

const [P, M, G, PRETO, AZUL] = [3, 4, 5, 2, 5];
const novo = (partes: Partial<ProdutoParaSalvar>): ProdutoParaSalvar => ({
  nome: 'Camiseta', custoCentavos: 2000, precoCentavos: 5000, estoqueMinimo: 0, variacoes: [{ tamanhoId: 1, corId: 1 }], ...partes,
});
const variacao = (produtoId: number, corId: number, tamanhoId: number) =>
  ctx.banco.valor<number>('SELECT id FROM variacoes WHERE produto_id = ? AND cor_id = ? AND tamanho_id = ?', [produtoId, corId, tamanhoId]);
const por = (variacaoId: number, quantidade: number) => {
  movimentar(ctx, { variacaoId, tipo: 'saldo_inicial', quantidade, motivo: 'Saldo inicial', origem: { tipo: 'ajuste', id: null } });
};
const foto = (...bytes: number[]) => `data:image/jpeg;base64,${Buffer.from(bytes).toString('base64')}`;
const primeira = (linhas: ProdutoLinha[]) => {
  const [linha] = linhas;
  if (!linha) throw new Error('Lista vazia');
  return linha;
};

it('soma as cores de cada tamanho e avisa a falta numa cor só, sem contar condicional nem variação desativada', () => {
  // Fora de ordem de propósito: vale a ordem do cadastro das cores e a dos tamanhos.
  const id = salvarProduto(ctx, novo({
    estoqueMinimo: 2,
    variacoes: [
      { corId: AZUL, tamanhoId: G }, { corId: PRETO, tamanhoId: M }, { corId: AZUL, tamanhoId: M, estoqueMinimo: 1 }, { corId: PRETO, tamanhoId: P },
    ],
  }));
  por(variacao(id, PRETO, M), 6);
  por(variacao(id, PRETO, P), 3);
  por(variacao(id, AZUL, G), 5);
  movimentar(ctx, { variacaoId: variacao(id, AZUL, G), tipo: 'condicional_saida', quantidade: 2, motivo: 'Condicional', origem: { tipo: 'condicional', id: 1 } });
  const linha = primeira(listarProdutos(ctx, {}));
  expect(linha.cores).toEqual([{ id: PRETO, nome: 'Preto', hex: '#1a1a1a' }, { id: AZUL, nome: 'Azul', hex: '#2458a6' }]);
  expect(linha.tamanhos).toEqual([
    { id: P, nome: 'P', saldo: 3, minimo: 2, faltaEmAlgumaCor: false },
    { id: M, nome: 'M', saldo: 6, minimo: 3, faltaEmAlgumaCor: true },
    { id: G, nome: 'G', saldo: 3, minimo: 2, faltaEmAlgumaCor: false },
  ]);
  expect(linha).toMatchObject({ disponivel: 12, condicional: 2, variacoes: 4, abaixoMinimo: 1, miniatura: null });

  ctx.banco.executar('UPDATE variacoes SET ativo = 0 WHERE id = ?', [variacao(id, AZUL, M)]);
  expect(primeira(listarProdutos(ctx, {})).tamanhos[1]).toEqual({ id: M, nome: 'M', saldo: 6, minimo: 2, faltaEmAlgumaCor: false });
  // Com filtro, cores e tamanhos acompanham os totais da linha.
  const azul = primeira(listarProdutos(ctx, { corId: AZUL }));
  expect(azul).toMatchObject({ disponivel: 3, cores: [{ nome: 'Azul' }], tamanhos: [{ nome: 'G', saldo: 3 }] });
});

it('produto sem grade traz o tamanho único e a cor única', () => {
  por(variacao(salvarProduto(ctx, novo({ estoqueMinimo: 5 })), 1, 1), 4);
  expect(primeira(listarProdutos(ctx, {}))).toMatchObject({
    miniatura: null,
    cores: [{ id: 1, nome: 'Única', hex: null }],
    tamanhos: [{ id: 1, nome: 'Único', saldo: 4, minimo: 5, faltaEmAlgumaCor: true }],
  });
});

it('traz uma página, na mesma ordem da lista inteira, e os totais do filtro todo', () => {
  for (const nome of ['Saia', 'Blusa', 'Água', 'Calça', 'Vestido']) criarPeca(ctx, { nome, saldo: 2 });
  const nomes = (l: ProdutoLinha[]) => l.map((p) => p.nome);
  expect(nomes(listarProdutos(ctx, {}))).toEqual(['Água', 'Blusa', 'Calça', 'Saia', 'Vestido']);
  expect(nomes(listarProdutos(ctx, { inicio: 2, limite: 2 }))).toEqual(['Calça', 'Saia']);
  expect(listarProdutos(ctx, { inicio: 9, limite: 2 })).toEqual([]);
  expect(totaisDosProdutos(ctx, { inicio: 2, limite: 2 })).toEqual({ produtos: 5, disponivel: 10, condicional: 0 });
  expect(totaisDosProdutos(ctx, { texto: 'nada disso' })).toEqual({ produtos: 0, disponivel: 0, condicional: 0 });
});

it('ordena por qualquer coluna antes da página, sem ligar para acento, com desempate por nome e id', () => {
  const criar = (nome: string, preco: number, saldo: number, marca: string | null, referencia: string | null) => {
    const v = criarPeca(ctx, { nome, preco, saldo });
    const marcaId = marca && ctx.banco.valor<number>("INSERT INTO marcas (nome, criado_em) VALUES (?, 'x') ON CONFLICT DO UPDATE SET nome = nome RETURNING id", [marca]);
    ctx.banco.executar('UPDATE produtos SET marca_id = ?, referencia = ?, categoria_id = NULL WHERE id = (SELECT produto_id FROM variacoes WHERE id = ?)', [marcaId, referencia, v]);
  };
  criar('saia', 3000, 5, 'Única', 'B2');
  criar('Água', 9000, 1, null, null);
  criar('Blusa', 3000, 5, 'água viva', 'a1');
  criar('ábaco', 5000, 0, 'Única', 'C3');
  criar('Blusa', 3000, 9, null, null);
  const ver = (f: Parameters<typeof listarProdutos>[1]) => listarProdutos(ctx, f).map((p) => `${p.nome} ${p.disponivel}`);
  expect(ver({})).toEqual(['ábaco 0', 'Água 1', 'Blusa 5', 'Blusa 9', 'saia 5']);
  expect(ver({ ordem: 'nome', sentido: 'crescente' })).toEqual(ver({}));
  expect(ver({ sentido: 'decrescente' })).toEqual(['saia 5', 'Blusa 5', 'Blusa 9', 'Água 1', 'ábaco 0']);
  expect(ver({ ordem: 'preco' })).toEqual(['Blusa 5', 'Blusa 9', 'saia 5', 'ábaco 0', 'Água 1']);
  expect(ver({ ordem: 'preco', sentido: 'decrescente' })).toEqual(['Água 1', 'ábaco 0', 'Blusa 5', 'Blusa 9', 'saia 5']);
  expect(ver({ ordem: 'disponivel', sentido: 'decrescente', limite: 2 })).toEqual(['Blusa 9', 'Blusa 5']);
  expect(ver({ ordem: 'disponivel', sentido: 'decrescente', limite: 2, inicio: 2 })).toEqual(['saia 5', 'Água 1']);
  // Sem marca ou sem referência: no fim, nos dois sentidos.
  expect(ver({ ordem: 'marca' })).toEqual(['Blusa 5', 'ábaco 0', 'saia 5', 'Água 1', 'Blusa 9']);
  expect(ver({ ordem: 'marca', sentido: 'decrescente' })).toEqual(['ábaco 0', 'saia 5', 'Blusa 5', 'Água 1', 'Blusa 9']);
  expect(ver({ ordem: 'referencia', sentido: 'decrescente' })).toEqual(['ábaco 0', 'saia 5', 'Blusa 5', 'Água 1', 'Blusa 9']);
  for (const ordem of ORDENS_PRODUTOS) {
    const inteira = ver({ ordem });
    expect([0, 1, 2, 3, 4].flatMap((inicio) => ver({ ordem, inicio, limite: 1 }))).toEqual(inteira);
  }
});

it('pela operação: a miniatura nasce ao gravar, muda com a foto e some com ela; página errada é recusada', async () => {
  const registro = montarRegistro(modulos);
  const pedir = async (nome: string, entrada: unknown) => executarOperacao(registro, op(), nome, entrada, () => undefined);
  const lista = async () => {
    const r = await pedir('estoque.produtos.listar', { limite: 50 });
    if (!r.ok) throw new Error(r.erro.mensagem);
    return primeira(r.valor as ProdutoLinha[]);
  };
  const r = await pedir('estoque.produtos.salvar', novo({ foto: foto(7, 7, 7) }));
  expect(r.ok).toBe(true);
  const { id } = await lista();
  expect(reduzirImagem).toHaveBeenCalledTimes(1);
  expect((await lista()).miniatura).toBe(foto(7));
  await pedir('estoque.produtos.salvar', novo({ id, foto: foto(9, 9) }));
  expect((await lista()).miniatura).toBe(foto(9));
  await pedir('estoque.produtos.salvar', novo({ id, nome: 'Outro nome' }));
  expect(await lista()).toMatchObject({ nome: 'Outro nome', miniatura: foto(9) });
  expect(reduzirImagem).toHaveBeenCalledTimes(2);
  await pedir('estoque.produtos.salvar', novo({ id, foto: null }));
  expect((await lista()).miniatura).toBeNull();
  expect(ctx.banco.valor('SELECT COUNT(*) FROM produto_miniaturas')).toBe(0);
  expect((await pedir('estoque.produtos.listar', { limite: 0 })).ok).toBe(false);
  expect((await pedir('estoque.produtos.listar', { ordem: 'custo' })).ok).toBe(false);
  expect((await pedir('estoque.produtos.listar', { ordem: 'marca', sentido: 'decrescente' })).ok).toBe(true);
});

it('foto que não dá para reduzir, ou que ficou grande, não impede de gravar nem é tentada de novo', () => {
  const id = salvarProduto(ctx, novo({ foto: foto(1) }));
  reduzirImagem.mockReturnValueOnce(null);
  expect(primeira(listarComMiniaturas(op(), { limite: 50 })).miniatura).toBeNull();
  listarComMiniaturas(op(), { limite: 50 });
  expect(reduzirImagem).toHaveBeenCalledTimes(1);
  reduzirImagem.mockReturnValueOnce(new Uint8Array(30_000));
  fazerMiniatura(op(), id);
  expect(primeira(listarProdutos(ctx, { limite: 50 })).miniatura).toBeNull();
});

it('atualização com fotos antigas: os dados ficam, a página sai com as que deram tempo e o resto é feito depois', () => {
  const migracoes = migracoesDoPrograma(modulos);
  const banco = abrirBanco(':memory:');
  const antigas = migracoes.filter((m) => m.numero < 500);
  migrar(banco, antigas, () => '2026-12-23 10:00:00');
  ctx = { ...ctx, banco };
  const ids = [11, 12, 13].map((n) => salvarProduto(ctx, novo({ nome: `Peça ${n}`, foto: foto(n, 0, 0) })));
  expect(migrar(banco, migracoes, () => '2026-12-23 11:00:00')).toEqual([500, 501, 502, 503]);
  expect(banco.valor('SELECT COUNT(*) FROM produto_fotos')).toBe(3);

  vi.useFakeTimers();
  // A primeira foto gasta todo o tempo que a lista pode esperar.
  reduzirImagem.mockImplementationOnce((dados) => {
    vi.advanceTimersByTime(1000);
    return dados.slice(0, 1);
  });
  expect(listarComMiniaturas(op(), { limite: 2 }).map((l) => l.miniatura)).toEqual([foto(11), null]);
  vi.runAllTimers();
  expect(reduzirImagem).toHaveBeenCalledTimes(3);
  expect(listarComMiniaturas(op(), { limite: 50 }).map((l) => [l.id, l.miniatura])).toEqual(ids.map((id, i) => [id, foto(11 + i)]));
  expect(vi.getTimerCount()).toBe(0);
  // Sem página, a lista não carrega imagem.
  expect(listarComMiniaturas(op(), {}).map((l) => l.miniatura)).toEqual([null, null, null]);

  // Dados fechados no meio (restauração): para sem erro e recomeça na próxima lista.
  banco.executar('DELETE FROM produto_miniaturas');
  reduzirImagem.mockImplementationOnce((dados) => {
    vi.advanceTimersByTime(1000);
    return dados.slice(0, 1);
  });
  listarComMiniaturas(op(), { limite: 1 });
  const { um } = banco;
  banco.um = () => {
    throw new Error('fechado');
  };
  vi.runAllTimers();
  banco.um = um;
  expect(banco.valor('SELECT COUNT(*) FROM produto_miniaturas')).toBe(1);
  listarComMiniaturas(op(), { limite: 50 });
  expect(banco.valor('SELECT COUNT(*) FROM produto_miniaturas')).toBe(3);
  vi.runAllTimers();
});

it('a peça da busca, do leitor e da venda traz cor e miniatura; a que falta vem nula e é feita depois, a pedida primeiro', async () => {
  const registro = montarRegistro(modulos);
  const o = op();
  const pedir = async <T>(nome: string, entrada: unknown) => {
    const r = await executarOperacao(registro, o, nome, entrada, () => undefined);
    if (!r.ok) throw new Error(r.erro.mensagem);
    return r.valor as T;
  };
  const ids = [21, 22, 23].map((n) => salvarProduto(ctx, novo({ nome: `Peça ${n}`, foto: foto(n, 0), variacoes: [{ corId: AZUL, tamanhoId: M }] })));
  const semFoto = criarPeca(ctx, { nome: 'Lisa' });
  const ultima = ctx.banco.um<{ id: number; codigo: string }>('SELECT id, codigo_barras AS codigo FROM variacoes WHERE produto_id = ?', [ids[2] ?? 0]);
  if (!ultima) throw new Error('Sem peça');
  const ler = () => pedir<Peca>('comum.pecas.porCodigo', { codigo: ultima.codigo });

  vi.useFakeTimers();
  expect(await ler()).toMatchObject({ corNome: 'Azul', corHex: '#2458a6', tamanhoNome: 'M', miniatura: null });
  expect(reduzirImagem).not.toHaveBeenCalled();
  vi.advanceTimersToNextTimer();
  expect(await ler()).toMatchObject({ miniatura: foto(23) });
  expect(reduzirImagem).toHaveBeenCalledTimes(1);
  vi.runAllTimers();
  expect(reduzirImagem).toHaveBeenCalledTimes(3);

  expect((await pedir<Peca[]>('comum.pecas.buscar', { texto: 'peca' })).map((p) => p.miniatura)).toEqual([foto(21), foto(22), foto(23)]);
  expect(await pedir('vendas.pecas.conferir', { variacaoIds: [ultima.id, semFoto] })).toMatchObject([{ miniatura: foto(23) }, { corHex: '#2458a6', miniatura: null }]);
  expect(await pedir('vendas.pecas.grade', { produtoId: ids[2] })).toMatchObject({ pecas: [{ corHex: '#2458a6', miniatura: foto(23) }] });
  expect(vi.getTimerCount()).toBe(0); // peça sem foto não chama trabalho nenhum
});
