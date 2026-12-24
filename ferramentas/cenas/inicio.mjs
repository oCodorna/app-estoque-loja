// Cenas do lote 4: Início, Relatórios, Cadastros e Configurações. Como escrever uma: veja o alto de ferramentas/janela-telas.mjs.
// As de nome "inicio-..." que mudam os dados ficam no fim: a loja inventada é a mesma para todas as cenas da rodada.
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
// eslint-disable-next-line no-restricted-imports -- isto roda no Node, não no programa
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const RELATORIOS = [
  'vendas-periodo', 'vendas-por', 'vendas-formas', 'mais-vendidos', 'curva-abc', 'estoque-posicao', 'pecas-paradas', 'grade-furada', 'reposicao',
  'resultado', 'lucro', 'caixas', 'fiado', 'contas', 'condicionais',
];
const relatorio = (nome, consulta, resto = {}) => ({ nome: `relatorio-${nome}`, endereco: `#/relatorios/${consulta}`, ...resto });
const pronto = (a) => a.pagina.locator('.relatorios-corpo[aria-busy=false]').waitFor();
/** Rola até o fim da tela: o que fica abaixo da primeira dobra também se olha. */
const ateOFim = async (a) => {
  await a.pagina.locator('#conteudo').evaluate((e) => e.scrollTo(0, e.scrollHeight));
  await a.pagina.waitForTimeout(300);
};
const abrirNovo = (nome) => async (a) => {
  await a.botao(nome).click();
  await a.dialogo().waitFor();
};
const editar = (nome) => async (a) => {
  await a.botao(`Editar ${nome}`).click();
  await a.dialogo().waitFor();
};

/** Escolhe uma pasta com a cópia de uma loja que não é a aberta. */
async function pendriveDeOutraLoja(a) {
  const pasta = mkdtempSync(join(tmpdir(), 'pendrive-'));
  try {
    const copia = join(pasta, 'estoque-2026-12-20_180000-diario.db');
    copyFileSync('.dados-dev/loja.db', copia);
    const banco = new DatabaseSync(copia);
    banco.exec("UPDATE migracoes SET aplicada_em = '2020-01-01 08:00:00' WHERE numero = 1; DROP TABLE IF EXISTS loja; DELETE FROM migracoes WHERE numero = 501; PRAGMA journal_mode = DELETE");
    banco.close();
    await a.escolherPasta(pasta);
    await a.botao('Adicionar pendrive ou pasta').click();
    await a.dialogo().waitFor();
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
}

export const cenas = [
  { nome: 'inicio', escuro: true, grande: true, endereco: '#/' },
  {
    nome: 'inicio-fim', repetir: true, escuro: true, endereco: '#/',
    passos: async (a) => {
      await a.pagina.locator('.relatorios-detalhe').waitFor();
      await ateOFim(a);
      await a.pagina.locator('.relatorios-barras').waitFor();
      await ateOFim(a);
    },
  },
  {
    nome: 'inicio-grafico-lido', repetir: true, escuro: true, endereco: '#/',
    passos: async (a) => {
      await a.pagina.locator('.relatorios-colunas').focus();
      for (const t of ['End', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft']) await a.tecla(t);
    },
  },
  { nome: 'primeiros-passos', dados: 'vazia', grande: true, endereco: '#/' },
  { nome: 'relatorios', grande: true, endereco: '#/relatorios' },
  ...RELATORIOS.map((id) => relatorio(id, id, { escuro: ['vendas-periodo', 'curva-abc'].includes(id), grande: id === 'caixas', passos: pronto })),
  ...['vendas-periodo', 'caixas', 'estoque-posicao', 'resultado'].map((id) =>
    relatorio(`${id}-fim`, id, { repetir: true, passos: async (a) => { await pronto(a); await ateOFim(a); } })),
  relatorio('mais-filtros', 'mais-vendidos?categoriaId=1&periodo=escolher&inicio=2026-01-01&fim=2026-12-31', { passos: pronto }),
  relatorio('por-mes', 'vendas-periodo?agrupar=mes&periodo=escolher&inicio=2026-01-01&fim=2026-12-31', { passos: pronto }),
  relatorio('escolher-datas', 'lucro?periodo=escolher'),
  relatorio('nada', 'lucro?busca=zzz', { passos: pronto }),
  relatorio('parcelas', 'fiado?agrupar=parcela', { passos: pronto }),
  relatorio('contas-pagas', 'contas?situacao=pagas', { passos: pronto }),
  relatorio('grade-furada-ate-g3', 'grade-furada?busca=vestido', {
    repetir: true,
    passos: async (a) => { await pronto(a); await a.pagina.locator('.relatorios-tabela .tabela').evaluate((e) => e.scrollIntoView({ block: 'start' })); },
  }),
  relatorio('significados', 'caixas', { passos: async (a) => { await pronto(a); await a.pagina.getByText('O que significa cada coluna').click(); } }),
  { nome: 'relatorio-vazio', dados: 'vazia', endereco: '#/relatorios/vendas-periodo', passos: pronto },
  { nome: 'categorias', grande: true, endereco: '#/cadastros/categorias' },
  { nome: 'marcas', endereco: '#/cadastros/marcas' },
  { nome: 'colecoes', endereco: '#/cadastros/colecoes' },
  { nome: 'colecoes-vazia', dados: 'vazia', endereco: '#/cadastros/colecoes' },
  { nome: 'tamanhos', escuro: true, endereco: '#/cadastros/tamanhos' },
  {
    nome: 'tamanhos-movido', repetir: false, endereco: '#/cadastros/tamanhos',
    passos: async (a) => {
      await a.botao('Descer P').focus();
      for (let i = 0; i < 2; i += 1) {
        const antes = await a.pagina.locator('.cadastros-fita').textContent();
        await a.tecla('Enter');
        await a.pagina.waitForFunction((t) => document.querySelector('.cadastros-fita').textContent !== t, antes);
      }
      await a.pagina.waitForFunction(() => document.activeElement.getAttribute('aria-label') === 'Descer P');
    },
  },
  { nome: 'cores', escuro: true, endereco: '#/cadastros/cores' },
  { nome: 'categoria-nova', endereco: '#/cadastros/categorias', passos: abrirNovo('Nova categoria') },
  { nome: 'tamanho-novo', endereco: '#/cadastros/tamanhos', passos: abrirNovo('Novo tamanho') },
  { nome: 'cor-editar', escuro: true, endereco: '#/cadastros/cores', passos: editar('Azul') },
  { nome: 'cor-nova', endereco: '#/cadastros/cores', passos: abrirNovo('Nova cor') },
  { nome: 'loja', escuro: true, endereco: '#/configuracoes/loja' },
  { nome: 'loja-fim', repetir: true, endereco: '#/configuracoes/loja', passos: (a) => a.campo('Desconto alto: acima de (%)').scrollIntoViewIfNeeded() },
  { nome: 'copias', escuro: true, endereco: '#/configuracoes/backup' },
  {
    // Várias cópias: a lista mostra as mais novas e o resto abre num clique.
    nome: 'copias-muitas', escuro: true, endereco: '#/configuracoes/backup',
    passos: async (a) => {
      for (let i = 0; i < 7; i += 1) await a.chamar('configuracoes.backup.copiarAgora');
      await a.pagina.reload();
      await a.pagina.getByRole('table', { name: 'Cópias disponíveis' }).waitFor();
    },
  },
  { nome: 'copias-outra-loja', escuro: true, repetir: false, endereco: '#/configuracoes/backup', passos: pendriveDeOutraLoja },
  { nome: 'copias-computador-novo', dados: 'vazia', endereco: '#/configuracoes/backup', passos: pendriveDeOutraLoja },
  { nome: 'copias-nenhuma', dados: 'vazia', endereco: '#/configuracoes/backup' },
  {
    // Peça parada depois de 1 dia: aparecem todos os avisos que a loja inventada consegue ter.
    nome: 'inicio-todos-os-avisos', endereco: '#/',
    passos: async (a) => {
      await a.chamar('configuracoes.loja.gravar', { 'estoque.dias_peca_parada': 1 });
      await a.pagina.reload();
      await a.pagina.locator('.relatorios-mais-alertas summary').click();
    },
  },
  {
    // Cancela as vendas de hoje: é a loja de manhã, antes da primeira venda.
    nome: 'inicio-sem-venda-hoje', endereco: '#/',
    passos: async (a) => {
      const hoje = (await a.chamar('relatorios.painel.ler')).hoje;
      const { vendas } = await a.chamar('vendas.feitas.listar', { de: hoje, ate: hoje });
      for (const v of vendas) if (v.situacao !== 'cancelada') await a.chamar('vendas.feitas.cancelar', { vendaId: v.id, motivo: 'Teste da tela' });
      await a.pagina.reload();
      await a.pagina.locator('.relatorios-hoje').waitFor();
    },
  },
  {
    // Falta no dinheiro e sobra no crédito, a forma de nome mais comprido. Fecha o caixa da loja inventada: fica depois das outras.
    nome: 'relatorio-caixas-nao-bateu', repetir: false, endereco: '#/relatorios/caixas',
    passos: async (a) => {
      const { aberto } = await a.chamar('vendas.caixa.situacao');
      const contado = Object.fromEntries(aberto.formas.map((f) => [f.forma, f.esperadoCentavos + ({ dinheiro: -5000, credito: 105000 }[f.forma] ?? 0)]));
      await a.chamar('vendas.caixa.fechar', { caixaId: aberto.id, contado, observacao: '', confirmacoes: ['diferenca_caixa'] });
      await a.pagina.reload();
      await pronto(a);
      await a.texto('Dinheiro: faltam');
    },
  },
  {
    // O leitor não vira valor, o campo fica limpo para digitar, e o que não é valor não é gravado.
    nome: 'valor-invalido', repetir: false, dados: 'vazia', endereco: '#/vendas/caixa',
    passos: async (a) => {
      await a.botao('Abrir o caixa').click();
      const campo = a.dialogo().getByLabel('Dinheiro na gaveta agora (troco)');
      await campo.focus();
      await a.pagina.keyboard.type('2000000000015');
      await a.tecla('Enter');
      await a.texto('O código lido não entrou no valor');
      await a.pagina.keyboard.type('100');
      if ((await campo.inputValue()) !== '100') throw new Error(`depois do leitor o campo ficou "${await campo.inputValue()}"`);
      await campo.fill('10,,5');
      await a.dialogo().getByRole('button', { name: 'Abrir o caixa' }).click();
      await a.texto('Digite um valor como 19,90.');
      if ((await a.chamar('vendas.caixa.situacao')).aberto) throw new Error('abriu o caixa com um valor que não é valor');
    },
  },
  {
    // Um pendrive que recebeu a cópia e outro que saiu do computador. O aviso dele fica nas telas seguintes: por isso é a última.
    nome: 'copias-pendrives', escuro: true, repetir: false, endereco: '#/configuracoes/backup',
    passos: async (a) => {
      const pasta = mkdtempSync(join(tmpdir(), 'pendrives-'));
      try {
        for (const nome of ['PENDRIVE-AZUL', 'PENDRIVE-PRETO']) {
          mkdirSync(join(pasta, nome));
          await a.escolherPasta(join(pasta, nome));
          await a.chamar('configuracoes.backup.adicionarPasta');
        }
        rmSync(join(pasta, 'PENDRIVE-PRETO'), { recursive: true });
        await a.chamar('configuracoes.backup.copiarAgora');
        await a.pagina.reload();
        await a.texto('Não achei o lugar escolhido');
        const linhas = await a.pagina.getByRole('table', { name: 'Pastas das cópias' }).getByRole('row').count();
        if (linhas !== 4) throw new Error(`a tabela de lugares tem ${linhas - 1} linhas, e deviam ser 3`);
      } finally {
        rmSync(pasta, { recursive: true, force: true });
      }
    },
  },
];
