import bwipjs from 'bwip-js/node';
import { digitoEan13, ean13Valido } from '../../../compartilhado/codigo-barras';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import { ErroNegocio } from '../../../principal/nucleo/erros';
import { escaparHtml } from '../../../principal/plataforma';
import type { ModeloEtiqueta } from '../contrato';

export interface DadosEtiqueta {
  codigo: string;
  produto: string;
  /** Vazio para peça sem cor. */
  cor: string;
  /** Vazio para tamanho único. */
  tamanho: string;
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
/** Branco entre as barras e o texto de cima e de baixo. */
const FOLGA_BARRAS_MM = 0.4;
/** Abaixo disso as barras não cedem lugar para o preço ganhar uma linha só dele. */
const ALTURA_BOA_BARRAS_MM = 6;
/** Branco de cada lado do texto. */
const LADO_MM = 1.5;
/** Entre a peça e o preço, na mesma linha. */
const VAO_MM = 2;
/** Tamanho do preço antigo em relação ao novo. */
const PRECO_ANTIGO = 0.75;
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

interface Barras {
  /** Larguras em pontos da impressora, começando por barra. */
  partes: number[];
  total: number;
}

function medirBarras(codigo: string, larguraMm: number): Barras {
  const partes = larguras(codigo);
  const modulos = partes.reduce((a, b) => a + b, 0);
  const pontos = PONTOS_POR_MODULO.find((p) => (modulos + 2 * SILENCIO) * p * PONTO_MM <= larguraMm);
  if (pontos === undefined) {
    throw new ErroNegocio(
      `O código "${codigo}" não cabe nesta etiqueta sem ficar ilegível para o leitor. Escolha uma etiqueta mais larga.`,
      'validacao',
      'modeloId',
    );
  }
  return { partes: partes.map((l) => l * pontos), total: modulos * pontos };
}

const emPontos = (mm: number) => Math.round(mm / PONTO_MM);

/** Só as barras, no meio da etiqueta, em pontos inteiros a partir do canto da página. */
function desenharBarras(b: Barras, esquerdaMm: number, larguraMm: number, topoMm: number, alturaMm: number): string {
  let x = emPontos(esquerdaMm + (larguraMm - b.total * PONTO_MM) / 2);
  const altura = Math.floor(alturaMm / PONTO_MM);
  let desenho = '';
  for (const [i, largura] of b.partes.entries()) {
    if (i % 2 === 0) desenho += `M${x} ${emPontos(topoMm)}h${largura}v${altura}h-${largura}z`;
    x += largura;
  }
  return desenho;
}

/**
 * Largura de um texto em negrito, em múltiplos do tamanho da letra. Arredonda as larguras da Arial para cima: na dúvida
 * o texto vai para outra linha, em vez de sair cortado.
 */
function larguraDoTexto(texto: string): number {
  let soma = 0;
  for (const c of texto) {
    if (/[\s.,:;·'|!ijlI]/.test(c)) soma += 0.34;
    else if (/[mwMW@%]/.test(c)) soma += 0.95;
    else soma += c === c.toLowerCase() ? 0.62 : 0.78;
  }
  return soma;
}

/**
 * Cor, tamanho e preço. Se não couber tudo numa linha, o preço ganha a dele; se a etiqueta é baixa demais para duas, sai o
 * preço antigo. O tamanho e o preço nunca são cortados: em último caso a letra diminui, e só a cor ganha reticências.
 */
function linhasDaPeca(d: DadosEtiqueta, mostrarPreco: boolean, corpo: number, larguraMm: number, cabemDuas: boolean) {
  const tamanho = d.cor && d.tamanho ? ` · ${d.tamanho}` : d.tamanho;
  const peca = d.cor + tamanho;
  const htmlPeca = peca
    ? `<b class="variacao"><span class="cor">${escaparHtml(d.cor)}</span><span class="tamanho">${escaparHtml(tamanho)}</span></b>`
    : '';
  const novo = mostrarPreco ? formatarDinheiro(d.precoCentavos) : '';
  const antigo = mostrarPreco && d.precoAntesCentavos !== null ? formatarDinheiro(d.precoAntesCentavos) : '';
  const htmlPreco = (antes: string) =>
    novo && `<span class="preco">${antes && `<s>${escaparHtml(antes)}</s> `}<b>${escaparHtml(novo)}</b></span>`;
  const larguraPreco = (antes: string) => larguraDoTexto(novo) + (antes ? larguraDoTexto(antes) * PRECO_ANTIGO + larguraDoTexto(' ') : 0);
  const vao = peca && novo ? VAO_MM : 0;
  /** `fixo` é a largura do que não pode ser cortado. */
  const linha = (html: string, fixo: number, folga = 0) => ({
    html,
    letra: Math.min(corpo, fixo > 0 ? (larguraMm - folga) / fixo : corpo),
  });

  if (!peca && !novo) return [];
  if ((larguraDoTexto(peca) + larguraPreco(antigo)) * corpo + vao <= larguraMm) return [linha(htmlPeca + htmlPreco(antigo), 0)];
  if (peca && novo && cabemDuas) {
    return [linha(htmlPeca, larguraDoTexto(tamanho)), linha(htmlPreco(antigo), larguraPreco(antigo))];
  }
  const antes = peca ? '' : antigo;
  return [linha(htmlPeca + htmlPreco(antes), larguraDoTexto(tamanho) + larguraPreco(antes), vao)];
}

interface Desenho {
  html: string;
  barras: Barras;
  /** Do alto da etiqueta até as barras. */
  topoBarrasMm: number;
  alturaBarrasMm: number;
}

function desenharEtiqueta(d: DadosEtiqueta, m: ModeloEtiqueta, o: OpcoesEtiqueta): Desenho {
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
  const numero = letra * 0.9;
  const alturaDasBarras = (texto: number) => Math.min(18, m.alturaMm - texto - numero * 1.15 - 0.9);
  const corpo = letra * 1.2;
  const cabemDuas = alturaDasBarras(usado + 2 * corpo * 1.15) >= ALTURA_BOA_BARRAS_MM;
  for (const l of linhasDaPeca(d, o.mostrarPreco, corpo, m.larguraMm - 2 * LADO_MM, cabemDuas)) linha('meio', l.letra, l.html);
  const topoBarrasMm = usado - margem + FOLGA_BARRAS_MM;
  const alturaBarrasMm = alturaDasBarras(usado);
  if (alturaBarrasMm < ALTURA_MINIMA_BARRAS_MM) {
    throw new ErroNegocio('Esta etiqueta é baixa demais para o código de barras. Use uma mais alta ou tire o nome da loja.', 'validacao', 'modeloId');
  }
  // Só guarda o lugar: as barras vão no desenho da página inteira.
  partes.push(`<div style="height:${(alturaBarrasMm + 2 * FOLGA_BARRAS_MM).toFixed(2)}mm"></div>`);
  linha('numero', numero, escaparHtml(d.codigo));
  return {
    html: `<div class="dentro" style="padding:${margem.toFixed(2)}mm 0">${partes.join('')}</div>`,
    barras: medirBarras(d.codigo, m.larguraMm),
    topoBarrasMm,
    alturaBarrasMm,
  };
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
  const desenhos = new Map<string, Desenho>();
  const paginas: { html: string; barras: string }[] = [];
  etiquetas.forEach((e, i) => {
    const lugar = i + pular;
    const folha = Math.floor(lugar / porPagina);
    const posicao = lugar % porPagina;
    const esquerda = modelo.margemEsquerdaMm + (posicao % modelo.colunas) * (modelo.larguraMm + modelo.espacoHorizontalMm);
    const topo = modelo.margemSuperiorMm + Math.floor(posicao / modelo.colunas) * (modelo.alturaMm + modelo.espacoVerticalMm);
    const chave = JSON.stringify(e);
    const desenho = desenhos.get(chave) ?? desenharEtiqueta(e, modelo, opcoes);
    desenhos.set(chave, desenho);
    const destino = (paginas[folha] ??= { html: '', barras: '' });
    destino.barras += desenharBarras(desenho.barras, esquerda, modelo.larguraMm, topo + desenho.topoBarrasMm, desenho.alturaBarrasMm);
    destino.html += `<div class="etiqueta" style="left:${esquerda.toFixed(3)}mm;top:${topo.toFixed(3)}mm">${desenho.html}</div>`;
  });
  // Um desenho só, do tamanho da página. Um por etiqueta não serve: o Chromium arredonda o recorte de cada desenho para
  // pixel inteiro, e a última barra saía cortada. Aqui a borda do recorte é a da página, longe das barras.
  const altura = pagina.alturaMm - 0.3;
  const codigos = (barras: string) =>
    `<svg class="codigos" viewBox="0 0 ${pagina.larguraMm / PONTO_MM} ${altura / PONTO_MM}" preserveAspectRatio="none" shape-rendering="crispEdges" style="width:${pagina.larguraMm}mm;height:${altura.toFixed(2)}mm"><path d="${barras}"/></svg>`;
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Etiquetas</title><style>
* { box-sizing: border-box; margin: 0; padding: 0; }
body { ${CSS_FONTE} color: #000; background: #fff; }
/* Um fio mais baixa que a página, para o arredondamento não criar folha em branco. */
.pagina { position: relative; width: ${pagina.larguraMm}mm; height: ${altura.toFixed(2)}mm; overflow: hidden; break-after: page; }
.pagina:last-child { break-after: auto; }
.etiqueta { position: absolute; width: ${modelo.larguraMm}mm; height: ${modelo.alturaMm}mm; overflow: hidden; }
.dentro { height: 100%; }
.loja, .nome, .meio, .numero { overflow: hidden; padding: 0 ${LADO_MM}mm; }
.loja, .nome, .numero { text-align: center; }
.loja, .meio { white-space: nowrap; }
.nome { overflow-wrap: anywhere; }
.meio { display: flex; justify-content: center; gap: ${VAO_MM}mm; }
.variacao { display: flex; min-width: 0; }
.cor { overflow: hidden; text-overflow: ellipsis; }
.tamanho, .preco { flex: none; }
.tamanho { white-space: pre; }
.preco s { font-size: ${PRECO_ANTIGO}em; }
.codigos { position: absolute; left: 0; top: 0; }
.numero { letter-spacing: 0.1em; }
</style></head><body>${paginas.map((p) => `<div class="pagina">${p.html}${codigos(p.barras)}</div>`).join('')}</body></html>`;
  return { html, folhas: paginas.length };
}
