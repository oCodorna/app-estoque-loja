import type { Contexto } from '../../../principal/nucleo/contexto';
import { ErroNegocio } from '../../../principal/nucleo/erros';
import { ID_SEM_GRADE, type CorCadastro, type ItemCadastro } from '../contrato';

type Grade = 'tamanhos' | 'cores';
const TEXTOS = {
  tamanhos: { coluna: 'tamanho_id', existe: 'Já existe um tamanho com esse nome.', nao: 'Tamanho não encontrado.' },
  cores: { coluna: 'cor_id', existe: 'Já existe uma cor com esse nome.', nao: 'Cor não encontrada.' },
} as const;

function listar<T extends ItemCadastro>(ctx: Contexto, grade: Grade, extra: string, ordem: string, incluirInativos: boolean): T[] {
  return ctx.banco
    .todos<Omit<T, 'ativo'> & { ativo: number }>(
      `SELECT g.id, g.nome, ${extra} g.ativo,
         (SELECT COUNT(DISTINCT v.produto_id) FROM variacoes v WHERE v.${TEXTOS[grade].coluna} = g.id AND v.ativo = 1) AS produtos
       FROM ${grade} g WHERE g.ativo = 1 OR ? ORDER BY ${ordem}`,
      [incluirInativos ? 1 : 0],
    )
    .map((i) => ({ ...i, ativo: i.ativo === 1 }) as unknown as T);
}
export const listarTamanhos = (ctx: Contexto, incluirInativos: boolean) =>
  listar<ItemCadastro>(ctx, 'tamanhos', '', 'g.ordem, g.id', incluirInativos);
export const listarCores = (ctx: Contexto, incluirInativos: boolean) =>
  listar<CorCadastro>(ctx, 'cores', 'g.hex,', 'g.id', incluirInativos);

function conferirNome(ctx: Contexto, grade: Grade, id: number | null, nome: string): void {
  if (id === ID_SEM_GRADE) throw new ErroNegocio('Este é usado pelas peças sem grade e não pode mudar.', 'conflito', 'nome');
  if (ctx.banco.um(`SELECT 1 FROM ${grade} WHERE normalizar(nome) = normalizar(?) AND id <> ?`, [nome, id ?? 0])) {
    throw new ErroNegocio(TEXTOS[grade].existe, 'conflito', 'nome');
  }
}

export function salvarTamanho(ctx: Contexto, d: { id: number | null; nome: string }): number {
  conferirNome(ctx, 'tamanhos', d.id, d.nome);
  if (d.id === null) {
    return ctx.banco.executar('INSERT INTO tamanhos (nome, ordem) SELECT ?, COALESCE(MAX(ordem), 0) + 10 FROM tamanhos', [d.nome]).id;
  }
  const { alteradas } = ctx.banco.executar('UPDATE tamanhos SET nome = ? WHERE id = ?', [d.nome, d.id]);
  if (alteradas === 0) throw new ErroNegocio(TEXTOS.tamanhos.nao, 'nao_encontrado');
  return d.id;
}

export function salvarCor(ctx: Contexto, d: { id: number | null; nome: string; hex: string | null }): number {
  conferirNome(ctx, 'cores', d.id, d.nome);
  if (d.id === null) return ctx.banco.executar('INSERT INTO cores (nome, hex) VALUES (?, ?)', [d.nome, d.hex]).id;
  const { alteradas } = ctx.banco.executar('UPDATE cores SET nome = ?, hex = ? WHERE id = ?', [d.nome, d.hex, d.id]);
  if (alteradas === 0) throw new ErroNegocio(TEXTOS.cores.nao, 'nao_encontrado');
  return d.id;
}

export function definirGradeAtiva(ctx: Contexto, grade: Grade, id: number, ativo: boolean): void {
  if (id === ID_SEM_GRADE) throw new ErroNegocio('Este é usado pelas peças sem grade e não pode ser desativado.', 'conflito');
  const { alteradas } = ctx.banco.executar(`UPDATE ${grade} SET ativo = ? WHERE id = ?`, [ativo ? 1 : 0, id]);
  if (alteradas === 0) throw new ErroNegocio(TEXTOS[grade].nao, 'nao_encontrado');
}

export function ordenarTamanhos(ctx: Contexto, ids: number[]): void {
  const total = ctx.banco.valor<number>('SELECT COUNT(*) FROM tamanhos');
  if (new Set(ids).size !== ids.length || ids.length !== total) {
    throw new ErroNegocio('A lista de tamanhos mudou. Abra a tela de novo e repita.', 'conflito');
  }
  ctx.banco.transacao(() => {
    ids.forEach((id, i) => {
      const { alteradas } = ctx.banco.executar('UPDATE tamanhos SET ordem = ? WHERE id = ?', [(i + 1) * 10, id]);
      if (alteradas === 0) throw new ErroNegocio(TEXTOS.tamanhos.nao, 'nao_encontrado');
    });
  });
}
