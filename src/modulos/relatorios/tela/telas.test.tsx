// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ponte } from '../../../compartilhado/ponte';
import { ProvedorAvisos } from '../../../tela/componentes';
import type { Alerta, Painel, Relatorio } from '../contrato';
import { lerTamanhos, numerosDaTela } from './apresentar';
import { topoRedondo } from './Grafico';
import { TelaLista } from './TelaLista';
import { TelaPainel } from './TelaPainel';
import { TelaRelatorio } from './TelaRelatorio';

const RELATORIO: Relatorio = {
  id: 'vendas-por', titulo: 'Vendas', descricao: '', geradoEm: '2026-12-23 10:00:00',
  periodo: { inicio: '2026-12-01', fim: '2026-12-31' }, filtros: [],
  resumo: [{ rotulo: 'Vendas', valor: 20000, tipo: 'dinheiro', significado: 'O que foi vendido.' }],
  colunas: [{ chave: 'nome', titulo: 'Categoria', tipo: 'texto' }, { chave: 'receita', titulo: 'Vendas', tipo: 'dinheiro', significado: 'Já com desconto.' }],
  linhas: [{ valores: { nome: 'Calças', receita: 20000 } }],
  total: { receita: 20000 }, grafico: null, avisos: [],
};
const PAINEL: Painel = {
  loja: 'Moda', hoje: '2026-12-23', primeirosPassos: null,
  vendasHoje: { valorCentavos: 5000, anteriorCentavos: 10000, variacao: -0.5, comparadoCom: 'quarta da semana passada, até esta hora' },
  vendasMes: { valorCentavos: 5000, anteriorCentavos: 0, variacao: null, comparadoCom: 'mês passado, até o dia 23/11' },
  numeroVendasHoje: 1, numeroVendasMes: 1, lucroHojeCentavos: 3000, lucroMesCentavos: 3000, margemMes: 0.6, ticketMesCentavos: 5000, caixa: null,
  alertas: [{ tipo: 'fiado', nivel: 'erro', titulo: 'Fiado atrasado', detalhe: '1 cliente deve R$ 10,00.', destino: '/relatorios/fiado?situacao=atrasado' }],
  ultimosDias: { titulo: 'Vendas dos últimos 14 dias', forma: 'colunas', tipo: 'dinheiro', pontos: [{ rotulo: '22/12', valor: 0 }, { rotulo: '23/12', valor: 5000 }] },
};

vi.setConfig({ testTimeout: 30_000 }); // a VPS é compartilhada e o jsdom é lento
const chamar = vi.fn<Ponte['chamar']>();
const respostas: Record<string, unknown> = {};
beforeEach(() => {
  chamar.mockReset();
  Object.assign(respostas, {
    'relatorios.painel.ler': PAINEL,
    'relatorios.relatorio.gerar': RELATORIO,
    'relatorios.relatorio.exportar': { nome: 'Vendas.pdf' },
    'relatorios.relatorio.abrirExportado': null,
    'relatorios.filtros.listar': { categoriaId: [{ id: 3, nome: 'Calças' }], marcaId: [], colecaoId: [], fornecedorId: [], vendedorId: [] },
  });
  chamar.mockImplementation(async (nome) => ({ ok: true, valor: respostas[nome] }) as never);
  window.loja = { chamar, ouvir: () => () => undefined };
});

function Endereco() {
  const { pathname, search } = useLocation();
  return <output data-testid="endereco">{pathname + search}</output>;
}
const abrir = (endereco: string) =>
  render(
    <ProvedorAvisos>
      <MemoryRouter initialEntries={[endereco]}>
        <Endereco />
        <Routes>
          <Route path="/" element={<TelaPainel />} />
          <Route path="/relatorios" element={<TelaLista />} />
          <Route path="/relatorios/:id" element={<TelaRelatorio />} />
        </Routes>
      </MemoryRouter>
    </ProvedorAvisos>,
  );
const ultimoPedido = () => chamar.mock.calls.filter(([n]) => n === 'relatorios.relatorio.gerar').at(-1)?.[1];

describe('painel', () => {
  it('mostra a comparação em palavras e o alerta abre o relatório já filtrado', async () => {
    abrir('/');
    expect(await screen.findByText('▼ 50,0% a menos')).toBeTruthy();
    expect(screen.getByText(/Sem vendas para comparar/)).toBeTruthy();
    await userEvent.click(screen.getByText('Fiado atrasado'));
    await waitFor(() => { expect(ultimoPedido()).toMatchObject({ id: 'fiado', filtros: { situacao: 'atrasado', agrupar: 'cliente' } }); });
  });

  it('o que fica recolhido diz o nome, e cópia que falhou nunca fica recolhida', async () => {
    const aviso = (tipo: Alerta['tipo'], nivel: Alerta['nivel'], titulo: string): Alerta => ({ tipo, nivel, titulo, detalhe: 'x', destino: '/' });
    respostas['relatorios.painel.ler'] = { ...PAINEL, alertas: [
      aviso('contas', 'erro', 'Contas a pagar'), aviso('fiado', 'erro', 'Fiado atrasado'), aviso('condicional', 'erro', 'Condicional atrasada'),
      aviso('caixa', 'erro', 'Caixa de ontem'), aviso('grade_furada', 'atencao', 'Grade furada'), aviso('backup', 'erro', 'Cópia de segurança'),
    ] } satisfies Painel;
    abrir('/');
    const recolhidos = (await screen.findByText('Caixa de ontem e Grade furada')).closest('details');
    expect(recolhidos).toBeTruthy();
    expect(recolhidos?.contains(screen.getByText('Cópia de segurança'))).toBe(false);
  });

  it('o gráfico se lê com as setas, também no leitor de tela', async () => {
    abrir('/');
    const grafico = await screen.findByRole('img', { name: /Vendas dos últimos 14 dias/ });
    grafico.focus();
    await userEvent.keyboard('{End}{ArrowLeft}');
    expect(screen.getAllByRole('status').map((e) => e.textContent)).toContainEqual(expect.stringMatching(/^22\/12: R\$\s0,00$/));
  });

  it('loja nova mostra os passos, sem números zerados', async () => {
    respostas['relatorios.painel.ler'] = { ...PAINEL, alertas: [], primeirosPassos: [
      { titulo: 'Coloque o nome da loja', detalhe: 'x', destino: '/configuracoes/loja', feito: true },
      { titulo: 'Cadastre os produtos', detalhe: 'x', destino: '/estoque/produtos', feito: false },
    ] } satisfies Painel;
    abrir('/');
    expect(await screen.findByRole('heading', { name: 'Vamos começar' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Cadastre os produtos' }).getAttribute('href')).toBe('/estoque/produtos');
    expect(screen.queryByText('Vendas de hoje')).toBeNull();
    expect(screen.getByText(/Já usava em outro computador\?/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Restaure a cópia' }).getAttribute('href')).toBe('/configuracoes/backup');
  });
});

describe('relatório', () => {
  it('troca período e filtro, guarda no endereço e explica cada número', async () => {
    abrir('/relatorios/vendas-por');
    expect(await screen.findByText('Já com desconto.')).toBeTruthy();
    expect(screen.getByText('O que foi vendido.')).toBeTruthy();
    expect(within(screen.getByRole('table')).getByText('Calças')).toBeTruthy();
    await userEvent.click(screen.getByRole('radio', { name: 'Mês passado' }));
    await userEvent.selectOptions(screen.getByLabelText('Categoria'), 'Calças');
    await userEvent.selectOptions(screen.getByLabelText('Separar por'), 'Marca');
    expect(ultimoPedido()).toMatchObject({ filtros: { periodo: 'mes_passado', categoriaId: 3, agrupar: 'marca' } });
    expect(screen.getByTestId('endereco').textContent).toContain('periodo=mes_passado');
  });

  it('escolher datas só calcula com as duas preenchidas', async () => {
    abrir('/relatorios/lucro?periodo=escolher&inicio=2026-12-01');
    expect(await screen.findByText('Escolha as duas datas para ver o relatório.')).toBeTruthy();
    expect(ultimoPedido()).toBeUndefined();
  });

  it('busca espera a pessoa parar de digitar', async () => {
    abrir('/relatorios/lucro');
    await screen.findByRole('table');
    await userEvent.type(screen.getByLabelText('Buscar'), 'calça');
    await waitFor(() => { expect(ultimoPedido()).toMatchObject({ filtros: { busca: 'calça' } }); }, { timeout: 5000 });
    expect(screen.getByLabelText<HTMLInputElement>('Buscar').value).toBe('calça');
    const buscas = chamar.mock.calls.filter(([n, e]) => n === 'relatorios.relatorio.gerar' && (e as { filtros: { busca?: string } }).filtros.busca);
    expect(buscas.length).toBeLessThan(5); // menos que uma por letra
  });

  it('salva com os mesmos filtros da tela e oferece abrir; erro aparece em português', async () => {
    abrir('/relatorios/vendas-por?periodo=hoje');
    await userEvent.click(await screen.findByRole('button', { name: 'Salvar em PDF' }));
    expect(chamar).toHaveBeenCalledWith('relatorios.relatorio.exportar', expect.objectContaining({ formato: 'pdf', filtros: expect.objectContaining({ periodo: 'hoje' }) }));
    await userEvent.click(await screen.findByRole('button', { name: 'Abrir arquivo' }));
    expect(chamar).toHaveBeenCalledWith('relatorios.relatorio.abrirExportado', undefined);
    chamar.mockResolvedValueOnce({ ok: false, erro: { codigo: 'disco', mensagem: 'Feche o arquivo e tente de novo.' } } as never);
    await userEvent.click(screen.getByRole('button', { name: 'Salvar em Excel' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Feche o arquivo');
  });

  it('endereço errado leva de volta à lista', async () => {
    abrir('/relatorios/nao-existe');
    await userEvent.click(screen.getByRole('button', { name: 'Ver relatórios' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(15);
  });
});

it('o eixo do gráfico termina num número redondo', () => {
  expect([0, 7, 1800, 2100, 99999].map(topoRedondo)).toEqual([1, 10, 2000, 2500, 100000]);
});

it('o resultado vem na frente dos outros números, e prejuízo fica marcado', () => {
  const resumo: Relatorio['resumo'] = [
    { rotulo: 'Vendas', valor: 100, tipo: 'dinheiro', significado: '' },
    { rotulo: 'Resultado', valor: -50, tipo: 'dinheiro', significado: '' },
  ];
  expect(numerosDaTela({ id: 'resultado', resumo }).map((n) => [n.rotulo, n.alerta])).toEqual([['Resultado', true], ['Vendas', false]]);
});

it('lê os tamanhos que restam; texto de outro jeito fica como veio', () => {
  expect(lerTamanhos('4 anos: 1, GG: 12')).toEqual([{ nome: '4 anos', quantidade: 1 }, { nome: 'GG', quantidade: 12 }]);
  expect(lerTamanhos('')).toBeNull();
});
