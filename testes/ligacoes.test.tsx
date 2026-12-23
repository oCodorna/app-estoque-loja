// @vitest-environment jsdom
/** Botões e avisos que levam de um módulo a outro, com as telas e os serviços de verdade juntos. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { matchPath, MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { modulos } from '../src/modulos/principal';
import { salvarFixa } from '../src/modulos/rotinas/principal/contas';
import { criarCondicional } from '../src/modulos/rotinas/principal/condicional';
import { telas } from '../src/modulos/telas';
import type { ServicoBackup } from '../src/principal/backup/servico';
import { criarCrediario } from '../src/principal/nucleo/crediario';
import { registrarVenda } from '../src/principal/nucleo/vendas';
import { executarOperacao, montarRegistro } from '../src/principal/registro';
import { ProvedorAvisos, ProvedorConfirmacao } from '../src/tela/componentes';
import { comCaixaAberto, criarCliente, criarContextoTeste, criarPeca, plataformaFalsa, type ContextoTeste } from './apoio';

configure({ asyncUtilTimeout: 8000 });
const rotas = telas.flatMap((t) => t.rotas);
let ctx: ContextoTeste;

beforeEach(() => {
  ctx = criarContextoTeste('2030-01-10 10:00:00'); // no futuro: a tela usa o relógio do computador
  comCaixaAberto(ctx);
  const registro = montarRegistro(modulos);
  const operacao = {
    ...ctx,
    plataforma: plataformaFalsa(),
    backup: { emManutencao: () => false, situacao: () => ({ nivel: 'ok', mensagem: null, pastasExtras: [] }) } as unknown as ServicoBackup,
    sistema: { versao: 'teste', problemaNosDados: () => null },
  };
  window.loja = {
    chamar: (nome, entrada) =>
      executarOperacao(registro, operacao, nome, entrada, (n, erro) => {
        throw new Error(`Erro interno em ${n}: ${String(erro)}`);
      }),
    ouvir: () => () => undefined,
  };
});

function Endereco() {
  const { pathname, search } = useLocation();
  return <output data-testid="endereco">{pathname + search}</output>;
}
const abrir = (endereco: string) => {
  cleanup();
  render(
    <ProvedorAvisos>
      <ProvedorConfirmacao>
        <MemoryRouter initialEntries={[endereco]}>
          <Endereco />
          <Routes>
            {rotas.map((r) => (
              <Route key={r.caminho} path={r.caminho} element={<r.componente />} />
            ))}
          </Routes>
        </MemoryRouter>
      </ProvedorConfirmacao>
    </ProvedorAvisos>,
  );
};
const estaEm = (endereco: string) =>
  waitFor(() => {
    expect(screen.getByTestId('endereco').textContent).toBe(endereco);
  });
const clicar = async (papel: 'link' | 'button', nome: string | RegExp) => userEvent.click(await screen.findByRole(papel, { name: nome }));
const linhas = async (tabela: string) => within(await screen.findByRole('table', { name: tabela })).getAllByRole('row').slice(1);

it('todo endereço escrito no código existe', () => {
  const arquivos = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((a) => /\.tsx?$/.test(a) && !a.includes('.test.'));
  const enderecos = arquivos.flatMap((a) =>
    [...readFileSync(join('src', a), 'utf8').matchAll(/['"`](\/(?:vendas|estoque|rotinas|relatorios|cadastros|configuracoes)(?:\/[^'"`\s]*)?)['"`]/g)].map((m) => m[1] ?? ''),
  );
  const quebrados = enderecos
    .map((e) => e.replace(/\?.*$/, '').replace(/\$\{[^}]*\}/g, '7').replace(/\/$/, '/7'))
    .filter((e) => !rotas.some((r) => matchPath(r.caminho, e)));
  expect(enderecos.length).toBeGreaterThan(40);
  expect(quebrados).toEqual([]);
});

describe('avisos do painel abrem a tela de trabalho já filtrada', () => {
  beforeEach(() => {
    const m = criarPeca(ctx, { nome: 'Saia', saldo: 9 });
    criarPeca(ctx, { nome: 'Blusa', saldo: 9 });
    ctx.banco.executar("UPDATE produtos SET estoque_minimo = 9 WHERE nome = 'Saia'");
    const [ana, bia] = [criarCliente(ctx, 'Ana'), criarCliente(ctx, 'Bia')];
    registrarVenda(ctx, { itens: [{ variacaoId: m, quantidade: 1, precoUnitarioCentavos: 5000 }], pagamentos: [{ forma: 'pix', valorCentavos: 5000 }] });
    criarCrediario(ctx, { clienteId: ana, parcelas: [{ vencimento: '2030-01-01', valorCentavos: 100 }] });
    criarCrediario(ctx, { clienteId: bia, parcelas: [{ vencimento: '2030-02-01', valorCentavos: 100 }] });
    ctx.irPara('2030-01-05 10:00:00');
    criarCondicional(ctx, { pedido: 'pedido-ana', clienteId: ana, retornoPrevisto: '2030-01-06', itens: [{ variacaoId: m, quantidade: 1 }] });
    criarCondicional(ctx, { pedido: 'pedido-bia', clienteId: bia, retornoPrevisto: '2030-01-20', itens: [{ variacaoId: m, quantidade: 1 }] });
    ctx.irPara('2030-01-10 10:00:00');
  });

  it('fiado, condicional e estoque baixo', async () => {
    abrir('/');
    await clicar('link', /Fiado atrasado/);
    await estaEm('/rotinas/fiado?mostrar=atrasados');
    expect((await linhas('Clientes no fiado')).map((l) => l.textContent)).toEqual([expect.stringContaining('Ana')]);
    abrir('/');
    await clicar('link', /Condicional atrasada/);
    expect((await linhas('Condicionais')).map((l) => l.textContent)).toEqual([expect.stringContaining('Ana')]);
    abrir('/');
    await clicar('link', /Estoque baixo/);
    await waitFor(async () => {
      expect((await linhas('Estoque')).map((l) => l.textContent)).toEqual([expect.stringContaining('Saia')]);
    });
  });

  it('despesa de todo mês nasce ao abrir o painel e já aparece no aviso', async () => {
    ctx.irPara('2029-12-20 10:00:00');
    salvarFixa(ctx, { pedido: 'pedido-luz', descricao: 'Luz', valorCentavos: 9000, diaVencimento: 5 });
    ctx.irPara('2030-02-10 10:00:00'); // ninguém abriu Contas a pagar desde então
    abrir('/');
    await waitFor(() => {
      expect(screen.getByRole('link', { name: /Contas a pagar/ }).textContent).toContain('3 vencidas');
    });
    await clicar('link', /Contas a pagar/);
    await estaEm('/rotinas/contas?mostrar=atrasadas');
    expect(await linhas('Contas')).toHaveLength(3); // dezembro, janeiro e fevereiro
  });
});

it('botão "Ir para…" leva o filtro do relatório', async () => {
  const marca = ctx.banco.executar("INSERT INTO marcas (nome, criado_em) VALUES ('Boa', 'x')").id;
  criarPeca(ctx, { nome: 'Saia', saldo: 1 });
  criarPeca(ctx, { nome: 'Blusa', saldo: 1 });
  ctx.banco.executar("UPDATE produtos SET marca_id = ? WHERE nome = 'Saia'", [marca]);
  abrir(`/relatorios/pecas-paradas?marcaId=${marca}`);
  await clicar('button', 'Ir para Remarcar preços');
  await estaEm(`/estoque/remarcacao?marcaId=${marca}`);
  await screen.findByLabelText('Marcar Saia');
  expect(screen.queryByLabelText('Marcar Blusa')).toBeNull();
  abrir('/relatorios/fiado?situacao=atrasado');
  await clicar('button', 'Ir para Fiado');
  await estaEm('/rotinas/fiado?mostrar=atrasados');
});

it('cliente, fiado, condicional, venda de origem e histórico da peça ficam ligados', async () => {
  const saia = criarPeca(ctx, { nome: 'Saia', saldo: 3 });
  const ana = criarCliente(ctx, 'Ana');
  const condicional = criarCondicional(ctx, { pedido: 'pedido-ana', clienteId: ana, retornoPrevisto: '2030-01-20', itens: [{ variacaoId: saia, quantidade: 1 }] });
  const item = ctx.banco.valor<number>('SELECT id FROM condicional_itens');
  const { vendaId } = registrarVenda(ctx, {
    clienteId: ana, condicionalId: condicional, itens: [{ variacaoId: saia, quantidade: 1, precoUnitarioCentavos: 5000, condicionalItemId: item }],
    pagamentos: [{ forma: 'crediario', valorCentavos: 5000 }], fiado: { parcelas: 1, primeiroVencimento: '2030-02-10' },
  });
  abrir(`/vendas/clientes/${ana}`);
  await clicar('button', 'Receber fiado');
  await estaEm(`/rotinas/fiado/${ana}`);
  await clicar('link', `Venda nº ${vendaId}`);
  await estaEm(`/vendas/feitas/${vendaId}`);
  await clicar('link', `nº ${condicional}`);
  await estaEm(`/rotinas/condicional/${condicional}`);
  await clicar('link', `Venda nº ${vendaId}`);
  await estaEm(`/vendas/feitas/${vendaId}`);
  await clicar('link', 'Ver o fiado de Ana');
  await clicar('button', 'Cadastro e compras');
  await estaEm(`/vendas/clientes/${ana}`);

  const produto = ctx.banco.valor<number>('SELECT produto_id FROM variacoes WHERE id = ?', [saia]);
  abrir(`/estoque/consulta/${produto}`);
  await clicar('button', `Ver Venda nº ${vendaId} (Ana)`);
  await estaEm(`/vendas/feitas/${vendaId}`);
});
