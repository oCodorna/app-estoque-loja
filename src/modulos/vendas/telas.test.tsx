// @vitest-environment jsdom
/** As telas de venda contra o banco de verdade, em memória. Fica fora de tela/ porque usa o processo principal. */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { comCaixaAberto, criarCliente, criarContextoTeste, criarPeca, plataformaFalsa, type ContextoTeste } from '../../../testes/apoio';
import { passarTempo } from '../../../testes/relogio-dos-eventos';
import { esperadoNoCaixa } from '../../principal/nucleo/caixa';
import { gravarConfig } from '../../principal/nucleo/configuracoes';
import type { ContextoOperacao } from '../../principal/nucleo/contexto';
import { obterSaldo } from '../../principal/nucleo/estoque';
import { registrarVenda } from '../../principal/nucleo/vendas';
import { executarOperacao, montarRegistro } from '../../principal/registro';
import { ProvedorAvisos, ProvedorConfirmacao } from '../../tela/componentes';
import { modulos } from '../principal';
import { perdoarParcelas } from '../rotinas/principal/fiado';
import { fecharCaixaConferido } from './principal/caixa';
import { limparRascunho, mudarRascunho } from './tela/guardado';
import { vendas as telas } from './tela';

vi.setConfig({ testTimeout: 40_000 });

let ctx: ContextoTeste;
const registro = montarRegistro(modulos);
const chamadas = vi.fn();
let teclado: ReturnType<typeof userEvent.setup>;

beforeEach(() => {
  ctx = criarContextoTeste();
  chamadas.mockClear();
  limparRascunho();
  teclado = userEvent.setup();
  Element.prototype.scrollIntoView = () => undefined; // o ambiente de teste não tem
  const operacao: ContextoOperacao = {
    ...ctx,
    plataforma: plataformaFalsa(),
    backup: { emManutencao: () => false } as ContextoOperacao['backup'],
    sistema: { versao: '0', problemaNosDados: () => null },
  };
  window.loja = {
    ouvir: () => () => undefined,
    chamar: (nome, entrada) => {
      chamadas(nome);
      return executarOperacao(registro, operacao, nome, entrada, (n, erro) => {
        console.error(n, erro);
      });
    },
  };
});

const abrir = (caminho: string) =>
  render(
    <ProvedorAvisos>
      <ProvedorConfirmacao>
        <MemoryRouter initialEntries={[caminho]}>
          <Routes>
            {telas.rotas.map((r) => (
              <Route key={r.caminho} path={r.caminho} element={<r.componente />} />
            ))}
          </Routes>
        </MemoryRouter>
      </ProvedorConfirmacao>
    </ProvedorAvisos>,
  );
const codigo = (variacaoId: number) => ctx.banco.valor<string>('SELECT codigo_barras FROM variacoes WHERE id = ?', [variacaoId]);
const contar = (tabela: 'vendas' | 'devolucoes' | 'caixa_lancamentos') => ctx.banco.valor<number>(`SELECT COUNT(*) FROM ${tabela}`);
const busca = () => screen.getByRole('combobox', { name: 'Peça (F2)' });

describe('tela Vender', () => {
  it('leitor soma peças em sequência, F9 recebe e Enter repetido grava uma venda só', async () => {
    const caixaId = comCaixaAberto(ctx, 0);
    const saia = criarPeca(ctx, { nome: 'Saia', preco: 5000, saldo: 5 });
    const blusa = criarPeca(ctx, { nome: 'Blusa', preco: 3000, saldo: 5 });
    abrir('/vendas/nova');
    await teclado.type(busca(), `${codigo(saia)}{Enter}${codigo(blusa)}{Enter}${codigo(saia)}{Enter}`);
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLInputElement>('Quantidade de Saia Azul M').value).toBe('2');
    });
    expect(document.activeElement).toBe(busca());

    await teclado.keyboard('{F9}');
    const dialogo = await screen.findByRole('dialog', { name: 'Receber' });
    await teclado.keyboard('{F1}');
    const entregue = await within(dialogo).findByLabelText('Cliente entregou');
    await waitFor(() => { expect(document.activeElement).toBe(entregue); });
    await teclado.type(entregue, '150');
    expect(within(dialogo).getByText('Troco').textContent).toMatch(/R\$\s20,00/);
    await teclado.keyboard('{Enter}{Enter}{F9}');
    await screen.findByText(/gravada/);
    expect(contar('vendas')).toBe(1);
    expect(chamadas.mock.calls.filter(([n]) => n === 'vendas.venda.registrar')).toHaveLength(1);
    expect(esperadoNoCaixa(ctx, caixaId).dinheiro).toBe(13000);
    expect(screen.getByText('Nenhuma peça na venda.')).toBeTruthy();
    await waitFor(() => {
      expect(document.activeElement).toBe(busca());
    });
  });

  it('o que está na tela continua lá depois de sair e voltar', async () => {
    comCaixaAberto(ctx);
    const saia = criarPeca(ctx, { nome: 'Saia', preco: 5000, saldo: 5 });
    abrir('/vendas/nova');
    await teclado.type(busca(), `${codigo(saia)}{Enter}`);
    await screen.findByLabelText('Quantidade de Saia Azul M');
    cleanup();
    // O preço mudou enquanto a venda estava parada.
    ctx.banco.executar('UPDATE produtos SET preco_centavos = 6000');
    abrir('/vendas/nova');
    expect(screen.getByLabelText<HTMLInputElement>('Quantidade de Saia Azul M').value).toBe('1');
    await screen.findByText(/O preço mudou no cadastro/);
    expect(screen.getAllByText(/60,00/).length).toBeGreaterThan(0);
  });

  it('conferência que falha não tira o cliente da venda; cliente desativado sai com aviso', async () => {
    comCaixaAberto(ctx);
    const id = criarCliente(ctx, 'Ana Souza');
    const guardar = () => {
      mudarRascunho(() => ({ cliente: { id, nome: 'Ana Souza', telefone: null, dividaCentavos: 0, creditoCentavos: 0 } }));
    };
    guardar();
    const normal = window.loja.chamar;
    window.loja.chamar = (nome, entrada) =>
      nome === 'vendas.clientes.obter'
        ? Promise.resolve({ ok: false, erro: { codigo: 'interno', mensagem: 'Falhou agora.' } })
        : normal(nome, entrada);
    abrir('/vendas/nova');
    await screen.findByText(/Não deu para conferir/);
    expect(screen.getByText('Ana Souza')).toBeTruthy();
    cleanup();
    window.loja.chamar = normal;
    ctx.banco.executar('UPDATE clientes SET ativo = 0 WHERE id = ?', [id]);
    abrir('/vendas/nova');
    await screen.findByText(/Ana Souza saiu desta venda/);
    expect(screen.getByLabelText(/Cliente \(F4\)/)).toBeTruthy();
  });

  it('código desconhecido avisa e não perde a venda; leitura no campo de quantidade soma a peça', async () => {
    comCaixaAberto(ctx);
    const saia = criarPeca(ctx, { nome: 'Saia', preco: 5000, saldo: 5 });
    const blusa = criarPeca(ctx, { nome: 'Blusa', preco: 3000, saldo: 5 });
    abrir('/vendas/nova');
    await teclado.type(busca(), `${codigo(saia)}{Enter}99999999{Enter}`);
    await screen.findByText(/99999999 não está cadastrado/);
    const quantidade = screen.getByLabelText<HTMLInputElement>('Quantidade de Saia Azul M');
    await teclado.click(quantidade);
    await teclado.clear(quantidade);
    await teclado.type(quantidade, `${codigo(blusa)}{Enter}`);
    await screen.findByLabelText('Quantidade de Blusa Azul M');
    expect(quantidade.value).toBe('1');
    await teclado.clear(quantidade);
    await teclado.type(quantidade, '3{Enter}');
    expect(quantidade.value).toBe('3');
  });

  it.each([150, 700])('quantidade digitada e leitor em outra peça %i ms depois: valem as duas coisas', async (pausa) => {
    comCaixaAberto(ctx);
    const saia = criarPeca(ctx, { nome: 'Saia', preco: 5000, saldo: 5 });
    const blusa = criarPeca(ctx, { nome: 'Blusa', preco: 3000, saldo: 5 });
    abrir('/vendas/nova');
    await teclado.type(busca(), `${codigo(saia)}{Enter}`);
    const quantidade = await screen.findByLabelText('Quantidade de Saia Azul M');
    await teclado.keyboard('{F3}');
    await waitFor(() => { expect(document.activeElement).toBe(quantidade); });
    await teclado.keyboard('3');
    passarTempo(pausa);
    await teclado.keyboard(`${codigo(blusa)}{Enter}`);
    expect(await screen.findByLabelText('Quantidade de Blusa Azul M')).toHaveProperty('value', '1');
    expect(quantidade).toHaveProperty('value', '3');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each(['Vendedor (F6)', 'Observação', 'Cliente (F4), se quiser'])('leitura com o cursor em %s soma a peça e o campo fica como estava', async (rotulo) => {
    comCaixaAberto(ctx);
    ctx.banco.executar("INSERT INTO vendedores (nome, criado_em) VALUES ('Vera', '2026-01-01 10:00:00'), ('Vando', '2026-01-01 10:00:00')");
    const saia = criarPeca(ctx, { nome: 'Saia', preco: 5000, saldo: 5 });
    const blusa = criarPeca(ctx, { nome: 'Blusa', preco: 3000, saldo: 5 });
    abrir('/vendas/nova');
    await teclado.type(busca(), `${codigo(saia)}{Enter}`);
    await screen.findByLabelText('Quantidade de Saia Azul M');
    await teclado.selectOptions(await screen.findByLabelText('Vendedor (F6)'), 'Vera');
    await teclado.type(screen.getByLabelText('Observação'), 'embrulhar ');
    const campo = screen.getByLabelText<HTMLInputElement>(rotulo);
    const antes = campo.value;
    campo.focus();
    await teclado.keyboard(`${codigo(blusa)}{Enter}`);
    await screen.findByLabelText('Quantidade de Blusa Azul M');
    expect(campo.value).toBe(antes);
    expect(contar('vendas')).toBe(0);
  });

  it('telefone digitado em Cliente continua achando o cliente', async () => {
    comCaixaAberto(ctx);
    const id = criarCliente(ctx, 'Ana Souza');
    ctx.banco.executar("UPDATE clientes SET telefone = '11987654321' WHERE id = ?", [id]);
    abrir('/vendas/nova');
    (await screen.findByLabelText('Cliente (F4), se quiser')).focus();
    for (const tecla of '11987654321') {
      passarTempo(150);
      await teclado.keyboard(tecla);
    }
    await teclado.keyboard('{Enter}');
    expect(await screen.findByText('Ana Souza')).toBeTruthy();
    expect(busca()).toHaveProperty('value', '');
  });

  it('nome com vários tamanhos abre a grade; as quantidades escolhidas entram na venda', async () => {
    comCaixaAberto(ctx);
    const m = criarPeca(ctx, { nome: 'Vestido', preco: 5000, saldo: 5 });
    ctx.banco.executar(
      `INSERT INTO variacoes (produto_id, tamanho_id, cor_id, codigo_barras, criado_em)
       SELECT produto_id, 5, cor_id, 'G-1', 'x' FROM variacoes WHERE id = ?`,
      [m],
    );
    abrir('/vendas/nova');
    await teclado.type(busca(), 'vestido{Enter}');
    const dialogo = await screen.findByRole('dialog', { name: 'Vestido' });
    await teclado.type(within(dialogo).getByLabelText('Azul, tamanho M'), '2{Enter}');
    expect((await screen.findByLabelText<HTMLInputElement>('Quantidade de Vestido Azul M')).value).toBe('2');
  });

  it('sem saldo permitido: pergunta, e só grava depois de confirmar', async () => {
    gravarConfig(ctx, { 'estoque.permitir_negativo': true });
    comCaixaAberto(ctx);
    const saia = criarPeca(ctx, { nome: 'Saia', preco: 5000 });
    abrir('/vendas/nova');
    await teclado.type(busca(), `${codigo(saia)}{Enter}`);
    await screen.findByText('Sem estoque no sistema.');
    await teclado.keyboard('{F9}');
    await screen.findByRole('dialog', { name: 'Receber' });
    await teclado.keyboard('{F2}{F9}');
    const pergunta = await screen.findByRole('dialog', { name: 'Vender peça sem estoque?' });
    expect(contar('vendas')).toBe(0);
    await teclado.click(within(pergunta).getByRole('button', { name: 'Vender assim mesmo' }));
    await screen.findByText(/gravada/);
    expect(obterSaldo(ctx, saia).disponivel).toBe(-1);
  });

  it('pagamento misto com fiado pede o cliente e só conclui quando fecha o total', async () => {
    comCaixaAberto(ctx);
    criarCliente(ctx, 'Maria');
    const saia = criarPeca(ctx, { nome: 'Saia', preco: 5000, saldo: 1 });
    abrir('/vendas/nova');
    await teclado.type(busca(), `${codigo(saia)}{Enter}`);
    await screen.findByLabelText('Quantidade de Saia Azul M');
    await teclado.keyboard('{F9}');
    const dialogo = await screen.findByRole('dialog', { name: 'Receber' });
    await teclado.keyboard('{F2}');
    const valor = within(dialogo).getByLabelText('Valor');
    await teclado.clear(valor);
    await teclado.type(valor, '20{Enter}');
    await within(dialogo).findByText(/Ainda faltam/);
    await teclado.keyboard('{F5}');
    await within(dialogo).findByText('Escolha o cliente primeiro.');
    await teclado.type(within(dialogo).getByRole('combobox'), 'maria{Enter}');
    await within(dialogo).findByText('Maria');
    await teclado.keyboard('{F5}');
    await teclado.clear(await within(dialogo).findByLabelText('Parcelas'));
    await teclado.keyboard('2{Enter}');
    await screen.findByText(/gravada/);
    expect(ctx.banco.todos('SELECT valor_centavos FROM crediario_parcelas')).toEqual([{ valor_centavos: 1500 }, { valor_centavos: 1500 }]);
  });
});

it('caixa: abre, fecha com diferença confirmada e mostra o resultado', async () => {
  abrir('/vendas/caixa');
  await teclado.click(await screen.findByRole('button', { name: 'Abrir o caixa' }));
  await teclado.type(screen.getByLabelText(/Dinheiro na gaveta/), '100{Enter}');
  await teclado.click(await screen.findByRole('button', { name: 'Fechar o caixa' }));
  const dialogo = await screen.findByRole('dialog');
  await teclado.keyboard('{Enter}');
  await within(dialogo).findByText(/Informe quanto você conferiu em Dinheiro/);
  await teclado.type(within(dialogo).getByLabelText('Dinheiro'), '90{Enter}');
  await teclado.click(await screen.findByRole('button', { name: 'Fechar com diferença' }));
  await screen.findByText(/O caixa não bateu: Dinheiro, faltam/);
});

it('troca: devolve a peça e recebe a diferença da nova', async () => {
  comCaixaAberto(ctx);
  const saia = criarPeca(ctx, { nome: 'Saia', preco: 5000, saldo: 1 });
  const calca = criarPeca(ctx, { nome: 'Calça', preco: 8000, saldo: 1 });
  const entrada = {
    chave: 'venda-para-trocar',
    itens: [{ variacaoId: saia, quantidade: 1, precoUnitarioCentavos: 5000, descontoCentavos: 0 }],
    descontoCentavos: 0,
    pagamentos: [{ forma: 'pix', valorCentavos: 5000 }],
  };
  await window.loja.chamar('vendas.venda.registrar', entrada);
  abrir('/vendas/trocas/1');
  await teclado.type(await screen.findByLabelText('Quantas "Saia Azul M" voltaram'), '5');
  await teclado.selectOptions(screen.getByLabelText('Motivo'), 'Não serviu');
  await teclado.type(screen.getByRole('combobox', { name: 'Peça nova' }), `${codigo(calca)}{Enter}`);
  await teclado.click(await screen.findByRole('button', { name: 'Receber a diferença' }));
  await screen.findByRole('dialog', { name: 'Receber a diferença' });
  await teclado.keyboard('{F2}{F9}{F9}');
  await screen.findByRole('heading', { name: 'Troca nº 1' });
  expect(contar('devolucoes')).toBe(1);
  expect([obterSaldo(ctx, saia).disponivel, obterSaldo(ctx, calca).disponivel]).toEqual([1, 0]);
});

it('devolução de fiado perdoado: a tela diz que nada volta, e avisa do produto reativado', async () => {
  const caixaId = comCaixaAberto(ctx, 0);
  const cliente = criarCliente(ctx, 'Ana Souza');
  const vestido = criarPeca(ctx, { nome: 'Vestido', preco: 10000, saldo: 1 });
  const { vendaId } = registrarVenda(ctx, {
    clienteId: cliente,
    itens: [{ variacaoId: vestido, quantidade: 1 }],
    pagamentos: [{ forma: 'crediario', valorCentavos: 10000 }],
    fiado: { parcelas: 1, primeiroVencimento: '2027-01-23' },
  });
  const parcelaIds = ctx.banco.todos<{ id: number }>('SELECT parcela_id AS id FROM v_parcelas').map((p) => p.id);
  perdoarParcelas(ctx, { clienteId: cliente, parcelaIds, motivo: 'Não vai pagar' });
  ctx.banco.executar('UPDATE produtos SET ativo = 0');
  abrir(`/vendas/trocas/${vendaId}`);
  await teclado.type(await screen.findByLabelText(/Quantas "Vestido/), '1');
  await teclado.selectOptions(screen.getByLabelText('Motivo'), 'Não gostou');
  expect(screen.getByText(/não voltam para o cliente/).textContent).toMatch(/100,00/);
  expect(screen.queryByLabelText(/Como devolver/)).toBeNull();
  await teclado.click(screen.getByRole('button', { name: 'Concluir devolução' }));
  await teclado.click(await screen.findByRole('button', { name: 'Concluir' }));
  await screen.findByText(/"Vestido" estava desativado e foi reativado/);
  expect(await screen.findByText('Não volta: o cliente não tinha pago')).toBeTruthy();
  expect(esperadoNoCaixa(ctx, caixaId).dinheiro ?? 0).toBe(0);
});

it('devolução com estorno no cartão de crédito não vira crédito na loja', async () => {
  comCaixaAberto(ctx);
  const saia = criarPeca(ctx, { nome: 'Saia', preco: 5000, saldo: 1 });
  const { vendaId } = registrarVenda(ctx, {
    clienteId: criarCliente(ctx, 'Ana'),
    itens: [{ variacaoId: saia, quantidade: 1 }],
    pagamentos: [{ forma: 'credito', valorCentavos: 5000 }],
  });
  abrir(`/vendas/trocas/${vendaId}`);
  await teclado.type(await screen.findByLabelText(/Quantas "Saia/), '1');
  await teclado.selectOptions(screen.getByLabelText('Motivo'), 'Não gostou');
  await teclado.selectOptions(screen.getByLabelText(/Como devolver/), 'credito');
  await teclado.click(screen.getByRole('button', { name: 'Concluir devolução' }));
  await teclado.click(await screen.findByRole('button', { name: 'Concluir' }));
  await screen.findByRole('heading', { name: 'Devolução nº 1' });
  expect(ctx.banco.um('SELECT credito_centavos AS naLoja, reembolsado_centavos AS estornado FROM devolucoes')).toEqual({ naLoja: 0, estornado: 5000 });
});

it('leitor num botão de Vender ou de Trocar: a leitura vai para o campo da peça', async () => {
  comCaixaAberto(ctx);
  const saia = criarPeca(ctx, { nome: 'Saia', preco: 5000, saldo: 5 });
  const calca = criarPeca(ctx, { nome: 'Calça', preco: 8000, saldo: 5 });
  const { vendaId } = registrarVenda(ctx, { itens: [{ variacaoId: saia, quantidade: 2 }], pagamentos: [{ forma: 'pix', valorCentavos: 10000 }] });
  abrir('/vendas/nova');
  screen.getByRole('button', { name: /Limpar venda/ }).focus();
  await teclado.keyboard(`${codigo(calca)}{Enter}`);
  await screen.findByLabelText('Quantidade de Calça Azul M');
  cleanup();
  abrir(`/vendas/trocas/${vendaId}`);
  (await screen.findByRole('button', { name: 'Concluir devolução' })).focus();
  await teclado.keyboard(`${codigo(calca)}{Enter}`);
  expect(await screen.findByRole('button', { name: 'Tirar Calça Azul M' })).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('leitor em "Quantas voltaram": soma a peça nova e a quantidade volta ao que era', async () => {
  comCaixaAberto(ctx);
  const saia = criarPeca(ctx, { nome: 'Saia', preco: 5000, saldo: 5 });
  const calca = criarPeca(ctx, { nome: 'Calça', preco: 8000, saldo: 5 });
  const { vendaId } = registrarVenda(ctx, { itens: [{ variacaoId: saia, quantidade: 3 }], pagamentos: [{ forma: 'pix', valorCentavos: 15000 }] });
  abrir(`/vendas/trocas/${vendaId}`);
  const quantas = await screen.findByLabelText('Quantas "Saia Azul M" voltaram');
  await teclado.type(quantas, `${codigo(calca)}{Enter}`);
  expect(await screen.findByRole('button', { name: 'Tirar Calça Azul M' })).toBeTruthy();
  expect(quantas).toHaveProperty('value', '0');
  expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Peça nova' }));
  await teclado.clear(quantas);
  await teclado.type(quantas, '2');
  expect(quantas).toHaveProperty('value', '2');
});

it('leitor no desconto, na grade e em "Cliente entregou": não vira número e não grava', async () => {
  comCaixaAberto(ctx);
  const saia = criarPeca(ctx, { nome: 'Saia', preco: 5000, saldo: 5 });
  abrir('/vendas/nova');
  await teclado.type(busca(), `${codigo(saia)}{Enter}`);
  await screen.findByLabelText('Quantidade de Saia Azul M');

  await teclado.keyboard('{F8}');
  const emPercentual = await screen.findByLabelText('Desconto em %');
  await teclado.type(emPercentual, `${codigo(saia)}{Enter}`);
  expect((await screen.findByRole('alert')).textContent).toMatch(/não entrou no desconto/);
  expect(emPercentual).toHaveProperty('value', '');
  await teclado.click(screen.getByRole('button', { name: 'Em R$' }));
  const emReais = screen.getByLabelText('Desconto em R$');
  await teclado.type(emReais, `${codigo(saia)}{Enter}`);
  expect((await screen.findByRole('alert')).textContent).toMatch(/não entrou no desconto/);
  // Valor digitado depressa continua valendo.
  await teclado.clear(emReais);
  await teclado.type(emReais, '2,50{Enter}');
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  expect(screen.getByText(/- R\$\s2,50/)).toBeTruthy();

  await teclado.click(screen.getByRole('button', { name: /Mudar tamanho ou cor/ }));
  const celula = await screen.findByLabelText('Azul, tamanho M');
  await teclado.type(celula, `${codigo(saia)}{Enter}`);
  expect((await screen.findByRole('alert')).textContent).toMatch(/não entrou nas quantidades/);
  expect(celula).toHaveProperty('value', '1');
  await teclado.click(screen.getByRole('button', { name: 'Cancelar' }));

  await teclado.keyboard('{F9}');
  await screen.findByRole('dialog', { name: 'Receber' });
  await teclado.keyboard('{F1}');
  await teclado.type(screen.getByLabelText('Cliente entregou'), `${codigo(saia)}{Enter}`);
  expect((await screen.findByRole('alert')).textContent).toMatch(/Para incluir outra peça/);
  expect(screen.getByLabelText('Cliente entregou')).toHaveProperty('value', '');
  expect(contar('vendas')).toBe(0);
  await teclado.type(screen.getByLabelText('Cliente entregou'), '100000{Enter}');
  await waitFor(() => {
    expect(contar('vendas')).toBe(1);
  });
});

it('caixa com diferenças que se anulam não aparece como "bateu", nem na ficha nem na lista', async () => {
  const caixaId = comCaixaAberto(ctx, 0);
  const saia = criarPeca(ctx, { nome: 'Saia', preco: 5000, saldo: 5 });
  for (const forma of ['dinheiro', 'pix'] as const) {
    registrarVenda(ctx, { itens: [{ variacaoId: saia, quantidade: 1 }], pagamentos: [{ forma, valorCentavos: 5000 }] });
  }
  fecharCaixaConferido(ctx, { caixaId, contado: { dinheiro: 0, pix: 10000 }, confirmacoes: ['diferenca_caixa'] });
  abrir(`/vendas/caixa/${caixaId}`);
  expect((await screen.findByText(/^O caixa/)).textContent.replace(/\s/g, ' ')).toBe(
    'O caixa não bateu: Dinheiro, faltam R$ 50,00. Pix, sobram R$ 50,00.',
  );
  cleanup();
  abrir('/vendas/caixa/anteriores');
  expect(await screen.findByText(/Dinheiro: faltam R\$\s50,00/)).toBeTruthy();
  expect(screen.getByText(/Pix: sobram R\$\s50,00/)).toBeTruthy();
  expect(screen.queryByText('Bateu')).toBeNull();
});

it('trocar: código de peça desta venda conta no que voltou, onde quer que o cursor esteja; os outros são peça nova', async () => {
  comCaixaAberto(ctx);
  const saia = criarPeca(ctx, { nome: 'Saia', preco: 5000, saldo: 5 });
  const blusa = criarPeca(ctx, { nome: 'Blusa', preco: 7000, saldo: 5 });
  const calca = criarPeca(ctx, { nome: 'Calça', preco: 9000, saldo: 5 });
  const { vendaId } = registrarVenda(ctx, {
    itens: [{ variacaoId: saia, quantidade: 1 }, { variacaoId: blusa, quantidade: 2 }],
    pagamentos: [{ forma: 'pix', valorCentavos: 19000 }],
  });
  abrir(`/vendas/trocas/${vendaId}`);
  const saias = await screen.findByLabelText('Quantas "Saia Azul M" voltaram');
  const blusas = screen.getByLabelText('Quantas "Blusa Azul M" voltaram');
  const campo = screen.getByRole('combobox', { name: 'Peça nova' });
  const novas = () => screen.queryAllByRole('button', { name: /^Tirar / }).map((b) => b.getAttribute('aria-label'));
  // Sem mouse: volta, nova, volta. O cursor não sai do campo de leitura.
  screen.getByRole('button', { name: 'Concluir devolução' }).focus();
  for (const peca of [saia, calca, blusa]) await teclado.keyboard(`${codigo(peca)}{Enter}`);
  await waitFor(() => {
    expect(blusas).toHaveProperty('value', '1');
  });
  expect(saias).toHaveProperty('value', '1');
  expect(novas()).toEqual(['Tirar Calça Azul M']);
  expect(document.activeElement).toBe(campo);
  // Repetida sem querer: só avisa, e a seguinte continua contando.
  await teclado.click(campo);
  await teclado.keyboard(`${codigo(saia)}{Enter}${codigo(blusa)}{Enter}`);
  await screen.findByText(/já estão contadas/);
  await waitFor(() => {
    expect(blusas).toHaveProperty('value', '2');
  });
  expect(saias).toHaveProperty('value', '1');
  expect(novas()).toEqual(['Tirar Calça Azul M']);
  // Para levar outra igual, procura pelo nome.
  await teclado.type(campo, 'Saia');
  await teclado.click(await screen.findByRole('option', { name: /Saia/ }));
  expect(novas()).toEqual(['Tirar Calça Azul M', 'Tirar Saia Azul M']);
});

it('trocar: leitor que demora a mandar o Enter também conta no que voltou', async () => {
  comCaixaAberto(ctx);
  const saia = criarPeca(ctx, { nome: 'Saia', preco: 5000, saldo: 5 });
  const { vendaId } = registrarVenda(ctx, { itens: [{ variacaoId: saia, quantidade: 1 }], pagamentos: [{ forma: 'pix', valorCentavos: 5000 }] });
  abrir(`/vendas/trocas/${vendaId}`);
  await teclado.type(await screen.findByRole('combobox', { name: 'Peça nova' }), codigo(saia));
  await screen.findByRole('option', { name: /Saia/ });
  await teclado.keyboard('{Enter}');
  await waitFor(() => {
    expect(screen.getByLabelText('Quantas "Saia Azul M" voltaram')).toHaveProperty('value', '1');
  });
  expect(screen.queryByRole('button', { name: 'Tirar Saia Azul M' })).toBeNull();
});

it('troca com a diferença no fiado não diz que o cliente pagou', async () => {
  comCaixaAberto(ctx);
  const cliente = criarCliente(ctx, 'Ana Souza');
  const saia = criarPeca(ctx, { nome: 'Saia', preco: 5000, saldo: 1 });
  const calca = criarPeca(ctx, { nome: 'Calça', preco: 8000, saldo: 1 });
  const { vendaId } = registrarVenda(ctx, {
    clienteId: cliente,
    itens: [{ variacaoId: saia, quantidade: 1 }],
    pagamentos: [{ forma: 'pix', valorCentavos: 5000 }],
  });
  abrir(`/vendas/trocas/${vendaId}`);
  await teclado.type(await screen.findByLabelText(/Quantas "Saia/), '1');
  await teclado.selectOptions(screen.getByLabelText('Motivo'), 'Não serviu');
  await teclado.type(screen.getByRole('combobox', { name: 'Peça nova' }), `${codigo(calca)}{Enter}`);
  await teclado.click(await screen.findByRole('button', { name: 'Receber a diferença' }));
  await screen.findByRole('dialog', { name: 'Receber a diferença' });
  await teclado.keyboard('{F5}{F9}');
  await screen.findByRole('heading', { name: 'Troca nº 1' });
  expect(screen.getByText('Ficou no fiado')).toBeTruthy();
  expect(screen.queryByText('Cliente pagou')).toBeNull();
});

it('ficha do cliente mostra a observação sem abrir o cadastro', async () => {
  const cliente = criarCliente(ctx, 'Ana Souza');
  ctx.banco.executar("UPDATE clientes SET observacao = 'Não vender fiado' WHERE id = ?", [cliente]);
  abrir(`/vendas/clientes/${cliente}`);
  const observacao = await screen.findByText(/Não vender fiado/);
  expect(observacao.closest('details')).toBeNull();
});

it('Receber com o cursor em Concluir: leitor lento não grava a venda sem a peça', async () => {
  comCaixaAberto(ctx);
  const saia = criarPeca(ctx, { nome: 'Saia', preco: 5000, saldo: 5 });
  abrir('/vendas/nova');
  await teclado.type(busca(), `${codigo(saia)}{Enter}`);
  await screen.findByLabelText('Quantidade de Saia Azul M');
  await teclado.keyboard('{F9}');
  await screen.findByRole('dialog', { name: 'Receber' });
  await teclado.keyboard('{F2}');
  expect(document.activeElement?.textContent).toMatch(/Concluir/);
  for (const tecla of [...codigo(saia), '{Enter}']) {
    passarTempo(450);
    await teclado.keyboard(tecla);
  }
  expect((await screen.findByRole('alert')).textContent).toMatch(/Para incluir outra peça/);
  expect(contar('vendas')).toBe(0);
});

it('leitor nos valores de abrir, sangria, suprimento e fechar o caixa: não vira dinheiro e não grava', async () => {
  const lido = '2000000000015{Enter}';
  const recusou = async (campo: HTMLElement) => {
    await teclado.type(campo, lido);
    expect((await screen.findByRole('alert')).textContent).toMatch(/código lido não entrou no valor/);
    expect(campo).toHaveProperty('value', '');
    expect(screen.getByRole('dialog')).toBeTruthy();
  };
  abrir('/vendas/caixa');
  await teclado.click(await screen.findByRole('button', { name: 'Abrir o caixa' }));
  await recusou(screen.getByLabelText(/Dinheiro na gaveta/));
  // O teclado de mentira não vê que o programa limpou o campo.
  await teclado.clear(screen.getByLabelText(/Dinheiro na gaveta/));
  await teclado.type(screen.getByLabelText(/Dinheiro na gaveta/), '100');
  expect(screen.queryByRole('alert')).toBeNull();
  await teclado.keyboard('{Enter}');
  for (const nome of [/Sangria/, /Suprimento/]) {
    await teclado.click(await screen.findByRole('button', { name: nome }));
    await recusou(screen.getByLabelText('Valor'));
    await teclado.click(screen.getByRole('button', { name: 'Cancelar' }));
  }
  await teclado.click(screen.getByRole('button', { name: 'Fechar o caixa' }));
  await recusou(within(await screen.findByRole('dialog')).getByLabelText('Dinheiro'));
  expect(ctx.banco.valor<number>("SELECT COUNT(*) FROM caixas WHERE status = 'aberto'")).toBe(1);
  expect(ctx.banco.valor<number>('SELECT COUNT(*) FROM caixa_lancamentos')).toBe(0);
});

it('"Quantas voltaram" seleciona o que tem ao receber o cursor: digitar 1 no lugar do 0 dá 1', async () => {
  comCaixaAberto(ctx);
  const saia = criarPeca(ctx, { nome: 'Saia', preco: 5000, saldo: 20 });
  const { vendaId } = registrarVenda(ctx, { itens: [{ variacaoId: saia, quantidade: 15 }], pagamentos: [{ forma: 'pix', valorCentavos: 75000 }] });
  abrir(`/vendas/trocas/${vendaId}`);
  const quantas = await screen.findByLabelText<HTMLInputElement>('Quantas "Saia Azul M" voltaram');
  await teclado.pointer({ target: quantas, offset: 0, keys: '[MouseLeft]' });
  await teclado.keyboard('1');
  expect(quantas.value).toBe('1');
});

it('leitor na Observação de fechar o caixa e no Motivo da sangria e do suprimento: o texto volta e nada é gravado', async () => {
  comCaixaAberto(ctx);
  const recusou = async (rotulo: string, texto: string) => {
    const campo = within(await screen.findByRole('dialog')).getByLabelText(rotulo);
    await teclado.type(campo, texto);
    passarTempo(400);
    await teclado.keyboard('2000000000015{Enter}');
    expect((await screen.findByRole('alert')).textContent).toMatch(/código lido não entrou no texto/);
    expect(campo).toHaveProperty('value', texto);
    expect(screen.getByRole('dialog')).toBeTruthy();
  };
  abrir('/vendas/caixa');
  for (const nome of [/Sangria/, /Suprimento/]) {
    await teclado.click(await screen.findByRole('button', { name: nome }));
    await teclado.type(await screen.findByLabelText('Valor'), '50');
    await recusou('Motivo', 'Banco dia 24');
    expect(contar('caixa_lancamentos')).toBe(0);
    await teclado.click(screen.getByRole('button', { name: 'Cancelar' }));
  }
  await teclado.click(screen.getByRole('button', { name: 'Fechar o caixa' }));
  await teclado.type(within(await screen.findByRole('dialog')).getByLabelText('Dinheiro'), '50');
  await recusou('Observação', 'Faltou');
  expect(ctx.banco.valor<number>("SELECT COUNT(*) FROM caixas WHERE status = 'aberto'")).toBe(1);
  await teclado.click(screen.getByRole('button', { name: 'Cancelar' }));
  // Número digitado pela pessoa, com Enter no fim, continua gravando.
  await teclado.click(screen.getByRole('button', { name: /Sangria/ }));
  await teclado.type(await screen.findByLabelText('Valor'), '50');
  await teclado.click(screen.getByLabelText('Motivo'));
  for (const tecla of [...'24122026', '{Enter}']) {
    passarTempo(150);
    await teclado.keyboard(tecla);
  }
  await waitFor(() => {
    expect(ctx.banco.um('SELECT descricao FROM caixa_lancamentos')).toEqual({ descricao: '24122026' });
  });
});

it('leitor com o cursor em "Motivo" de Trocar ou devolver: a peça nova entra e o motivo continua o escolhido', async () => {
  comCaixaAberto(ctx);
  const saia = criarPeca(ctx, { nome: 'Saia', preco: 5000, saldo: 5 });
  const calca = criarPeca(ctx, { nome: 'Calça', preco: 8000, saldo: 5 });
  const { vendaId } = registrarVenda(ctx, { itens: [{ variacaoId: saia, quantidade: 1 }], pagamentos: [{ forma: 'pix', valorCentavos: 5000 }] });
  abrir(`/vendas/trocas/${vendaId}`);
  const motivo = await screen.findByLabelText<HTMLSelectElement>('Motivo');
  const outro = [...motivo.options].find((o) => o.value !== motivo.value)?.value ?? '';
  await teclado.selectOptions(motivo, outro);
  motivo.focus();
  await teclado.keyboard(`${codigo(calca)}{Enter}`);
  expect(await screen.findByRole('button', { name: 'Tirar Calça Azul M' })).toBeTruthy();
  expect(motivo.value).toBe(outro);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(contar('devolucoes')).toBe(0);
});

it('valor que não é valor não é gravado como zero: abrir caixa e sangria', async () => {
  abrir('/vendas/caixa');
  await teclado.click(await screen.findByRole('button', { name: 'Abrir o caixa' }));
  const troco = await screen.findByLabelText('Dinheiro na gaveta agora (troco)');
  await teclado.type(troco, '10,,5{Enter}');
  expect((await screen.findByRole('alert')).textContent).toBe('Digite um valor como 19,90.');
  expect(chamadas).not.toHaveBeenCalledWith('vendas.caixa.abrir');
  await teclado.clear(troco);
  await teclado.type(troco, '10{Enter}');
  await teclado.click(await screen.findByRole('button', { name: /Sangria/ }));
  const janela = within(await screen.findByRole('dialog'));
  await teclado.type(janela.getByLabelText('Motivo'), 'Banco');
  await teclado.type(janela.getByLabelText('Valor'), '5,,0');
  await teclado.click(janela.getByRole('button', { name: 'Tirar dinheiro' }));
  expect(janela.getByRole('alert').textContent).toBe('Digite um valor como 19,90.');
  expect(document.activeElement).toBe(janela.getByLabelText('Valor'));
  expect(chamadas).not.toHaveBeenCalledWith('vendas.caixa.lancar');
});

it('desconto em % fora do que vale não some nem vira zero', async () => {
  comCaixaAberto(ctx);
  const saia = criarPeca(ctx, { nome: 'Saia', preco: 5000, saldo: 5 });
  abrir('/vendas/nova');
  await teclado.type(busca(), `${codigo(saia)}{Enter}`);
  await screen.findByLabelText('Quantidade de Saia Azul M');
  await teclado.keyboard('{F8}');
  const campo = await screen.findByLabelText('Desconto em %');
  await teclado.type(campo, '150');
  await teclado.click(screen.getByRole('button', { name: 'Aplicar' }));
  expect(screen.getByRole('alert').textContent).toBe('Digite um número de 0 a 100, como 7,5.');
  expect(campo).toHaveProperty('value', '150');
  expect(document.activeElement).toBe(campo);
});

it('receber: "Cliente entregou" que não é valor não vira "valor certo"', async () => {
  comCaixaAberto(ctx);
  const saia = criarPeca(ctx, { nome: 'Saia', preco: 5000, saldo: 5 });
  abrir('/vendas/nova');
  await teclado.type(busca(), `${codigo(saia)}{Enter}`);
  await screen.findByLabelText('Quantidade de Saia Azul M');
  await teclado.keyboard('{F9}');
  await screen.findByRole('dialog', { name: 'Receber' });
  await teclado.keyboard('{F1}');
  const entregue = await screen.findByLabelText('Cliente entregou');
  await teclado.type(entregue, '10,,0{F9}');
  expect(await screen.findByText('Em "Cliente entregou", digite um valor como 19,90.')).toBeTruthy();
  expect(document.activeElement).toBe(entregue);
  expect(contar('vendas')).toBe(0);
  await teclado.clear(entregue);
  await teclado.type(entregue, '100{F9}');
  await waitFor(() => { expect(contar('vendas')).toBe(1); });
});

it('abrir o caixa: "Usar o último fechamento" tira o valor digitado errado, e o caixa abre', async () => {
  const caixaId = comCaixaAberto(ctx, 10000);
  fecharCaixaConferido(ctx, { caixaId, contado: { dinheiro: 10000 } });
  abrir('/vendas/caixa');
  await teclado.click(await screen.findByRole('button', { name: 'Abrir o caixa' }));
  const janela = within(await screen.findByRole('dialog'));
  const troco = janela.getByLabelText('Dinheiro na gaveta agora (troco)');
  await teclado.clear(troco);
  await teclado.type(troco, '100,,00');
  await teclado.click(janela.getByRole('button', { name: /^Usar R\$\s100,00, contado no último fechamento/ }));
  expect(troco).toHaveProperty('value', '100,00');
  await teclado.click(janela.getByRole('button', { name: 'Abrir o caixa' }));
  await screen.findByRole('button', { name: /Sangria/ });
  expect(ctx.banco.valor("SELECT saldo_inicial_centavos FROM caixas WHERE status = 'aberto'")).toBe(10000);
});
