// @vitest-environment jsdom
// Tudo que o manual e o guia põem em negrito tem de existir na tela, escrito igual, e o caminho pelo menu tem de ser o de verdade.
// Mudou o nome de um botão? Mude o manual junto.
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { existsSync, globSync, readFileSync } from 'node:fs';
import { MemoryRouter } from 'react-router';
import ts from 'typescript';
import { beforeAll, expect, it } from 'vitest';
import type { SituacaoBackup } from '../src/compartilhado/backup';
import { telas } from '../src/modulos/telas';
import { Menu } from '../src/tela/componentes/Menu';

const GUIAS = ['docs/MANUAL.md', 'docs/GUIA-DA-LOJA.md'];
/** Do Windows, do navegador e do pacote de instalação: não estão no código da tela. */
const DE_FORA = [
  'Extrair tudo', 'Manter', 'Executar', 'Mais informações', 'Executar assim mesmo', 'Desligar mesmo assim',
  'CLIQUE AQUI para juntar o instalador', 'PRONTO!', 'Estoque-da-Loja-Instalador',
];
const negritos = (texto: string) => [...texto.matchAll(/\*\*(.+?)\*\*/g)].map((m) => m[1] ?? '');
const limpar = (t: string) => t.replace(/\s+/g, ' ').trim();
const escapar = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Os textos do código que podem ir para a tela. Com valor no meio ("{rotulo} (cupom)"), vira um padrão. */
function textosDaTela() {
  const inteiros = new Set<string>();
  const padroes: RegExp[] = [];
  for (const arquivo of globSync('src/**/*.{ts,tsx}').filter((a) => !a.includes('.test.'))) {
    const fonte = ts.createSourceFile(arquivo, readFileSync(arquivo, 'utf8'), ts.ScriptTarget.Latest);
    const visitar = (no: ts.Node): void => {
      if (ts.isImportDeclaration(no)) return;
      if (ts.isJsxText(no) || ts.isStringLiteral(no) || ts.isNoSubstitutionTemplateLiteral(no)) inteiros.add(limpar(no.text));
      if (ts.isJsxElement(no)) {
        const partes = no.children.filter((f) => !ts.isJsxSelfClosingElement(f) && !(ts.isJsxText(f) && !f.text.trim()));
        const fixo = partes.filter(ts.isJsxText).map((f) => limpar(f.text)).join('');
        if (partes.some(ts.isJsxExpression) && fixo.length > 3) {
          padroes.push(new RegExp(`^${partes.map((f) => (ts.isJsxText(f) ? escapar(limpar(f.text)) : '.+')).join(' ?')}$`));
        }
      }
      ts.forEachChild(no, visitar);
    };
    visitar(fonte);
  }
  return { inteiros, padroes };
}

// Ler o código inteiro é a parte demorada: uma vez só, para os dois guias.
let daTela: ReturnType<typeof textosDaTela>;
beforeAll(() => { daTela = textosDaTela(); }, 120_000);

it.each(GUIAS)('%s: cada nome em negrito existe na tela, escrito igual', (guia) => {
  const { inteiros, padroes } = daTela;
  const faltam = readFileSync(guia, 'utf8').split('\n').flatMap((linha, i) =>
    negritos(linha)
      .filter((n) => !DE_FORA.includes(n) && !inteiros.has(n) && !padroes.some((p) => p.test(n)))
      .map((n) => `linha ${i + 1}: ${n}`),
  );
  expect(faltam).toEqual([]);
});

it('os caminhos pelo menu levam aonde o manual diz', async () => {
  render(
    <MemoryRouter>
      <Menu telas={telas} loja="Loja" backup={{ nivel: 'ok', mensagem: null } as SituacaoBackup} />
    </MemoryRouter>,
  );
  const nomes = (dentro: HTMLElement) => within(dentro).queryAllByRole('link').map((l) => l.textContent);
  const aVista = nomes(screen.getByRole('navigation'));
  const gavetas = new Map<string, (string | null)[]>();
  for (const botao of screen.getAllByRole('button').filter((b) => b.hasAttribute('aria-expanded'))) {
    await userEvent.click(botao);
    gavetas.set(botao.textContent, nomes(screen.getByRole('list', { name: botao.textContent })));
    await userEvent.keyboard('{Escape}');
  }
  const naGaveta = new Map([...gavetas].flatMap(([g, lista]) => lista.map((tela) => [tela, g] as const)));
  const caminhos = [...readFileSync('docs/MANUAL.md', 'utf8').matchAll(/(?:\*\*[^*\n]+\*\* → )+\*\*[^*\n]+\*\*/g)].map((m) => negritos(m[0]));
  expect(caminhos.length).toBeGreaterThan(10);
  const errados = caminhos.filter(([primeiro = '', segundo = '']) =>
    gavetas.has(primeiro) ? naGaveta.get(segundo) !== primeiro : naGaveta.has(primeiro) || !aVista.includes(primeiro),
  );
  expect(errados).toEqual([]);
});

it('as imagens do manual existem', () => {
  const imagens = GUIAS.flatMap((g) => [...readFileSync(g, 'utf8').matchAll(/\]\((.+\.png)\)/g)].map((m) => `docs/${m[1]}`));
  expect(imagens.length).toBeGreaterThan(0);
  expect(imagens.filter((i) => !existsSync(i))).toEqual([]);
});
