import { createHash } from 'node:crypto';
import { formatarMomento } from '../../../compartilhado/datas';
import { formatarDinheiro, lerDinheiro } from '../../../compartilhado/dinheiro';
import { normalizar } from '../../../compartilhado/texto';
import type { Contexto } from '../../../principal/nucleo/contexto';
import { ErroNegocio } from '../../../principal/nucleo/erros';
import { movimentar } from '../../../principal/nucleo/estoque';
import type {
  ColunaPlanilha,
  LinhaConferida,
  LinhaPlanilha,
  PedidoImportacao,
  PreviaImportacao,
  ResumoImportacao,
} from '../contrato';
import { CELULA_DATA } from './planilha';
import { criarProduto, criarVariacao } from './produtos';

const LISTAS = {
  categoria: { tabela: 'categorias', rotulo: 'Categorias' },
  marca: { tabela: 'marcas', rotulo: 'Marcas' },
  colecao: { tabela: 'colecoes', rotulo: 'Coleções' },
  fornecedor: { tabela: 'fornecedores', rotulo: 'Fornecedores' },
  tamanho: { tabela: 'tamanhos', rotulo: 'Tamanhos' },
  cor: { tabela: 'cores', rotulo: 'Cores' },
} as const;
type Lista = keyof typeof LISTAS;
const NOMES_LISTAS = Object.keys(LISTAS) as Lista[];
/** Jeitos comuns de escrever "peça sem tamanho" e "peça sem cor". */
const SEM_GRADE = new Set(['', '-', 'u', 'un', 'tu', 'unico', 'unica', 'tamanho unico', 'sem cor']);
const LIMITE_LETRAS: Partial<Record<ColunaPlanilha, number>> = { produto: 200, tamanho: 20, codigo: 40 };
const TETO_CENTAVOS = 100_000_000_00;

interface Lida extends LinhaConferida {
  celulas: LinhaPlanilha['celulas'];
  codigo: string | null;
  minimo: number | null;
  /** Mesmo valor = mesmo produto. */
  chaveProduto: string;
  chaveTamanho: string;
  chaveCor: string;
  produtoId: number | null;
  variacaoId: number | null;
}

function lerInteiro(texto: string): number | null {
  const partes = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,0+)?$/.exec(texto.replace(/\s/g, ''));
  return partes?.[1] ? Number(partes[1].replace(/\./g, '')) : null;
}

function lerLinha(l: LinhaPlanilha): Lida {
  const c = l.celulas;
  const erros: string[] = [];
  const avisos: string[] = [];
  for (const [coluna, texto] of Object.entries(c) as [ColunaPlanilha, string][]) {
    if (texto === CELULA_DATA) erros.push(`O Excel transformou uma célula em data (coluna ${coluna}). Formate a coluna como Texto e digite de novo.`);
    const limite = LIMITE_LETRAS[coluna] ?? 60;
    if (texto.length > limite) erros.push(`Texto comprido demais (até ${limite} letras): "${texto.slice(0, 30)}…".`);
  }
  if (!c.produto) erros.push('Falta o nome do produto.');
  const dinheiro = (coluna: 'custo' | 'preco', nome: string) => {
    const texto = c[coluna];
    if (!texto) return null;
    const valor = lerDinheiro(texto);
    if (valor === null || valor < 0 || valor > TETO_CENTAVOS) {
      erros.push(`${nome} não é um valor: "${texto}". Escreva como 49,90.`);
      return null;
    }
    return valor;
  };
  const preco = dinheiro('preco', 'O preço');
  const custo = dinheiro('custo', 'O custo');
  if (!c.preco) erros.push('Falta o preço de venda.');
  else if (preco === 0) erros.push('O preço de venda está zerado.');
  if (!c.custo) avisos.push('Sem custo: o lucro desta peça vai aparecer errado.');
  else if (custo !== null && preco && custo > preco) avisos.push('O custo é maior que o preço.');
  const inteiro = (coluna: 'quantidade' | 'minimo', nome: string) => {
    const texto = c[coluna];
    if (!texto) return null;
    const valor = lerInteiro(texto);
    if (valor === null || valor > 1_000_000) {
      erros.push(`${nome} precisa ser um número inteiro: "${texto}".`);
      return null;
    }
    return valor;
  };
  const quantidade = inteiro('quantidade', 'A quantidade');
  const minimo = inteiro('minimo', 'O estoque mínimo');
  if (!c.quantidade) avisos.push('Sem quantidade: vai ser cadastrada sem estoque.');
  const codigo = c.codigo ?? null;
  if (codigo && /^\d+([.,]\d+)?E\+?\d+$/i.test(codigo)) {
    erros.push(`O Excel encurtou o código de barras ("${codigo}"). Formate a coluna como Texto e digite o código de novo.`);
  } else if (codigo && !/^[\x21-\x7e]+$/.test(codigo)) {
    erros.push(`O código de barras tem letra com acento ou espaço: "${codigo}".`);
  }
  const semGrade = (t: string | undefined) => {
    const n = normalizar(t ?? '');
    return SEM_GRADE.has(n) ? '' : n;
  };
  const nome = normalizar(c.produto ?? '');
  const referencia = normalizar(c.referencia ?? '');
  return {
    numero: l.numero,
    produto: c.produto ?? '',
    tamanho: semGrade(c.tamanho) ? (c.tamanho ?? '') : 'Único',
    cor: semGrade(c.cor) ? (c.cor ?? '') : 'Única',
    quantidade: quantidade ?? 0,
    custoCentavos: custo ?? 0,
    precoCentavos: preco ?? 0,
    erros,
    avisos,
    pulada: false,
    celulas: c,
    codigo,
    minimo,
    chaveProduto: referencia ? `ref ${referencia}` : `nome ${nome}|${normalizar(c.marca ?? '')}`,
    chaveTamanho: semGrade(c.tamanho),
    chaveCor: semGrade(c.cor),
    produtoId: null,
    variacaoId: null,
  };
}

type Ids = Record<Lista, Map<string, number>>;

function lerIds(ctx: Contexto): Ids {
  const ler = (lista: Lista) => {
    const mapa = new Map<string, number>();
    for (const i of ctx.banco.todos<{ id: number; nome: string }>(`SELECT id, nome FROM ${LISTAS[lista].tabela} ORDER BY id DESC`)) {
      mapa.set(normalizar(i.nome), i.id);
    }
    return mapa;
  };
  const ids = Object.fromEntries(NOMES_LISTAS.map((l) => [l, ler(l)])) as Ids;
  ids.tamanho.set('', 1);
  ids.cor.set('', 1);
  return ids;
}

/** Chave da linha em cada lista; vazio = sem escolha. */
function chaveNaLista(l: Lida, lista: Lista): string {
  if (lista === 'tamanho') return l.chaveTamanho;
  if (lista === 'cor') return l.chaveCor;
  return normalizar(l.celulas[lista] ?? '');
}

interface Cadastrado {
  id: number;
  nome: string;
  referencia: string | null;
  marca: string | null;
  preco: number;
  promocional: number | null;
}

function acharProdutos(ctx: Contexto): (l: Lida) => Cadastrado | null {
  const porReferencia = new Map<string, Cadastrado>();
  const porNome = new Map<string, Cadastrado>();
  for (const p of ctx.banco.todos<Cadastrado>(
    `SELECT p.id, p.nome, p.referencia, m.nome AS marca, p.preco_centavos AS preco, p.preco_promocional_centavos AS promocional
     FROM produtos p LEFT JOIN marcas m ON m.id = p.marca_id ORDER BY p.id DESC`,
  )) {
    if (p.referencia) porReferencia.set(normalizar(p.referencia), p);
    porNome.set(`nome ${normalizar(p.nome)}|${normalizar(p.marca ?? '')}`, p);
  }
  return (l) =>
    l.celulas.referencia ? (porReferencia.get(normalizar(l.celulas.referencia)) ?? null) : (porNome.get(l.chaveProduto) ?? null);
}

/** Confere o que depende do banco e das outras linhas. */
function cruzar(ctx: Contexto, linhas: Lida[], ids: Ids, pularExistentes: boolean): void {
  const achar = acharProdutos(ctx);
  const vistas = new Map<string, number>();
  const codigos = new Map<string, number>();
  const nomes = new Map<string, Lida>();
  for (const l of linhas) {
    const cadastrado = achar(l);
    l.produtoId = cadastrado?.id ?? null;
    // Só acontece quando a planilha tem referência: sem ela, a procura é pelo próprio nome.
    const outroProduto = cadastrado !== null && normalizar(cadastrado.nome) !== normalizar(l.produto);
    if (outroProduto && l.produto) {
      l.erros.push(
        `A referência "${l.celulas.referencia ?? ''}" já é do produto "${cadastrado.nome}". Se for ele, escreva o mesmo nome na planilha; se não, troque a referência.`,
      );
    }
    const primeira = nomes.get(l.chaveProduto);
    if (!primeira) nomes.set(l.chaveProduto, l);
    else if (normalizar(primeira.produto) !== normalizar(l.produto)) {
      l.erros.push(`A referência "${l.celulas.referencia ?? ''}" está com outro nome na linha ${primeira.numero} ("${primeira.produto}").`);
    }
    const tamanhoId = ids.tamanho.get(l.chaveTamanho);
    const corId = ids.cor.get(l.chaveCor);
    const existente =
      l.produtoId !== null && tamanhoId !== undefined && corId !== undefined
        ? ctx.banco.um<{ id: number; codigo: string; preco: number; movimentada: number }>(
            `SELECT id, codigo_barras AS codigo, COALESCE(preco_centavos, ${cadastrado?.preco ?? 0}) AS preco,
               EXISTS (SELECT 1 FROM movimentacoes m WHERE m.variacao_id = variacoes.id) AS movimentada
             FROM variacoes WHERE produto_id = ? AND tamanho_id = ? AND cor_id = ?`,
            [l.produtoId, tamanhoId, corId],
          )
        : undefined;
    l.variacaoId = existente?.id ?? null;
    const chave = `${l.chaveProduto}/${l.chaveTamanho}/${l.chaveCor}`;
    const repetida = vistas.get(chave);
    if (repetida !== undefined) l.erros.push(`Mesma peça, tamanho e cor da linha ${repetida}. Junte as duas em uma linha só.`);
    else vistas.set(chave, l.numero);
    if (existente?.movimentada && !outroProduto) {
      if (pularExistentes) {
        l.pulada = true;
        l.erros = [];
        l.avisos = ['Já está no estoque: esta linha não será importada.'];
        continue;
      }
      l.erros.push('Esta peça já tem estoque no programa. Para somar mais peças, use Entrada de mercadoria.');
    }
    if (existente && !outroProduto && l.precoCentavos > 0 && existente.preco !== l.precoCentavos) {
      l.avisos.push(`O preço desta peça muda de ${formatarDinheiro(existente.preco)} para ${formatarDinheiro(l.precoCentavos)}.`);
    }
    const promocional = cadastrado?.promocional ?? null;
    if (promocional !== null && !outroProduto && promocional < l.precoCentavos) {
      l.avisos.push(`O produto está em promoção: continua saindo por ${formatarDinheiro(promocional)}.`);
    }
    if (l.codigo) {
      const mesmaPlanilha = codigos.get(l.codigo);
      if (mesmaPlanilha !== undefined) l.erros.push(`O código ${l.codigo} também está na linha ${mesmaPlanilha}.`);
      else codigos.set(l.codigo, l.numero);
      const dono = ctx.banco.um<{ id: number; descricao: string }>(
        'SELECT variacao_id AS id, descricao FROM v_variacoes WHERE codigo_barras = ?',
        [l.codigo],
      );
      if (dono && dono.id !== l.variacaoId) l.erros.push(`O código ${l.codigo} já é da peça "${dono.descricao}".`);
      else if (existente && existente.codigo !== l.codigo) l.avisos.push(`A peça já tem o código ${existente.codigo}, que será mantido.`);
    }
  }
}

/** Igual para a mesma planilha, mesmo salva com outro nome ou com as linhas em outra ordem. */
function impressao(linhas: readonly LinhaPlanilha[]): string {
  const textos = linhas.map((l) => JSON.stringify(Object.entries(l.celulas).sort(([a], [b]) => (a < b ? -1 : 1)))).sort();
  return createHash('sha256').update(textos.join('\n')).digest('hex');
}

function conferir(ctx: Contexto, p: PedidoImportacao) {
  const ids = lerIds(ctx);
  const linhas = p.linhas.map(lerLinha);
  cruzar(ctx, linhas, ids, p.pularExistentes);
  const entram = linhas.filter((l) => !l.pulada);
  const novos = NOMES_LISTAS.map((lista) => {
    const nomes = new Map<string, string>();
    for (const l of entram) {
      const chave = chaveNaLista(l, lista);
      if (chave && !ids[lista].has(chave) && !nomes.has(chave)) nomes.set(chave, l.celulas[lista] ?? '');
    }
    return { lista, nomes };
  }).filter((n) => n.nomes.size > 0);
  const resumo: ResumoImportacao = {
    produtosNovos: new Set(entram.filter((l) => l.produtoId === null).map((l) => l.chaveProduto)).size,
    variacoesNovas: entram.filter((l) => l.variacaoId === null).length,
    pecas: entram.reduce((s, l) => s + l.quantidade, 0),
    custoTotalCentavos: entram.reduce((s, l) => s + l.quantidade * l.custoCentavos, 0),
    puladas: linhas.length - entram.length,
  };
  const hash = impressao(p.linhas);
  const anterior = ctx.banco.um<{ criado_em: string }>('SELECT criado_em FROM importacoes WHERE conteudo_hash = ?', [hash]);
  return { ids, linhas, entram, novos, resumo, hash, jaImportadaEm: anterior?.criado_em ?? null };
}

export function previaImportacao(ctx: Contexto, p: PedidoImportacao): PreviaImportacao {
  const { linhas, novos, resumo, jaImportadaEm } = conferir(ctx, p);
  return {
    linhas: linhas.map((l) => ({
      numero: l.numero,
      produto: l.produto,
      tamanho: l.tamanho,
      cor: l.cor,
      quantidade: l.quantidade,
      custoCentavos: l.custoCentavos,
      precoCentavos: l.precoCentavos,
      erros: l.erros,
      avisos: l.avisos,
      pulada: l.pulada,
    })),
    comErro: linhas.filter((l) => l.erros.length > 0).length,
    resumo,
    novos: novos.map((n) => ({ rotulo: LISTAS[n.lista].rotulo, nomes: [...n.nomes.values()] })),
    jaImportadaEm,
  };
}

function criarNaLista(ctx: Contexto, lista: Lista, nome: string): number {
  if (lista === 'tamanho') {
    return ctx.banco.executar('INSERT INTO tamanhos (nome, ordem) SELECT ?, COALESCE(MAX(ordem), 0) + 10 FROM tamanhos', [nome]).id;
  }
  if (lista === 'cor') return ctx.banco.executar('INSERT INTO cores (nome) VALUES (?)', [nome]).id;
  return ctx.banco.executar(`INSERT INTO ${LISTAS[lista].tabela} (nome, criado_em) VALUES (?, ?)`, [nome, ctx.agora()]).id;
}

/** Tudo ou nada. Confere outra vez, porque o banco pode ter mudado depois da prévia. */
export function aplicarImportacao(ctx: Contexto, p: PedidoImportacao): ResumoImportacao {
  return ctx.banco.transacao(() => {
    const { ids, linhas, entram, novos, resumo, hash, jaImportadaEm } = conferir(ctx, p);
    if (jaImportadaEm) {
      throw new ErroNegocio(`Esta planilha já foi importada em ${formatarMomento(jaImportadaEm)}. Nada foi gravado.`, 'conflito');
    }
    const ruim = linhas.find((l) => l.erros.length > 0);
    if (ruim) throw new ErroNegocio(`Linha ${ruim.numero}: ${ruim.erros[0] ?? ''} Nada foi gravado.`);
    if (entram.length === 0) throw new ErroNegocio('Todas as peças desta planilha já estão no estoque. Nada para importar.', 'conflito');

    for (const { lista, nomes } of novos) {
      for (const [chave, nome] of nomes) ids[lista].set(chave, criarNaLista(ctx, lista, nome));
    }
    const grupos = new Map<string, Lida[]>();
    for (const l of entram) grupos.set(l.chaveProduto, [...(grupos.get(l.chaveProduto) ?? []), l]);
    for (const grupo of grupos.values()) importarProduto(ctx, grupo, ids, p.nomeArquivo);
    ctx.banco.executar(
      'INSERT INTO importacoes (nome_arquivo, conteudo_hash, linhas, pecas, criado_em) VALUES (?, ?, ?, ?, ?)',
      [p.nomeArquivo, hash, entram.length, resumo.pecas, ctx.agora()],
    );
    return resumo;
  });
}

function importarProduto(ctx: Contexto, grupo: Lida[], ids: Ids, nomeArquivo: string): void {
  const [primeira] = grupo;
  if (!primeira) return;
  // Categoria, marca etc. podem estar só na primeira linha do modelo.
  const escolha = (lista: Lista) => {
    const chave = grupo.map((l) => chaveNaLista(l, lista)).find(Boolean);
    return chave ? (ids[lista].get(chave) ?? null) : null;
  };
  const produtoId =
    primeira.produtoId ??
    criarProduto(ctx, {
      nome: primeira.produto,
      referencia: primeira.celulas.referencia ?? null,
      categoriaId: escolha('categoria'),
      marcaId: escolha('marca'),
      colecaoId: escolha('colecao'),
      fornecedorId: escolha('fornecedor'),
      custoCentavos: primeira.custoCentavos,
      precoCentavos: primeira.precoCentavos,
      estoqueMinimo: primeira.minimo ?? 0,
    });
  const base = ctx.banco.um<{ preco: number; minimo: number }>(
    'SELECT preco_centavos AS preco, estoque_minimo AS minimo FROM produtos WHERE id = ?',
    [produtoId],
  );
  for (const l of grupo) {
    const precoProprio = l.precoCentavos === base?.preco ? null : l.precoCentavos;
    if (l.variacaoId !== null) {
      ctx.banco.executar('UPDATE variacoes SET preco_centavos = ? WHERE id = ?', [precoProprio, l.variacaoId]);
    }
    const variacaoId =
      l.variacaoId ??
      criarVariacao(ctx, produtoId, {
        tamanhoId: ids.tamanho.get(l.chaveTamanho) ?? 1,
        corId: ids.cor.get(l.chaveCor) ?? 1,
        codigoBarras: l.codigo,
        precoCentavos: precoProprio,
        estoqueMinimo: l.minimo === null || l.minimo === base?.minimo ? null : l.minimo,
      });
    // Peça que estava desativada volta, senão o estoque entraria escondido.
    ctx.banco.executar('UPDATE variacoes SET ativo = 1 WHERE id = ? AND ativo = 0', [variacaoId]);
    if (l.quantidade > 0) {
      movimentar(ctx, {
        variacaoId,
        tipo: 'saldo_inicial',
        quantidade: l.quantidade,
        motivo: `Planilha ${nomeArquivo}`,
        origem: { tipo: 'importacao', id: null },
        ...(l.celulas.custo ? { custoUnitarioCentavos: l.custoCentavos } : {}),
      });
    } else if (l.celulas.custo && l.variacaoId === null) {
      ctx.banco.executar(
        'UPDATE variacoes SET custo_centavos = NULLIF(?, (SELECT custo_centavos FROM produtos WHERE id = produto_id)) WHERE id = ?',
        [l.custoCentavos, variacaoId],
      );
    }
  }
  ctx.banco.executar('UPDATE produtos SET ativo = 1 WHERE id = ? AND ativo = 0', [produtoId]);
  juntarPrecos(ctx, produtoId);
}

/** Grade toda com o mesmo preço próprio: ele vira o do produto, que é o que o cadastro mostra. */
function juntarPrecos(ctx: Contexto, produtoId: number): void {
  const mudou = ctx.banco.executar(
    `UPDATE produtos SET atualizado_em = :agora, preco_centavos = (SELECT MIN(preco_centavos) FROM variacoes WHERE produto_id = :id AND ativo)
     WHERE id = :id AND (SELECT COUNT(*) = COUNT(preco_centavos) AND COUNT(DISTINCT preco_centavos) = 1
         AND MIN(preco_centavos) > COALESCE(produtos.preco_promocional_centavos, 0) FROM variacoes WHERE produto_id = :id AND ativo)`,
    { id: produtoId, agora: ctx.agora() },
  );
  if (mudou.alteradas > 0) ctx.banco.executar('UPDATE variacoes SET preco_centavos = NULL WHERE produto_id = ? AND ativo', [produtoId]);
}
