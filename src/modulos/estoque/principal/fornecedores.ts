import type { Contexto } from '../../../principal/nucleo/contexto';
import { ErroNegocio } from '../../../principal/nucleo/erros';
import type { Fornecedor, FornecedorParaSalvar } from '../contrato';

export function listarFornecedores(ctx: Contexto, incluirInativos: boolean): Fornecedor[] {
  return ctx.banco
    .todos<Omit<Fornecedor, 'ativo'> & { ativo: number }>(
      `SELECT f.id, f.nome, f.documento, f.telefone, f.email, f.contato, f.endereco, f.observacao, f.ativo,
         (SELECT COUNT(*) FROM produtos p WHERE p.fornecedor_id = f.id) AS produtos,
         (SELECT MAX(e.data) FROM entradas e WHERE e.fornecedor_id = f.id AND e.status = 'confirmada') AS ultimaCompra
       FROM fornecedores f WHERE f.ativo = 1 OR ? ORDER BY normalizar(f.nome)`,
      [incluirInativos ? 1 : 0],
    )
    .map((f) => ({ ...f, ativo: f.ativo === 1 }));
}

export function salvarFornecedor(ctx: Contexto, d: FornecedorParaSalvar): number {
  const id = d.id ?? 0;
  if (ctx.banco.um('SELECT 1 FROM fornecedores WHERE normalizar(nome) = normalizar(?) AND id <> ?', [d.nome, id])) {
    throw new ErroNegocio('Já existe um fornecedor com esse nome.', 'conflito', 'nome');
  }
  const numeros = d.documento?.replace(/\D/g, '');
  if (numeros) {
    const dono = ctx.banco
      .todos<{ nome: string; documento: string }>('SELECT nome, documento FROM fornecedores WHERE documento IS NOT NULL AND id <> ?', [id])
      .find((f) => f.documento.replace(/\D/g, '') === numeros);
    if (dono) throw new ErroNegocio(`Este CNPJ ou CPF já é de "${dono.nome}".`, 'conflito', 'documento');
  }
  const valores = {
    nome: d.nome,
    documento: d.documento ?? null,
    telefone: d.telefone ?? null,
    email: d.email ?? null,
    contato: d.contato ?? null,
    endereco: d.endereco ?? null,
    observacao: d.observacao ?? null,
  };
  if (d.id == null) {
    return ctx.banco.executar(
      `INSERT INTO fornecedores (nome, documento, telefone, email, contato, endereco, observacao, criado_em)
       VALUES (:nome, :documento, :telefone, :email, :contato, :endereco, :observacao, :agora)`,
      { ...valores, agora: ctx.agora() },
    ).id;
  }
  const { alteradas } = ctx.banco.executar(
    `UPDATE fornecedores SET nome = :nome, documento = :documento, telefone = :telefone, email = :email,
       contato = :contato, endereco = :endereco, observacao = :observacao WHERE id = :id`,
    { ...valores, id },
  );
  if (alteradas === 0) throw new ErroNegocio('Fornecedor não encontrado.', 'nao_encontrado');
  return id;
}

export function definirFornecedorAtivo(ctx: Contexto, id: number, ativo: boolean): void {
  const { alteradas } = ctx.banco.executar('UPDATE fornecedores SET ativo = ? WHERE id = ?', [ativo ? 1 : 0, id]);
  if (alteradas === 0) throw new ErroNegocio('Fornecedor não encontrado.', 'nao_encontrado');
}
