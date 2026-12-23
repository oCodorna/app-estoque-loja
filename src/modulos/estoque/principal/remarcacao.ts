import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import type { Contexto } from '../../../principal/nucleo/contexto';
import { ErroNegocio } from '../../../principal/nucleo/erros';
import { arredondarPreco } from '../calculos';
import type { LinhaRemarcacao, PedidoRemarcacao, PrecoConferido } from '../contrato';

interface Produto {
  id: number;
  nome: string;
  referencia: string | null;
  preco: number;
  promocional: number | null;
  custo: number;
  /** Menor preço de tabela entre os tamanhos. */
  menorTabela: number;
  comPrecoProprio: number;
}

function aplicarRegra(preco: number, p: PedidoRemarcacao): number {
  const { regra } = p;
  if (regra.tipo === 'encerrar') return preco;
  if (regra.tipo === 'preco_fixo') return regra.centavos;
  const sinal = regra.sentido === 'desconto' ? -1 : 1;
  const mudanca = regra.tipo === 'valor' ? regra.centavos : Math.round((preco * regra.pontos) / 10000);
  const novo = preco + sinal * mudanca;
  return novo <= 0 ? 0 : arredondarPreco(novo, p.arredondamento);
}

function conferirPedido(p: PedidoRemarcacao): void {
  if (p.produtoIds.length === 0) throw new ErroNegocio('Marque pelo menos um produto.', 'validacao', 'produtoIds');
  if ('sentido' in p.regra && p.regra.sentido === 'aumento' && p.modo === 'promocao') {
    throw new ErroNegocio('Promoção só pode baixar o preço. Para aumentar, escolha mudar o preço de vez.', 'validacao', 'modo');
  }
  if (p.regra.tipo === 'percentual' && p.regra.sentido === 'desconto' && p.regra.pontos >= 10000) {
    throw new ErroNegocio('O desconto precisa ser menor que 100%.', 'validacao', 'valor');
  }
}

function calcular(p: PedidoRemarcacao, x: Produto): { novo: number | null; aviso: string | null } {
  const atual = x.promocional ?? x.preco;
  if (p.regra.tipo === 'encerrar') {
    return x.promocional === null ? { novo: null, aviso: 'Não está em promoção.' } : { novo: x.preco, aviso: null };
  }
  const novo = aplicarRegra(x.preco, p);
  if (novo <= 0 || aplicarRegra(x.menorTabela, p) <= 0) return { novo: null, aviso: 'O desconto é maior que o preço.' };
  if (p.modo === 'promocao') {
    if (novo >= x.menorTabela) {
      const aviso = x.comPrecoProprio
        ? `Tem tamanho que já custa ${formatarDinheiro(x.menorTabela)}: a promoção não baixaria o preço dele.`
        : 'O preço novo não é menor que o preço normal.';
      return { novo: null, aviso };
    }
    if (novo === x.promocional) return { novo: null, aviso: 'Já está com este preço.' };
  } else if (novo === x.preco && x.promocional === null) {
    return { novo: null, aviso: 'Já está com este preço.' };
  }
  const avisos = [];
  if (novo < x.custo) avisos.push(`Abaixo do custo (${formatarDinheiro(x.custo)}).`);
  if (p.modo === 'definitivo' && x.promocional !== null) avisos.push('A promoção atual termina.');
  if (x.comPrecoProprio) {
    avisos.push(p.modo === 'promocao' || p.regra.tipo === 'preco_fixo' ? 'Todos os tamanhos ficam com este preço.' : 'Tamanhos com preço próprio mudam na mesma regra.');
  }
  if (p.modo === 'promocao' && novo > atual) avisos.push('Mais caro que a promoção de agora.');
  return { novo, aviso: avisos.join(' ') || null };
}

export function previaRemarcacao(ctx: Contexto, p: PedidoRemarcacao): LinhaRemarcacao[] {
  conferirPedido(p);
  return ctx.banco
    .todos<Produto>(
      `SELECT p.id, p.nome, p.referencia, p.preco_centavos AS preco, p.preco_promocional_centavos AS promocional,
         MAX(v.custo_centavos) AS custo, MIN(v.preco_tabela_centavos) AS menorTabela,
         SUM(v.preco_tabela_centavos <> p.preco_centavos) AS comPrecoProprio
       FROM produtos p JOIN v_variacoes v ON v.produto_id = p.id AND v.ativo
       WHERE p.id IN (SELECT value FROM json_each(?)) GROUP BY p.id ORDER BY normalizar(p.nome), p.id`,
      [JSON.stringify(p.produtoIds)],
    )
    .map((x) => {
      const { novo, aviso } = calcular(p, x);
      return {
        produtoId: x.id,
        nome: x.nome,
        referencia: x.referencia,
        custoCentavos: x.custo,
        precoTabelaCentavos: x.preco,
        precoAtualCentavos: x.promocional ?? x.preco,
        precoNovoCentavos: novo,
        aviso,
      };
    });
}

export function aplicarRemarcacao(ctx: Contexto, p: PedidoRemarcacao & { conferidos: PrecoConferido[] }): number {
  return ctx.banco.transacao(() => {
    const mudam = previaRemarcacao(ctx, p).flatMap((l) =>
      l.precoNovoCentavos === null ? [] : [{ ...l, precoNovoCentavos: l.precoNovoCentavos }],
    );
    if (mudam.length === 0) throw new ErroNegocio('Nenhum preço muda com essa regra.', 'validacao', 'valor');
    const vistos = new Map(p.conferidos.map((c) => [c.produtoId, c]));
    const igual = mudam.every((l) => {
      const visto = vistos.get(l.produtoId);
      return visto?.precoAtualCentavos === l.precoAtualCentavos && visto.precoNovoCentavos === l.precoNovoCentavos;
    });
    if (!igual || vistos.size !== mudam.length) {
      throw new ErroNegocio('Algum preço mudou depois da prévia. Confira a prévia de novo antes de aplicar.', 'conflito');
    }
    for (const l of mudam) {
      if (p.regra.tipo === 'encerrar') {
        ctx.banco.executar('UPDATE produtos SET preco_promocional_centavos = NULL, atualizado_em = ? WHERE id = ?', [ctx.agora(), l.produtoId]);
      } else if (p.modo === 'promocao') {
        ctx.banco.executar('UPDATE produtos SET preco_promocional_centavos = ?, atualizado_em = ? WHERE id = ?', [
          l.precoNovoCentavos,
          ctx.agora(),
          l.produtoId,
        ]);
      } else {
        ctx.banco.executar(
          'UPDATE produtos SET preco_centavos = ?, preco_promocional_centavos = NULL, atualizado_em = ? WHERE id = ?',
          [l.precoNovoCentavos, ctx.agora(), l.produtoId],
        );
        for (const v of ctx.banco.todos<{ id: number; preco: number }>(
          'SELECT id, preco_centavos AS preco FROM variacoes WHERE produto_id = ? AND preco_centavos IS NOT NULL',
          [l.produtoId],
        )) {
          const novo = p.regra.tipo === 'preco_fixo' ? null : aplicarRegra(v.preco, p) || null;
          ctx.banco.executar('UPDATE variacoes SET preco_centavos = ? WHERE id = ?', [novo, v.id]);
        }
      }
    }
    return mudam.length;
  });
}
