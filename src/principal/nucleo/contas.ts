import type { Contexto } from './contexto';
import type { Parcela } from './crediario';
import { ErroNegocio } from './erros';

/** Lança uma conta a pagar, em uma ou mais parcelas. Usado pela tela de contas e pela entrada de mercadoria. */
export function criarContasPagar(
  ctx: Contexto,
  dados: {
    descricao: string;
    parcelas: Parcela[];
    fornecedorId?: number | null;
    entradaId?: number | null;
    categoriaDespesaId?: number | null;
    numeroDocumento?: string | null;
    observacao?: string | null;
  },
): number[] {
  if (dados.parcelas.length === 0) throw new ErroNegocio('Informe pelo menos um vencimento.', 'validacao', 'parcelas');
  return ctx.banco.transacao(() =>
    dados.parcelas.map(
      (p, i) =>
        ctx.banco.executar(
          `INSERT INTO contas_pagar (descricao, categoria_despesa_id, fornecedor_id, entrada_id, numero_documento,
             parcela, total_parcelas, vencimento, valor_centavos, observacao, criado_em)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            dados.descricao,
            dados.categoriaDespesaId ?? null,
            dados.fornecedorId ?? null,
            dados.entradaId ?? null,
            dados.numeroDocumento ?? null,
            i + 1,
            dados.parcelas.length,
            p.vencimento,
            p.valorCentavos,
            dados.observacao ?? null,
            ctx.agora(),
          ],
        ).id,
    ),
  );
}
