// @vitest-environment jsdom
/** Telas ligadas aos serviços de verdade, com banco em memória. Fica fora de tela/ porque usa o processo principal. */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { criarContextoTeste, criarPeca, plataformaFalsa, type ContextoTeste } from '../../../testes/apoio';
import { passarTempo } from '../../../testes/relogio-dos-eventos';
import { paraMomento } from '../../compartilhado/datas';
import type { ContextoOperacao } from '../../principal/nucleo/contexto';
import type { Plataforma } from '../../principal/plataforma';
import { executarOperacao, montarRegistro } from '../../principal/registro';
import { ProvedorAvisos, ProvedorConfirmacao } from '../../tela/componentes';
import { modulos } from '../principal';
import { listarEntradas, lerEntrada } from './principal/entradas';
import { lerProduto, listarProdutos, salvarProduto } from './principal/produtos';
import { estoque } from './tela';

// Fluxo inteiro por teste, numa máquina que costuma estar carregada.
vi.setConfig({ testTimeout: 40_000 });
const registro = montarRegistro(modulos);
let ctx: ContextoTeste;
let plataforma: Partial<Plataforma>;
const falhas: unknown[] = [];

beforeEach(() => {
  ctx = criarContextoTeste(paraMomento(new Date()));
  plataforma = {};
  falhas.length = 0;
  const op = (): ContextoOperacao =>
    ({
      ...ctx,
      plataforma: plataformaFalsa(plataforma),
      backup: { emManutencao: () => false, copiar: vi.fn(async () => null) },
      sistema: { versao: 'teste', problemaNosDados: () => null },
    }) as unknown as ContextoOperacao;
  window.loja = {
    chamar: (nome, entrada) => executarOperacao(registro, op(), nome, entrada, (_n, erro) => falhas.push(erro)),
    ouvir: () => () => undefined,
  };
});
afterEach(() => {
  cleanup();
  expect(falhas).toEqual([]);
});

function abrir(caminho: string) {
  render(
    <ProvedorAvisos>
      <ProvedorConfirmacao>
        <MemoryRouter initialEntries={[caminho]}>
          <Routes>
            {estoque.rotas.map((r) => (
              <Route key={r.caminho} path={r.caminho} element={<r.componente />} />
            ))}
          </Routes>
        </MemoryRouter>
      </ProvedorConfirmacao>
    </ProvedorAvisos>,
  );
  return userEvent.setup({ delay: null });
}
const botao = (nome: string | RegExp) => screen.findByRole('button', { name: nome });

it('cadastra produto com grade, calculando o preço pelo lucro, e segue para a entrada', async () => {
  const u = abrir('/estoque/produtos/novo');
  await u.type(await screen.findByLabelText('Nome'), 'Camiseta básica');
  await u.click(screen.getByRole('button', { name: 'Nova categoria' }));
  await u.type(within(screen.getByRole('dialog')).getByLabelText('Nome'), 'Camisetas{Enter}');
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  await u.type(screen.getByLabelText('Custo'), '20');
  await u.type(screen.getByLabelText('Lucro sobre o custo'), '150');
  expect(screen.getByLabelText('Preço de venda')).toHaveProperty('value', '50,00');
  expect(screen.getByText('Da venda, 60% é lucro.')).toBeTruthy();
  await u.click(screen.getByLabelText('P'));
  await u.click(screen.getByLabelText('M'));
  await u.click(screen.getByLabelText('Preto'));
  await u.click(screen.getByLabelText('Azul'));
  await u.click(screen.getByLabelText('Azul, tamanho P'));
  await u.click(await botao('Salvar produto'));
  await u.click(await botao('Lançar quantidades'));
  expect(await screen.findByRole('heading', { name: 'Camiseta básica' })).toBeTruthy();
  const [p] = listarProdutos(ctx, {});
  expect(p).toMatchObject({ categoria: 'Camisetas', precoMinCentavos: 5000 });
  const gravado = lerProduto(ctx, p?.id ?? 0);
  expect(gravado.variacoes.map((v) => `${v.corNome} ${v.tamanhoNome}`)).toEqual(['Preto P', 'Preto M', 'Azul M']);
});

it('mostra no campo certo o código de barras repetido, abrindo a parte recolhida', async () => {
  const outra = criarPeca(ctx, { nome: 'Saia' });
  ctx.banco.executar("UPDATE variacoes SET codigo_barras = 'ABC' WHERE id = ?", [outra]);
  const u = abrir('/estoque/produtos/novo');
  await u.type(await screen.findByLabelText('Nome'), 'Cinto');
  await u.type(screen.getByLabelText('Preço de venda'), '30');
  const codigo = screen.getByLabelText('Código de barras de Única Único');
  await u.type(codigo, 'ABC{Enter}');
  await u.click(await botao('Salvar produto'));
  expect(await screen.findByText('O código ABC já é da peça "Saia Azul M".')).toBeTruthy();
  expect(codigo.closest('details')?.open).toBe(true);
  await waitFor(() => { expect(document.activeElement).toBe(codigo); });
});

it('a grade do cadastro diz que ali só se marca o que existe', async () => {
  const u = abrir('/estoque/produtos/novo');
  await u.click(await screen.findByLabelText('P'));
  expect(screen.queryByText('Peças que existem')).toBeNull();
  await u.click(screen.getByLabelText('M'));
  expect(await screen.findByText('Peças que existem')).toBeTruthy();
  expect(screen.getByText(/Aqui não se diz quantas.*a quantidade vem depois/)).toBeTruthy();
});

it('entrada pelo leitor soma de uma em uma, cria as parcelas e oferece as etiquetas', async () => {
  const v = criarPeca(ctx, { nome: 'Calça', custo: 6000, preco: 15000 });
  const codigo = ctx.banco.valor<string>('SELECT codigo_barras FROM variacoes WHERE id = ?', [v]);
  const u = abrir('/estoque/entradas/nova');
  const busca = await screen.findByLabelText('Procurar produto');
  await u.type(busca, `${codigo}{Enter}`);
  const celula = await screen.findByLabelText('Azul, tamanho M');
  await u.type(busca, `${codigo}{Enter}`);
  await waitFor(() => {
    expect(celula).toHaveProperty('value', '2');
  });
  await u.click(screen.getByLabelText('Criar as contas a pagar desta compra'));
  await u.clear(screen.getByLabelText('Em quantas vezes'));
  await u.type(screen.getByLabelText('Em quantas vezes'), '3');
  await u.click(await botao('Concluir entrada'));
  await u.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Concluir entrada' }));
  await u.click(await botao('Fazer etiquetas'));
  expect(await screen.findByLabelText('Etiquetas de Calça Azul M')).toHaveProperty('value', '2');
  const [e] = listarEntradas(ctx);
  expect(lerEntrada(ctx, e?.id ?? 0)).toMatchObject({ status: 'confirmada', totalCentavos: 12000 });
  expect(lerEntrada(ctx, e?.id ?? 0).contas.map((c) => c.valorCentavos)).toEqual([4000, 4000, 4000]);
  expect(listarEntradas(ctx)).toHaveLength(1); // sair da tela não criou rascunho
});

it('sair no meio da entrada guarda para terminar depois', async () => {
  const v = criarPeca(ctx, { nome: 'Calça' });
  const produto = ctx.banco.valor<number>('SELECT produto_id FROM variacoes WHERE id = ?', [v]);
  const u = abrir(`/estoque/entradas/nova?produto=${produto}`);
  await u.type(await screen.findByLabelText('Azul, tamanho M'), '4');
  cleanup();
  await waitFor(() => {
    expect(listarEntradas(ctx)).toMatchObject([{ status: 'rascunho', pecas: 4 }]);
  });
  abrir(`/estoque/entradas/${listarEntradas(ctx)[0]?.id ?? 0}`);
  expect(await screen.findByLabelText('Azul, tamanho M')).toHaveProperty('value', '4');
});

it('a compra inteira sai só pelo teclado: três produtos de oito combinações', async () => {
  const grade = [2, 3, 4, 5].flatMap((tamanhoId) => [2, 3].map((corId) => ({ tamanhoId, corId })));
  for (const nome of ['Blusa', 'Saia', 'Short']) {
    salvarProduto(ctx, { nome, custoCentavos: 0, precoCentavos: 8000, estoqueMinimo: 0, variacoes: grade });
  }
  const u = abrir('/estoque/entradas/nova');
  const busca = await screen.findByLabelText('Procurar produto');
  await u.click(busca);
  for (const nome of ['Blusa', 'Saia', 'Short']) {
    await u.keyboard(`${nome}{Enter}`);
    // Sem custo no cadastro, começa por ele; depois a grade inteira, e o último Enter volta para a busca.
    await waitFor(() => {
      expect((document.activeElement as HTMLInputElement).labels?.[0]?.textContent).toBe('Custo de cada peça');
      expect(document.activeElement?.closest('details')?.textContent).toContain(nome);
    });
    await u.keyboard('30{Enter}');
    for (let i = 0; i < 8; i += 1) await u.keyboard('2{Enter}');
    expect(document.activeElement).toBe(busca);
  }
  // Os que já foram preenchidos viram uma linha.
  expect([...document.querySelectorAll('details[data-produto]')].map((d) => (d as HTMLDetailsElement).open)).toEqual([false, false, true]);
  await u.keyboard('{Enter}');
  await u.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Concluir entrada' }));
  await u.click(await botao('Agora não'));
  expect(await screen.findByRole('heading', { name: /^Entrada nº/ })).toBeTruthy();
  expect(listarEntradas(ctx)).toMatchObject([{ status: 'confirmada', pecas: 48, totalCentavos: 144000 }]);
});

it('a lista de produtos vem por página, na ordem pedida, sem ler produto por produto, e volta onde estava', async () => {
  for (let i = 1; i <= 70; i += 1) criarPeca(ctx, { nome: `Peça ${String(i).padStart(2, '0')}`, saldo: i });
  const pedidos: string[] = [];
  const { chamar } = window.loja;
  window.loja.chamar = (nome, entrada) => {
    pedidos.push(nome);
    return chamar(nome, entrada);
  };
  const nomes = () => within(screen.getByRole('table', { name: 'Produtos' })).getAllByRole('row').slice(1).map((l) => /Peça \d+/.exec(l.textContent ?? '')?.[0]);
  const u = abrir('/estoque/produtos');
  expect(await screen.findByText(/70 produtos, 2\.485 peças em estoque/)).toBeTruthy();
  expect(nomes()).toHaveLength(60);
  await u.click(await botao(/^Em estoque/));
  await waitFor(() => {
    expect(nomes()[0]).toBe('Peça 70');
  });
  await u.click(await botao('Mostrar mais (10 restantes)'));
  await waitFor(() => {
    expect(nomes()).toHaveLength(70);
  });
  expect(new Set(nomes()).size).toBe(70);
  screen.getByLabelText('Nome, referência ou código de barras').focus();
  await u.keyboard('{ArrowDown}{ArrowDown}{Enter}');
  expect(await screen.findByRole('heading', { name: 'Peça 69' })).toBeTruthy();
  expect(pedidos.slice(0, pedidos.indexOf('estoque.produtos.ler')).filter((p) => p.endsWith('.listar') && p.includes('produtos'))).toHaveLength(3);
  cleanup();
  const volta = abrir('/estoque/produtos');
  await waitFor(() => {
    expect(nomes()).toHaveLength(70);
  });
  screen.getByLabelText('Nome, referência ou código de barras').focus();
  await volta.keyboard('{ArrowDown}');
  expect(document.activeElement?.textContent).toContain('Peça 69');
  await volta.click(await botao(/^Produto/)); // deixa na ordem comum para os outros testes
  await waitFor(() => {
    expect(nomes()[0]).toBe('Peça 01');
  });
});

it('a foto que ainda estava sendo preparada aparece sozinha na lista', async () => {
  criarPeca(ctx, { nome: 'Vestido' });
  const { chamar } = window.loja;
  let prontas = false;
  window.loja.chamar = async (nome, entrada) => {
    const r = await chamar(nome, entrada);
    if (nome !== 'estoque.produtos.listar' || !r.ok) return r;
    const linhas = (r.valor as object[]).map((l) => ({ ...l, miniatura: prontas ? 'data:image/jpeg;base64,AA' : null, miniaturaPendente: !prontas }));
    return { ...r, valor: linhas } as typeof r;
  };
  abrir('/estoque/consulta');
  const linha = await screen.findByRole('row', { name: /Vestido/ });
  expect(linha.querySelector('img')).toBeNull();
  prontas = true;
  await waitFor(() => {
    expect(linha.querySelector('img')).not.toBeNull();
  });
});

/** Computador ocupado: cada resposta demora. */
const demorar = (ms: number) => {
  const { chamar } = window.loja;
  window.loja.chamar = async (nome, entrada) => {
    await new Promise((r) => setTimeout(r, ms));
    return chamar(nome, entrada);
  };
};

it('clique duplo em guardar cria uma entrada só', async () => {
  const v = criarPeca(ctx, { nome: 'Calça' });
  const u = abrir(`/estoque/entradas/nova?produto=${ctx.banco.valor<number>('SELECT produto_id FROM variacoes WHERE id = ?', [v])}`);
  await u.type(await screen.findByLabelText('Azul, tamanho M'), '4');
  demorar(50);
  await u.dblClick(await botao('Guardar para terminar depois'));
  await screen.findByRole('heading', { name: 'Entrada de mercadoria' });
  await new Promise((r) => setTimeout(r, 200));
  expect(listarEntradas(ctx)).toHaveLength(1);
});

const CODIGO_SQL = 'SELECT codigo_barras FROM variacoes WHERE id = ?';
it.each([
  ['/estoque/entradas/nova', 'Procurar produto', () => screen.queryAllByLabelText('Azul, tamanho M')],
  ['/estoque/ajustes', 'Procurar a peça', () => screen.queryAllByLabelText(/^Quant.*(Calça|Blusa)/)],
  ['/estoque/etiquetas', 'Acrescentar peça', () => screen.queryAllByLabelText(/^(Quant|Etiq).*(Calça|Blusa)/)],
])('%s: leituras seguidas com o computador lento entram todas', async (caminho, rotulo, campos) => {
  const codigos = ['Calça', 'Blusa'].map((nome) => ctx.banco.valor<string>(CODIGO_SQL, [criarPeca(ctx, { nome, saldo: 5 })]));
  const [calca = '', blusa = ''] = codigos;
  const u = abrir(caminho);
  await u.click(await screen.findByLabelText(rotulo));
  demorar(300);
  await u.keyboard(`${calca}{Enter}${blusa}{Enter}${calca}{Enter}`);
  await waitFor(() => {
    expect(campos().map((c) => (c as HTMLInputElement).value)).toEqual(['2', '1']);
  });
});

it('código que não existe avisa e não atrapalha a leitura seguinte', async () => {
  const calca = ctx.banco.valor<string>(CODIGO_SQL, [criarPeca(ctx, { nome: 'Calça', saldo: 5 })]);
  const u = abrir('/estoque/ajustes');
  await u.type(await screen.findByLabelText('Procurar a peça'), `9999999999999{Enter}${calca}{Enter}`);
  expect(await screen.findByText(/9999999999999 não está cadastrado/)).toBeTruthy();
  expect(await screen.findByLabelText(/^Quant.*Calça/)).toHaveProperty('value', '1');
});

it('ajuste pela metade continua como estava ao sair e voltar', async () => {
  const codigo = ctx.banco.valor<string>('SELECT codigo_barras FROM variacoes WHERE id = ?', [criarPeca(ctx, { nome: 'Blusa', saldo: 3 })]);
  const u = abrir('/estoque/ajustes');
  await u.type(await screen.findByLabelText('Procurar a peça'), `${codigo}{Enter}`);
  await screen.findByLabelText('Quantidade de Blusa Azul M');
  await u.type(screen.getByLabelText('Explicação'), 'mancha');
  cleanup();
  ctx.banco.executar('UPDATE saldos SET disponivel = 2');
  const volta = abrir('/estoque/ajustes');
  expect(await screen.findByLabelText('Quantidade de Blusa Azul M')).toHaveProperty('value', '1');
  expect(screen.getByLabelText('Explicação')).toHaveProperty('value', 'mancha');
  expect(await screen.findByRole('cell', { name: '2' })).toBeTruthy(); // saldo de agora
  await volta.click(await botao('Limpar'));
  expect(screen.queryByLabelText('Quantidade de Blusa Azul M')).toBeNull();
  expect(screen.getByLabelText('Explicação')).toHaveProperty('value', '');
});

it('ajuste pede motivo e explicação no campo, confirma e pode ser desfeito', async () => {
  const v = criarPeca(ctx, { nome: 'Blusa', saldo: 5 });
  const codigo = ctx.banco.valor<string>('SELECT codigo_barras FROM variacoes WHERE id = ?', [v]);
  const saldo = () => ctx.banco.valor<number>('SELECT disponivel FROM saldos WHERE variacao_id = ?', [v]);
  const u = abrir(`/estoque/ajustes?codigo=${codigo}`);
  expect(await screen.findByText('Blusa Azul M')).toBeTruthy();
  await u.click(await botao('Fazer ajuste'));
  expect(await screen.findByText('Escolha o motivo.')).toBeTruthy();
  await u.selectOptions(screen.getByLabelText('Motivo'), 'Outro');
  await u.selectOptions(screen.getByLabelText('O que fazer'), 'Tirar do estoque');
  await u.click(await botao('Fazer ajuste'));
  await u.click(await botao('Tirar do estoque'));
  expect(await screen.findByText(/Escreva o que aconteceu, para/)).toBeTruthy();
  await u.type(screen.getByLabelText('Explicação'), 'Molhou na chuva');
  await u.click(await botao('Fazer ajuste'));
  await u.click(await botao('Tirar do estoque'));
  await u.click(await botao('Desfazer ajuste de Blusa Azul M'));
  expect(saldo()).toBe(4);
  await u.type(screen.getByLabelText('Motivo', { selector: 'textarea' }), 'Secou');
  await u.click(await botao('Desfazer ajuste'));
  expect(await screen.findByText('Desfeito')).toBeTruthy();
  expect(saldo()).toBe(5);
});

it('avisa no tipo de etiqueta quando o código não cabe nele', async () => {
  const v = criarPeca(ctx, { saldo: 1 });
  ctx.banco.executar('UPDATE etiqueta_modelos SET largura_mm = 25');
  const u = abrir(`/estoque/etiquetas?produto=${ctx.banco.valor<number>('SELECT produto_id FROM variacoes WHERE id = ?', [v])}`);
  await u.click(await botao('Abrir para imprimir'));
  expect(await screen.findByText(/não cabe nesta etiqueta.*Escolha uma etiqueta mais larga/)).toBeTruthy();
  expect(screen.getByLabelText('Tipo de etiqueta').getAttribute('aria-invalid')).toBe('true');
});

it('traz para as etiquetas todas as peças com estoque, sem dobrar a que já estava, e filtra por categoria', async () => {
  const calca = criarPeca(ctx, { nome: 'Calça', saldo: 3 });
  criarPeca(ctx, { nome: 'Blusa', saldo: 2 });
  criarPeca(ctx, { nome: 'Vestido' });
  const categoria = ctx.banco.executar("INSERT INTO categorias (nome, criado_em) VALUES ('Calças', '2026-01-02 10:00:00')").id;
  ctx.banco.executar("UPDATE produtos SET categoria_id = ? WHERE nome = 'Calça'", [categoria]);
  const u = abrir('/estoque/etiquetas');
  await u.type(await screen.findByLabelText('Acrescentar peça'), `${ctx.banco.valor<string>(CODIGO_SQL, [calca])}{Enter}`);
  await screen.findByLabelText('Etiquetas de Calça Azul M');
  const campos = () => screen.getAllByLabelText(/^Etiquetas de/).map((c) => (c as HTMLInputElement).value);
  await u.click(await botao('Trazer peças com estoque'));
  await u.selectOptions(await screen.findByLabelText('Categoria'), 'Calças');
  await u.click(await botao('Trazer peças'));
  await waitFor(() => {
    expect(campos()).toEqual(['3']);
  });
  await u.click(await botao('Trazer peças com estoque'));
  await u.click(await botao('Trazer peças'));
  await waitFor(() => {
    expect(campos()).toEqual(['3', '2']);
  });
  expect(screen.getByText('5 etiquetas')).toBeTruthy();
  expect(screen.queryByLabelText('Parte')).toBeNull();
});

it('etiquetas acima do limite saem em partes, uma depois da outra', async () => {
  criarPeca(ctx, { nome: 'Blusa', saldo: 2500 });
  criarPeca(ctx, { nome: 'Calça', saldo: 1000 });
  const paginas: number[] = [];
  plataforma.gerarPdf = async (html) => {
    paginas.push(html.split('class="etiqueta"').length - 1);
    return new Uint8Array([1]);
  };
  plataforma.salvarArquivo = async () => 'C:/e.pdf';
  const u = abrir('/estoque/etiquetas?todas=1');
  await u.selectOptions(await screen.findByLabelText('Tipo de etiqueta'), 'Folha A4, 65 etiquetas (38,2 x 21,2 mm)');
  expect(screen.getByText(/3\.500 etiquetas são muitas para um arquivo só/)).toBeTruthy();
  const parte = screen.getByLabelText('Parte');
  expect(within(parte).getAllByRole('option').map((o) => o.textContent)).toEqual(['Parte 1 de 2: 2.990 etiquetas', 'Parte 2 de 2: 510 etiquetas']);
  await u.click(await botao('Salvar em PDF…'));
  await u.click(await botao('Fazer as etiquetas'));
  expect(await screen.findByText(/Agora faça a parte 2/)).toBeTruthy();
  expect(parte).toHaveProperty('value', '2');
  await u.click(await botao('Salvar em PDF…'));
  expect(await screen.findByText(/Esta foi a última parte/)).toBeTruthy();
  expect(paginas).toEqual([2990, 510]);
});

it('leitor na quantidade de etiquetas: o código não vira quantidade, não gera PDF e soma a peça lida', async () => {
  const blusa = criarPeca(ctx, { nome: 'Blusa' });
  const calca = criarPeca(ctx, { nome: 'Calça' });
  const codigo = (v: number) => ctx.banco.valor<string>(CODIGO_SQL, [v]);
  plataforma.gerarPdf = vi.fn(async () => new Uint8Array([1]));
  const u = abrir('/estoque/etiquetas');
  await u.type(await screen.findByLabelText('Acrescentar peça'), `${codigo(blusa)}{Enter}`);
  const quantidade = await screen.findByLabelText('Etiquetas de Blusa Azul M');
  await u.clear(quantidade);
  await u.type(quantidade, '5');
  await u.click(quantidade);
  passarTempo(1100);
  await u.keyboard(`${codigo(calca)}{Enter}`);
  expect(await screen.findByLabelText('Etiquetas de Calça Azul M')).toHaveProperty('value', '1');
  expect(quantidade).toHaveProperty('value', '5');
  expect(document.activeElement).toBe(screen.getByLabelText('Acrescentar peça'));
  expect(screen.getByText('6 etiquetas')).toBeTruthy();
  expect(screen.queryByLabelText('Parte')).toBeNull();
  await u.type(quantidade, '7891234567895{Enter}');
  expect(await screen.findByText(/O código 7891234567895 não está cadastrado/)).toBeTruthy();
  expect(quantidade).toHaveProperty('value', '5');
  expect(plataforma.gerarPdf).not.toHaveBeenCalled();
  await u.click(await botao('Limpar a lista'));
  await u.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Limpar a lista' }));
  expect(await screen.findByText('Nenhuma peça escolhida.')).toBeTruthy();
});

it('leitor na quantidade da entrada e do ajuste, e no custo, soma a peça lida', async () => {
  const blusa = criarPeca(ctx, { nome: 'Blusa', saldo: 5 });
  const calca = criarPeca(ctx, { nome: 'Calça', saldo: 5 });
  const codigo = (v: number) => ctx.banco.valor<string>(CODIGO_SQL, [v]);
  const u = abrir('/estoque/entradas/nova');
  await u.type(await screen.findByLabelText('Procurar produto'), `${codigo(blusa)}{Enter}`);
  const chegou = await screen.findByLabelText('Azul, tamanho M');
  const custo = screen.getByLabelText<HTMLInputElement>('Custo de cada peça');
  const custoAntes = custo.value;
  await u.type(chegou, `${codigo(blusa)}{Enter}`);
  await waitFor(() => {
    expect(chegou).toHaveProperty('value', '2');
  });
  await u.type(custo, `${codigo(blusa)}{Enter}`);
  await waitFor(() => {
    expect(chegou).toHaveProperty('value', '3');
  });
  expect(custo.value).toBe(custoAntes);
  cleanup();
  const u2 = abrir('/estoque/ajustes');
  await u2.type(await screen.findByLabelText('Procurar a peça'), `${codigo(blusa)}{Enter}`);
  const quantas = await screen.findByLabelText('Quantidade de Blusa Azul M');
  await u2.type(quantas, `${codigo(calca)}{Enter}`);
  expect(await screen.findByLabelText('Quantidade de Calça Azul M')).toHaveProperty('value', '1');
  expect(quantas).toHaveProperty('value', '1');
  expect(screen.queryByRole('dialog')).toBeNull();
  screen.getByRole('button', { name: 'Uma a mais: Blusa Azul M' }).focus();
  await u2.keyboard(`${codigo(calca)}{Enter}`);
  await waitFor(() => {
    expect(screen.getByLabelText('Quantidade de Calça Azul M')).toHaveProperty('value', '2');
  });
  expect(quantas).toHaveProperty('value', '1');
});

it.each([
  ['/estoque/ajustes', 'Procurar a peça', 'Quantidade de'],
  ['/estoque/etiquetas', 'Acrescentar peça', 'Etiquetas de'],
])('quantidade digitada e leitor em seguida em %s: valem as duas coisas', async (caminho, procurar, rotulo) => {
  const blusa = criarPeca(ctx, { nome: 'Blusa', saldo: 5 });
  const calca = criarPeca(ctx, { nome: 'Calça', saldo: 5 });
  const codigo = (v: number) => ctx.banco.valor<string>(CODIGO_SQL, [v]);
  const u = abrir(caminho);
  await u.type(await screen.findByLabelText(procurar), `${codigo(blusa)}{Enter}`);
  const quantas = await screen.findByLabelText(`${rotulo} Blusa Azul M`);
  await u.clear(quantas);
  await u.type(quantas, '3');
  passarTempo(150);
  await u.keyboard(`${codigo(calca)}{Enter}`);
  expect(await screen.findByLabelText(`${rotulo} Calça Azul M`)).toHaveProperty('value', '1');
  expect(quantas).toHaveProperty('value', '3');
});

it('com a loja inteira, a tela desenha aos poucos e o PDF leva todas', async () => {
  for (let i = 1; i <= 150; i += 1) criarPeca(ctx, { nome: `Peça ${i}`, saldo: 1 });
  let noPdf = 0;
  plataforma.gerarPdf = async (html) => {
    noPdf = html.split('class="etiqueta"').length - 1;
    return new Uint8Array([1]);
  };
  plataforma.salvarArquivo = async () => 'C:/e.pdf';
  const u = abrir('/estoque/etiquetas?todas=1');
  expect(await screen.findByText('150 etiquetas')).toBeTruthy();
  expect(screen.getAllByLabelText(/^Etiquetas de/)).toHaveLength(60);
  await u.click(await botao('Mostrar mais (90 restantes)'));
  expect(screen.getAllByLabelText(/^Etiquetas de/)).toHaveLength(120);
  await u.click(await botao('Salvar em PDF…'));
  expect(await screen.findByText(/Etiquetas salvas em/)).toBeTruthy();
  expect(noPdf).toBe(150);
});

it('remarca os marcados depois da prévia', async () => {
  criarPeca(ctx, { nome: 'Vestido', preco: 10000 });
  criarPeca(ctx, { nome: 'Short', preco: 5000 });
  const u = abrir('/estoque/remarcacao');
  await u.type(await screen.findByLabelText('Quanto'), '30');
  await u.click(await screen.findByLabelText('Marcar Vestido'));
  await u.click(await botao('Ver como fica'));
  await u.click(await botao('Mudar 1 preço'));
  await waitFor(() => {
    expect(listarProdutos(ctx, {}).map((p) => [p.nome, p.precoMinCentavos])).toEqual([['Short', 5000], ['Vestido', 6990]]);
  });
});

it('importa a planilha depois da conferência e bloqueia a segunda vez', async () => {
  const dados = new TextEncoder().encode('Produto;Preço;Quantidade;Custo\nBolsa;99,90;3;40\nCarteira;x;1;10');
  const boa = new TextEncoder().encode('Produto;Preço;Quantidade;Custo\nBolsa;99,90;3;40');
  plataforma.escolherArquivo = async () => ({ caminho: 'C:/e.csv', nome: 'e.csv', dados });
  const u = abrir('/estoque/importar');
  await u.click(await botao('Escolher a planilha'));
  expect(await screen.findByText(/O preço não é um valor: "x"/)).toBeTruthy();
  expect(await botao(/^Importar/)).toHaveProperty('disabled', true);
  plataforma.escolherArquivo = async () => ({ caminho: 'C:/e.csv', nome: 'e.csv', dados: boa });
  await u.click(await botao('Escolher outra planilha'));
  await screen.findByText(/Tudo certo/);
  await u.click(await botao('Importar 3 peças'));
  await u.click(await botao('Importar'));
  await u.click(await botao('Fazer etiquetas'));
  expect(await screen.findByLabelText('Etiquetas de Bolsa')).toHaveProperty('value', '3');
  cleanup();
  const u2 = abrir('/estoque/importar');
  await u2.click(await botao('Escolher a planilha'));
  expect(await screen.findByText(/já foi importada em/)).toBeTruthy();
  expect(listarProdutos(ctx, {})).toMatchObject([{ nome: 'Bolsa', disponivel: 3 }]);
});

const produtoDe = (v: number) => ctx.banco.valor<number>('SELECT produto_id FROM variacoes WHERE id = ?', [v]);
const guardarEntrada = async (v: number, partes: Record<string, unknown> = {}) => {
  const r = await window.loja.chamar('estoque.entradas.guardarRascunho', {
    data: ctx.agora().slice(0, 10), freteCentavos: 0, descontoCentavos: 0, itens: [{ variacaoId: v, quantidade: 3, custoCentavos: 2000 }], ...partes,
  });
  if (!r.ok) throw new Error(r.erro.mensagem);
  return r.valor as number;
};

it('remarcar com mais de 60 na lista: dá para tirar só os da lista', async () => {
  const categoria = ctx.banco.executar("INSERT INTO categorias (nome, criado_em) VALUES ('Calças', '2026-01-02 10:00:00')").id;
  for (let i = 1; i <= 70; i += 1) criarPeca(ctx, { nome: `Calça ${i}` });
  ctx.banco.executar('UPDATE produtos SET categoria_id = ?', [categoria]);
  for (let i = 1; i <= 5; i += 1) criarPeca(ctx, { nome: `Blusa ${i}` });
  const u = abrir('/estoque/remarcacao');
  await u.click(await botao('Marcar todos da lista (75)'));
  expect(await screen.findByText('75 produtos marcados')).toBeTruthy();
  await u.selectOptions(screen.getByLabelText('Categoria'), 'Calças');
  await u.click(await botao('Desmarcar os da lista'));
  expect(await screen.findByText('5 produtos marcados')).toBeTruthy();
  await u.click(await botao('Marcar todos da lista (70)'));
  expect(await screen.findByText('75 produtos marcados')).toBeTruthy();
});

it('entrada guardada, ao ser concluída, mostra a entrada pronta', async () => {
  const id = await guardarEntrada(criarPeca(ctx, { nome: 'Calça' }));
  const u = abrir(`/estoque/entradas/${id}`);
  await u.click(await botao('Concluir entrada'));
  await u.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Concluir entrada' }));
  await u.click(await botao('Agora não'));
  expect(await screen.findByRole('heading', { name: `Entrada nº ${id}` })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Concluir entrada' })).toBeNull();
  expect(lerEntrada(ctx, id).status).toBe('confirmada');
});

it('Voltar guarda a entrada com desconto maior que a compra, e só ao concluir reclama', async () => {
  const u = abrir(`/estoque/entradas/nova?produto=${produtoDe(criarPeca(ctx, { nome: 'Calça' }))}`);
  await u.type(await screen.findByLabelText('Azul, tamanho M'), '1');
  await u.type(screen.getByLabelText('Desconto da compra'), '5000');
  await u.click(await botao('Voltar à lista'));
  expect(await screen.findByRole('heading', { name: 'Entrada de mercadoria' })).toBeTruthy();
  const [guardada] = listarEntradas(ctx);
  expect(guardada).toMatchObject({ status: 'rascunho', pecas: 1, totalCentavos: 0 });
  cleanup();
  const u2 = abrir(`/estoque/entradas/${guardada?.id ?? 0}`);
  expect(await screen.findByLabelText('Desconto da compra')).toHaveProperty('value', '5.000,00');
  await u2.click(await botao('Concluir entrada'));
  await u2.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Concluir entrada' }));
  expect(await screen.findByText('O desconto é maior que o valor da compra.')).toBeTruthy();
  expect(listarEntradas(ctx)).toMatchObject([{ status: 'rascunho' }]);
});

it('Voltar com a data em branco fica na tela, com a mensagem e o que foi digitado', async () => {
  const u = abrir(`/estoque/entradas/nova?produto=${produtoDe(criarPeca(ctx, { nome: 'Calça' }))}`);
  await u.type(await screen.findByLabelText('Azul, tamanho M'), '12');
  await u.clear(screen.getByLabelText('Data da chegada'));
  await u.click(await botao('Voltar à lista'));
  expect(await screen.findByText(/Data inválida/)).toBeTruthy();
  expect(screen.getByLabelText('Azul, tamanho M')).toHaveProperty('value', '12');
  expect(listarEntradas(ctx)).toEqual([]);
  await u.type(screen.getByLabelText('Data da chegada'), '2026-01-05');
  await u.click(await botao('Voltar à lista'));
  await waitFor(() => {
    expect(listarEntradas(ctx)).toMatchObject([{ status: 'rascunho', pecas: 12 }]);
  });
});

it('entrada guardada: mudar só o frete, a nota e a observação também fica guardado', async () => {
  const id = await guardarEntrada(criarPeca(ctx, { nome: 'Calça' }));
  const u = abrir(`/estoque/entradas/${id}`);
  await u.type(await screen.findByLabelText('Frete'), '25');
  await u.type(screen.getByLabelText('Número da nota (se tiver)'), '999');
  await u.click(await botao('Voltar à lista'));
  await screen.findByRole('heading', { name: 'Entrada de mercadoria' });
  expect(lerEntrada(ctx, id)).toMatchObject({ freteCentavos: 2500, numeroDocumento: '999', totalCentavos: 8500 });
});

it('guardar a entrada guarda junto as contas a pagar, e concluir cria as parcelas', async () => {
  const id = await guardarEntrada(criarPeca(ctx, { nome: 'Calça' }));
  const u = abrir(`/estoque/entradas/${id}`);
  await u.click(await screen.findByLabelText('Criar as contas a pagar desta compra'));
  await u.clear(screen.getByLabelText('Em quantas vezes'));
  await u.type(screen.getByLabelText('Em quantas vezes'), '3');
  const vencimento = screen.getByLabelText('Vencimento da parcela 2');
  await u.clear(vencimento);
  await u.type(vencimento, '2027-03-15');
  await u.click(await botao('Guardar para terminar depois'));
  await screen.findByRole('heading', { name: 'Entrada de mercadoria' });
  cleanup();
  const u2 = abrir(`/estoque/entradas/${id}`);
  expect(await screen.findByLabelText('Criar as contas a pagar desta compra')).toHaveProperty('checked', true);
  expect(screen.getByLabelText('Em quantas vezes')).toHaveProperty('value', '3');
  expect(screen.getByLabelText('Vencimento da parcela 2')).toHaveProperty('value', '2027-03-15');
  await u2.click(await botao('Concluir entrada'));
  await u2.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Concluir entrada' }));
  await u2.click(await botao('Agora não'));
  expect(lerEntrada(ctx, id).contas.map((c) => [c.vencimento === '2027-03-15', c.valorCentavos])).toEqual([[false, 2000], [true, 2000], [false, 2000]]);
});

it('Consultar e Produtos: leitura com o cursor numa linha ou num título vai para a busca, no lugar do que estava lá', async () => {
  criarPeca(ctx, { nome: 'Blusa' });
  const codigo = ctx.banco.valor<string>(CODIGO_SQL, [criarPeca(ctx, { nome: 'Calça' })]);
  for (const [endereco, tabela] of [['/estoque/consulta', 'Estoque'], ['/estoque/produtos', 'Produtos']] as const) {
    const u = abrir(endereco);
    const busca = await screen.findByLabelText('Nome, referência ou código de barras');
    const linhas = async (quantas: number) => {
      await waitFor(() => {
        expect(within(screen.getByRole('table', { name: tabela })).getAllByRole('row')).toHaveLength(quantas + 1);
      });
    };
    await linhas(2);
    await u.type(busca, 'a');
    await u.keyboard('{ArrowDown}');
    expect(document.activeElement?.textContent).toContain('Blusa');
    await u.keyboard(`${codigo}{Enter}`);
    expect(busca).toHaveProperty('value', codigo);
    await linhas(1);
    (await botao(/^Preço/)).focus();
    await u.keyboard(`${codigo}{Enter}`);
    expect(busca).toHaveProperty('value', codigo);
    await linhas(1);
    await u.click(await botao('Limpar filtros'));
    await linhas(2);
    cleanup();
  }
});

it('leitor no custo do produto e em Remarcar não vira valor', async () => {
  const u = abrir('/estoque/produtos/novo');
  await u.type(await screen.findByLabelText('Nome'), 'Saia');
  await u.type(screen.getByLabelText('Custo'), '12,50');
  passarTempo(1500);
  await u.type(screen.getByLabelText('Custo'), '7891234567895{Enter}');
  expect(screen.getByLabelText('Custo')).toHaveProperty('value', '12,50');
  expect(await screen.findByText(/7891234567895/)).toBeTruthy();
  expect(listarProdutos(ctx, {})).toEqual([]);
  cleanup();
  const codigo = ctx.banco.valor<string>(CODIGO_SQL, [criarPeca(ctx, { nome: 'Calça' })]);
  const u2 = abrir('/estoque/remarcacao');
  await u2.type(await screen.findByLabelText('Quanto'), `${codigo}{Enter}`);
  expect(screen.getByLabelText('Quanto')).toHaveProperty('value', '');
  expect(screen.getByLabelText('Nome, referência ou código de barras')).toHaveProperty('value', codigo);
  await u2.click(await botao('Limpar filtros'));
});

it('leitor no preço do cadastro aberto por dentro da entrada não vira valor', async () => {
  const u = abrir('/estoque/entradas/nova');
  await u.click(await botao('Cadastrar produto novo'));
  const janela = within(await screen.findByRole('dialog'));
  await u.type(janela.getByLabelText('Preço de venda'), '7891234567895{Enter}');
  expect(janela.getByLabelText('Preço de venda')).toHaveProperty('value', '');
});

it('busca nova: a seta para baixo entra na primeira linha', async () => {
  for (let i = 1; i <= 5; i += 1) criarPeca(ctx, { nome: `Blusa ${i}` });
  for (let i = 1; i <= 5; i += 1) criarPeca(ctx, { nome: `Calça ${i}` });
  const u = abrir('/estoque/produtos');
  const busca = await screen.findByLabelText('Nome, referência ou código de barras');
  await screen.findByText('Blusa 1');
  await u.click(busca);
  await u.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}');
  expect(document.activeElement?.textContent).toContain('Blusa 4');
  await u.type(busca, 'Calça{Enter}');
  await waitFor(() => {
    expect(screen.queryByText('Blusa 1')).toBeNull();
  });
  await u.keyboard('{ArrowDown}');
  expect(document.activeElement?.textContent).toContain('Calça 1');
  await u.click(await botao('Limpar filtros'));
});

it('produto: texto que não é valor não é gravado como zero, nem no preço de uma peça', async () => {
  const u = abrir('/estoque/produtos/novo');
  await u.type(await screen.findByLabelText('Nome'), 'Saia');
  await u.type(screen.getByLabelText('Preço de venda'), '50');
  await u.type(screen.getByLabelText('Custo'), '12,507891234567895');
  await u.click(await botao('Salvar produto'));
  expect(await screen.findByText('Digite um valor como 19,90.')).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByLabelText('Custo'));
  expect(listarProdutos(ctx, {})).toEqual([]);
  await u.clear(screen.getByLabelText('Custo'));
  await u.type(screen.getByLabelText('Custo'), '12,50');
  const daPeca = screen.getByLabelText(/^Preço de Única/);
  await u.type(daPeca, '49,900');
  await u.click(await botao('Salvar produto'));
  await waitFor(() => {
    expect(document.activeElement).toBe(daPeca);
  });
  expect(daPeca.closest('details')?.open).toBe(true);
  expect(listarProdutos(ctx, {})).toEqual([]);
  await u.clear(daPeca);
  await u.click(await botao('Salvar produto'));
  await waitFor(() => {
    expect(lerProduto(ctx, listarProdutos(ctx, {})[0]?.id ?? 0)).toMatchObject({ custoCentavos: 1250, precoCentavos: 5000 });
  });
});

it('entrada: custo ou frete que não é valor não é gravado como zero, ao concluir, guardar ou voltar', async () => {
  const produto = produtoDe(criarPeca(ctx, { nome: 'Calça' }));
  const u = abrir(`/estoque/entradas/nova?produto=${produto}`);
  await u.type(await screen.findByLabelText('Azul, tamanho M'), '2');
  const custo = screen.getByLabelText('Custo de cada peça');
  await u.clear(custo);
  await u.type(custo, '12,500');
  await u.click(screen.getByRole('heading', { name: 'Calça' }));
  await waitFor(() => {
    expect(custo.closest('details')?.open).toBe(false);
  });
  await u.click(await botao('Concluir entrada'));
  await waitFor(() => {
    expect(document.activeElement).toBe(custo);
  });
  expect(custo.closest('details')?.open).toBe(true);
  expect(screen.queryByRole('dialog')).toBeNull();
  await u.clear(custo);
  await u.type(custo, '12,50');
  await u.type(screen.getByLabelText('Frete'), '10,000');
  for (const nome of ['Guardar para terminar depois', 'Voltar à lista']) {
    await u.click(await botao(nome));
    expect((await screen.findAllByText(/A entrada não foi guardada. Em "Frete"/)).length).toBeGreaterThan(0);
  }
  expect(listarEntradas(ctx)).toEqual([]);
  await u.clear(screen.getByLabelText('Frete'));
  await u.type(screen.getByLabelText('Frete'), '10');
  await u.click(await botao('Voltar à lista'));
  await waitFor(() => {
    expect(listarEntradas(ctx)).toMatchObject([{ status: 'rascunho', totalCentavos: 3500 }]);
  });
});

it('peça, frete ou desconto a mais refaz só os valores das parcelas: as datas acertadas ficam, na entrada nova e na reaberta', async () => {
  const v = criarPeca(ctx, { nome: 'Calça' });
  const codigo = ctx.banco.valor<string>(CODIGO_SQL, [v]);
  const u = abrir(`/estoque/entradas/nova?produto=${produtoDe(v)}`);
  await u.type(await screen.findByLabelText('Azul, tamanho M'), '2');
  const custo = screen.getByLabelText('Custo de cada peça');
  await u.clear(custo);
  await u.type(custo, '20');
  await u.click(screen.getByLabelText('Criar as contas a pagar desta compra'));
  await u.clear(screen.getByLabelText('Em quantas vezes'));
  await u.type(screen.getByLabelText('Em quantas vezes'), '2');
  for (const [n, dia] of [[1, '2027-02-10'], [2, '2027-04-25']] as const) {
    await u.clear(screen.getByLabelText(`Vencimento da parcela ${n}`));
    await u.type(screen.getByLabelText(`Vencimento da parcela ${n}`), dia);
  }
  const conferir = (valor: string) => {
    expect([1, 2].map((n) => screen.getByLabelText<HTMLInputElement>(`Vencimento da parcela ${n}`).value)).toEqual(['2027-02-10', '2027-04-25']);
    expect([1, 2].map((n) => screen.getByLabelText<HTMLInputElement>(`Valor da parcela ${n}`).value)).toEqual([valor, valor]);
    expect(screen.queryByLabelText('Vencimento da parcela 3')).toBeNull();
  };
  await u.type(screen.getByLabelText('Frete'), '10');
  conferir('25,00');
  await u.click(await botao('Guardar para terminar depois'));
  await screen.findByRole('heading', { name: 'Entrada de mercadoria' });
  cleanup();
  const id = listarEntradas(ctx)[0]?.id ?? 0;
  const u2 = abrir(`/estoque/entradas/${id}`);
  await screen.findByLabelText('Vencimento da parcela 2');
  conferir('25,00');
  await u2.type(screen.getByLabelText('Procurar produto'), `${codigo}{Enter}`);
  await waitFor(() => {
    conferir('35,00');
  });
  await u2.type(screen.getByLabelText('Desconto da compra'), '4');
  conferir('33,00');
  await u2.click(await botao('Concluir entrada'));
  await u2.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Concluir entrada' }));
  await u2.click(await botao('Agora não'));
  expect(lerEntrada(ctx, id).contas.map((c) => [c.vencimento, c.valorCentavos])).toEqual([['2027-02-10', 3300], ['2027-04-25', 3300]]);
});

it('sair da entrada pelo menu com valor inválido guarda e diz qual campo ficou sem valor', async () => {
  const produto = produtoDe(criarPeca(ctx, { nome: 'Calça' }));
  const saida = (caminho: string) =>
    render(
      <ProvedorAvisos>
        <ProvedorConfirmacao>
          <MemoryRouter initialEntries={[caminho]}>
            <Link to="/fora">Outra tela</Link>
            <Routes>
              <Route path="/fora" element={<p>Fora</p>} />
              {estoque.rotas.map((r) => (
                <Route key={r.caminho} path={r.caminho} element={<r.componente />} />
              ))}
            </Routes>
          </MemoryRouter>
        </ProvedorConfirmacao>
      </ProvedorAvisos>,
    );
  const u = userEvent.setup({ delay: null });
  saida(`/estoque/entradas/nova?produto=${produto}`);
  await u.type(await screen.findByLabelText('Azul, tamanho M'), '2');
  await u.type(screen.getByLabelText('Frete'), '25,,00');
  await u.click(screen.getByRole('link', { name: 'Outra tela' }));
  expect(
    await screen.findByText('Guardei a entrada nº 1 para você terminar depois. O frete não foi guardado: o valor digitado não era válido.'),
  ).toBeTruthy();
  expect(listarEntradas(ctx)).toMatchObject([{ status: 'rascunho', pecas: 2 }]);
  cleanup();
  saida('/estoque/entradas/1');
  const custo = await screen.findByLabelText('Custo de cada peça');
  await u.clear(custo);
  await u.type(custo, '12,500');
  await u.type(screen.getByLabelText('Desconto da compra'), '1,,0');
  await u.click(screen.getByRole('link', { name: 'Outra tela' }));
  const aviso = await screen.findByText(/^Guardei a entrada nº 1/);
  expect(aviso.textContent).toContain('O custo de cada peça (Calça) não foi guardado: o valor digitado não era válido.');
  expect(aviso.textContent).toContain('O desconto da compra não foi guardado: o valor digitado não era válido.');
});

it('produto: preço digitado errado sai quando o lucro calcula o preço, e lucro errado sai quando o preço muda', async () => {
  const u = abrir('/estoque/produtos/novo');
  await u.type(await screen.findByLabelText('Nome'), 'Saia');
  await u.type(screen.getByLabelText('Custo'), '50');
  const preco = screen.getByLabelText('Preço de venda');
  const lucro = screen.getByLabelText('Lucro sobre o custo');
  await u.type(preco, '99,,90');
  await u.type(lucro, '100');
  expect(preco).toHaveProperty('value', '100,00');
  await u.clear(lucro);
  await u.type(lucro, '1,,0');
  await u.clear(preco);
  await u.type(preco, '75');
  expect(lucro).toHaveProperty('value', '50');
  await u.click(await botao('Salvar produto'));
  await waitFor(() => {
    expect(listarProdutos(ctx, {})).toMatchObject([{ nome: 'Saia', precoTabelaCentavos: 7500 }]);
  });
});
