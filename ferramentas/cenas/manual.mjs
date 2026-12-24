// As imagens de docs/MANUAL.md, tiradas do programa: node ferramentas/janela-telas.mjs manual. Saem em docs/imagens.
import { lerPecas } from './vendas.mjs';

/** Com dados de outro dia, o aviso do caixa que ficou aberto tomaria a imagem. */
async function vender(a) {
  const { aberto, esquecido } = await a.chamar('vendas.caixa.situacao');
  if (esquecido) {
    const contado = Object.fromEntries(aberto.formas.map((f) => [f.forma, f.esperadoCentavos]));
    await a.chamar('vendas.caixa.fechar', { caixaId: aberto.id, contado, observacao: null, confirmacoes: [] });
    await a.chamar('vendas.caixa.abrir', { trocoInicialCentavos: 10000 });
  }
  return '#/vendas/nova';
}

export const cenas = [
  {
    nome: 'entrada', papel: '#conteudo', endereco: '#/estoque/entradas/nova',
    passos: async (a) => {
      const p = (await a.chamar('estoque.produtos.listar', {})).find((x) => x.nome === 'Vestido midi floral');
      const { variacoes } = await a.chamar('estoque.produtos.ler', { id: p.id });
      const procurar = a.campo('Procurar produto');
      for (const v of [variacoes[0], variacoes[0], variacoes[1], variacoes[2]]) {
        await procurar.fill(v.codigoBarras);
        await a.tecla('Enter');
        await a.pagina.waitForTimeout(400);
      }
      // O que importa é a grade com as quantidades.
      await a.pagina.locator('[data-produto]').first().evaluate((e) => e.scrollIntoView({ block: 'start' }));
    },
  },
  {
    nome: 'fechar-caixa', papel: 'dialog[open]', endereco: '#/vendas/caixa',
    passos: async (a) => {
      await a.botao('Fechar o caixa').first().click();
      await a.dialogo().waitFor();
      for (const linha of await a.dialogo().locator('.vendas-conferencia').all()) {
        await linha.locator('input').fill(/No sistema: R\$\s([\d.,]+)/.exec(await linha.innerText())?.[1] ?? '0');
      }
    },
  },
  // Por último: pode fechar o caixa que a cena de cima mostra.
  { nome: 'vender', papel: '#conteudo', endereco: vender, passos: (a) => lerPecas(a, 2) },
];
