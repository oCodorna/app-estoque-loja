import { createHash } from 'node:crypto';
import type { Contexto } from '../../../principal/nucleo/contexto';
import { ErroNegocio } from '../../../principal/nucleo/erros';

/**
 * Grava uma vez só por pedido: a repetição igual devolve o resultado guardado; com outro conteúdo, é recusada, para
 * a pessoa não achar que a mudança foi gravada. Tudo na mesma transação: se der erro, o pedido pode ser repetido.
 */
export function umaVez<S>(ctx: Contexto, operacao: string, dados: { pedido: string }, gravar: () => S): S {
  const { pedido, ...resto } = dados;
  const chave = `${operacao}:${pedido}`;
  const conteudo = createHash('sha256').update(JSON.stringify(resto)).digest('hex');
  return ctx.banco.transacao(() => {
    const feito = ctx.banco.um<{ resultado: string; conteudo: string | null }>(
      'SELECT resultado, conteudo FROM rotinas_pedidos WHERE chave = ?',
      [chave],
    );
    if (feito) {
      if (feito.conteudo !== null && feito.conteudo !== conteudo) {
        throw new ErroNegocio(
          'Isto já foi gravado antes, com outros dados, e a mudança de agora não entrou. Cancele, confira na lista o que ficou gravado e comece de novo.',
          'conflito',
        );
      }
      return JSON.parse(feito.resultado) as S;
    }
    const resultado = gravar();
    ctx.banco.executar('INSERT INTO rotinas_pedidos (chave, resultado, conteudo, criado_em) VALUES (?, ?, ?, ?)', [
      chave,
      JSON.stringify(resultado),
      conteudo,
      ctx.agora(),
    ]);
    return resultado;
  });
}
