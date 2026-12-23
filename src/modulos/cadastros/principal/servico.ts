import type { Contexto } from '../../../principal/nucleo/contexto';
import { ErroNegocio } from '../../../principal/nucleo/erros';
import type { ItemCadastro, ListaCadastro } from '../contrato';

/** Nome de tabela e coluna sai daqui, nunca do que veio da tela. */
const LISTAS = {
  categorias: { coluna: 'categoria_id', existe: 'Já existe uma categoria com esse nome.' },
  marcas: { coluna: 'marca_id', existe: 'Já existe uma marca com esse nome.' },
  colecoes: { coluna: 'colecao_id', existe: 'Já existe uma coleção com esse nome.' },
} as const satisfies Record<ListaCadastro, unknown>;

export function listarItens(ctx: Contexto, lista: ListaCadastro, incluirInativos: boolean): ItemCadastro[] {
  return ctx.banco
    .todos<{ id: number; nome: string; ativo: number; produtos: number }>(
      `SELECT i.id, i.nome, i.ativo,
         (SELECT COUNT(*) FROM produtos p WHERE p.${LISTAS[lista].coluna} = i.id) AS produtos
       FROM ${lista} i WHERE i.ativo = 1 OR ? ORDER BY normalizar(i.nome)`,
      [incluirInativos ? 1 : 0],
    )
    .map((i) => ({ ...i, ativo: i.ativo === 1 }));
}

export function salvarItem(ctx: Contexto, lista: ListaCadastro, dados: { id: number | null; nome: string }): number {
  // O índice do banco só ignora maiúsculas sem acento; aqui "Calça" e "CALCA" também contam como iguais.
  const repetido = ctx.banco.um(`SELECT 1 FROM ${lista} WHERE normalizar(nome) = normalizar(?) AND id <> ?`, [
    dados.nome,
    dados.id ?? 0,
  ]);
  if (repetido) throw new ErroNegocio(LISTAS[lista].existe, 'conflito', 'nome');
  if (dados.id === null) {
    return ctx.banco.executar(`INSERT INTO ${lista} (nome, criado_em) VALUES (?, ?)`, [dados.nome, ctx.agora()]).id;
  }
  const { alteradas } = ctx.banco.executar(`UPDATE ${lista} SET nome = ? WHERE id = ?`, [dados.nome, dados.id]);
  if (alteradas === 0) throw new ErroNegocio('Cadastro não encontrado.', 'nao_encontrado');
  return dados.id;
}

export function definirAtivo(ctx: Contexto, lista: ListaCadastro, id: number, ativo: boolean): void {
  const { alteradas } = ctx.banco.executar(`UPDATE ${lista} SET ativo = ? WHERE id = ?`, [ativo ? 1 : 0, id]);
  if (alteradas === 0) throw new ErroNegocio('Cadastro não encontrado.', 'nao_encontrado');
}
