import bwipjs from 'bwip-js/node';
import { digitoEan13, ean13Valido } from '../../../compartilhado/codigo-barras';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import { ErroNegocio } from '../../../principal/nucleo/erros';
import { escaparHtml } from '../../../principal/plataforma';
import type { ModeloEtiqueta } from '../contrato';

export interface DadosEtiqueta {
  codigo: string;
  produto: string;
  /** "Azul · M"; vazio para peça sem tamanho nem cor. */
  variacao: string;
  precoCentavos: number;
  /** Preço normal, quando a peça está em promoção. */
  precoAntesCentavos: number | null;
}
export interface OpcoesEtiqueta {
  mostrarPreco: boolean;
  /** Nome da loja no alto, ou null. */
  loja: string | null;
}

/** Um ponto da impressora térmica comum (203 dpi). Barra em múltiplo inteiro de ponto não sai borrada. */
const PONTO_MM = 0.125;
const PONTOS_POR_MODULO = [4, 3, 2];
/** Área branca que o leitor exige de cada lado, em módulos. */
const SILENCIO = 11;
const ALTURA_MINIMA_BARRAS_MM = 5;
const CSS_FONTE = "font-family: Arial, 'Liberation Sans', sans-serif;";

const ean8Valido = (codigo: string) =>
  /^\d{8}$/.test(codigo) && digitoEan13(`00000${codigo.slice(0, 7)}`) === Number(codigo[7]);

/** Larguras alternadas de barra e espaço, em módulos, começando por barra. */
export function larguras(codigo: string): number[] {
  const bcid = ean13Valido(codigo) ? 'ean13' : ean8Valido(codigo) ? 'ean8' : 'code128';
  const [simbolo] = bwipjs.raw({ bcid, text: codigo }) as { sbs?: number[] }[];
  if (!simbolo?.sbs) throw new Error(`Código de barras sem desenho: ${codigo}`);
  return simbolo.sbs;
}

/** Desenha só as barras, já na medida final em milímetros. */
function desenharBarras(codigo: string, espacoMm: number, alturaMm: number): string {
  const partes = larguras(codigo);
  const modulos = partes.reduce((a, b) => a + b, 0);
  const pontos = PONTOS_POR_MODULO.find((p) => (modulos + 2 * SILENCIO) * p * PONTO_MM <= espacoMm);
  if (pontos === undefined) {
    throw new ErroNegocio(
      `O código "${codigo}" não cabe nesta etiqueta sem ficar ilegível para o leitor. Escolha uma etiqueta mais larga.`,
      'validacao',
      'modeloId',
    );
  }
  let x = 0;
  const barras = partes
    .map((largura, i) => {
      const barra = i % 2 === 0 ? `M${x} 0h${largura}v1h-${largura}z` : '';
      x += largura;
      return barra;
    })
    .join('');
  return `<svg viewBox="0 0 ${modulos} 1" preserveAspectRatio="none" shape-rendering="crispEdges" style="width:${modulos * pontos * PONTO_MM}mm;height:${alturaMm}mm"><path d="${barras}"/></svg>`;
}

function desenharEtiqueta(d: DadosEtiqueta, m: ModeloEtiqueta, o: OpcoesEtiqueta): string {
  const margem = Math.min(1.5, m.alturaMm * 0.05);
  const letra = Math.min(3.4, Math.max(1.9, m.alturaMm / 11));
  const linhasNome = m.alturaMm >= 28 ? 2 : 1;
  const partes: string[] = [];
  let usado = 2 * margem;
  const linha = (classe: string, tamanho: number, html: string, linhas = 1) => {
    const altura = tamanho * 1.15 * linhas;
    usado += altura;
    partes.push(`<div class="${classe}" style="font-size:${tamanho.toFixed(2)}mm;line-height:1.15;height:${altura.toFixed(2)}mm">${html}</div>`);
  };
  if (o.loja) linha('loja', letra * 0.85, escaparHtml(o.loja));
  linha('nome', letra, escaparHtml(d.produto), linhasNome);
  if (d.variacao || o.mostrarPreco) {
    const antes =
      o.mostrarPreco && d.precoAntesCentavos !== null ? `<s>${escaparHtml(formatarDinheiro(d.precoAntesCentavos))}</s> ` : '';
    const preco = o.mostrarPreco ? `<span class="preco">${antes}<b>${escaparHtml(formatarDinheiro(d.precoCentavos))}</b></span>` : '';
    linha('meio', letra * 1.2, `<b class="variacao">${escaparHtml(d.variacao)}</b>${preco}`);
  }
  const numero = letra * 0.9;
  const barras = m.alturaMm - usado - numero * 1.15 - 0.6;
  if (barras < ALTURA_MINIMA_BARRAS_MM) {
    throw new ErroNegocio('Esta etiqueta é baixa demais para o código de barras. Use uma mais alta ou tire o nome da loja.', 'validacao', 'modeloId');
  }
  partes.push(`<div class="barras">${desenharBarras(d.codigo, m.larguraMm, Math.min(barras, 18))}</div>`);
  linha('numero', numero, escaparHtml(d.codigo));
  return `<div class="dentro" style="padding:${margem.toFixed(2)}mm 0">${partes.join('')}</div>`;
}

/** Medidas da página do PDF: na térmica, uma fileira do rolo; na folha, A4 inteira. */
export function medidasDaPagina(m: ModeloEtiqueta): { larguraMm: number; alturaMm: number } {
  if (m.tipo === 'folha') return { larguraMm: 210, alturaMm: 297 };
  return {
    larguraMm: 2 * m.margemEsquerdaMm + m.colunas * m.larguraMm + (m.colunas - 1) * m.espacoHorizontalMm,
    alturaMm: m.alturaMm + m.margemSuperiorMm,
  };
}

export function montarHtml(
  etiquetas: readonly DadosEtiqueta[],
  modelo: ModeloEtiqueta,
  opcoes: OpcoesEtiqueta & { posicaoInicial: number },
): { html: string; folhas: number } {
  const porPagina = modelo.colunas * (modelo.tipo === 'folha' ? modelo.linhas : 1);
  const pular = modelo.tipo === 'folha' ? opcoes.posicaoInicial - 1 : 0;
  const pagina = medidasDaPagina(modelo);
  const desenhos = new Map<string, string>();
  const paginas: string[] = [];
  etiquetas.forEach((e, i) => {
    const lugar = i + pular;
    const folha = Math.floor(lugar / porPagina);
    const posicao = lugar % porPagina;
    const esquerda = modelo.margemEsquerdaMm + (posicao % modelo.colunas) * (modelo.larguraMm + modelo.espacoHorizontalMm);
    const topo = modelo.margemSuperiorMm + Math.floor(posicao / modelo.colunas) * (modelo.alturaMm + modelo.espacoVerticalMm);
    const chave = JSON.stringify(e);
    const desenho = desenhos.get(chave) ?? desenharEtiqueta(e, modelo, opcoes);
    desenhos.set(chave, desenho);
    paginas[folha] = `${paginas[folha] ?? ''}<div class="etiqueta" style="left:${esquerda.toFixed(3)}mm;top:${topo.toFixed(3)}mm">${desenho}</div>`;
  });
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Etiquetas</title><style>
* { box-sizing: border-box; margin: 0; padding: 0; }
body { ${CSS_FONTE} color: #000; background: #fff; }
/* Um fio mais baixa que a página, para o arredondamento não criar folha em branco. */
.pagina { position: relative; width: ${pagina.larguraMm}mm; height: ${(pagina.alturaMm - 0.3).toFixed(2)}mm; overflow: hidden; break-after: page; }
.pagina:last-child { break-after: auto; }
.etiqueta { position: absolute; width: ${modelo.larguraMm}mm; height: ${modelo.alturaMm}mm; overflow: hidden; }
.dentro { height: 100%; }
.loja, .nome, .meio, .numero { overflow: hidden; padding: 0 1.5mm; }
.loja, .nome, .numero { text-align: center; }
.loja, .meio { white-space: nowrap; }
.nome { overflow-wrap: anywhere; }
.meio { display: flex; justify-content: center; gap: 2mm; }
.variacao { overflow: hidden; text-overflow: ellipsis; }
.preco { flex: none; }
.preco s { font-size: 0.75em; }
.barras { text-align: center; padding-top: 0.4mm; font-size: 0; }
.numero { letter-spacing: 0.1em; }
</style></head><body>${paginas.map((p) => `<div class="pagina">${p}</div>`).join('')}</body></html>`;
  return { html, folhas: paginas.length };
}
