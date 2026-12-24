import { mkdir, readdir, stat, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { formatarDia, formatarMomento } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import { FORMAS_PAGAMENTO, TIPOS_LANCAMENTO } from '../../../compartilhado/dominio';
import { lerTodasConfig } from '../../../principal/nucleo/configuracoes';
import type { Contexto, ContextoOperacao } from '../../../principal/nucleo/contexto';
import { escaparHtml } from '../../../principal/plataforma';
import type { CaixaDetalhe, DevolucaoDetalhe, FormatoPapel, PagamentoFeito, VendaDetalhe } from '../contrato';

/** Um documento é uma lista de linhas. A mesma lista serve para a impressora de cupom e para a folha A4. */
export type Linha =
  | { texto: string; estilo?: 'titulo' | 'centro' | 'fraco' | 'aviso' }
  | { esquerda: string; direita: string; forte?: boolean }
  | 'traco'
  | 'assinatura';

const LARGURA_CUPOM_MM = 80;
/** Letras que cabem numa linha do cupom, contando por baixo: sobra papel, mas nada é cortado. */
const LETRAS_POR_LINHA = 36;
const ALTURA_LINHA_MM = 4.8;

export function alturaDoCupom(linhas: readonly Linha[]): number {
  const altura = linhas.reduce((total, l) => {
    if (l === 'traco') return total + 4;
    if (l === 'assinatura') return total + 20;
    const texto = 'texto' in l ? l.texto : `${l.esquerda}  ${l.direita}`;
    const quebras = texto.split('\n').reduce((s, parte) => s + Math.max(1, Math.ceil(parte.length / LETRAS_POR_LINHA)), 0);
    return total + quebras * ALTURA_LINHA_MM * ('texto' in l && l.estilo === 'titulo' ? 1.5 : 1);
  }, 0);
  return Math.max(80, Math.ceil(altura + 14));
}

const CSS_COMUM = `
  * { box-sizing: border-box; } body { margin: 0; color: #000; font-family: 'Segoe UI', Arial, sans-serif; }
  p { margin: 0; white-space: pre-line; overflow-wrap: anywhere; } .titulo { font-weight: 700; font-size: 1.25em; text-align: center; }
  .centro { text-align: center; } .aviso { text-align: center; font-weight: 700; }
  .par { display: flex; justify-content: space-between; gap: 3mm; } .par span:last-child { white-space: nowrap; }
  .forte { font-weight: 700; } hr { border: 0; border-top: 1px dashed #000; }
  .assinatura { text-align: center; border-top: 1px solid #000; }`;
const CSS: Record<FormatoPapel, string> = {
  cupom: `body { padding: 3mm 4mm; font-size: 10pt; line-height: 4.6mm; } hr { margin: 1.5mm 0; } .assinatura { margin: 14mm 4mm 0; }`,
  a4: `body { max-width: 150mm; margin: 0 auto; font-size: 11.5pt; line-height: 1.5; } hr { margin: 3mm 0; }
    .fraco { color: #444; } .assinatura { margin: 20mm 15mm 0; }`,
};

export function montarHtml(titulo: string, linhas: readonly Linha[], formato: FormatoPapel): string {
  const corpo = linhas.map((l) => {
    if (l === 'traco') return '<hr>';
    if (l === 'assinatura') return '<p class="assinatura">Assinatura do cliente</p>';
    if ('texto' in l) return `<p class="${l.estilo ?? ''}">${escaparHtml(l.texto)}</p>`;
    return `<p class="par${l.forte ? ' forte' : ''}"><span>${escaparHtml(l.esquerda)}</span><span>${escaparHtml(l.direita)}</span></p>`;
  });
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${escaparHtml(titulo)}</title>
    <style>${CSS_COMUM}${CSS[formato]}</style></head><body>${corpo.join('\n')}</body></html>`;
}

const UM_DIA_MS = 24 * 60 * 60 * 1000;

/** Gera o PDF numa pasta temporária e abre no leitor do computador, sem perguntar onde salvar. */
export async function abrirDocumento(
  ctx: ContextoOperacao,
  nome: string,
  linhas: readonly Linha[],
  formato: FormatoPapel,
): Promise<null> {
  const html = montarHtml(nome, linhas, formato);
  const papel = formato === 'cupom' ? { larguraMm: LARGURA_CUPOM_MM, alturaMm: alturaDoCupom(linhas) } : {};
  const pdf = await ctx.plataforma.gerarPdf(html, papel);
  const pasta = join(tmpdir(), 'estoque-loja-comprovantes');
  await mkdir(pasta, { recursive: true });
  await apagarAntigos(pasta);
  // Nome novo a cada vez: alguns leitores de PDF prendem o arquivo aberto.
  const caminho = join(pasta, `${nome}-${Date.now()}.pdf`);
  await writeFile(caminho, pdf);
  await ctx.plataforma.abrirArquivo(caminho);
  return null;
}

async function apagarAntigos(pasta: string): Promise<void> {
  for (const nome of await readdir(pasta)) {
    const caminho = join(pasta, nome);
    try {
      if (Date.now() - (await stat(caminho)).mtimeMs > UM_DIA_MS) await unlink(caminho);
    } catch {
      // Ainda aberto no leitor de PDF: fica para a próxima vez.
    }
  }
}

function cabecalho(ctx: Contexto): Linha[] {
  const loja = lerTodasConfig(ctx);
  const linhas: Linha[] = [{ texto: loja['loja.nome'], estilo: 'titulo' }];
  for (const texto of [loja['loja.documento'], loja['loja.endereco'], loja['loja.telefone']]) {
    if (texto.trim()) linhas.push({ texto, estilo: 'centro' });
  }
  return [...linhas, 'traco'];
}

const SEM_VALOR_FISCAL: Linha = { texto: 'NÃO É DOCUMENTO FISCAL', estilo: 'aviso' };

function rodape(ctx: Contexto, prazoDeTroca: boolean): Linha[] {
  const loja = lerTodasConfig(ctx);
  const linhas: Linha[] = ['traco'];
  if (prazoDeTroca && loja['vendas.prazo_troca_dias'] > 0) {
    linhas.push({ texto: `Trocas em até ${loja['vendas.prazo_troca_dias']} dias, com este comprovante.`, estilo: 'centro' });
  }
  if (loja['loja.mensagem_comprovante'].trim()) linhas.push({ texto: loja['loja.mensagem_comprovante'], estilo: 'centro' });
  return [...linhas, SEM_VALOR_FISCAL];
}

const negativo = (centavos: number) => `- ${formatarDinheiro(centavos)}`;

function linhasDosItens(venda: VendaDetalhe): Linha[] {
  return venda.itens.flatMap((i): Linha[] => [
    { texto: i.descricao },
    {
      esquerda: `   ${i.quantidade} x ${formatarDinheiro(i.precoUnitarioCentavos)}`,
      direita: formatarDinheiro(i.quantidade * i.precoUnitarioCentavos),
    },
    ...(i.descontoCentavos > 0 ? [{ esquerda: '   Desconto', direita: negativo(i.descontoCentavos) }] : []),
  ]);
}

function linhasDosPagamentos(venda: VendaDetalhe): Linha[] {
  const rotulo = (p: PagamentoFeito) =>
    FORMAS_PAGAMENTO[p.forma].rotulo + (p.parcelasCartao > 1 ? ` em ${p.parcelasCartao}x` : '');
  return [
    ...venda.pagamentos.map((p) => ({ esquerda: rotulo(p), direita: formatarDinheiro(p.valorCentavos) })),
    ...(venda.trocoCentavos > 0
      ? [
          {
            esquerda: 'Dinheiro entregue',
            direita: formatarDinheiro(venda.pagamentos.reduce((s, p) => s + (p.entregueCentavos ?? 0), 0)),
          },
          { esquerda: 'Troco', direita: formatarDinheiro(venda.trocoCentavos), forte: true },
        ]
      : []),
  ];
}

function linhasDoFiado(venda: VendaDetalhe): Linha[] {
  if (venda.parcelas.length === 0) return [];
  return [
    'traco',
    { texto: 'Parcelas do fiado', estilo: 'centro' },
    ...venda.parcelas.map((p) => ({
      esquerda: `${p.numero}ª em ${formatarDia(p.vencimento)}`,
      direita: formatarDinheiro(p.valorCentavos),
    })),
    'assinatura',
  ];
}

export function comprovanteDaVenda(ctx: Contexto, venda: VendaDetalhe): Linha[] {
  const cancelada = venda.situacao === 'cancelada';
  return [
    ...cabecalho(ctx),
    { texto: `Comprovante de venda nº ${venda.id}`, estilo: 'aviso' },
    { texto: formatarMomento(venda.criadoEm), estilo: 'centro' },
    ...(cancelada ? [{ texto: `VENDA CANCELADA em ${formatarMomento(venda.canceladaEm ?? '')}`, estilo: 'aviso' } as const] : []),
    ...(venda.clienteNome ? [{ texto: `Cliente: ${venda.clienteNome}` }] : []),
    ...(venda.vendedorNome ? [{ texto: `Vendedor: ${venda.vendedorNome}` }] : []),
    'traco',
    ...linhasDosItens(venda),
    'traco',
    ...(venda.descontoCentavos > 0
      ? [
          { esquerda: 'Subtotal', direita: formatarDinheiro(venda.subtotalCentavos) },
          { esquerda: 'Desconto', direita: negativo(venda.descontoCentavos) },
        ]
      : []),
    { esquerda: 'TOTAL', direita: formatarDinheiro(venda.totalCentavos), forte: true },
    ...linhasDosPagamentos(venda),
    ...(cancelada ? [] : linhasDoFiado(venda)),
    ...rodape(ctx, !cancelada),
  ];
}

export function comprovanteDaTroca(ctx: Contexto, d: DevolucaoDetalhe): Linha[] {
  const destino = (rotulo: string, valor: number): Linha[] =>
    valor > 0 ? [{ esquerda: rotulo, direita: formatarDinheiro(valor), forte: true }] : [];
  return [
    ...cabecalho(ctx),
    { texto: `${d.vendaNova ? 'Comprovante de troca' : 'Comprovante de devolução'} nº ${d.id}`, estilo: 'aviso' },
    { texto: formatarMomento(d.criadoEm), estilo: 'centro' },
    ...(d.situacao === 'cancelada' ? [{ texto: 'CANCELADA', estilo: 'aviso' } as const] : []),
    ...(d.clienteNome ? [{ texto: `Cliente: ${d.clienteNome}` }] : []),
    ...(d.vendaId ? [{ texto: `Venda original: nº ${d.vendaId}` }] : []),
    'traco',
    { texto: 'Peças que voltaram', estilo: 'centro' },
    ...d.itens.map((i) => ({ esquerda: `${i.quantidade} x ${i.descricao}`, direita: formatarDinheiro(i.totalCentavos) })),
    { esquerda: 'Valor devolvido', direita: formatarDinheiro(d.totalCentavos), forte: true },
    ...(d.vendaNova
      ? ([
          'traco',
          { texto: `Peças novas (venda nº ${d.vendaNova.id})`, estilo: 'centro' },
          ...linhasDosItens(d.vendaNova),
          { esquerda: 'Total das peças novas', direita: formatarDinheiro(d.vendaNova.totalCentavos), forte: true },
          ...linhasDosPagamentos(d.vendaNova),
          ...linhasDoFiado(d.vendaNova),
        ] satisfies Linha[])
      : []),
    ...(d.totalCentavos > d.abatidoVendaCentavos ? (['traco'] satisfies Linha[]) : []),
    ...destino('Abatido do fiado', d.abatidoFiadoCentavos),
    ...destino('Não tinha sido pago', d.naoPagoCentavos),
    ...destino('Crédito na loja', d.creditoCentavos),
    ...destino(
      `Devolvido em ${d.reembolsoForma ? FORMAS_PAGAMENTO[d.reembolsoForma].rotulo.toLowerCase() : 'dinheiro'}`,
      d.reembolsadoCentavos,
    ),
    ...rodape(ctx, d.vendaNova !== null),
  ];
}

export function resumoDoCaixa(ctx: Contexto, caixa: CaixaDetalhe): Linha[] {
  const valor = formatarDinheiro;
  const extras = caixa.lancamentos.filter((l) => l.tipo === 'sangria' || l.tipo === 'suprimento').reverse();
  return [
    ...cabecalho(ctx),
    { texto: `Resumo do caixa nº ${caixa.id}`, estilo: 'aviso' },
    { esquerda: 'Aberto em', direita: formatarMomento(caixa.abertoEm) },
    { esquerda: 'Fechado em', direita: caixa.fechadoEm ? formatarMomento(caixa.fechadoEm) : 'ainda aberto' },
    { esquerda: 'Troco inicial', direita: valor(caixa.trocoInicialCentavos) },
    { esquerda: 'Vendas feitas', direita: String(caixa.vendas) },
    'traco',
    { texto: 'Movimento', estilo: 'centro' },
    ...(caixa.porTipo.length === 0 ? [{ texto: 'Nenhum movimento.' }] : []),
    ...caixa.porTipo.map((t) => ({
      esquerda: `${TIPOS_LANCAMENTO[t.tipo]} - ${FORMAS_PAGAMENTO[t.forma].rotulo} (${t.quantidade})`,
      direita: valor(t.valorCentavos),
    })),
    ...(caixa.fiadoCentavos > 0 ? [{ esquerda: 'Vendido no fiado (fora do caixa)', direita: valor(caixa.fiadoCentavos) }] : []),
    ...(caixa.creditoLojaCentavos > 0
      ? [{ esquerda: 'Pago com crédito da loja (fora do caixa)', direita: valor(caixa.creditoLojaCentavos) }]
      : []),
    'traco',
    { texto: 'Conferência', estilo: 'centro' },
    ...caixa.formas.flatMap((f): Linha[] => [
      { esquerda: FORMAS_PAGAMENTO[f.forma].rotulo, direita: `sistema ${valor(f.esperadoCentavos)}`, forte: true },
      ...(f.contadoCentavos === null
        ? []
        : [
            { esquerda: '   Contado', direita: valor(f.contadoCentavos) },
            { esquerda: '   Diferença', direita: valor(f.contadoCentavos - f.esperadoCentavos) },
          ]),
    ]),
    ...(caixa.diferencaCentavos === null
      ? []
      : caixa.diferencas.length === 0
        ? [{ texto: 'O caixa bateu.' }]
        : caixa.diferencas.map((d) => ({
            esquerda: `Não bateu: ${FORMAS_PAGAMENTO[d.forma].rotulo}`,
            direita: `${d.centavos < 0 ? 'faltam' : 'sobram'} ${valor(Math.abs(d.centavos))}`,
            forte: true,
          }))),
    ...(extras.length > 0 ? (['traco', { texto: 'Retiradas e reforços', estilo: 'centro' }] satisfies Linha[]) : []),
    ...extras.map((l) => ({ esquerda: `${l.criadoEm.slice(11, 16)} ${l.descricao}`, direita: valor(l.valorCentavos) })),
    ...(caixa.observacao ? (['traco', { texto: `Observação: ${caixa.observacao}` }] satisfies Linha[]) : []),
    'traco',
    SEM_VALOR_FISCAL,
  ];
}
