import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import { lerConfig } from '../../../principal/nucleo/configuracoes';
import { hoje, type Contexto } from '../../../principal/nucleo/contexto';
import { dividaDoCliente } from '../../../principal/nucleo/crediario';
import { ErroNegocio } from '../../../principal/nucleo/erros';
import { registrarVenda, type NovaVenda, type VendaRegistrada } from '../../../principal/nucleo/vendas';
import type { Peca } from '../../comum/contrato';
import type { Confirmacao, GradeProduto, NovaVendaTela, VendaFeita } from '../contrato';
import { exigirConfirmacao, umaVezPorChave } from './regras';

const COLUNAS_PECA = `
  variacao_id AS variacaoId, produto_id AS produtoId, codigo_barras AS codigoBarras, referencia, descricao,
  produto_nome AS produtoNome, tamanho_id AS tamanhoId, tamanho_nome AS tamanhoNome, cor_id AS corId,
  cor_nome AS corNome, custo_centavos AS custoCentavos, preco_centavos AS precoCentavos,
  preco_tabela_centavos AS precoTabelaCentavos, disponivel, condicional`;

export function gradeDoProduto(ctx: Contexto, produtoId: number): GradeProduto {
  const pecas = ctx.banco.todos<Peca>(
    `SELECT ${COLUNAS_PECA} FROM v_variacoes WHERE produto_id = ? AND ativo ORDER BY cor_id, tamanho_ordem`,
    [produtoId],
  );
  const primeira = pecas[0];
  if (!primeira) throw new ErroNegocio('Este modelo não tem peças à venda.', 'nao_encontrado');
  return {
    produtoNome: primeira.produtoNome,
    pecas,
    tamanhos: ctx.banco.todos(
      `SELECT DISTINCT t.id, t.nome FROM variacoes v JOIN tamanhos t ON t.id = v.tamanho_id
       WHERE v.produto_id = ? AND v.ativo = 1 ORDER BY t.ordem, t.id`,
      [produtoId],
    ),
    cores: ctx.banco.todos(
      `SELECT DISTINCT c.id, c.nome, c.hex FROM variacoes v JOIN cores c ON c.id = v.cor_id
       WHERE v.produto_id = ? AND v.ativo = 1 ORDER BY c.id`,
      [produtoId],
    ),
  };
}

export function conferirPecas(ctx: Contexto, variacaoIds: readonly number[]): Peca[] {
  if (variacaoIds.length === 0) return [];
  return ctx.banco.todos<Peca>(
    `SELECT ${COLUNAS_PECA} FROM v_variacoes WHERE ativo AND variacao_id IN (${variacaoIds.map(() => '?').join(', ')})`,
    variacaoIds,
  );
}

export interface OpcoesVenda {
  confirmacoes?: Confirmacao[];
  /** Na troca, o desconto é o valor pago sendo mantido: não pede confirmação. */
  descontoLivre?: boolean;
}

/** registrarVenda() da base com as regras do balcão: peça sem saldo, desconto alto e limite do fiado. */
export function venderNoBalcao(ctx: Contexto, venda: NovaVenda, opcoes: OpcoesVenda): VendaRegistrada {
  return ctx.banco.transacao(() => {
    const semSaldo = conferirSemSaldo(ctx, venda, opcoes.confirmacoes);
    if (!opcoes.descontoLivre) conferirDesconto(ctx, venda, opcoes.confirmacoes);
    conferirFiado(ctx, venda, opcoes.confirmacoes);
    return registrarVenda(ctx, {
      ...venda,
      observacao: [venda.observacao, semSaldo].filter(Boolean).join('\n') || null,
      // conferirFiado já pediu a confirmação, com os valores na mensagem.
      ...(venda.fiado ? { fiado: { ...venda.fiado, ignorarLimite: true } } : {}),
    });
  });
}

/** Devolve o texto que fica na venda, ou null se todas as peças tinham saldo. */
function conferirSemSaldo(ctx: Contexto, venda: NovaVenda, confirmacoes?: Confirmacao[]): string | null {
  const pedidas = new Map<number, number>();
  for (const i of venda.itens) pedidas.set(i.variacaoId, (pedidas.get(i.variacaoId) ?? 0) + i.quantidade);
  const faltas = [...pedidas].flatMap(([variacaoId, quantidade]) => {
    const peca = ctx.banco.um<{ descricao: string; disponivel: number }>(
      'SELECT descricao, disponivel FROM v_variacoes WHERE variacao_id = ?',
      [variacaoId],
    );
    if (!peca) throw new ErroNegocio('Uma das peças não existe mais no cadastro. Tire-a da venda.', 'nao_encontrado');
    if (peca.disponivel >= quantidade) return [];
    return [`"${peca.descricao}" (tem ${Math.max(0, peca.disponivel)}, pedido ${quantidade})`];
  });
  if (faltas.length === 0) return null;
  const lista = faltas.join('; ');
  if (!lerConfig(ctx, 'estoque.permitir_negativo')) {
    throw new ErroNegocio(
      `Sem estoque no sistema: ${lista}. Tire a peça da venda ou, se ela está na loja, acerte o estoque dela antes de vender.`,
      'estoque_insuficiente',
      'itens',
    );
  }
  exigirConfirmacao(
    confirmacoes,
    'sem_saldo',
    `Sem estoque no sistema: ${lista}. Se vender assim, o estoque fica negativo até ser acertado.`,
    'estoque_insuficiente',
  );
  return `Vendido sem saldo no sistema: ${lista}.`;
}

function conferirDesconto(ctx: Contexto, venda: NovaVenda, confirmacoes?: Confirmacao[]): void {
  const bruto = venda.itens.reduce((s, i) => s + (i.precoUnitarioCentavos ?? 0) * i.quantidade, 0);
  const desconto = venda.itens.reduce((s, i) => s + (i.descontoCentavos ?? 0), 0) + (venda.descontoCentavos ?? 0);
  const maximo = lerConfig(ctx, 'vendas.desconto_maximo_pontos');
  if (desconto * 10_000 <= bruto * maximo) return;
  const porcento = (pontos: number) => `${(pontos / 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
  exigirConfirmacao(
    confirmacoes,
    'desconto',
    `O desconto é de ${formatarDinheiro(desconto)} (${porcento((desconto * 10_000) / bruto)}), acima de ${porcento(maximo)} do preço das peças.`,
  );
}

function conferirFiado(ctx: Contexto, venda: NovaVenda, confirmacoes?: Confirmacao[]): void {
  const valor = venda.pagamentos.filter((p) => p.forma === 'crediario').reduce((s, p) => s + p.valorCentavos, 0);
  if (valor === 0) return;
  if (!venda.clienteId) throw new ErroNegocio('Escolha o cliente para vender fiado.', 'validacao', 'clienteId');
  if (!venda.fiado) throw new ErroNegocio('Informe as parcelas e o primeiro vencimento do fiado.', 'validacao', 'fiado');
  const maximo = Math.max(1, lerConfig(ctx, 'crediario.max_parcelas'));
  if (venda.fiado.parcelas > maximo) {
    throw new ErroNegocio(`O fiado aceita até ${maximo} parcela(s).`, 'validacao', 'fiado');
  }
  if (venda.fiado.primeiroVencimento < hoje(ctx)) {
    throw new ErroNegocio('O primeiro vencimento do fiado não pode ser antes de hoje.', 'validacao', 'fiado');
  }
  if (venda.fiado.parcelas > valor) throw new ErroNegocio('Parcelas demais para esse valor.', 'validacao', 'fiado');
  const limite = ctx.banco.valor<number | null>('SELECT limite_fiado_centavos FROM clientes WHERE id = ?', [venda.clienteId]);
  const divida = dividaDoCliente(ctx, venda.clienteId);
  if (limite != null && divida + valor > limite) {
    exigirConfirmacao(
      confirmacoes,
      'limite_fiado',
      `O cliente já deve ${formatarDinheiro(divida)}. Com esta compra passa a dever ${formatarDinheiro(divida + valor)}, e o limite dele é ${formatarDinheiro(limite)}.`,
    );
  }
}

/** Se a loja cadastrou vendedores, a venda precisa de um: é o que faz o relatório e a comissão baterem. */
export function exigirVendedor(ctx: Contexto, vendedorId: number | null | undefined): void {
  if (vendedorId) {
    if (!ctx.banco.um('SELECT 1 FROM vendedores WHERE id = ? AND ativo = 1', [vendedorId])) {
      throw new ErroNegocio('Este vendedor foi desativado. Escolha outro.', 'validacao', 'vendedorId');
    }
  } else if (ctx.banco.valor<number>('SELECT COUNT(*) FROM vendedores WHERE ativo = 1') > 0) {
    throw new ErroNegocio('Escolha o vendedor.', 'validacao', 'vendedorId');
  }
}

/** Venda feita na tela Vender. */
export function registrarVendaDaTela(ctx: Contexto, dados: NovaVendaTela): VendaFeita {
  const { chave, confirmacoes, ...conteudo } = dados;
  return umaVezPorChave(ctx, chave, conteudo, () => {
    exigirVendedor(ctx, dados.vendedorId);
    const atuais = new Map(conferirPecas(ctx, dados.itens.map((i) => i.variacaoId)).map((p) => [p.variacaoId, p]));
    for (const item of dados.itens) {
      const peca = atuais.get(item.variacaoId);
      if (!peca) {
        throw new ErroNegocio('Uma das peças foi desativada no cadastro. Tire-a da venda.', 'conflito', 'precos');
      }
      if (peca.precoCentavos !== item.precoUnitarioCentavos) {
        throw new ErroNegocio(
          `O preço de "${peca.descricao}" mudou para ${formatarDinheiro(peca.precoCentavos)}. Confira o total e receba de novo.`,
          'conflito',
          'precos',
        );
      }
    }
    return venderNoBalcao(ctx, { ...dados, fiado: dados.fiado ?? undefined }, { confirmacoes });
  });
}
