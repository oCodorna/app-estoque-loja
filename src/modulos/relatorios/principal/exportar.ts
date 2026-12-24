import { basename } from 'node:path';
import writeXlsxFile, { type Cell, type Row } from 'write-excel-file/node';
import { formatarMomento } from '../../../compartilhado/datas';
import { lerConfig } from '../../../principal/nucleo/configuracoes';
import type { ContextoOperacao } from '../../../principal/nucleo/contexto';
import { ErroNegocio } from '../../../principal/nucleo/erros';
import { escaparHtml } from '../../../principal/plataforma';
import type { Filtros, IdRelatorio, Linha, Relatorio, TipoValor, Valor } from '../contrato';
import { eNumero, formatarValorDe, textoPeriodo } from '../formatar';
import { gerarRelatorio } from './gerar';

const FORMATO_EXCEL: Partial<Record<TipoValor, string>> = {
  dinheiro: '"R$" #,##0.00;[Red]-"R$" #,##0.00',
  inteiro: '#,##0',
  percentual: '0.0%',
  dia: 'dd/mm/yyyy',
  momento: 'dd/mm/yyyy hh:mm',
};

/** A planilha guarda data como número de dias, sem fuso: por isso UTC, com a hora local da loja. */
function dataExcel(texto: string): Date {
  return new Date(`${texto.slice(0, 10)}T${texto.length > 10 ? texto.slice(11, 19) : '00:00:00'}Z`);
}

function celula(tipo: TipoValor, valor: Valor | undefined, negrito: boolean): Cell {
  if (valor === null || valor === undefined || valor === '') return null;
  const estilo = { ...(negrito ? { fontWeight: 'bold' as const } : {}), format: FORMATO_EXCEL[tipo] };
  if (tipo === 'texto') return { value: String(valor), type: String, ...(String(valor).includes('\n') ? { wrap: true } : {}), ...(negrito ? { fontWeight: 'bold' as const } : {}) };
  if (tipo === 'dia' || tipo === 'momento') return { value: dataExcel(String(valor)), type: Date, ...estilo };
  return { value: tipo === 'dinheiro' ? Number(valor) / 100 : Number(valor), type: Number, ...estilo };
}

const titulo = (texto: string): Cell => ({ value: texto, type: String, fontWeight: 'bold' });
const cabecalho = (texto: string, tipo: TipoValor): Cell => ({
  value: texto,
  type: String,
  fontWeight: 'bold',
  backgroundColor: '#E0EFF1',
  wrap: true,
  align: eNumero(tipo) ? 'right' : 'left',
});

const LARGURA: Record<TipoValor, number> = { texto: 26, dinheiro: 17, inteiro: 13, percentual: 13, dia: 13, momento: 18 };

export async function planilha(r: Relatorio, loja: string): Promise<Uint8Array> {
  const linha = (l: Linha): Row => r.colunas.map((c) => celula(c.tipo, l.valores[c.chave], l.estilo === 'subtotal'));
  const topo: Row[] = [
    [{ value: loja, type: String, fontWeight: 'bold', fontSize: 14 }],
    [titulo(r.titulo)],
    [{ value: `${r.periodo ? 'Período: ' : ''}${textoPeriodo(r)}`, type: String }],
    [{ value: `Filtros: ${textoFiltros(r)}`, type: String }],
    [{ value: `Gerado em ${formatarMomento(r.geradoEm)}`, type: String }],
    [null],
    r.colunas.map((c) => cabecalho(c.titulo, c.tipo)),
  ];
  const dados = [
    ...topo,
    ...r.linhas.map(linha),
    ...(r.total ? [linhaTotal(r).map((v, i) => celula(v.tipo, v.valor, true) ?? (i === 0 ? titulo('Total') : null))] : []),
  ];
  const explicacao: Row[] = [
    [titulo('Resumo'), titulo('Valor'), titulo('O que significa')],
    ...r.resumo.map((n): Row => [{ value: n.rotulo, type: String }, celula(n.tipo, n.valor, false), texto(n.significado)]),
    [null],
    [titulo('Coluna'), null, titulo('O que significa')],
    ...r.colunas.flatMap((c): Row[] => (c.significado ? [[{ value: c.titulo, type: String }, null, texto(c.significado)]] : [])),
    ...(r.avisos.length > 0 ? [[null], [titulo('Atenção')], ...r.avisos.map((a): Row => [null, null, texto(a)])] : []),
  ];
  return new Uint8Array(
    await writeXlsxFile([
      {
        sheet: 'Relatório',
        data: dados,
        columns: r.colunas.map((c) => ({ width: LARGURA[c.tipo] })),
        stickyRowsCount: topo.length,
        ...(r.colunas.length > 6 ? { orientation: 'landscape' as const } : {}),
      },
      { sheet: 'O que significa', data: explicacao, columns: [{ width: 28 }, { width: 18 }, { width: 100 }] },
    ]).toBuffer(),
  );
}
const texto = (valor: string): Cell => ({ value: valor, type: String, wrap: true });

const textoFiltros = (r: Relatorio) => r.filtros.map((f) => `${f.rotulo}: ${f.valor}`).join(' · ') || 'nenhum';

/** Uma posição por coluna; a primeira coluna sem total recebe a palavra "Total" de quem chama. */
function linhaTotal(r: Relatorio): { tipo: TipoValor; valor: Valor }[] {
  return r.colunas.map((c) => ({ tipo: c.tipo, valor: r.total?.[c.chave] ?? null }));
}

const ESTILO = `
@page { size: A4; margin: 14mm 12mm 16mm;
  @bottom-right { content: 'Página ' counter(page) ' de ' counter(pages); font: 9pt 'Segoe UI', sans-serif; color: #444; } }
* { box-sizing: border-box; }
body { margin: 0; font: 10pt/1.35 'Segoe UI', 'Noto Sans', sans-serif; color: #111; }
h1 { font-size: 16pt; margin: 0 0 2mm; } h2 { font-size: 11pt; margin: 6mm 0 1mm; } p { margin: 0 0 1mm; }
.loja { font-weight: 700; font-size: 12pt; }
.cartoes { display: flex; flex-wrap: wrap; gap: 3mm; margin: 4mm 0; }
.cartoes div { flex: 1 1 40mm; border: 1px solid #999; border-radius: 2mm; padding: 2mm 3mm; break-inside: avoid; }
.cartoes b { display: block; font-size: 13pt; } .cartoes small { color: #333; }
table { width: 100%; border-collapse: collapse; font-size: 9pt; }
thead { display: table-header-group; } tr { break-inside: avoid; }
th, td { text-align: left; padding: 1.2mm 1.5mm; border-bottom: 1px solid #ccc; vertical-align: top; }
th { background: #e0eff1; } td { white-space: pre-line; } .n { text-align: right; } td.n { white-space: nowrap; }
.subtotal td, .total td { font-weight: 700; border-top: 1px solid #333; } .informativo td { color: #444; }
dl { margin: 0; font-size: 9pt; } dt { font-weight: 700; display: inline; } dd { display: inline; margin: 0; }
dl div { margin-bottom: 0.8mm; break-inside: avoid; }`;

export function html(r: Relatorio, loja: string): string {
  const e = escaparHtml;
  const celulaHtml = (tipo: TipoValor, valor: Valor | undefined) =>
    `<td${eNumero(tipo) ? ' class="n"' : ''}>${e(formatarValorDe(tipo, valor))}</td>`;
  const total = r.total
    ? `<tr class="total">${linhaTotal(r)
        .map((v, i) => (v.valor === null ? `<td>${i === 0 ? 'Total' : ''}</td>` : celulaHtml(v.tipo, v.valor)))
        .join('')}</tr>`
    : '';
  const significados = r.colunas.filter((c) => c.significado);
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${e(r.titulo)}</title><style>${ESTILO}</style></head><body>
<p class="loja">${e(loja)}</p><h1>${e(r.titulo)}</h1>
<p><b>${r.periodo ? 'Período: ' : ''}${e(textoPeriodo(r))}</b></p><p>Filtros: ${e(textoFiltros(r))}</p>
<p>Gerado em ${e(formatarMomento(r.geradoEm))}</p>
<div class="cartoes">${r.resumo
    .map((n) => `<div>${e(n.rotulo)}<b>${e(formatarValorDe(n.tipo, n.valor))}</b><small>${e(n.significado)}</small></div>`)
    .join('')}</div>
${r.avisos.map((a) => `<p>Atenção: ${e(a)}</p>`).join('')}
${
  r.linhas.length === 0
    ? '<p>Nada para mostrar com esses filtros.</p>'
    : `<table><thead><tr>${r.colunas.map((c) => `<th${eNumero(c.tipo) ? ' class="n"' : ''}>${e(c.titulo)}</th>`).join('')}</tr></thead><tbody>
${r.linhas
  .map((l) => `<tr${l.estilo ? ` class="${l.estilo}"` : ''}>${r.colunas.map((c) => celulaHtml(c.tipo, l.valores[c.chave])).join('')}</tr>`)
  .join('\n')}
${total}</tbody></table>`
}
${significados.length > 0 ? `<h2>O que significa cada coluna</h2><dl>${significados.map((c) => `<div><dt>${e(c.titulo)}:</dt> <dd>${e(c.significado ?? '')}</dd></div>`).join('')}</dl>` : ''}
</body></html>`;
}

/** O último arquivo salvo aqui. A tela só pede para abrir este: ela nunca manda um caminho. */
let ultimoExportado: string | null = null;

export async function exportar(
  ctx: ContextoOperacao,
  id: IdRelatorio,
  filtros: Filtros,
  formato: 'excel' | 'pdf',
): Promise<{ nome: string } | null> {
  const r = gerarRelatorio(ctx, id, filtros);
  if (r.linhas.length === 0) {
    throw new ErroNegocio('Não há nada para exportar com esses filtros. Mude o período ou os filtros.', 'validacao');
  }
  const loja = lerConfig(ctx, 'loja.nome');
  const pdf = formato === 'pdf';
  const dados = pdf ? await ctx.plataforma.gerarPdf(html(r, loja), { paisagem: r.colunas.length > 6 }) : await planilha(r, loja);
  const nome = `${r.titulo.replace(/[\\/:*?"<>|…]+/g, '').trim()} ${r.geradoEm.slice(0, 10)}.${pdf ? 'pdf' : 'xlsx'}`;
  const caminho = await ctx.plataforma.salvarArquivo({
    nomeSugerido: nome,
    filtros: [pdf ? { nome: 'PDF', extensoes: ['pdf'] } : { nome: 'Planilha do Excel', extensoes: ['xlsx'] }],
    dados,
  });
  if (caminho === null) return null;
  ultimoExportado = caminho;
  return { nome: basename(caminho) };
}

export async function abrirExportado(ctx: ContextoOperacao): Promise<void> {
  if (ultimoExportado === null) throw new ErroNegocio('Exporte um relatório antes de abrir.', 'nao_encontrado');
  await ctx.plataforma.abrirArquivo(ultimoExportado);
}
