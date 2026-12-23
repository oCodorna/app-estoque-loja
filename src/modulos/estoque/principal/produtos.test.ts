import { beforeEach, describe, expect, it } from 'vitest';
import { criarContextoTeste, type ContextoTeste } from '../../../../testes/apoio';
import { ean13Valido } from '../../../compartilhado/codigo-barras';
import { movimentar } from '../../../principal/nucleo/estoque';
import { pecaPorCodigo } from '../../comum/principal/servico';
import type { ProdutoParaSalvar, VariacaoParaSalvar } from '../contrato';
import { definirFornecedorAtivo, listarFornecedores, salvarFornecedor } from './fornecedores';
import { definirProdutoAtivo, lerHistorico, lerProduto, listarOpcoes, listarProdutos, salvarProduto } from './produtos';

const [P, M, G] = [3, 4, 5];
const [PRETO, AZUL] = [2, 5];
const grade = (cores: number[], tamanhos: number[]): VariacaoParaSalvar[] =>
  cores.flatMap((corId) => tamanhos.map((tamanhoId) => ({ corId, tamanhoId })));
const dados = (partes: Partial<ProdutoParaSalvar> = {}): ProdutoParaSalvar => ({
  nome: 'Camiseta básica',
  custoCentavos: 2000,
  precoCentavos: 5000,
  estoqueMinimo: 1,
  variacoes: grade([PRETO, AZUL], [P, M]),
  ...partes,
});
/** Volta o que está gravado, pronto para salvar de novo. */
const paraSalvar = (ctx: ContextoTeste, id: number): ProdutoParaSalvar => {
  const { foto: _foto, variacoes, ...p } = lerProduto(ctx, id);
  return { ...p, variacoes: variacoes.filter((v) => v.ativo) };
};

let ctx: ContextoTeste;
beforeEach(() => {
  ctx = criarContextoTeste();
});
const entrar = (variacaoId: number, quantidade = 3, custo?: number) =>
  movimentar(ctx, {
    variacaoId,
    tipo: 'saldo_inicial',
    quantidade,
    motivo: 'Saldo inicial',
    origem: { tipo: 'ajuste', id: null },
    ...(custo === undefined ? {} : { custoUnitarioCentavos: custo }),
  });

describe('cadastro com grade', () => {
  it('cria uma variação por tamanho e cor, com código gerado ou o da peça', () => {
    const variacoes = grade([PRETO, AZUL], [P, M]);
    variacoes[0] = { corId: PRETO, tamanhoId: P, codigoBarras: '7891234567895', precoCentavos: 5500, estoqueMinimo: 4 };
    const p = lerProduto(ctx, salvarProduto(ctx, dados({ variacoes, referencia: 'CB01' })));
    expect(p.variacoes).toHaveLength(4);
    expect(p.variacoes[0]).toMatchObject({ codigoBarras: '7891234567895', precoAtualCentavos: 5500, estoqueMinimo: 4 });
    const gerados = p.variacoes.slice(1).map((v) => v.codigoBarras);
    expect(gerados.every((c) => ean13Valido(c) && c.startsWith('2'))).toBe(true);
    expect(new Set(gerados).size).toBe(3);
  });

  it('código gerado pula o que já está em uso', () => {
    // O próximo id é 1, e este é o código que ele geraria.
    salvarProduto(ctx, dados({ variacoes: [{ corId: AZUL, tamanhoId: M, codigoBarras: '2000000000022' }] }));
    const p = lerProduto(ctx, salvarProduto(ctx, dados({ variacoes: grade([PRETO], [P, M]) })));
    expect(p.variacoes.map((v) => v.codigoBarras)).not.toContain('2000000000022');
  });

  it('recusa grade vazia, código e referência repetidos, e promoção maior que o preço', () => {
    const id = salvarProduto(ctx, dados({ referencia: 'CB01', variacoes: [{ corId: AZUL, tamanhoId: M, codigoBarras: 'ABC' }] }));
    expect(() => salvarProduto(ctx, dados({ variacoes: [] }))).toThrow(/pelo menos um tamanho/);
    expect(() => salvarProduto(ctx, dados({ referencia: 'cb01' }))).toThrow('Esta referência já é do produto "Camiseta básica".');
    expect(() => salvarProduto(ctx, dados({ variacoes: [{ corId: AZUL, tamanhoId: M, codigoBarras: 'ABC' }] }))).toThrow(
      'O código ABC já é da peça "Camiseta básica Azul M".',
    );
    expect(() =>
      salvarProduto(ctx, dados({ variacoes: grade([AZUL], [P, M]).map((v) => ({ ...v, codigoBarras: 'X1' })) })),
    ).toThrow('O código X1 está em duas peças da grade.');
    expect(() => salvarProduto(ctx, dados({ precoPromocionalCentavos: 5000 }))).toThrow(/menor que o preço/);
    expect(listarProdutos(ctx, {}).map((p) => p.id)).toEqual([id]);
  });

  it('acrescenta cor e tamanho sem perder saldo, código nem histórico', () => {
    const id = salvarProduto(ctx, dados());
    const antes = lerProduto(ctx, id).variacoes;
    entrar(antes[0]?.id ?? 0);
    const d = paraSalvar(ctx, id);
    salvarProduto(ctx, { ...d, variacoes: [...d.variacoes, ...grade([PRETO, AZUL], [G])] });
    const depois = lerProduto(ctx, id).variacoes;
    expect(depois).toHaveLength(6);
    for (const v of antes) expect(depois.find((x) => x.id === v.id)?.codigoBarras).toBe(v.codigoBarras);
    expect(depois.find((v) => v.id === antes[0]?.id)?.disponivel).toBe(3);
    expect(lerHistorico(ctx, { produtoId: id, limite: 10 }).total).toBe(1);
  });

  it('tirar da grade desativa; com estoque, recusa; voltar reativa a mesma', () => {
    const id = salvarProduto(ctx, dados());
    const alvo = lerProduto(ctx, id).variacoes[0];
    const movimento = entrar(alvo?.id ?? 0);
    const d = paraSalvar(ctx, id);
    const sem = { ...d, variacoes: d.variacoes.slice(1) };
    expect(() => salvarProduto(ctx, sem)).toThrow('Não dá para tirar "Preto P" da grade: ainda tem 3 em estoque. Zere em Ajustes antes.');
    movimentar(ctx, { variacaoId: alvo?.id ?? 0, tipo: 'ajuste_saida', quantidade: 3, motivo: 'perda', origem: { tipo: 'ajuste', id: null } });
    salvarProduto(ctx, sem);
    expect(lerProduto(ctx, id).variacoes.find((v) => v.id === alvo?.id)?.ativo).toBe(false);
    expect(pecaPorCodigo(ctx, alvo?.codigoBarras ?? '')).toBeNull();
    salvarProduto(ctx, d);
    expect(lerProduto(ctx, id).variacoes.find((v) => v.id === alvo?.id)).toMatchObject({ ativo: true, codigoBarras: alvo?.codigoBarras });
    expect(movimento).toBeGreaterThan(0);
  });

  it('troca o código entre duas peças da mesma grade', () => {
    const id = salvarProduto(ctx, dados({ variacoes: [
      { corId: AZUL, tamanhoId: P, codigoBarras: 'A' },
      { corId: AZUL, tamanhoId: M, codigoBarras: 'B' },
    ] }));
    const d = paraSalvar(ctx, id);
    const [a, b] = d.variacoes;
    if (!a || !b) throw new Error('faltou variação');
    salvarProduto(ctx, { ...d, variacoes: [{ ...a, codigoBarras: 'B' }, { ...b, codigoBarras: 'A' }] });
    expect(lerProduto(ctx, id).variacoes.map((v) => v.codigoBarras)).toEqual(['B', 'A']);
  });

  it('custo digitado no cadastro vale para a grade toda; sem mexer nele, o da compra fica', () => {
    const id = salvarProduto(ctx, dados());
    const vs = lerProduto(ctx, id).variacoes;
    entrar(vs[0]?.id ?? 0, 1, 2500);
    expect(lerProduto(ctx, id)).toMatchObject({ custoCentavos: 2000, custosDiferentes: true });
    salvarProduto(ctx, { ...paraSalvar(ctx, id), nome: 'Outro nome' });
    expect(lerProduto(ctx, id).variacoes[0]?.custoAtualCentavos).toBe(2500);
    salvarProduto(ctx, { ...paraSalvar(ctx, id), custoCentavos: 2200 });
    expect(lerProduto(ctx, id).variacoes.map((v) => v.custoAtualCentavos)).toEqual([2200, 2200, 2200, 2200]);
    for (const v of vs) entrar(v.id, 1, 3000);
    expect(lerProduto(ctx, id)).toMatchObject({ custoCentavos: 3000, custosDiferentes: false });
  });

  it('tamanho novo, ou que volta para a grade, fica com o custo que a tela mostra', () => {
    const id = salvarProduto(ctx, dados({ variacoes: grade([PRETO], [P, G]) }));
    const custos = () => lerProduto(ctx, id).variacoes.filter((v) => v.ativo).map((v) => v.custoAtualCentavos);
    salvarProduto(ctx, { ...paraSalvar(ctx, id), variacoes: grade([PRETO], [P]) });
    entrar(lerProduto(ctx, id).variacoes[0]?.id ?? 0, 1, 3500);
    expect(lerProduto(ctx, id).custoCentavos).toBe(3500);
    salvarProduto(ctx, { ...paraSalvar(ctx, id), variacoes: grade([PRETO], [P, M, G]) });
    expect(custos()).toEqual([3500, 3500, 3500]);
  });

  it('promoção não encarece o tamanho que tem preço próprio menor', () => {
    const variacoes = [{ corId: PRETO, tamanhoId: P, precoCentavos: 6000 }, { corId: PRETO, tamanhoId: M }];
    const id = salvarProduto(ctx, dados({ precoCentavos: 10000, precoPromocionalCentavos: 8000, variacoes }));
    expect(lerProduto(ctx, id).variacoes.map((v) => v.precoAtualCentavos)).toEqual([6000, 8000]);
  });

  it('guarda, mantém e tira a foto', () => {
    const foto = `data:image/png;base64,${Buffer.from('imagem').toString('base64')}`;
    const id = salvarProduto(ctx, dados({ foto }));
    salvarProduto(ctx, paraSalvar(ctx, id));
    expect(lerProduto(ctx, id).foto).toBe(foto);
    salvarProduto(ctx, { ...paraSalvar(ctx, id), foto: null });
    expect(lerProduto(ctx, id).foto).toBeNull();
    expect(() => salvarProduto(ctx, dados({ foto: 'data:text/html;base64,AAAA' }))).toThrow(/foto/);
    expect(() => salvarProduto(ctx, dados({ foto: `data:image/png;base64,${Buffer.alloc(310_000).toString('base64')}` }))).toThrow(/grande/);
  });

  it('só desativa produto sem peça', () => {
    const id = salvarProduto(ctx, dados());
    const [v] = lerProduto(ctx, id).variacoes;
    entrar(v?.id ?? 0, 2);
    expect(() => {
      definirProdutoAtivo(ctx, id, false);
    }).toThrow(/ainda tem 2 em estoque/);
    movimentar(ctx, { variacaoId: v?.id ?? 0, tipo: 'ajuste_saida', quantidade: 2, motivo: 'brinde', origem: { tipo: 'ajuste', id: null } });
    definirProdutoAtivo(ctx, id, false);
    expect(listarProdutos(ctx, {})).toEqual([]);
    expect(listarProdutos(ctx, { incluirInativos: true })).toMatchObject([{ id, ativo: false }]);
  });
});

describe('consulta', () => {
  it('busca por palavras, código e filtros; os totais seguem o filtro', () => {
    const id = salvarProduto(ctx, dados({ estoqueMinimo: 2 }));
    const outro = salvarProduto(ctx, dados({ nome: 'Calça 100% algodão', variacoes: grade([AZUL], [M]), estoqueMinimo: 0 }));
    const [pretoP, pretoM] = lerProduto(ctx, id).variacoes;
    entrar(pretoP?.id ?? 0, 5);
    entrar(pretoM?.id ?? 0, 1);
    movimentar(ctx, { variacaoId: pretoM?.id ?? 0, tipo: 'condicional_saida', quantidade: 1, motivo: 'Condicional', origem: { tipo: 'condicional', id: 1 } });
    const ids = (f: Parameters<typeof listarProdutos>[1]) => listarProdutos(ctx, f).map((p) => p.id);
    expect(listarProdutos(ctx, { texto: 'preto CAMISETA' })).toMatchObject([{ id, variacoes: 2, disponivel: 5, condicional: 1 }]);
    expect(listarProdutos(ctx, { texto: pretoP?.codigoBarras ?? '' })).toMatchObject([{ id, variacoes: 1, disponivel: 5 }]);
    expect(ids({ texto: '%' })).toEqual([outro]);
    expect(ids({ situacao: 'com_estoque' })).toEqual([id]);
    expect(ids({ situacao: 'com_estoque', tamanhoId: M })).toEqual([]);
    expect(ids({ situacao: 'zeradas' })).toEqual([outro]);
    expect(ids({ situacao: 'em_condicional' })).toEqual([id]);
    expect(ids({ situacao: 'abaixo_minimo' })).toEqual([id]);
    expect(ids({ corId: PRETO })).toEqual([id]);
  });

  it('histórico mostra origem, saldo depois de cada lançamento e motivo por extenso', () => {
    const id = salvarProduto(ctx, dados());
    const [a, b] = lerProduto(ctx, id).variacoes;
    entrar(a?.id ?? 0, 5);
    entrar(b?.id ?? 0, 9);
    movimentar(ctx, { variacaoId: a?.id ?? 0, tipo: 'ajuste_saida', quantidade: 2, motivo: 'uso_proprio', origem: { tipo: 'ajuste', id: null } });
    const h = lerHistorico(ctx, { produtoId: id, limite: 2 });
    expect(h.total).toBe(3);
    expect(h.linhas).toMatchObject([
      { variacao: 'Preto P', deltaDisponivel: -2, saldoDepois: 3, motivo: 'Uso próprio', origem: 'Ajuste manual' },
      { variacao: 'Preto M', saldoDepois: 9 },
    ]);
    expect(lerHistorico(ctx, { produtoId: id, variacaoId: a?.id ?? 0, limite: 10 }).total).toBe(2);
  });
});

it('fornecedor: nome e CNPJ não repetem, e o inativo continua nas opções marcado', () => {
  const id = salvarFornecedor(ctx, { nome: 'Confecção Sol', documento: '11.222.333/0001-44' });
  expect(() => salvarFornecedor(ctx, { nome: 'CONFECCAO SOL' })).toThrow('Já existe um fornecedor com esse nome.');
  expect(() => salvarFornecedor(ctx, { nome: 'Outra', documento: '11222333000144' })).toThrow('Este CNPJ ou CPF já é de "Confecção Sol".');
  salvarFornecedor(ctx, { id, nome: 'Confecção Sol Ltda', telefone: '9999' });
  definirFornecedorAtivo(ctx, id, false);
  expect(listarFornecedores(ctx, false)).toEqual([]);
  expect(listarFornecedores(ctx, true)).toMatchObject([{ nome: 'Confecção Sol Ltda', telefone: '9999', ativo: false }]);
  expect(listarOpcoes(ctx).fornecedores).toEqual([{ id, nome: 'Confecção Sol Ltda', ativo: false }]);
});
