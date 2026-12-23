import { hoje, type Contexto } from '../../../principal/nucleo/contexto';
import { ErroNegocio } from '../../../principal/nucleo/erros';
import type { ClienteDetalhe, ClienteLista, DadosCliente } from '../contrato';
import { resumosDeDevolucao, vendasDoCliente } from './feitas';

type LinhaCliente = Omit<ClienteLista, 'ativo'> & { ativo: number };

const COLUNAS = `
  c.id, c.nome, c.telefone, c.documento, c.ativo,
  COALESCE((SELECT SUM(p.aberto_centavos) FROM v_parcelas p WHERE p.cliente_id = c.id), 0) AS dividaCentavos,
  COALESCE((SELECT SUM(p.aberto_centavos) FROM v_parcelas p WHERE p.cliente_id = c.id AND p.vencimento < :hoje), 0)
    AS vencidoCentavos,
  COALESCE((SELECT SUM(k.valor_centavos) FROM creditos_cliente k WHERE k.cliente_id = c.id), 0) AS creditoCentavos`;

export function listarClientes(ctx: Contexto, incluirInativos: boolean): ClienteLista[] {
  return ctx.banco
    .todos<LinhaCliente>(
      `SELECT ${COLUNAS} FROM clientes c WHERE c.ativo = 1 OR :todos ORDER BY normalizar(c.nome)`,
      { hoje: hoje(ctx), todos: incluirInativos ? 1 : 0 },
    )
    .map((c) => ({ ...c, ativo: c.ativo === 1 }));
}

export function obterCliente(ctx: Contexto, id: number): ClienteDetalhe {
  const cliente = ctx.banco.um<
    LinhaCliente & Pick<ClienteDetalhe, 'email' | 'endereco' | 'nascimento' | 'limiteFiadoCentavos' | 'observacao' | 'compradoCentavos'>
  >(
    `SELECT ${COLUNAS}, c.email, c.endereco, c.nascimento, c.limite_fiado_centavos AS limiteFiadoCentavos, c.observacao,
       COALESCE((SELECT SUM(r.receita_centavos) FROM v_resultado_itens r WHERE r.cliente_id = c.id), 0) AS compradoCentavos
     FROM clientes c WHERE c.id = :id`,
    { hoje: hoje(ctx), id },
  );
  if (!cliente) throw new ErroNegocio('Cliente não encontrado.', 'nao_encontrado');
  return {
    ...cliente,
    ativo: cliente.ativo === 1,
    compras: vendasDoCliente(ctx, id),
    devolucoes: resumosDeDevolucao(ctx, 'd.cliente_id = ?', [id]),
    parcelas: ctx.banco.todos(
      `SELECT parcela_id AS id, venda_id AS vendaId, numero, vencimento, valor_centavos AS valorCentavos,
         aberto_centavos AS abertoCentavos
       FROM v_parcelas WHERE cliente_id = ? AND aberto_centavos > 0 ORDER BY vencimento, parcela_id`,
      [id],
    ),
    creditos: ctx.banco.todos(
      `SELECT id, criado_em AS criadoEm, valor_centavos AS valorCentavos, motivo FROM creditos_cliente
       WHERE cliente_id = ? ORDER BY id DESC`,
      [id],
    ),
  };
}

const soDigitos = (texto: string | null | undefined) => (texto ?? '').replace(/\D/g, '');

export function salvarCliente(ctx: Contexto, dados: DadosCliente): number {
  const proprio = dados.id ?? 0;
  const documento = soDigitos(dados.documento);
  const mesmoDocumento = documento
    ? ctx.banco
        .todos<{ nome: string; documento: string; ativo: number }>(
          'SELECT nome, documento, ativo FROM clientes WHERE id <> ? AND documento IS NOT NULL',
          [proprio],
        )
        .find((c) => soDigitos(c.documento) === documento)
    : undefined;
  const situacao = (ativo: number) => (ativo ? '' : ' (está inativo: reative em Clientes)');
  if (mesmoDocumento) {
    throw new ErroNegocio(
      `Este CPF já é do cliente "${mesmoDocumento.nome}"${situacao(mesmoDocumento.ativo)}.`,
      'conflito',
      'documento',
    );
  }
  // Nome igual pode ser outra pessoa; nome e telefone iguais, não.
  const repetido = ctx.banco
    .todos<{ telefone: string | null; ativo: number }>(
      'SELECT telefone, ativo FROM clientes WHERE id <> ? AND normalizar(nome) = normalizar(?)',
      [proprio, dados.nome],
    )
    .find((c) => soDigitos(c.telefone) === soDigitos(dados.telefone));
  if (repetido) {
    throw new ErroNegocio(
      `Já existe um cliente com esse nome e telefone${situacao(repetido.ativo)}. Se for outra pessoa, preencha um telefone diferente.`,
      'conflito',
      'nome',
    );
  }
  const valores = [
    dados.nome,
    dados.telefone ?? null,
    dados.documento ?? null,
    dados.email ?? null,
    dados.endereco ?? null,
    dados.nascimento ?? null,
    dados.limiteFiadoCentavos ?? null,
    dados.observacao ?? null,
  ];
  if (!dados.id) {
    return ctx.banco.executar(
      `INSERT INTO clientes (nome, telefone, documento, email, endereco, nascimento, limite_fiado_centavos, observacao,
         criado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [...valores, ctx.agora()],
    ).id;
  }
  const { alteradas } = ctx.banco.executar(
    `UPDATE clientes SET nome = ?, telefone = ?, documento = ?, email = ?, endereco = ?, nascimento = ?,
       limite_fiado_centavos = ?, observacao = ? WHERE id = ?`,
    [...valores, dados.id],
  );
  if (alteradas === 0) throw new ErroNegocio('Cliente não encontrado.', 'nao_encontrado');
  return dados.id;
}

export function definirClienteAtivo(ctx: Contexto, id: number, ativo: boolean): void {
  const cliente = obterCliente(ctx, id);
  if (!ativo && cliente.dividaCentavos > 0) {
    throw new ErroNegocio('Este cliente ainda deve fiado. Receba ou acerte a dívida antes de desativar.', 'conflito');
  }
  if (!ativo && cliente.creditoCentavos > 0) {
    throw new ErroNegocio('Este cliente ainda tem crédito na loja. Ele precisa usar o crédito antes de ser desativado.', 'conflito');
  }
  if (!ativo && ctx.banco.um("SELECT 1 FROM condicionais WHERE cliente_id = ? AND status = 'aberta'", [id])) {
    throw new ErroNegocio('Este cliente está com peças em condicional. Faça o acerto antes de desativar.', 'conflito');
  }
  ctx.banco.executar('UPDATE clientes SET ativo = ? WHERE id = ?', [ativo ? 1 : 0, id]);
}
