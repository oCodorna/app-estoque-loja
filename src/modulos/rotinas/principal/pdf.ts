import { formatarMomento } from '../../../compartilhado/datas';
import { lerConfig } from '../../../principal/nucleo/configuracoes';
import type { Contexto, ContextoOperacao } from '../../../principal/nucleo/contexto';
import { escaparHtml } from '../../../principal/plataforma';

const CSS = `
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 11pt; color: #111; margin: 0; }
  header { border-bottom: 2px solid #111; padding-bottom: 8px; margin-bottom: 14px; }
  header strong { font-size: 15pt; }
  h1 { font-size: 15pt; margin: 0 0 10px; }
  h2 { font-size: 12.5pt; margin: 18px 0 6px; }
  p { margin: 0 0 6px; }
  table { width: 100%; border-collapse: collapse; margin: 8px 0; }
  th, td { text-align: left; padding: 5px 6px; border-bottom: 1px solid #bbb; }
  th { border-bottom: 2px solid #111; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; }
  .direita { text-align: right; white-space: nowrap; }
  .total td { font-weight: bold; border-top: 2px solid #111; }
  .assinatura { margin-top: 56px; width: 60%; border-top: 1px solid #111; padding-top: 4px; }
  .fraco { color: #444; font-size: 9.5pt; }
`;

export interface ColunaPdf {
  titulo: string;
  direita?: boolean;
}

/** Tabela com os textos já escapados. */
export function tabelaPdf(colunas: ColunaPdf[], linhas: string[][], total?: string[]): string {
  const classe = (i: number) => (colunas[i]?.direita ? ' class="direita"' : '');
  const celulas = (textos: string[]) => textos.map((t, i) => `<td${classe(i)}>${escaparHtml(t)}</td>`).join('');
  return `<table><thead><tr>${colunas.map((c, i) => `<th${classe(i)}>${escaparHtml(c.titulo)}</th>`).join('')}</tr></thead>
    <tbody>${linhas.map((l) => `<tr>${celulas(l)}</tr>`).join('')}
    ${total ? `<tr class="total">${celulas(total)}</tr>` : ''}</tbody></table>`;
}

/** Página com os dados da loja no alto. O corpo já vem em HTML, com os textos escapados. */
export function documentoPdf(ctx: Contexto, titulo: string, corpo: string, cssExtra = ''): string {
  const contato = [lerConfig(ctx, 'loja.documento'), lerConfig(ctx, 'loja.telefone'), lerConfig(ctx, 'loja.endereco')];
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${escaparHtml(titulo)}</title>
    <style>${CSS}${cssExtra}</style></head><body>
    <header><strong>${escaparHtml(lerConfig(ctx, 'loja.nome'))}</strong><br>
    <span class="fraco">${escaparHtml(contato.filter(Boolean).join(' · '))}</span></header>
    <h1>${escaparHtml(titulo)}</h1>${corpo}
    <p class="fraco">Impresso em ${formatarMomento(ctx.agora())}</p></body></html>`;
}

/** Pergunta onde salvar e abre o PDF, de onde a pessoa imprime. null = desistiu de salvar. */
export async function entregarPdf(ctx: ContextoOperacao, nome: string, html: string): Promise<string | null> {
  const dados = await ctx.plataforma.gerarPdf(html);
  const caminho = await ctx.plataforma.salvarArquivo({
    nomeSugerido: `${nome.replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim()}.pdf`,
    filtros: [{ nome: 'PDF', extensoes: ['pdf'] }],
    dados,
  });
  if (caminho !== null) await ctx.plataforma.abrirArquivo(caminho);
  return caminho;
}
