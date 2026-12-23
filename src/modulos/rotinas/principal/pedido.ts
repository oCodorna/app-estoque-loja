import type { Contexto } from '../../../principal/nucleo/contexto';

/** Grava uma vez só por pedido. Tudo na mesma transação: se der erro, o pedido pode ser repetido. */
export function umaVez<S>(ctx: Contexto, operacao: string, pedido: string, gravar: () => S): S {
  const chave = `${operacao}:${pedido}`;
  return ctx.banco.transacao(() => {
    const feito = ctx.banco.um<{ resultado: string }>('SELECT resultado FROM rotinas_pedidos WHERE chave = ?', [chave]);
    if (feito) return JSON.parse(feito.resultado) as S;
    const resultado = gravar();
    ctx.banco.executar('INSERT INTO rotinas_pedidos (chave, resultado, criado_em) VALUES (?, ?, ?)', [
      chave,
      JSON.stringify(resultado),
      ctx.agora(),
    ]);
    return resultado;
  });
}
