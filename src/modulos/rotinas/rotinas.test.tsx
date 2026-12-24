// @vitest-environment jsdom
/** Telas de verdade ligadas ao serviço de verdade, com banco em memória: o caminho que o lojista faz. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { comCaixaAberto, criarCliente, criarContextoTeste, criarPeca, plataformaFalsa, type ContextoTeste } from '../../../testes/apoio';
import { passarTempo } from '../../../testes/relogio-dos-eventos';
import type { ServicoBackup } from '../../principal/backup/servico';
import { gravarConfig } from '../../principal/nucleo/configuracoes';
import { dividaDoCliente } from '../../principal/nucleo/crediario';
import { obterSaldo } from '../../principal/nucleo/estoque';
import { registrarVenda } from '../../principal/nucleo/vendas';
import { executarOperacao, montarRegistro } from '../../principal/registro';
import { esquecer } from '../../tela/guardado';
import { ProvedorAvisos, ProvedorConfirmacao } from '../../tela/componentes';
import { modulos } from '../principal';
import { cancelarBalanco, contarCodigo, criarBalanco } from './principal/balanco';
import { criarCondicional } from './principal/condicional';
import { lancarDividaAntiga, obterFicha, perdoarParcelas, receberFiado } from './principal/fiado';
import { rotinas } from './tela';

// A VPS é compartilhada: o prazo padrão estoura quando ela está carregada.
vi.setConfig({ testTimeout: 30_000 });

let ctx: ContextoTeste;
let pedidos: string[];
beforeEach(() => {
  ctx = criarContextoTeste('2030-01-10 10:00:00'); // no futuro: a tela usa o relógio do computador
  comCaixaAberto(ctx);
  pedidos = [];
  const registro = montarRegistro(modulos);
  const operacao = {
    ...ctx,
    plataforma: plataformaFalsa(),
    backup: { emManutencao: () => false } as unknown as ServicoBackup,
    sistema: { versao: 'teste', problemaNosDados: () => null },
  };
  window.loja = {
    chamar: (nome, entrada) => {
      pedidos.push(nome);
      return executarOperacao(registro, operacao, nome, entrada, (n, erro) => {
        throw new Error(`Erro interno em ${n}: ${String(erro)}`);
      });
    },
    ouvir: () => () => undefined,
  };
});

const abrir = (endereco: string) =>
  render(
    <ProvedorAvisos>
      <ProvedorConfirmacao>
        <MemoryRouter initialEntries={[endereco]}>
          <Routes>
            {rotinas.rotas.map((r) => (
              <Route key={r.caminho} path={r.caminho} element={<r.componente />} />
            ))}
          </Routes>
        </MemoryRouter>
      </ProvedorConfirmacao>
    </ProvedorAvisos>,
  );
const codigo = (v: number) => ctx.banco.valor<string>('SELECT codigo_barras FROM variacoes WHERE id = ?', [v]);

it('todas as telas do menu abrem e nenhuma está em construção', async () => {
  for (const r of rotinas.rotas.filter((x) => !x.foraDoMenu)) {
    const { unmount } = abrir(r.caminho);
    expect(await screen.findByRole('heading', { level: 1, name: r.titulo })).toBeTruthy();
    expect(screen.queryByText(/construção/i)).toBeNull();
    await waitFor(() => { expect(screen.queryByText('Carregando…')).toBeNull(); });
    unmount();
  }
});

describe('leitura com o computador lento', () => {
  const demorar = () => {
    const { chamar } = window.loja;
    window.loja.chamar = async (nome, entrada) => {
      await new Promise((r) => setTimeout(r, 300));
      return chamar(nome, entrada);
    };
  };

  it('condicional: leituras seguidas entram todas', async () => {
    const [a, b] = [criarPeca(ctx, { nome: 'Calça', saldo: 2 }), criarPeca(ctx, { nome: 'Blusa', saldo: 2 })];
    abrir('/rotinas/condicional/nova');
    const campo = await screen.findByLabelText('Peças que o cliente vai levar');
    demorar();
    await userEvent.type(campo, `${codigo(a)}{Enter}${codigo(b)}{Enter}`);
    expect(await screen.findByLabelText(/Quantidade: Calça/)).toBeTruthy();
    expect(await screen.findByLabelText(/Quantidade: Blusa/)).toBeTruthy();
  });

  it('balanço: contar pelo leitor soma cada leitura, e na busca por referência vale a primeira até ela ser guardada', async () => {
    const [a, b] = [criarPeca(ctx, { nome: 'Calça', saldo: 2 }), criarPeca(ctx, { nome: 'Blusa', saldo: 2 })];
    const id = criarBalanco(ctx, {});
    abrir(`/rotinas/balanco/${id}`);
    const leitor = await screen.findByLabelText('Passe o leitor em cada peça');
    demorar();
    await userEvent.type(leitor, `${codigo(a)}{Enter}${codigo(b)}{Enter}`);
    await waitFor(() => {
      expect(ctx.banco.valor('SELECT SUM(quantidade_contada) FROM balanco_itens')).toBe(2);
    });
    const busca = await screen.findByLabelText('Peça sem etiqueta, ou para digitar a quantidade');
    const referencia = (v: number, r: string) => {
      ctx.banco.executar('UPDATE produtos SET referencia = ? WHERE id = (SELECT produto_id FROM variacoes WHERE id = ?)', [r, v]);
      return r;
    };
    for (const texto of [referencia(a, '100001'), referencia(b, '100002')]) {
      fireEvent.change(busca, { target: { value: texto } });
      fireEvent.keyDown(busca, { key: 'Enter' });
    }
    const janela = await screen.findByRole('dialog', { name: /Calça/ });
    expect(await screen.findByText(/Guarde primeiro a contagem de Calça/)).toBeTruthy();
    expect(janela.isConnected).toBe(true);
  });
});

describe('condicional', () => {
  it('acerto com leitor: uma volta, a outra é vendida com troco', async () => {
    const blusa = criarPeca(ctx, { nome: 'Blusa', preco: 5000, saldo: 1 });
    const saia = criarPeca(ctx, { nome: 'Saia', preco: 8000, saldo: 1 });
    const id = criarCondicional(ctx, {
      pedido: 'pedido-1', clienteId: criarCliente(ctx, 'Ana'), retornoPrevisto: '2030-01-13',
      itens: [{ variacaoId: blusa, quantidade: 1 }, { variacaoId: saia, quantidade: 1 }],
    });
    abrir(`/rotinas/condicional/${id}`);
    await userEvent.type(await screen.findByLabelText('Passe o leitor nas peças que voltaram'), `${codigo(blusa)}{Enter}`);
    await userEvent.type(screen.getByLabelText('Comprou: Saia Azul M'), '1');
    await userEvent.type(screen.getByLabelText('Cliente entregou'), '100');
    expect(screen.getByText(/Troco: R\$\s20,00/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Gravar acerto' }));
    const pergunta = within(await screen.findByRole('dialog'));
    expect(pergunta.getByText(/Troco para o cliente: R\$\s20,00/)).toBeTruthy();
    await userEvent.click(pergunta.getByRole('button', { name: 'Gravar acerto' }));
    expect(await screen.findByText(/Venda nº 1 gravada\. Troco: R\$\s20,00\. Condicional encerrada\./)).toBeTruthy();
    expect(obterSaldo(ctx, blusa)).toEqual({ disponivel: 1, condicional: 0 });
    expect(obterSaldo(ctx, saia)).toEqual({ disponivel: 0, condicional: 0 });
  });

  describe('acerto com parte devolvida pelo leitor', () => {
    let vestido: number;
    let blusa: number;
    beforeEach(async () => {
      [vestido, blusa] = [criarPeca(ctx, { nome: 'Vestido', preco: 10000, saldo: 3 }), criarPeca(ctx, { nome: 'Blusa', preco: 10000, saldo: 1 })];
      const id = criarCondicional(ctx, {
        pedido: 'pedido-1', clienteId: criarCliente(ctx, 'Ana'), retornoPrevisto: '2030-01-13',
        itens: [{ variacaoId: vestido, quantidade: 3 }, { variacaoId: blusa, quantidade: 1 }],
      });
      abrir(`/rotinas/condicional/${id}`);
      await userEvent.type(await screen.findByLabelText('Passe o leitor nas peças que voltaram'), `${codigo(blusa)}{Enter}`);
    });
    const valor = (rotulo: string) => screen.getByLabelText<HTMLInputElement>(rotulo).value;

    it('"Comprou o resto" não mexe no que voltou e cobra só as três: R$ 300', async () => {
      await userEvent.click(screen.getByRole('button', { name: 'Comprou o resto' }));
      expect([valor('Voltaram: Blusa Azul M'), valor('Comprou: Blusa Azul M'), valor('Comprou: Vestido Azul M')]).toEqual(['1', '', '3']);
      await userEvent.click(screen.getByRole('button', { name: 'Gravar acerto' }));
      const pergunta = within(await screen.findByRole('dialog'));
      expect(pergunta.getByText(/3 peças vendidas por R\$\s300,00/)).toBeTruthy();
      expect(pergunta.queryByText(/continua/)).toBeNull();
      await userEvent.click(pergunta.getByRole('button', { name: 'Gravar acerto' }));
      await screen.findByText(/Venda nº 1 gravada/);
      expect(ctx.banco.valor('SELECT total_centavos FROM vendas')).toBe(30000);
      expect(obterSaldo(ctx, blusa)).toEqual({ disponivel: 1, condicional: 0 });
    });

    it('"O resto voltou" não mexe no que o cliente comprou', async () => {
      await userEvent.type(screen.getByLabelText('Comprou: Vestido Azul M'), '1');
      await userEvent.click(screen.getByRole('button', { name: 'O resto voltou' }));
      expect([valor('Voltaram: Vestido Azul M'), valor('Comprou: Vestido Azul M'), valor('Voltaram: Blusa Azul M')]).toEqual(['2', '1', '1']);
    });

    it('ler mais peças iguais do que estão com o cliente avisa', async () => {
      expect(screen.queryByText(/A leitura a mais não foi marcada/)).toBeNull();
      await userEvent.type(screen.getByLabelText('Passe o leitor nas peças que voltaram'), `${codigo(blusa)}{Enter}`);
      expect(await screen.findByText(/Nesta condicional só há 1 peça de Blusa Azul M com o cliente.*A leitura a mais não foi marcada/)).toBeTruthy();
      expect(valor('Voltaram: Blusa Azul M')).toBe('1');
    });

    it('a pergunta diz que as peças que continuam não estão sendo cobradas', async () => {
      await userEvent.click(screen.getByRole('button', { name: 'Gravar acerto' }));
      const pergunta = within(await screen.findByRole('dialog'));
      expect(pergunta.getByText(/3 peças continuam com o cliente até .* não estão sendo cobradas.*“Comprou o resto”/)).toBeTruthy();
    });
  });

  it.each([
    ['/rotinas/condicional/nova', null],
    ['/rotinas/fiado', 'Lançar dívida do caderno'],
  ])('%s: cliente que não existe é cadastrado ali mesmo', async (endereco, botao) => {
    abrir(endereco);
    if (botao) await userEvent.click(await screen.findByRole('button', { name: botao }));
    await userEvent.click(await screen.findByRole('button', { name: 'Cadastrar cliente novo' }));
    const janela = within(await screen.findByRole('dialog', { name: 'Novo cliente' }));
    await userEvent.type(janela.getByLabelText('Nome'), 'Carla');
    await userEvent.click(janela.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Novo cliente' })).toBeNull(); });
    expect(screen.getByText('Carla', { selector: 'strong' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Trocar cliente' })).toBeTruthy();
    if (botao) {
      await userEvent.type(screen.getByLabelText('Valor total que falta pagar'), '50');
      await userEvent.click(screen.getByRole('button', { name: 'Lançar dívida' }));
      await screen.findByText('Dívida lançada.');
      expect(dividaDoCliente(ctx, ctx.banco.valor("SELECT id FROM clientes WHERE nome = 'Carla'"))).toBe(5000);
    }
    esquecer('rotinas.condicional.nova');
  });

  it('acerto: desconto e pagamento que não são valor não gravam a venda', async () => {
    const saia = criarPeca(ctx, { nome: 'Saia', preco: 8000, saldo: 1 });
    const id = criarCondicional(ctx, {
      pedido: 'pedido-1', clienteId: criarCliente(ctx, 'Ana'), retornoPrevisto: '2030-01-13', itens: [{ variacaoId: saia, quantidade: 1 }],
    });
    abrir(`/rotinas/condicional/${id}`);
    await userEvent.type(await screen.findByLabelText('Comprou: Saia Azul M'), '1');
    for (const rotulo of ['Desconto', 'Cliente entregou']) {
      const campo = screen.getByLabelText(rotulo);
      await userEvent.type(campo, '10,,5');
      await userEvent.click(screen.getByRole('button', { name: 'Gravar acerto' }));
      expect(document.activeElement).toBe(campo);
      expect(screen.getByText('Digite um valor como 19,90.')).toBeTruthy();
      expect(screen.queryByRole('dialog')).toBeNull();
      await userEvent.clear(campo);
    }
  });

  it('gravar sem cliente mostra o que falta', async () => {
    abrir('/rotinas/condicional/nova');
    await userEvent.click(await screen.findByRole('button', { name: 'Gravar saída' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Escolha o cliente');
  });
});

describe('sair da tela no meio e voltar', () => {
  it('nova condicional continua como estava; Cancelar limpa', async () => {
    const blusa = criarPeca(ctx, { nome: 'Blusa', preco: 5000, saldo: 3 });
    const { unmount } = abrir('/rotinas/condicional/nova');
    await userEvent.type(await screen.findByLabelText('Peças que o cliente vai levar'), `${codigo(blusa)}{Enter}`);
    await userEvent.type(await screen.findByLabelText('Observação'), 'Festa');
    await screen.findByText(/1 peça/);
    unmount();
    // Enquanto isso o preço mudou: a tela tem de mostrar o que vai ser gravado.
    ctx.banco.executar('UPDATE produtos SET preco_centavos = 6000');
    const volta = abrir('/rotinas/condicional/nova');
    expect(await screen.findByLabelText('Quantidade: Blusa Azul M')).toHaveProperty('value', '1');
    expect(screen.getByLabelText('Observação')).toHaveProperty('value', 'Festa');
    // O preço de agora chega numa segunda consulta.
    const papel = await screen.findByRole('complementary', { name: 'Condicional' });
    await waitFor(() => { expect(papel.textContent).toMatch(/1 peçaR\$\s60,00/); });
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    volta.unmount();
    abrir('/rotinas/condicional/nova');
    expect(await screen.findByLabelText('Observação')).toHaveProperty('value', '');
    expect(screen.queryByLabelText('Quantidade: Blusa Azul M')).toBeNull();
  });

  it('acerto de condicional continua como estava, e depois de gravar começa limpo', async () => {
    const blusa = criarPeca(ctx, { nome: 'Blusa', preco: 5000, saldo: 3 });
    const id = criarCondicional(ctx, {
      pedido: 'pedido-1', clienteId: criarCliente(ctx, 'Ana'), retornoPrevisto: '2030-01-13', itens: [{ variacaoId: blusa, quantidade: 3 }],
    });
    const { unmount } = abrir(`/rotinas/condicional/${id}`);
    await userEvent.type(await screen.findByLabelText('Comprou: Blusa Azul M'), '1');
    await userEvent.type(screen.getByLabelText('Desconto'), '10');
    unmount();
    abrir(`/rotinas/condicional/${id}`);
    expect(await screen.findByLabelText('Comprou: Blusa Azul M')).toHaveProperty('value', '1');
    expect(screen.getByLabelText('Desconto')).toHaveProperty('value', '10,00');
    await userEvent.click(screen.getByRole('button', { name: 'Gravar acerto' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Gravar acerto' }));
    await screen.findByText(/Venda nº 1 gravada/);
    await waitFor(() => { expect(screen.getByLabelText('Comprou: Blusa Azul M')).toHaveProperty('value', ''); });
  });
});

describe('leitor com o cursor fora do campo', () => {
  const comDuas = () => {
    const [p, m] = [criarPeca(ctx, { nome: 'Vestido', preco: 10000, saldo: 2 }), criarPeca(ctx, { nome: 'Blusa', preco: 10000, saldo: 1 })];
    const id = criarCondicional(ctx, {
      pedido: 'pedido-1', clienteId: criarCliente(ctx, 'Ana'), retornoPrevisto: '2030-01-13',
      itens: [{ variacaoId: p, quantidade: 2 }, { variacaoId: m, quantidade: 1 }],
    });
    abrir(`/rotinas/condicional/${id}`);
    return { p, m };
  };
  const valor = (rotulo: string) => screen.getByLabelText<HTMLInputElement>(rotulo).value;

  it('acerto: peça lida depois de "Comprou o resto" passa para Voltaram, com aviso, e não é cobrada', async () => {
    const { m } = comDuas();
    await userEvent.click(await screen.findByRole('button', { name: 'Comprou o resto' }));
    await userEvent.keyboard(`${codigo(m)}{Enter}`);
    expect(await screen.findByText('1 peça de Blusa Azul M passou de “Comprou” para “Voltaram”.')).toBeTruthy();
    expect([valor('Voltaram: Blusa Azul M'), valor('Comprou: Blusa Azul M')]).toEqual(['1', '']);
    expect([valor('Voltaram: Vestido Azul M'), valor('Comprou: Vestido Azul M')]).toEqual(['', '2']);
    // A segunda leitura da mesma peça continua sendo leitura a mais.
    await userEvent.keyboard(`${codigo(m)}{Enter}`);
    expect(await screen.findByText(/A leitura a mais não foi marcada/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Gravar acerto' }));
    expect((await screen.findByRole('dialog')).textContent).toMatch(/2 peças vendidas por R\$\s200,00/);
  });

  it('acerto: leitura depois de voltar da pergunta final também vale', async () => {
    const { p } = comDuas();
    await userEvent.click(await screen.findByRole('button', { name: 'Comprou o resto' }));
    await userEvent.click(screen.getByRole('button', { name: 'Gravar acerto' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Voltar' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    await userEvent.keyboard(`${codigo(p)}{Enter}`);
    await waitFor(() => { expect([valor('Voltaram: Vestido Azul M'), valor('Comprou: Vestido Azul M')]).toEqual(['1', '1']); });
  });

  it('acerto: leitura com a pergunta final aberta não a responde, nem marca a peça', async () => {
    const { m } = comDuas();
    await userEvent.click(await screen.findByRole('button', { name: 'Comprou o resto' }));
    await userEvent.click(screen.getByRole('button', { name: 'Gravar acerto' }));
    const pergunta = within(await screen.findByRole('dialog'));
    pergunta.getByRole('button', { name: 'Voltar' }).focus();
    await userEvent.keyboard(`${codigo(m)}{Enter}`);
    expect(pergunta.getByText(/não foi marcada/)).toBeTruthy();
    pergunta.getByRole('button', { name: 'Gravar acerto' }).focus();
    await userEvent.keyboard(`${codigo(m)}{Enter}`);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(pedidos).not.toContain('rotinas.condicional.acertar');
    expect(valor('Comprou: Blusa Azul M')).toBe('1');
    // Enter da pessoa continua valendo.
    pergunta.getByRole('button', { name: 'Voltar' }).focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
  });

  it('nova condicional: Enter a mais do leitor na busca, ou na quantidade, não grava a saída', async () => {
    const blusa = criarPeca(ctx, { nome: 'Blusa', saldo: 3 });
    abrir('/rotinas/condicional/nova');
    await userEvent.type(await screen.findByLabelText('Peças que o cliente vai levar'), `${codigo(blusa)}{Enter}{Enter}`);
    await userEvent.type(await screen.findByLabelText('Quantidade: Blusa Azul M'), '{Enter}');
    expect(pedidos).not.toContain('rotinas.condicional.criar');
    esquecer('rotinas.condicional.nova');
  });

  it('acerto: "Limpar" desfaz o botão errado', async () => {
    comDuas();
    await userEvent.click(await screen.findByRole('button', { name: 'Comprou o resto' }));
    await userEvent.click(screen.getByRole('button', { name: 'Limpar' }));
    expect([valor('Comprou: Vestido Azul M'), valor('Comprou: Blusa Azul M')]).toEqual(['', '']);
    await userEvent.click(screen.getByRole('button', { name: 'O resto voltou' }));
    expect([valor('Voltaram: Vestido Azul M'), valor('Voltaram: Blusa Azul M')]).toEqual(['2', '1']);
  });

  it('nova condicional: definido o cliente, por busca ou cadastro, o cursor vai para as peças', async () => {
    criarCliente(ctx, 'Ana');
    abrir('/rotinas/condicional/nova');
    const pecas = await screen.findByLabelText('Peças que o cliente vai levar');
    await userEvent.type(screen.getByLabelText('Cliente'), 'Ana');
    await userEvent.click(await screen.findByRole('option', { name: /Ana/, hidden: true }));
    await waitFor(() => { expect(document.activeElement).toBe(pecas); });
    await userEvent.click(screen.getByRole('button', { name: 'Trocar cliente' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cadastrar cliente novo' }));
    const janela = await screen.findByRole('dialog');
    await userEvent.type(within(janela).getByLabelText('Nome'), 'Bruna');
    await userEvent.click(within(janela).getByRole('button', { name: /^Salvar|^Cadastrar/ }));
    await screen.findByText('Bruna');
    await waitFor(() => { expect(document.activeElement).toBe(pecas); });
    esquecer('rotinas.condicional.nova');
  });

  it('nova condicional: leitura com o cursor num botão entra na lista', async () => {
    const blusa = criarPeca(ctx, { nome: 'Blusa', saldo: 3 });
    abrir('/rotinas/condicional/nova');
    await screen.findByLabelText('Peças que o cliente vai levar');
    screen.getByRole('button', { name: 'Cadastrar cliente novo' }).focus();
    await userEvent.keyboard(`${codigo(blusa)}{Enter}`);
    expect(await screen.findByLabelText('Quantidade: Blusa Azul M')).toHaveProperty('value', '1');
    esquecer('rotinas.condicional.nova');
  });

  it('balanço: leitura depois de fechar a pergunta de cancelar é contada', async () => {
    const blusa = criarPeca(ctx, { nome: 'Blusa', saldo: 3 });
    abrir(`/rotinas/balanco/${criarBalanco(ctx, {})}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Cancelar balanço' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Voltar' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    await userEvent.keyboard(`${codigo(blusa)}{Enter}`);
    await waitFor(() => { expect(ctx.banco.valor('SELECT quantidade_contada FROM balanco_itens')).toBe(1); });
  });
});

describe('fiado', () => {
  it('desconto e multa que não são valor: o recebimento e as taxas não são gravados', async () => {
    const ana = criarCliente(ctx, 'Ana');
    lancarDividaAntiga(ctx, { pedido: 'p-1', clienteId: ana, valorCentavos: 10000, parcelas: 1, primeiroVencimento: '2029-12-31' });
    abrir(`/rotinas/fiado/${ana}`);
    await userEvent.click(await screen.findByRole('button', { name: /Receber 1 parcela/ }));
    const janela = within(await screen.findByRole('dialog'));
    await userEvent.type(janela.getByLabelText('Desconto'), '10,,5');
    await userEvent.click(janela.getByRole('button', { name: /^Receber R/ }));
    expect(janela.getByText('Digite um valor como 19,90.')).toBeTruthy();
    expect(document.activeElement).toBe(janela.getByLabelText('Desconto'));
    expect(pedidos).not.toContain('rotinas.fiado.receber');
    cleanup();
    abrir('/rotinas/fiado');
    await userEvent.click(await screen.findByRole('button', { name: 'Multa e juros' }));
    const multa = await screen.findByLabelText('Multa (%)');
    await userEvent.clear(multa);
    await userEvent.type(multa, '2,,5');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(document.activeElement).toBe(multa);
    expect(pedidos).not.toContain('configuracoes.loja.gravar');
  });

  it('recebe parte em duas formas; clique duplo não recebe duas vezes', async () => {
    const cliente = criarCliente(ctx, 'Bia');
    lancarDividaAntiga(ctx, { pedido: 'pedido-1', clienteId: cliente, valorCentavos: 10000, parcelas: 2, primeiroVencimento: '2029-12-31' });
    abrir(`/rotinas/fiado/${cliente}`);
    await userEvent.click(await screen.findByLabelText('Escolher todas'));
    await userEvent.click(screen.getByRole('button', { name: /Receber 2 parcelas/ }));
    const dialogo = screen.getByRole('dialog');
    const pagando = within(dialogo).getByLabelText('Quanto o cliente vai pagar agora');
    await userEvent.clear(pagando);
    await userEvent.type(pagando, '70');
    expect(within(dialogo).getByText(/Ficam faltando R\$\s30,00/)).toBeTruthy();
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Dividir em mais uma forma' }));
    await userEvent.type(within(dialogo).getAllByLabelText('Valor')[1] as HTMLElement, '20');
    await userEvent.dblClick(within(dialogo).getByRole('button', { name: /^Receber R\$/ }));
    await screen.findByText('Pagamento recebido');
    expect(dividaDoCliente(ctx, cliente)).toBe(3000);
    expect(pedidos.filter((p) => p === 'rotinas.fiado.receber')).toHaveLength(1);
    expect(ctx.banco.todos('SELECT forma, valor_centavos FROM pagamentos')).toEqual([
      { forma: 'dinheiro', valor_centavos: 5000 },
      { forma: 'pix', valor_centavos: 2000 },
    ]);
  });
});

describe('leitura no lugar errado', () => {
  const valor = (rotulo: string) => screen.getByLabelText<HTMLInputElement>(rotulo).value;
  const nova = async () => {
    const [blusa, saia] = [criarPeca(ctx, { nome: 'Blusa', saldo: 3 }), criarPeca(ctx, { nome: 'Saia', saldo: 3 })];
    ctx.banco.executar("INSERT INTO vendedores (nome, criado_em) VALUES ('Vera', '2030-01-01 10:00:00'), ('Vando', '2030-01-01 10:00:00')");
    abrir('/rotinas/condicional/nova');
    await userEvent.type(await screen.findByLabelText('Peças que o cliente vai levar'), `${codigo(blusa)}{Enter}`);
    await screen.findByLabelText('Quantidade: Blusa Azul M');
    await screen.findByRole('option', { name: 'Vera' });
    return { blusa, saia };
  };
  const acerto = async () => {
    const [vestido, blusa] = [criarPeca(ctx, { nome: 'Vestido', preco: 10000, saldo: 2 }), criarPeca(ctx, { nome: 'Blusa', preco: 10000, saldo: 1 })];
    const id = criarCondicional(ctx, {
      pedido: 'pedido-1', clienteId: criarCliente(ctx, 'Ana'), retornoPrevisto: '2030-01-13',
      itens: [{ variacaoId: vestido, quantidade: 2 }, { variacaoId: blusa, quantidade: 1 }],
    });
    abrir(`/rotinas/condicional/${id}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Comprou o resto' }));
    return { vestido, blusa };
  };
  afterEach(() => {
    esquecer('rotinas.condicional.nova');
  });

  it('nova condicional: com o cursor em Vendedor, a peça entra na lista', async () => {
    const { saia } = await nova();
    await userEvent.selectOptions(screen.getByLabelText('Vendedor'), 'Vera');
    screen.getByLabelText('Vendedor').focus();
    await userEvent.keyboard(`${codigo(saia)}{Enter}`);
    expect(await screen.findByLabelText('Quantidade: Saia Azul M')).toHaveProperty('value', '1');
    expect(screen.getByRole<HTMLOptionElement>('option', { name: 'Vera' }).selected).toBe(true);
  });

  it('acerto: com o cursor na forma de pagamento, a peça passa para Voltaram', async () => {
    const { blusa } = await acerto();
    await userEvent.selectOptions(screen.getByLabelText('Forma de pagamento'), 'Pix');
    screen.getByLabelText('Forma de pagamento').focus();
    await userEvent.keyboard(`${codigo(blusa)}{Enter}`);
    await waitFor(() => { expect([valor('Voltaram: Blusa Azul M'), valor('Comprou: Blusa Azul M')]).toEqual(['1', '']); });
    expect(valor('Forma de pagamento')).toBe('pix');
  });

  it.each(['Observação', 'Devolver até'])('nova condicional: com o cursor em %s, a peça entra, o campo fica como estava e nada é gravado', async (rotulo) => {
    const { saia } = await nova();
    await userEvent.type(screen.getByLabelText('Observação'), 'para a filha ');
    const antes = valor(rotulo);
    screen.getByLabelText(rotulo).focus();
    await userEvent.keyboard(`${codigo(saia)}{Enter}`);
    expect(await screen.findByLabelText('Quantidade: Saia Azul M')).toHaveProperty('value', '1');
    expect(valor(rotulo)).toBe(antes);
    expect(pedidos).not.toContain('rotinas.condicional.criar');
  });

  it('nova condicional: telefone digitado na Observação fica lá, e o Enter não grava a saída', async () => {
    await nova();
    screen.getByLabelText('Observação').focus();
    for (const tecla of '11987654321') {
      passarTempo(150);
      await userEvent.keyboard(tecla);
    }
    await userEvent.keyboard('{Enter}');
    expect(valor('Observação')).toBe('11987654321');
    expect(pedidos).not.toContain('rotinas.condicional.criar');
  });

  it('nova condicional: com o cursor na quantidade, a peça entra e a quantidade fica como estava', async () => {
    const { saia } = await nova();
    const campo = screen.getByLabelText('Quantidade: Blusa Azul M');
    await userEvent.clear(campo);
    await userEvent.type(campo, '2');
    passarTempo(2000);
    await userEvent.keyboard(`${codigo(saia)}{Enter}`);
    expect(await screen.findByLabelText('Quantidade: Saia Azul M')).toHaveProperty('value', '1');
    expect(valor('Quantidade: Blusa Azul M')).toBe('2');
  });

  it.each(['Comprou: Vestido Azul M', 'Desconto'])('acerto: com o cursor em %s, a peça passa para Voltaram', async (rotulo) => {
    const { blusa } = await acerto();
    const antes = valor(rotulo);
    screen.getByLabelText(rotulo).focus();
    await userEvent.keyboard(`${codigo(blusa)}{Enter}`);
    await waitFor(() => { expect(valor('Voltaram: Blusa Azul M')).toBe('1'); });
    expect(valor(rotulo)).toBe(antes);
  });

  describe('fiado', () => {
    let cliente: number;
    beforeEach(async () => {
      cliente = criarCliente(ctx, 'Bia');
      lancarDividaAntiga(ctx, { pedido: 'pedido-1', clienteId: cliente, valorCentavos: 10000, parcelas: 1, primeiroVencimento: '2029-12-31' });
      abrir(`/rotinas/fiado/${cliente}`);
    });

    it('com Receber aberta, não vira juros nem grava, em campo nenhum', async () => {
      await userEvent.click(await screen.findByRole('button', { name: /^Receber 1 parcela/ }));
      const janela = within(screen.getByRole('dialog'));
      const alvos = [
        janela.getByLabelText('Multa e juros'),
        janela.getByLabelText('Quanto o cliente vai pagar agora'),
        janela.getByRole('button', { name: 'Pix' }),
        janela.getByRole('button', { name: /^Receber R\$/ }),
      ];
      for (const alvo of alvos) {
        passarTempo(2000);
        alvo.focus();
        await userEvent.keyboard('78912342{Enter}');
      }
      expect(janela.getByText(/código lido não foi usado/)).toBeTruthy();
      expect(valor('Multa e juros')).toBe('');
      expect(janela.getByRole('button', { name: 'Dinheiro' }).getAttribute('aria-pressed')).toBe('true');
      expect(pedidos).not.toContain('rotinas.fiado.receber');
    });

    it('com Perdoar dívida aberta, não vira motivo nem perdoa', async () => {
      await userEvent.click(await screen.findByRole('button', { name: 'Perdoar dívida' }));
      await userEvent.type(screen.getByLabelText('Motivo'), 'Mudou ');
      passarTempo(2000);
      await userEvent.keyboard('2000000000015{Enter}');
      expect(within(screen.getByRole('dialog')).getByText(/código lido não foi usado/)).toBeTruthy();
      expect(valor('Motivo')).toBe('Mudou ');
      expect(dividaDoCliente(ctx, cliente)).toBe(10000);
      // Código curto, ou leitor lento: nem o Enter sozinho perdoa. Só o botão.
      await userEvent.keyboard('de cidade{Enter}');
      expect(dividaDoCliente(ctx, cliente)).toBe(10000);
      await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Perdoar dívida' }));
      await screen.findByText('Dívida perdoada.');
    });

    it.each(['102030', '999871234'])('com Perdoar dívida aberta, %s digitado pela pessoa fica no motivo', async (numero) => {
      await userEvent.click(await screen.findByRole('button', { name: 'Perdoar dívida' }));
      await userEvent.type(screen.getByLabelText('Motivo'), 'Venda ');
      for (const tecla of numero) {
        passarTempo(150);
        await userEvent.keyboard(tecla);
      }
      passarTempo(150);
      await userEvent.keyboard('{Enter}');
      expect(valor('Motivo')).toBe(`Venda ${numero}`);
      expect(screen.queryByText(/código lido não foi usado/)).toBeNull();
      expect(dividaDoCliente(ctx, cliente)).toBe(10000);
    });

    it('com o troco na tela, a janela não fecha', async () => {
      await userEvent.click(await screen.findByRole('button', { name: /^Receber 1 parcela/ }));
      await userEvent.type(screen.getByLabelText('Cliente entregou'), '120');
      await userEvent.click(screen.getByRole('button', { name: /^Receber R\$/ }));
      const troco = within(await screen.findByRole('dialog', { name: 'Pagamento recebido' }));
      troco.getByRole('button', { name: 'Fechar sem recibo' }).focus();
      await userEvent.keyboard('2000000000015{Enter}');
      expect(troco.getByText(/20,00/)).toBeTruthy();
      expect(troco.getByText(/código lido não foi usado/)).toBeTruthy();
    });
  });
});

describe('fiado: o que a tela diz', () => {
  it('prévia da dívida do caderno vai até 120 parcelas, como o que é gravado; acima disso não aparece', async () => {
    abrir('/rotinas/fiado');
    await userEvent.click(await screen.findByRole('button', { name: 'Lançar dívida do caderno' }));
    await userEvent.type(screen.getByLabelText('Valor total que falta pagar'), '7200');
    const campo = screen.getByLabelText('Parcelas');
    fireEvent.change(campo, { target: { value: '72' } });
    expect(screen.getByText(/^72 parcelas de/).textContent).toMatch(/R\$\s100,00/);
    fireEvent.change(campo, { target: { value: '120' } });
    expect(screen.getByText(/^120 parcelas de/).textContent).toMatch(/R\$\s60,00/);
    fireEvent.change(campo, { target: { value: '121' } });
    expect(screen.queryByText(/parcelas de/)).toBeNull();
  });

  it('parcela perdoada não parece paga', async () => {
    const cliente = criarCliente(ctx, 'Bia');
    lancarDividaAntiga(ctx, { pedido: 'pedido-1', clienteId: cliente, valorCentavos: 30000, parcelas: 3, primeiroVencimento: '2030-02-10' });
    const [a = 0, b = 0, c = 0] = obterFicha(ctx, cliente).parcelas.map((p) => p.parcelaId);
    const pagar = (parcelaId: number, valorCentavos: number) =>
      receberFiado(ctx, { pedido: `receber-${parcelaId}`, clienteId: cliente, parcelaIds: [parcelaId], pagamentos: [{ forma: 'pix', valorCentavos }] });
    pagar(b, 4000);
    pagar(c, 10000);
    perdoarParcelas(ctx, { clienteId: cliente, parcelaIds: [a, b], motivo: 'Mudou' });
    abrir(`/rotinas/fiado/${cliente}`);
    await userEvent.click(await screen.findByLabelText('Mostrar quitadas'));
    const linha = async (n: number) => (await screen.findByText(`parcela ${n} de 3`)).closest('tr')?.textContent.replace(/\s/g, ' ');
    expect(await linha(1)).toMatch(/PerdoadaR\$ 100,00$/);
    expect(await linha(2)).toMatch(/Quitadapagou R\$ 40,00 de R\$ 100,00$/);
    expect(await linha(3)).toMatch(/QuitadaR\$ 100,00$/);
  });
});

it('despesa fixa: "Sem categoria" não fecha a parte de Categoria e fornecedor', async () => {
  ctx.banco.executar("INSERT INTO categorias_despesa (nome) VALUES ('Casa Teste')");
  ctx.banco.executar(
    "INSERT INTO despesas_fixas (descricao, categoria_despesa_id, valor_centavos, dia_vencimento, criado_em) SELECT 'Aluguel', id, 1000, 5, '2030-01-01 10:00:00' FROM categorias_despesa WHERE nome = 'Casa Teste'",
  );
  abrir('/rotinas/contas/fixas');
  await userEvent.click(await screen.findByText('Aluguel'));
  const parte = (await screen.findByText('Categoria e fornecedor')).closest('details');
  expect(parte?.open).toBe(true);
  await screen.findByRole('option', { name: 'Casa Teste' });
  await userEvent.selectOptions(within(parte as HTMLElement).getByLabelText('Categoria'), '');
  expect(parte?.open).toBe(true);
});

describe('contas', () => {
  it('lança parcelada, paga uma e desfaz', async () => {
    abrir('/rotinas/contas');
    await userEvent.click(await screen.findByRole('button', { name: 'Nova conta' }));
    await userEvent.keyboard('Boleto');
    await userEvent.type(screen.getByLabelText('Valor total'), '100');
    await userEvent.clear(screen.getByLabelText('Em quantas parcelas'));
    await userEvent.type(screen.getByLabelText('Em quantas parcelas'), '3');
    await userEvent.keyboard('{Enter}');
    await userEvent.click(await screen.findByText(/Boleto \(1 de 3\)/));
    await userEvent.click(await screen.findByRole('button', { name: 'Pagar' }));
    await userEvent.click(await screen.findByRole('button', { name: /^Pagar R\$\s33,34/ }));
    await screen.findByText('Conta paga.');
    await waitFor(() => { expect(screen.queryByText(/Boleto \(1 de 3\)/)).toBeNull(); });
    expect(ctx.banco.valor('SELECT status FROM contas_pagar WHERE parcela = 1')).toBe('paga');
  });
});

describe('balanço', () => {
  it('leitor rápido: nenhuma peça se perde, e o erro aparece grande', async () => {
    const blusa = criarPeca(ctx, { nome: 'Blusa', saldo: 5 });
    const id = criarBalanco(ctx, {});
    abrir(`/rotinas/balanco/${id}`);
    const campo = await screen.findByLabelText('Passe o leitor em cada peça');
    await userEvent.type(campo, `${codigo(blusa)}{Enter}${codigo(blusa)}{Enter}${codigo(blusa)}{Enter}999{Enter}`);
    expect(await screen.findByText(/código 999 não está cadastrado/)).toBeTruthy();
    expect(ctx.banco.valor('SELECT quantidade_contada FROM balanco_itens')).toBe(3);
  });

  it('contagem à mão: guardada a peça achada pelo nome, o cursor fica na busca, e as etiquetas lidas ali somam 1 cada', async () => {
    const blusa = criarPeca(ctx, { nome: 'Blusa', saldo: 5 });
    const saia = criarPeca(ctx, { nome: 'Saia', saldo: 5 });
    const calca = criarPeca(ctx, { nome: 'Calça', saldo: 5 });
    abrir(`/rotinas/balanco/${criarBalanco(ctx, {})}`);
    const busca = await screen.findByLabelText('Peça sem etiqueta, ou para digitar a quantidade');
    busca.focus();
    for (const nome of ['Blusa', 'Saia']) {
      await userEvent.keyboard(`${nome}{Enter}`);
      await screen.findByRole('dialog', { name: new RegExp(nome) });
      passarTempo(500);
      await userEvent.keyboard('3');
      passarTempo(500);
      await userEvent.keyboard('{Enter}');
      await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
      expect(document.activeElement).toBe(busca);
    }
    expect(ctx.banco.valor('SELECT SUM(quantidade_contada) FROM balanco_itens')).toBe(6);
    await userEvent.keyboard(`${codigo(saia)}{Enter}${codigo(saia)}{Enter}${codigo(calca)}{Enter}`);
    const contadas = (v: number) => ctx.banco.valor('SELECT SUM(quantidade_contada) FROM balanco_itens WHERE variacao_id = ?', [v]);
    await waitFor(() => { expect([contadas(blusa), contadas(saia), contadas(calca)]).toEqual([3, 5, 1]); });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(busca);
    expect(busca).toHaveProperty('value', '');
  });

  it('confere, pergunta e acerta o estoque', async () => {
    const blusa = criarPeca(ctx, { nome: 'Blusa', saldo: 5 });
    const saia = criarPeca(ctx, { nome: 'Saia', saldo: 2 });
    const id = criarBalanco(ctx, {});
    abrir(`/rotinas/balanco/${id}`);
    await userEvent.type(await screen.findByLabelText('Passe o leitor em cada peça'), `${codigo(blusa)}{Enter}`);
    await screen.findByRole('table', { name: 'Já contadas' });
    await userEvent.click(screen.getByRole('button', { name: 'Conferir e terminar' }));
    expect(await screen.findByText('Faltam 4')).toBeTruthy();
    await userEvent.click(screen.getByLabelText(/^Zerar/));
    await userEvent.click(screen.getByRole('button', { name: 'Acertar estoque e terminar' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Acertar estoque' }));
    await screen.findByText('Balanço concluído. O estoque foi acertado.');
    expect([obterSaldo(ctx, blusa).disponivel, obterSaldo(ctx, saia).disponivel]).toEqual([1, 0]);
  });

  it('leitor com a janela da quantidade aberta não grava nada; quantidade fora do comum pede confirmação', async () => {
    const blusa = criarPeca(ctx, { nome: 'Blusa', saldo: 5 });
    const id = criarBalanco(ctx, {});
    contarCodigo(ctx, id, codigo(blusa));
    const contada = () => ctx.banco.valor('SELECT quantidade_contada FROM balanco_itens');
    abrir(`/rotinas/balanco/${id}`);
    await userEvent.click(await screen.findByText('Blusa Azul M'));
    const campo = await screen.findByLabelText('Quantas há na loja agora');
    await userEvent.type(campo, `${codigo(blusa)}{Enter}`);
    expect(await screen.findByText(/A leitura não foi contada/)).toBeTruthy();
    expect(pedidos).not.toContain('rotinas.balanco.definirQuantidade');
    await userEvent.clear(campo);
    for (const tecla of '150') {
      passarTempo(80); // digitado pela pessoa, mais devagar que o leitor
      await userEvent.type(campo, tecla);
    }
    await userEvent.click(screen.getByRole('button', { name: 'Guardar contagem' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Voltar' }));
    expect(contada()).toBe(1);
    await userEvent.click(screen.getByRole('button', { name: 'Guardar contagem' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Sim, são 150' }));
    await waitFor(() => { expect(contada()).toBe(150); });
  });

  it('a pergunta final diz quantas peças não foram contadas e o que acontece com elas', async () => {
    const [blusa] = [criarPeca(ctx, { nome: 'Blusa', saldo: 1 }), criarPeca(ctx, { nome: 'Saia', saldo: 2 })];
    const id = criarBalanco(ctx, {});
    contarCodigo(ctx, id, codigo(blusa));
    abrir(`/rotinas/balanco/${id}/revisao`);
    await userEvent.click(await screen.findByRole('button', { name: 'Acertar estoque e terminar' }));
    expect(await screen.findByText(/^2 peças não foram contadas e continuam no estoque\. .*“Zerar”/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    await userEvent.click(screen.getByLabelText(/^Zerar/));
    await userEvent.click(screen.getByRole('button', { name: 'Acertar estoque e terminar' }));
    expect(await screen.findByText(/^2 peças não foram contadas e saem do estoque/)).toBeTruthy();
  });

  it('estoque negativo não contado tem frase própria e não se mistura com as peças que existem', async () => {
    const [blusa, saia] = [criarPeca(ctx, { nome: 'Blusa', saldo: 1 }), criarPeca(ctx, { nome: 'Saia', preco: 5000 })];
    gravarConfig(ctx, { 'estoque.permitir_negativo': true });
    registrarVenda(ctx, { itens: [{ variacaoId: saia, quantidade: 2 }], pagamentos: [{ forma: 'pix', valorCentavos: 10000 }] });
    const id = criarBalanco(ctx, {});
    contarCodigo(ctx, id, codigo(blusa));
    const { unmount } = abrir(`/rotinas/balanco/${id}/revisao`);
    const terminar = async () => {
      await userEvent.click(await screen.findByRole('button', { name: 'Acertar estoque e terminar' }));
      return (await screen.findByRole('dialog')).textContent;
    };
    const manter = await terminar();
    expect(manter).toContain('1 item está com estoque negativo e continua assim. Para acertar, volte a contar e digite quantas peças há na loja.');
    expect(manter).not.toMatch(/não (foi|foram) contada/);
    unmount();

    cancelarBalanco(ctx, id);
    criarPeca(ctx, { nome: 'Calça', saldo: 3 });
    const outro = criarBalanco(ctx, {});
    contarCodigo(ctx, outro, codigo(blusa));
    abrir(`/rotinas/balanco/${outro}/revisao`);
    await userEvent.click(await screen.findByLabelText(/^Zerar/));
    const zerar = await terminar();
    expect(zerar).toContain('3 peças não foram contadas e saem do estoque, como perda.');
    expect(zerar).toContain('1 item está com estoque negativo e vai para zero.');
  });

  it('peça achada de produto desativado: a tela avisa que ele foi reativado', async () => {
    const blusa = criarPeca(ctx, { nome: 'Blusa' });
    ctx.banco.executar('UPDATE produtos SET ativo = 0');
    const id = criarBalanco(ctx, {});
    contarCodigo(ctx, id, codigo(blusa));
    abrir(`/rotinas/balanco/${id}/revisao`);
    await userEvent.click(await screen.findByRole('button', { name: 'Acertar estoque e terminar' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Acertar estoque' }));
    expect(await screen.findByText(/"Blusa" estava desativado e foi reativado/)).toBeTruthy();
  });

  it('falha ao apagar a contagem de uma peça aparece na tela', async () => {
    const blusa = criarPeca(ctx, { nome: 'Blusa', saldo: 5 });
    const id = criarBalanco(ctx, {});
    contarCodigo(ctx, id, codigo(blusa));
    abrir(`/rotinas/balanco/${id}`);
    await userEvent.click(await screen.findByText('Blusa Azul M'));
    cancelarBalanco(ctx, id); // outra tela terminou o balanço
    await userEvent.click(await screen.findByRole('button', { name: 'Apagar a contagem desta peça' }));
    expect(await screen.findByText(/Este balanço já foi cancelado/)).toBeTruthy();
  });

  it('venda depois da leitura aparece na revisão como "Contar de novo"', async () => {
    const blusa = criarPeca(ctx, { nome: 'Blusa', preco: 5000, saldo: 2 });
    const id = criarBalanco(ctx, {});
    contarCodigo(ctx, id, codigo(blusa));
    registrarVenda(ctx, { itens: [{ variacaoId: blusa, quantidade: 1 }], pagamentos: [{ forma: 'pix', valorCentavos: 5000 }] });
    abrir(`/rotinas/balanco/${id}/revisao`);
    expect(await screen.findByRole('table', { name: 'Contar de novo' })).toBeTruthy();
    expect(screen.queryByText('Faltam 1')).toBeNull();
  });
});
