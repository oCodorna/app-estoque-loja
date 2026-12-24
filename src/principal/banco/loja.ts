import type { Banco } from './driver';

/** Computador novo: nada que a pessoa tenha cadastrado ou lançado. */
export const lojaVazia = (banco: Banco) =>
  ['produtos', 'clientes', 'vendas', 'caixas', 'contas_pagar'].every((t) => banco.um(`SELECT 1 FROM ${t} LIMIT 1`) === undefined);

const criadaEm = (banco: Banco) => banco.valor<string>('SELECT aplicada_em FROM migracoes WHERE numero = 1');

/** O mesmo em todas as cópias de uma loja. Nas cópias de antes da migração 501, sai da hora em que a loja nasceu. */
export function codigoDaLoja(banco: Banco): string {
  const temCodigo = banco.um("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'loja'") !== undefined;
  return temCodigo ? banco.valor<string>('SELECT codigo FROM loja') : `loja-${criadaEm(banco).replace(/\D/g, '')}`;
}

const DATAS = {
  produtos: 'criado_em', clientes: 'criado_em', movimentacoes: 'criado_em', vendas: 'criado_em', recebimentos: 'criado_em',
  pagamentos: 'criado_em', contas_pagar: 'criado_em', caixa_lancamentos: 'criado_em', caixas: 'aberto_em',
};

/** Até quando vão os dados. Data no futuro é de relógio errado e não conta. */
export function ultimoLancamento(banco: Banco, agora: string): string {
  const datas = Object.entries(DATAS).map(
    ([tabela, coluna]) => banco.valor<string | null>(`SELECT MAX(${coluna}) FROM ${tabela} WHERE ${coluna} <= ?`, [agora]) ?? '',
  );
  return datas.reduce((a, b) => (a > b ? a : b), criadaEm(banco));
}

/** O último registro de cada tabela: número e hora. */
export type Avanco = Record<string, { id: number; em: string } | undefined>;

export const avancoDaLoja = (banco: Banco): Avanco =>
  Object.fromEntries(
    Object.entries(DATAS).map(([tabela, coluna]) => [tabela, banco.um<{ id: number; em: string }>(`SELECT id, ${coluna} AS em FROM ${tabela} ORDER BY id DESC LIMIT 1`)]),
  );

/** Os dados têm tudo que havia no outro. */
export const contem = (banco: Banco, outro: Avanco): boolean =>
  Object.entries(DATAS).every(([t, coluna]) => {
    const o = outro[t];
    return o === undefined || banco.um(`SELECT 1 FROM ${t} WHERE id = ? AND ${coluna} = ?`, [o.id, o.em]) !== undefined;
  });

/** Têm tudo e mais alguma coisa: foram gravados depois, diga a data o que disser. */
export function continuaDe(banco: Banco, outro: Avanco): boolean {
  const meu = avancoDaLoja(banco);
  return Object.keys(DATAS).some((t) => (meu[t]?.id ?? 0) > (outro[t]?.id ?? 0)) && contem(banco, outro);
}
