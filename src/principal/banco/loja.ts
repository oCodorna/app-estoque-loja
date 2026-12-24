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
