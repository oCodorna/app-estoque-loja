import type { Migracao } from '../../../principal/banco/migrador';

export const migracoesRotinas: Migracao[] = [
  {
    numero: 300,
    nome: 'rotinas-inicial',
    aplicar: `
-- Pedido já atendido: o mesmo clique, chegando de novo, devolve o resultado sem gravar outra vez.
CREATE TABLE rotinas_pedidos (
  chave TEXT PRIMARY KEY,
  resultado TEXT NOT NULL CHECK (json_valid(resultado)),
  criado_em TEXT NOT NULL
) STRICT, WITHOUT ROWID;

-- IMUTÁVEL. Troca de vencimento de parcela do fiado. O vencimento original é o "de" da primeira linha.
CREATE TABLE parcela_renegociacoes (
  id INTEGER PRIMARY KEY,
  parcela_id INTEGER NOT NULL REFERENCES crediario_parcelas (id),
  vencimento_anterior TEXT NOT NULL,
  vencimento_novo TEXT NOT NULL,
  motivo TEXT,
  criado_em TEXT NOT NULL
) STRICT;
CREATE INDEX idx_renegociacoes_parcela ON parcela_renegociacoes (parcela_id);
CREATE TRIGGER trg_parcela_renegociacoes_sem_update BEFORE UPDATE ON parcela_renegociacoes
  BEGIN SELECT RAISE(ABORT, 'Registro definitivo: corrija com um novo lançamento.'); END;
CREATE TRIGGER trg_parcela_renegociacoes_sem_delete BEFORE DELETE ON parcela_renegociacoes
  BEGIN SELECT RAISE(ABORT, 'Este registro faz parte do histórico e não pode ser apagado.'); END;

-- Primeiro mês "AAAA-MM" que a despesa fixa gera. Muda ao reativar, para não criar os meses em que ficou parada.
ALTER TABLE despesas_fixas ADD COLUMN gerar_desde TEXT;

-- Última movimentação da peça quando a contagem dela começou, e se o estoque mudou antes de terminar.
ALTER TABLE balanco_itens ADD COLUMN movimentacao_inicial INTEGER NOT NULL DEFAULT 0;
ALTER TABLE balanco_itens ADD COLUMN recontar INTEGER NOT NULL DEFAULT 0 CHECK (recontar IN (0, 1));

-- Gravada ao concluir o balanço: peças que não foram contadas direito e o que se fez com elas.
CREATE TABLE balanco_pendencias (
  balanco_id INTEGER NOT NULL REFERENCES balancos (id),
  variacao_id INTEGER NOT NULL REFERENCES variacoes (id),
  situacao TEXT NOT NULL CHECK (situacao IN ('nao_contada', 'zerada', 'recontar')),
  quantidade_contada INTEGER NOT NULL DEFAULT 0,
  saldo_sistema INTEGER NOT NULL,
  PRIMARY KEY (balanco_id, variacao_id)
) STRICT, WITHOUT ROWID;
`,
  },
  {
    numero: 301,
    nome: 'rotinas-recontagem',
    aplicar: `
-- Última movimentação do estoque quando o balanço começou: peça não lida que mudou depois disso não é zerada.
ALTER TABLE balancos ADD COLUMN movimentacao_inicial INTEGER NOT NULL DEFAULT 0;
UPDATE balancos SET movimentacao_inicial =
  COALESCE((SELECT MAX(m.id) FROM movimentacoes m WHERE m.criado_em < balancos.criado_em), 0);

-- Resumo do que veio no pedido: o mesmo código com outro conteúdo é recusado. Nulo nos pedidos antigos.
ALTER TABLE rotinas_pedidos ADD COLUMN conteudo TEXT;
`,
  },
];
