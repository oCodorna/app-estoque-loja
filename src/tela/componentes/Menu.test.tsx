// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { SituacaoBackup } from '../../compartilhado/backup';
import { telas } from '../../modulos/telas';
import { definirTelas, type ModuloTela } from '../modulo';
import { Menu } from './Menu';

const abrir = (modulos: readonly ModuloTela[] = telas, em = '/', nivel: SituacaoBackup['nivel'] = 'ok') =>
  render(
    <MemoryRouter initialEntries={[em]}>
      <Menu telas={modulos} loja="Loja" backup={{ nivel, mensagem: null } as SituacaoBackup} />
    </MemoryRouter>,
  );
const nomes = (dentro: HTMLElement) => within(dentro).queryAllByRole('link').map((l) => l.textContent);

/** Tudo o que se alcança pelo menu: o que está à vista e o que há em cada gaveta. */
async function lerMenu() {
  const aVista = nomes(screen.getByRole('navigation')).slice(1); // o primeiro é a etiqueta com o nome da loja
  const gavetas: Record<string, (string | null)[]> = {};
  for (const botao of screen.getAllByRole('button').filter((b) => b.hasAttribute('aria-expanded'))) {
    await userEvent.click(botao);
    gavetas[botao.textContent] = nomes(screen.getByRole('list', { name: botao.textContent }));
    await userEvent.keyboard('{Escape}');
    expect(document.activeElement).toBe(botao);
  }
  return { aVista, gavetas };
}

describe('Menu', () => {
  it('toda tela que não é de detalhe aparece uma vez, à vista ou numa gaveta', async () => {
    abrir();
    const { aVista, gavetas } = await lerMenu();
    const esperadas = telas.flatMap((t) => t.rotas).filter((r) => !r.foraDoMenu).map((r) => r.titulo);
    expect([...aVista, ...Object.values(gavetas).flat()].sort()).toEqual(esperadas.sort());
  });

  it('o dia a dia fica à vista, na ordem do balcão', async () => {
    abrir();
    const { aVista, gavetas } = await lerMenu();
    expect(aVista).toEqual([
      'Início', 'Vender', 'Trocas e devoluções', 'Vendas feitas', 'Caixa do dia', 'Clientes', 'Produtos', 'Consultar estoque', 'Fiado',
      'Condicional', 'Relatórios',
    ]);
    expect(Object.keys(gavetas)).toEqual(['Estoque', 'Cadastros', 'Rotinas', 'Configurações']);
    expect(gavetas['Cadastros']).toContain('Vendedores');
  });

  it('tela nova, que ninguém pôs na ordem, cai na gaveta do grupo dela', async () => {
    abrir([...telas, definirTelas({ grupo: 'Vendas', rotas: [{ caminho: '/vendas/sorteio', titulo: 'Sorteio', componente: () => null }] })]);
    expect((await lerMenu()).gavetas['Vendas']).toEqual(['Sorteio']);
  });

  it('marca a gaveta da tela atual, sem escrever o nome da tela embaixo', () => {
    abrir(telas, '/estoque/entradas/3');
    const botao = screen.getByRole('button', { name: 'Estoque' });
    expect(botao.getAttribute('aria-current')).toBe('true');
    expect(screen.getByRole('button', { name: 'Rotinas' }).hasAttribute('aria-current')).toBe(false);
  });

  it('diz a situação da cópia e troca o tema', async () => {
    abrir(telas, '/', 'erro');
    expect(screen.getByRole('button', { name: /Cópia de segurança.*Não foi feita/ })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Usar tema escuro' }));
    expect(document.documentElement.dataset['tema']).toBe('escuro');
    await userEvent.click(screen.getByRole('button', { name: 'Usar tema claro' }));
  });
});
