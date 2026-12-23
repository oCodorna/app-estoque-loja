import { createHash } from 'node:crypto';
import { caixaAberto, esperadoNoCaixa } from '../../../principal/nucleo/caixa';
import type { Contexto } from '../../../principal/nucleo/contexto';
import { ErroNegocio } from '../../../principal/nucleo/erros';
import type { CodigoErro } from '../../../compartilhado/resultado';
import { PREFIXO_CONFIRMAR, type Confirmacao } from '../contrato';

/** Recusa até a pessoa confirmar. A tela reconhece o campo, pergunta e manda de novo. */
export function exigirConfirmacao(
  confirmacoes: readonly Confirmacao[] | undefined,
  nome: Confirmacao,
  mensagem: string,
  codigo: CodigoErro = 'conflito',
): void {
  if (!confirmacoes?.includes(nome)) throw new ErroNegocio(mensagem, codigo, `${PREFIXO_CONFIRMAR}${nome}`);
}

/** Roda uma vez por chave. Repetição com o mesmo conteúdo devolve o resultado guardado. */
export function umaVezPorChave<T>(ctx: Contexto, chave: string, conteudo: unknown, fazer: () => T): T {
  const resumo = createHash('sha256').update(JSON.stringify(conteudo)).digest('hex');
  return ctx.banco.transacao(() => {
    const antes = ctx.banco.um<{ conteudo: string; resultado: string }>(
      'SELECT conteudo, resultado FROM vendas_chaves WHERE chave = ?',
      [chave],
    );
    if (antes) {
      if (antes.conteudo === resumo) return JSON.parse(antes.resultado) as T;
      throw new ErroNegocio(
        'A operação anterior desta tela já foi gravada. Confira em Vendas feitas antes de repetir e limpe a tela para começar outra.',
        'conflito',
      );
    }
    const resultado = fazer();
    ctx.banco.executar('INSERT INTO vendas_chaves (chave, conteudo, resultado, criado_em) VALUES (?, ?, ?, ?)', [
      chave,
      resumo,
      JSON.stringify(resultado),
      ctx.agora(),
    ]);
    return resultado;
  });
}

/** Não deixa devolver mais dinheiro do que há na gaveta. */
export function semFaltarDinheiro<T>(ctx: Contexto, fazer: () => T): T {
  const dinheiro = () => {
    const caixa = caixaAberto(ctx);
    return caixa ? (esperadoNoCaixa(ctx, caixa.id).dinheiro ?? 0) : 0;
  };
  return ctx.banco.transacao(() => {
    const antes = dinheiro();
    const resultado = fazer();
    const depois = dinheiro();
    if (depois < 0 && depois < antes) {
      throw new ErroNegocio(
        'Não há dinheiro suficiente no caixa para devolver esse valor. Faça um suprimento em Caixa do dia e tente de novo.',
        'conflito',
      );
    }
    return resultado;
  });
}

/** Condição de busca: todas as palavras, em qualquer ordem, sem ligar para acento. */
export function condicaoDePalavras(palavras: readonly string[], campo: string): { sql: string; parametros: string[] } {
  return {
    sql: palavras.map(() => `${campo} LIKE ? ESCAPE '\\'`).join(' AND ') || '1 = 1',
    parametros: palavras.map((p) => `%${p.replace(/[\\%_]/g, '\\$&')}%`),
  };
}
