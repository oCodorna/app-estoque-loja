import { CONFIG_PADRAO, LIMITES_CONFIG, type ChaveConfig, type ConfigLoja } from '../../compartilhado/config-loja';
import type { Contexto } from './contexto';
import { ErroNegocio } from './erros';

export function lerConfig<K extends ChaveConfig>(ctx: Contexto, chave: K): ConfigLoja[K] {
  const texto = ctx.banco.um<{ valor: string }>('SELECT valor FROM configuracoes WHERE chave = ?', [chave])?.valor;
  return texto === undefined ? CONFIG_PADRAO[chave] : (JSON.parse(texto) as ConfigLoja[K]);
}

export function lerTodasConfig(ctx: Contexto): ConfigLoja {
  const chaves = Object.keys(CONFIG_PADRAO) as ChaveConfig[];
  return Object.fromEntries(chaves.map((c) => [c, lerConfig(ctx, c)])) as unknown as ConfigLoja;
}

export function gravarConfig(ctx: Contexto, valores: Partial<ConfigLoja>): void {
  ctx.banco.transacao(() => {
    for (const [chave, valor] of Object.entries(valores)) {
      const padrao = (CONFIG_PADRAO as Record<string, unknown>)[chave];
      if (padrao === undefined || typeof valor !== typeof padrao) {
        throw new ErroNegocio('Configuração inválida.', 'validacao', chave);
      }
      if (typeof valor === 'number' && (!Number.isInteger(valor) || valor < 0)) {
        throw new ErroNegocio('Informe um número inteiro, zero ou maior.', 'validacao', chave);
      }
      const limite = (LIMITES_CONFIG as Partial<Record<string, { maximo: number; frase: string }>>)[chave];
      if (limite && Number(valor) > limite.maximo) throw new ErroNegocio(limite.frase, 'validacao', chave);
      ctx.banco.executar(
        `INSERT INTO configuracoes (chave, valor, atualizado_em) VALUES (?, ?, ?)
         ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor, atualizado_em = excluded.atualizado_em`,
        [chave, JSON.stringify(valor), ctx.agora()],
      );
    }
  });
}
