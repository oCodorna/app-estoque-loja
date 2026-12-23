import type { Migracao } from '../migrador';

/**
 * Esquema inicial. Depois da primeira entrega, NUNCA edite este arquivo: crie outra migração.
 *
 * Convenções: *_centavos é inteiro; momento é "AAAA-MM-DD HH:MM:SS" e dia é "AAAA-MM-DD", hora local;
 * ativo é 0/1; tabela marcada IMUTÁVEL só aceita INSERT (gatilhos no fim do arquivo).
 */
const TABELAS = `
CREATE TABLE configuracoes (
  chave TEXT PRIMARY KEY,
  valor TEXT NOT NULL CHECK (json_valid(valor)),
  atualizado_em TEXT NOT NULL
) STRICT;

-- ===== Cadastros =====
CREATE TABLE categorias (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (trim(nome) <> ''),
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  criado_em TEXT NOT NULL
) STRICT;

CREATE TABLE marcas (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (trim(nome) <> ''),
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  criado_em TEXT NOT NULL
) STRICT;

CREATE TABLE colecoes (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (trim(nome) <> ''),
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  criado_em TEXT NOT NULL
) STRICT;

-- ordem define a posição na grade (P, M, G, GG...). O id 1 é o "Único", para peça sem tamanho.
CREATE TABLE tamanhos (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (trim(nome) <> ''),
  ordem INTEGER NOT NULL DEFAULT 0,
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1))
) STRICT;

-- O id 1 é a "Única", para peça sem cor. hex é a amostra mostrada na tela.
CREATE TABLE cores (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (trim(nome) <> ''),
  hex TEXT CHECK (hex IS NULL OR hex GLOB '#[0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F]'),
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1))
) STRICT;

CREATE TABLE fornecedores (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL CHECK (trim(nome) <> ''),
  documento TEXT,
  telefone TEXT,
  email TEXT,
  contato TEXT,
  endereco TEXT,
  observacao TEXT,
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  criado_em TEXT NOT NULL
) STRICT;

CREATE TABLE clientes (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL CHECK (trim(nome) <> ''),
  telefone TEXT,
  documento TEXT,
  email TEXT,
  endereco TEXT,
  nascimento TEXT,
  limite_fiado_centavos INTEGER CHECK (limite_fiado_centavos >= 0), -- nulo = sem limite
  observacao TEXT,
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  criado_em TEXT NOT NULL
) STRICT;

CREATE TABLE vendedores (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL CHECK (trim(nome) <> ''),
  telefone TEXT,
  comissao_pontos INTEGER NOT NULL DEFAULT 0 CHECK (comissao_pontos BETWEEN 0 AND 10000), -- 500 = 5%
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  criado_em TEXT NOT NULL
) STRICT;

-- ===== Produtos e estoque =====
CREATE TABLE produtos (
  id INTEGER PRIMARY KEY,
  referencia TEXT COLLATE NOCASE UNIQUE, -- código do modelo, opcional
  nome TEXT NOT NULL CHECK (trim(nome) <> ''),
  descricao TEXT,
  categoria_id INTEGER REFERENCES categorias (id),
  marca_id INTEGER REFERENCES marcas (id),
  colecao_id INTEGER REFERENCES colecoes (id),
  fornecedor_id INTEGER REFERENCES fornecedores (id),
  custo_centavos INTEGER NOT NULL DEFAULT 0 CHECK (custo_centavos >= 0),
  preco_centavos INTEGER NOT NULL CHECK (preco_centavos >= 0),
  preco_promocional_centavos INTEGER CHECK (preco_promocional_centavos >= 0), -- remarcação; nulo = sem promoção
  estoque_minimo INTEGER NOT NULL DEFAULT 0 CHECK (estoque_minimo >= 0), -- por variação
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
) STRICT;
CREATE INDEX idx_produtos_categoria ON produtos (categoria_id);
CREATE INDEX idx_produtos_marca ON produtos (marca_id);
CREATE INDEX idx_produtos_colecao ON produtos (colecao_id);
CREATE INDEX idx_produtos_fornecedor ON produtos (fornecedor_id);

-- A foto fica no banco para entrar no backup. A tela reduz a imagem antes de enviar.
CREATE TABLE produto_fotos (
  produto_id INTEGER PRIMARY KEY REFERENCES produtos (id) ON DELETE CASCADE,
  tipo TEXT NOT NULL CHECK (tipo IN ('image/jpeg', 'image/png', 'image/webp')),
  dados BLOB NOT NULL CHECK (length(dados) <= 307200)
) STRICT;

-- Uma linha por tamanho + cor. Custo, preço e mínimo nulos = usa o do produto.
CREATE TABLE variacoes (
  id INTEGER PRIMARY KEY,
  produto_id INTEGER NOT NULL REFERENCES produtos (id),
  tamanho_id INTEGER NOT NULL DEFAULT 1 REFERENCES tamanhos (id),
  cor_id INTEGER NOT NULL DEFAULT 1 REFERENCES cores (id),
  codigo_barras TEXT NOT NULL UNIQUE CHECK (trim(codigo_barras) <> ''),
  custo_centavos INTEGER CHECK (custo_centavos >= 0),
  preco_centavos INTEGER CHECK (preco_centavos >= 0),
  estoque_minimo INTEGER CHECK (estoque_minimo >= 0),
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  criado_em TEXT NOT NULL,
  UNIQUE (produto_id, tamanho_id, cor_id)
) STRICT;
CREATE INDEX idx_variacoes_tamanho ON variacoes (tamanho_id);
CREATE INDEX idx_variacoes_cor ON variacoes (cor_id);

-- IMUTÁVEL. Grave só por movimentar() e estornarMovimentacoes().
CREATE TABLE movimentacoes (
  id INTEGER PRIMARY KEY,
  variacao_id INTEGER NOT NULL REFERENCES variacoes (id),
  tipo TEXT NOT NULL CHECK (tipo IN (
    'saldo_inicial', 'entrada', 'venda', 'venda_condicional', 'devolucao', 'condicional_saida',
    'condicional_retorno', 'ajuste_entrada', 'ajuste_saida', 'balanco_entrada', 'balanco_saida', 'estorno')),
  delta_disponivel INTEGER NOT NULL,
  delta_condicional INTEGER NOT NULL,
  custo_unitario_centavos INTEGER NOT NULL CHECK (custo_unitario_centavos >= 0),
  motivo TEXT NOT NULL CHECK (trim(motivo) <> ''),
  origem_tipo TEXT NOT NULL CHECK (origem_tipo IN
    ('entrada', 'venda', 'devolucao', 'condicional', 'balanco', 'ajuste', 'importacao')),
  origem_id INTEGER,
  estorno_de_id INTEGER UNIQUE REFERENCES movimentacoes (id),
  observacao TEXT,
  criado_em TEXT NOT NULL,
  CHECK ((tipo = 'estorno') = (estorno_de_id IS NOT NULL)),
  CHECK (origem_id IS NOT NULL OR origem_tipo IN ('ajuste', 'importacao')),
  CHECK (CASE tipo
    WHEN 'estorno' THEN delta_disponivel <> 0 OR delta_condicional <> 0
    WHEN 'venda_condicional' THEN delta_disponivel = 0 AND delta_condicional < 0
    WHEN 'condicional_saida' THEN delta_disponivel < 0 AND delta_condicional = -delta_disponivel
    WHEN 'condicional_retorno' THEN delta_disponivel > 0 AND delta_condicional = -delta_disponivel
    WHEN 'venda' THEN delta_disponivel < 0 AND delta_condicional = 0
    WHEN 'ajuste_saida' THEN delta_disponivel < 0 AND delta_condicional = 0
    WHEN 'balanco_saida' THEN delta_disponivel < 0 AND delta_condicional = 0
    ELSE delta_disponivel > 0 AND delta_condicional = 0 END)
) STRICT;
CREATE INDEX idx_movimentacoes_variacao ON movimentacoes (variacao_id, criado_em);
CREATE INDEX idx_movimentacoes_origem ON movimentacoes (origem_tipo, origem_id);
CREATE INDEX idx_movimentacoes_data ON movimentacoes (criado_em);

-- Cache da soma de movimentacoes, mantido pelo gatilho trg_movimentacoes_saldo. Nunca grave aqui direto.
CREATE TABLE saldos (
  variacao_id INTEGER PRIMARY KEY REFERENCES variacoes (id) ON DELETE CASCADE,
  disponivel INTEGER NOT NULL DEFAULT 0,
  condicional INTEGER NOT NULL DEFAULT 0 CHECK (condicional >= 0)
) STRICT;

CREATE TABLE entradas (
  id INTEGER PRIMARY KEY,
  fornecedor_id INTEGER REFERENCES fornecedores (id),
  numero_documento TEXT,
  data TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho', 'confirmada', 'cancelada')),
  frete_centavos INTEGER NOT NULL DEFAULT 0 CHECK (frete_centavos >= 0),
  desconto_centavos INTEGER NOT NULL DEFAULT 0 CHECK (desconto_centavos >= 0),
  total_centavos INTEGER NOT NULL DEFAULT 0 CHECK (total_centavos >= 0),
  observacao TEXT,
  criado_em TEXT NOT NULL,
  confirmada_em TEXT,
  cancelada_em TEXT,
  motivo_cancelamento TEXT
) STRICT;
CREATE INDEX idx_entradas_fornecedor ON entradas (fornecedor_id);
CREATE INDEX idx_entradas_data ON entradas (data);

CREATE TABLE entrada_itens (
  id INTEGER PRIMARY KEY,
  entrada_id INTEGER NOT NULL REFERENCES entradas (id) ON DELETE CASCADE,
  variacao_id INTEGER NOT NULL REFERENCES variacoes (id),
  quantidade INTEGER NOT NULL CHECK (quantidade > 0),
  custo_unitario_centavos INTEGER NOT NULL CHECK (custo_unitario_centavos >= 0)
) STRICT;
CREATE INDEX idx_entrada_itens_entrada ON entrada_itens (entrada_id);
CREATE INDEX idx_entrada_itens_variacao ON entrada_itens (variacao_id);

-- ===== Caixa =====
CREATE TABLE caixas (
  id INTEGER PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto', 'fechado')),
  aberto_em TEXT NOT NULL,
  saldo_inicial_centavos INTEGER NOT NULL CHECK (saldo_inicial_centavos >= 0),
  fechado_em TEXT,
  observacao TEXT,
  CHECK ((status = 'fechado') = (fechado_em IS NOT NULL))
) STRICT;
CREATE UNIQUE INDEX idx_caixas_um_aberto ON caixas (status) WHERE status = 'aberto';
CREATE INDEX idx_caixas_data ON caixas (aberto_em);

-- Conferência do fechamento: o que o sistema esperava e o que a pessoa contou, por forma.
CREATE TABLE caixa_conferencias (
  caixa_id INTEGER NOT NULL REFERENCES caixas (id),
  forma TEXT NOT NULL,
  esperado_centavos INTEGER NOT NULL,
  contado_centavos INTEGER NOT NULL,
  PRIMARY KEY (caixa_id, forma)
) STRICT, WITHOUT ROWID;

-- ===== Condicional =====
CREATE TABLE condicionais (
  id INTEGER PRIMARY KEY,
  cliente_id INTEGER NOT NULL REFERENCES clientes (id),
  vendedor_id INTEGER REFERENCES vendedores (id),
  status TEXT NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta', 'encerrada', 'cancelada')),
  retorno_previsto TEXT NOT NULL,
  observacao TEXT,
  criado_em TEXT NOT NULL,
  encerrada_em TEXT
) STRICT;
CREATE INDEX idx_condicionais_cliente ON condicionais (cliente_id);
CREATE INDEX idx_condicionais_status ON condicionais (status, retorno_previsto);

-- Pendente com o cliente = quantidade - devolvida - vendida.
CREATE TABLE condicional_itens (
  id INTEGER PRIMARY KEY,
  condicional_id INTEGER NOT NULL REFERENCES condicionais (id),
  variacao_id INTEGER NOT NULL REFERENCES variacoes (id),
  quantidade INTEGER NOT NULL CHECK (quantidade > 0),
  quantidade_devolvida INTEGER NOT NULL DEFAULT 0 CHECK (quantidade_devolvida >= 0),
  quantidade_vendida INTEGER NOT NULL DEFAULT 0 CHECK (quantidade_vendida >= 0),
  preco_unitario_centavos INTEGER NOT NULL CHECK (preco_unitario_centavos >= 0),
  CHECK (quantidade_devolvida + quantidade_vendida <= quantidade)
) STRICT;
CREATE INDEX idx_condicional_itens_condicional ON condicional_itens (condicional_id);
CREATE INDEX idx_condicional_itens_variacao ON condicional_itens (variacao_id);

-- ===== Vendas =====
-- subtotal = soma dos itens já com o desconto de cada item; desconto = desconto dado na venda inteira.
CREATE TABLE vendas (
  id INTEGER PRIMARY KEY,
  cliente_id INTEGER REFERENCES clientes (id),
  vendedor_id INTEGER REFERENCES vendedores (id),
  caixa_id INTEGER NOT NULL REFERENCES caixas (id),
  condicional_id INTEGER REFERENCES condicionais (id),
  status TEXT NOT NULL DEFAULT 'concluida' CHECK (status IN ('concluida', 'cancelada')),
  subtotal_centavos INTEGER NOT NULL CHECK (subtotal_centavos >= 0),
  desconto_centavos INTEGER NOT NULL DEFAULT 0 CHECK (desconto_centavos >= 0),
  total_centavos INTEGER NOT NULL CHECK (total_centavos >= 0),
  comissao_pontos INTEGER NOT NULL DEFAULT 0, -- comissão do vendedor no momento
  observacao TEXT,
  criado_em TEXT NOT NULL,
  cancelada_em TEXT,
  motivo_cancelamento TEXT,
  CHECK (total_centavos = subtotal_centavos - desconto_centavos),
  CHECK ((status = 'cancelada') = (cancelada_em IS NOT NULL AND motivo_cancelamento IS NOT NULL))
) STRICT;
CREATE INDEX idx_vendas_data ON vendas (criado_em);
CREATE INDEX idx_vendas_cliente ON vendas (cliente_id);
CREATE INDEX idx_vendas_vendedor ON vendas (vendedor_id);
CREATE INDEX idx_vendas_caixa ON vendas (caixa_id);
CREATE INDEX idx_vendas_condicional ON vendas (condicional_id);

-- IMUTÁVEL. Preço, custo e descrição do momento da venda.
-- total = quantidade * preço - desconto do item. Receita real do item = total - desconto_rateado.
CREATE TABLE venda_itens (
  id INTEGER PRIMARY KEY,
  venda_id INTEGER NOT NULL REFERENCES vendas (id),
  variacao_id INTEGER NOT NULL REFERENCES variacoes (id),
  condicional_item_id INTEGER REFERENCES condicional_itens (id),
  descricao TEXT NOT NULL,
  quantidade INTEGER NOT NULL CHECK (quantidade > 0),
  preco_unitario_centavos INTEGER NOT NULL CHECK (preco_unitario_centavos >= 0),
  custo_unitario_centavos INTEGER NOT NULL CHECK (custo_unitario_centavos >= 0),
  desconto_centavos INTEGER NOT NULL DEFAULT 0 CHECK (desconto_centavos >= 0),
  total_centavos INTEGER NOT NULL CHECK (total_centavos >= 0),
  desconto_rateado_centavos INTEGER NOT NULL DEFAULT 0
    CHECK (desconto_rateado_centavos BETWEEN 0 AND total_centavos), -- parte do desconto da venda
  CHECK (total_centavos = quantidade * preco_unitario_centavos - desconto_centavos)
) STRICT;
CREATE INDEX idx_venda_itens_venda ON venda_itens (venda_id);
CREATE INDEX idx_venda_itens_variacao ON venda_itens (variacao_id);
CREATE INDEX idx_venda_itens_condicional ON venda_itens (condicional_item_id);

-- Troca ou devolução. O valor das peças que voltaram vai para um ou mais destinos:
-- abater na venda nova (troca), dinheiro de volta, crédito na loja ou abater o fiado.
CREATE TABLE devolucoes (
  id INTEGER PRIMARY KEY,
  venda_id INTEGER REFERENCES vendas (id), -- venda original; nulo = sem comprovante
  venda_nova_id INTEGER REFERENCES vendas (id), -- peças que saíram na troca
  cliente_id INTEGER REFERENCES clientes (id),
  vendedor_id INTEGER REFERENCES vendedores (id),
  caixa_id INTEGER NOT NULL REFERENCES caixas (id),
  status TEXT NOT NULL DEFAULT 'concluida' CHECK (status IN ('concluida', 'cancelada')),
  total_centavos INTEGER NOT NULL CHECK (total_centavos >= 0),
  abatido_venda_centavos INTEGER NOT NULL DEFAULT 0 CHECK (abatido_venda_centavos >= 0),
  reembolsado_centavos INTEGER NOT NULL DEFAULT 0 CHECK (reembolsado_centavos >= 0),
  credito_centavos INTEGER NOT NULL DEFAULT 0 CHECK (credito_centavos >= 0),
  abatido_fiado_centavos INTEGER NOT NULL DEFAULT 0 CHECK (abatido_fiado_centavos >= 0),
  motivo TEXT NOT NULL CHECK (trim(motivo) <> ''),
  criado_em TEXT NOT NULL,
  cancelada_em TEXT,
  motivo_cancelamento TEXT,
  CHECK (total_centavos = abatido_venda_centavos + reembolsado_centavos + credito_centavos + abatido_fiado_centavos),
  CHECK (abatido_venda_centavos = 0 OR venda_nova_id IS NOT NULL),
  CHECK (credito_centavos = 0 OR cliente_id IS NOT NULL),
  CHECK ((status = 'cancelada') = (cancelada_em IS NOT NULL AND motivo_cancelamento IS NOT NULL))
) STRICT;
CREATE INDEX idx_devolucoes_venda ON devolucoes (venda_id);
CREATE INDEX idx_devolucoes_venda_nova ON devolucoes (venda_nova_id);
CREATE INDEX idx_devolucoes_cliente ON devolucoes (cliente_id);
CREATE INDEX idx_devolucoes_data ON devolucoes (criado_em);

-- IMUTÁVEL. Valor é o que o cliente pagou de fato (já sem desconto); custo é o da venda original.
-- Peça com defeito volta ao estoque pela devolução e sai em seguida por ajuste_saida com motivo defeito.
CREATE TABLE devolucao_itens (
  id INTEGER PRIMARY KEY,
  devolucao_id INTEGER NOT NULL REFERENCES devolucoes (id),
  venda_item_id INTEGER REFERENCES venda_itens (id),
  variacao_id INTEGER NOT NULL REFERENCES variacoes (id),
  quantidade INTEGER NOT NULL CHECK (quantidade > 0),
  total_centavos INTEGER NOT NULL CHECK (total_centavos >= 0),
  custo_unitario_centavos INTEGER NOT NULL CHECK (custo_unitario_centavos >= 0),
  com_defeito INTEGER NOT NULL DEFAULT 0 CHECK (com_defeito IN (0, 1))
) STRICT;
CREATE INDEX idx_devolucao_itens_devolucao ON devolucao_itens (devolucao_id);
CREATE INDEX idx_devolucao_itens_venda_item ON devolucao_itens (venda_item_id);
CREATE INDEX idx_devolucao_itens_variacao ON devolucao_itens (variacao_id);

-- IMUTÁVEL. Crédito do cliente na loja; saldo = soma. Positivo gera, negativo usa.
CREATE TABLE creditos_cliente (
  id INTEGER PRIMARY KEY,
  cliente_id INTEGER NOT NULL REFERENCES clientes (id),
  valor_centavos INTEGER NOT NULL CHECK (valor_centavos <> 0),
  venda_id INTEGER REFERENCES vendas (id),
  devolucao_id INTEGER REFERENCES devolucoes (id),
  motivo TEXT NOT NULL CHECK (trim(motivo) <> ''),
  criado_em TEXT NOT NULL
) STRICT;
CREATE INDEX idx_creditos_cliente ON creditos_cliente (cliente_id);

-- ===== Fiado / crediário =====
CREATE TABLE crediarios (
  id INTEGER PRIMARY KEY,
  cliente_id INTEGER NOT NULL REFERENCES clientes (id),
  venda_id INTEGER UNIQUE REFERENCES vendas (id), -- nulo = dívida antiga trazida do caderno
  valor_centavos INTEGER NOT NULL CHECK (valor_centavos > 0),
  observacao TEXT,
  criado_em TEXT NOT NULL
) STRICT;
CREATE INDEX idx_crediarios_cliente ON crediarios (cliente_id);

CREATE TABLE crediario_parcelas (
  id INTEGER PRIMARY KEY,
  crediario_id INTEGER NOT NULL REFERENCES crediarios (id),
  numero INTEGER NOT NULL CHECK (numero > 0),
  vencimento TEXT NOT NULL,
  valor_centavos INTEGER NOT NULL CHECK (valor_centavos > 0),
  UNIQUE (crediario_id, numero)
) STRICT;
CREATE INDEX idx_parcelas_vencimento ON crediario_parcelas (vencimento);

-- Um acerto do cliente: pode quitar várias parcelas e usar várias formas de pagamento.
-- total = baixas de parcela do tipo recebimento + juros.
CREATE TABLE recebimentos (
  id INTEGER PRIMARY KEY,
  cliente_id INTEGER NOT NULL REFERENCES clientes (id),
  caixa_id INTEGER NOT NULL REFERENCES caixas (id),
  status TEXT NOT NULL DEFAULT 'concluido' CHECK (status IN ('concluido', 'cancelado')),
  juros_centavos INTEGER NOT NULL DEFAULT 0 CHECK (juros_centavos >= 0),
  total_centavos INTEGER NOT NULL CHECK (total_centavos >= 0),
  observacao TEXT,
  criado_em TEXT NOT NULL,
  cancelado_em TEXT,
  motivo_cancelamento TEXT,
  CHECK ((status = 'cancelado') = (cancelado_em IS NOT NULL AND motivo_cancelamento IS NOT NULL))
) STRICT;
CREATE INDEX idx_recebimentos_cliente ON recebimentos (cliente_id);
CREATE INDEX idx_recebimentos_data ON recebimentos (criado_em);

-- IMUTÁVEL. O que falta pagar da parcela = valor da parcela - soma das baixas. Grave por baixarParcela().
CREATE TABLE parcela_baixas (
  id INTEGER PRIMARY KEY,
  parcela_id INTEGER NOT NULL REFERENCES crediario_parcelas (id),
  tipo TEXT NOT NULL CHECK (tipo IN ('recebimento', 'desconto', 'devolucao', 'cancelamento', 'perda', 'estorno')),
  valor_centavos INTEGER NOT NULL,
  recebimento_id INTEGER REFERENCES recebimentos (id),
  devolucao_id INTEGER REFERENCES devolucoes (id),
  estorno_de_id INTEGER UNIQUE REFERENCES parcela_baixas (id),
  observacao TEXT,
  criado_em TEXT NOT NULL,
  CHECK (CASE WHEN tipo = 'estorno' THEN valor_centavos < 0 ELSE valor_centavos > 0 END),
  CHECK ((tipo = 'estorno') = (estorno_de_id IS NOT NULL)),
  CHECK (tipo <> 'recebimento' OR recebimento_id IS NOT NULL),
  CHECK (tipo <> 'devolucao' OR devolucao_id IS NOT NULL)
) STRICT;
CREATE INDEX idx_baixas_parcela ON parcela_baixas (parcela_id);
CREATE INDEX idx_baixas_recebimento ON parcela_baixas (recebimento_id);
CREATE INDEX idx_baixas_devolucao ON parcela_baixas (devolucao_id);

-- ===== Contas a pagar =====
CREATE TABLE categorias_despesa (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (trim(nome) <> ''),
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1))
) STRICT;

-- Modelo de despesa fixa (aluguel, luz). Gera uma conta por mês.
CREATE TABLE despesas_fixas (
  id INTEGER PRIMARY KEY,
  descricao TEXT NOT NULL CHECK (trim(descricao) <> ''),
  categoria_despesa_id INTEGER REFERENCES categorias_despesa (id),
  fornecedor_id INTEGER REFERENCES fornecedores (id),
  valor_centavos INTEGER NOT NULL CHECK (valor_centavos > 0),
  dia_vencimento INTEGER NOT NULL CHECK (dia_vencimento BETWEEN 1 AND 31),
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  criado_em TEXT NOT NULL
) STRICT;

CREATE TABLE contas_pagar (
  id INTEGER PRIMARY KEY,
  descricao TEXT NOT NULL CHECK (trim(descricao) <> ''),
  categoria_despesa_id INTEGER REFERENCES categorias_despesa (id),
  fornecedor_id INTEGER REFERENCES fornecedores (id),
  entrada_id INTEGER REFERENCES entradas (id), -- boleto de uma compra
  despesa_fixa_id INTEGER REFERENCES despesas_fixas (id),
  competencia TEXT CHECK (competencia GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]'), -- mês da despesa fixa
  numero_documento TEXT,
  parcela INTEGER NOT NULL DEFAULT 1 CHECK (parcela > 0),
  total_parcelas INTEGER NOT NULL DEFAULT 1,
  vencimento TEXT NOT NULL,
  valor_centavos INTEGER NOT NULL CHECK (valor_centavos > 0),
  juros_centavos INTEGER NOT NULL DEFAULT 0 CHECK (juros_centavos >= 0),
  desconto_centavos INTEGER NOT NULL DEFAULT 0 CHECK (desconto_centavos >= 0),
  status TEXT NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta', 'paga', 'cancelada')),
  observacao TEXT,
  criado_em TEXT NOT NULL,
  paga_em TEXT,
  cancelada_em TEXT,
  motivo_cancelamento TEXT,
  UNIQUE (despesa_fixa_id, competencia),
  CHECK (parcela <= total_parcelas),
  CHECK (desconto_centavos <= valor_centavos + juros_centavos),
  CHECK ((status = 'paga') = (paga_em IS NOT NULL)),
  CHECK ((status = 'cancelada') = (cancelada_em IS NOT NULL AND motivo_cancelamento IS NOT NULL))
) STRICT;
CREATE INDEX idx_contas_vencimento ON contas_pagar (status, vencimento);
CREATE INDEX idx_contas_fornecedor ON contas_pagar (fornecedor_id);
CREATE INDEX idx_contas_entrada ON contas_pagar (entrada_id);

-- ===== Dinheiro que entrou e saiu =====
-- IMUTÁVEL. Positivo = recebido, negativo = pago ou devolvido. Grave por registrarPagamento().
-- Pertence a exatamente um documento.
CREATE TABLE pagamentos (
  id INTEGER PRIMARY KEY,
  venda_id INTEGER REFERENCES vendas (id),
  devolucao_id INTEGER REFERENCES devolucoes (id),
  recebimento_id INTEGER REFERENCES recebimentos (id),
  conta_pagar_id INTEGER REFERENCES contas_pagar (id),
  forma TEXT NOT NULL CHECK (forma IN ('dinheiro', 'pix', 'debito', 'credito', 'transferencia', 'boleto',
    'crediario', 'credito_loja', 'troca')),
  valor_centavos INTEGER NOT NULL CHECK (valor_centavos <> 0),
  parcelas_cartao INTEGER NOT NULL DEFAULT 1 CHECK (parcelas_cartao BETWEEN 1 AND 24),
  entregue_centavos INTEGER, -- dinheiro que o cliente entregou; troco = entregue - valor
  estorno_de_id INTEGER UNIQUE REFERENCES pagamentos (id),
  criado_em TEXT NOT NULL,
  CHECK ((venda_id IS NOT NULL) + (devolucao_id IS NOT NULL) + (recebimento_id IS NOT NULL)
    + (conta_pagar_id IS NOT NULL) = 1),
  CHECK (parcelas_cartao = 1 OR forma = 'credito'),
  CHECK (entregue_centavos IS NULL OR (forma = 'dinheiro' AND entregue_centavos >= valor_centavos))
) STRICT;
CREATE INDEX idx_pagamentos_venda ON pagamentos (venda_id);
CREATE INDEX idx_pagamentos_devolucao ON pagamentos (devolucao_id);
CREATE INDEX idx_pagamentos_recebimento ON pagamentos (recebimento_id);
CREATE INDEX idx_pagamentos_conta ON pagamentos (conta_pagar_id);
CREATE INDEX idx_pagamentos_data ON pagamentos (criado_em);

-- IMUTÁVEL. Livro do caixa. Pagamento em forma que traz dinheiro gera um lançamento; sangria e suprimento
-- não têm pagamento.
CREATE TABLE caixa_lancamentos (
  id INTEGER PRIMARY KEY,
  caixa_id INTEGER NOT NULL REFERENCES caixas (id),
  tipo TEXT NOT NULL CHECK (tipo IN ('venda', 'estorno_venda', 'devolucao', 'recebimento', 'conta_paga',
    'sangria', 'suprimento', 'estorno')),
  forma TEXT NOT NULL CHECK (forma IN ('dinheiro', 'pix', 'debito', 'credito', 'transferencia', 'boleto')),
  valor_centavos INTEGER NOT NULL CHECK (valor_centavos <> 0),
  pagamento_id INTEGER UNIQUE REFERENCES pagamentos (id),
  descricao TEXT NOT NULL CHECK (trim(descricao) <> ''),
  criado_em TEXT NOT NULL,
  CHECK (tipo <> 'sangria' OR (valor_centavos < 0 AND forma = 'dinheiro')),
  CHECK (tipo <> 'suprimento' OR (valor_centavos > 0 AND forma = 'dinheiro')),
  CHECK ((tipo IN ('sangria', 'suprimento')) = (pagamento_id IS NULL))
) STRICT;
CREATE INDEX idx_lancamentos_caixa ON caixa_lancamentos (caixa_id);
CREATE INDEX idx_lancamentos_data ON caixa_lancamentos (criado_em);

-- ===== Balanço =====
CREATE TABLE balancos (
  id INTEGER PRIMARY KEY,
  descricao TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'em_andamento' CHECK (status IN ('em_andamento', 'concluido', 'cancelado')),
  categoria_id INTEGER REFERENCES categorias (id), -- balanço parcial; nulo = todas
  marca_id INTEGER REFERENCES marcas (id),
  criado_em TEXT NOT NULL,
  concluido_em TEXT
) STRICT;

-- saldo_sistema é o disponível no momento em que a peça foi contada, para a venda feita durante o balanço
-- não virar diferença. Diferença = quantidade_contada - saldo_sistema.
CREATE TABLE balanco_itens (
  balanco_id INTEGER NOT NULL REFERENCES balancos (id),
  variacao_id INTEGER NOT NULL REFERENCES variacoes (id),
  quantidade_contada INTEGER NOT NULL CHECK (quantidade_contada >= 0),
  saldo_sistema INTEGER NOT NULL,
  contado_em TEXT NOT NULL,
  PRIMARY KEY (balanco_id, variacao_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX idx_balanco_itens_variacao ON balanco_itens (variacao_id);
`;

const VIEWS = `
-- Peça pronta para mostrar: descrição, preço e custo que valem agora, e saldo.
CREATE VIEW v_variacoes AS
SELECT
  v.id AS variacao_id, v.produto_id, v.tamanho_id, v.cor_id, v.codigo_barras,
  p.nome AS produto_nome, p.referencia, t.nome AS tamanho_nome, t.ordem AS tamanho_ordem, c.nome AS cor_nome,
  p.nome || CASE WHEN v.cor_id = 1 THEN '' ELSE ' ' || c.nome END
    || CASE WHEN v.tamanho_id = 1 THEN '' ELSE ' ' || t.nome END AS descricao,
  p.categoria_id, p.marca_id, p.colecao_id, p.fornecedor_id,
  COALESCE(v.custo_centavos, p.custo_centavos) AS custo_centavos,
  COALESCE(v.preco_centavos, p.preco_centavos) AS preco_tabela_centavos,
  -- A promoção só vale para o tamanho que ela deixa mais barato.
  MIN(COALESCE(v.preco_centavos, p.preco_centavos), COALESCE(p.preco_promocional_centavos, v.preco_centavos, p.preco_centavos))
    AS preco_centavos,
  COALESCE(v.estoque_minimo, p.estoque_minimo) AS estoque_minimo,
  COALESCE(s.disponivel, 0) AS disponivel,
  COALESCE(s.condicional, 0) AS condicional,
  COALESCE(s.disponivel, 0) + COALESCE(s.condicional, 0) AS total_da_loja,
  v.ativo AND p.ativo AS ativo
FROM variacoes v
JOIN produtos p ON p.id = v.produto_id
JOIN tamanhos t ON t.id = v.tamanho_id
JOIN cores c ON c.id = v.cor_id
LEFT JOIN saldos s ON s.variacao_id = v.id;

-- Parcelas do fiado com o que falta pagar. Vencida: aberto_centavos > 0 e vencimento < hoje.
CREATE VIEW v_parcelas AS
SELECT
  cp.id AS parcela_id, cp.crediario_id, cr.cliente_id, cr.venda_id, cp.numero, cp.vencimento, cp.valor_centavos,
  COALESCE((SELECT SUM(b.valor_centavos) FROM parcela_baixas b WHERE b.parcela_id = cp.id), 0) AS baixado_centavos,
  cp.valor_centavos
    - COALESCE((SELECT SUM(b.valor_centavos) FROM parcela_baixas b WHERE b.parcela_id = cp.id), 0) AS aberto_centavos
FROM crediario_parcelas cp
JOIN crediarios cr ON cr.id = cp.crediario_id;

-- Fonte única de receita e lucro dos relatórios: vendas válidas positivas, devoluções negativas, na data de cada uma.
-- Lucro bruto = receita_centavos - custo_centavos.
CREATE VIEW v_resultado_itens AS
SELECT
  'venda' AS tipo, ve.id AS documento_id, ve.criado_em, ve.cliente_id, ve.vendedor_id, vi.variacao_id,
  vi.quantidade, vi.total_centavos - vi.desconto_rateado_centavos AS receita_centavos,
  vi.quantidade * vi.custo_unitario_centavos AS custo_centavos
FROM venda_itens vi
JOIN vendas ve ON ve.id = vi.venda_id
WHERE ve.status = 'concluida'
UNION ALL
SELECT
  'devolucao', d.id, d.criado_em, d.cliente_id, d.vendedor_id, di.variacao_id,
  -di.quantidade, -di.total_centavos, -di.quantidade * di.custo_unitario_centavos
FROM devolucao_itens di
JOIN devolucoes d ON d.id = di.devolucao_id
WHERE d.status = 'concluida';

CREATE VIEW v_creditos_cliente AS
SELECT cliente_id, SUM(valor_centavos) AS saldo_centavos FROM creditos_cliente GROUP BY cliente_id;
`;

const GATILHOS_DE_REGRA = `
CREATE TRIGGER trg_movimentacoes_saldo AFTER INSERT ON movimentacoes
BEGIN
  INSERT INTO saldos (variacao_id, disponivel, condicional) VALUES (NEW.variacao_id, 0, 0)
    ON CONFLICT (variacao_id) DO NOTHING;
  UPDATE saldos
    SET disponivel = disponivel + NEW.delta_disponivel, condicional = condicional + NEW.delta_condicional
    WHERE variacao_id = NEW.variacao_id;
END;

CREATE TRIGGER trg_vendas_congeladas BEFORE UPDATE ON vendas
WHEN OLD.status = 'cancelada'
  OR NEW.cliente_id IS NOT OLD.cliente_id OR NEW.caixa_id IS NOT OLD.caixa_id
  OR NEW.condicional_id IS NOT OLD.condicional_id
  OR NEW.subtotal_centavos <> OLD.subtotal_centavos OR NEW.desconto_centavos <> OLD.desconto_centavos
  OR NEW.total_centavos <> OLD.total_centavos OR NEW.criado_em <> OLD.criado_em
BEGIN SELECT RAISE(ABORT, 'Uma venda registrada não pode ser alterada, só cancelada uma vez.'); END;

CREATE TRIGGER trg_devolucoes_congeladas BEFORE UPDATE ON devolucoes
WHEN OLD.status = 'cancelada' OR NEW.venda_id IS NOT OLD.venda_id OR NEW.venda_nova_id IS NOT OLD.venda_nova_id
  OR NEW.cliente_id IS NOT OLD.cliente_id OR NEW.caixa_id IS NOT OLD.caixa_id
  OR NEW.total_centavos <> OLD.total_centavos OR NEW.abatido_venda_centavos <> OLD.abatido_venda_centavos
  OR NEW.reembolsado_centavos <> OLD.reembolsado_centavos OR NEW.credito_centavos <> OLD.credito_centavos
  OR NEW.abatido_fiado_centavos <> OLD.abatido_fiado_centavos OR NEW.criado_em <> OLD.criado_em
BEGIN SELECT RAISE(ABORT, 'Uma devolução registrada não pode ser alterada, só cancelada uma vez.'); END;

CREATE TRIGGER trg_recebimentos_congelados BEFORE UPDATE ON recebimentos
WHEN OLD.status = 'cancelado' OR NEW.cliente_id <> OLD.cliente_id OR NEW.caixa_id <> OLD.caixa_id
  OR NEW.total_centavos <> OLD.total_centavos OR NEW.juros_centavos <> OLD.juros_centavos
  OR NEW.criado_em <> OLD.criado_em
BEGIN SELECT RAISE(ABORT, 'Um recebimento registrado não pode ser alterado, só cancelado uma vez.'); END;

CREATE TRIGGER trg_devolucao_quantidade BEFORE INSERT ON devolucao_itens
WHEN NEW.venda_item_id IS NOT NULL AND NEW.quantidade + (
    SELECT COALESCE(SUM(di.quantidade), 0) FROM devolucao_itens di
    JOIN devolucoes d ON d.id = di.devolucao_id
    WHERE di.venda_item_id = NEW.venda_item_id AND d.status = 'concluida'
  ) > (SELECT quantidade FROM venda_itens WHERE id = NEW.venda_item_id)
BEGIN SELECT RAISE(ABORT, 'A quantidade devolvida é maior que a quantidade vendida.'); END;

CREATE TRIGGER trg_entrada_itens_inserir BEFORE INSERT ON entrada_itens
WHEN (SELECT status FROM entradas WHERE id = NEW.entrada_id) <> 'rascunho'
BEGIN SELECT RAISE(ABORT, 'Esta entrada já foi confirmada e não pode mais ser alterada.'); END;
CREATE TRIGGER trg_entrada_itens_alterar BEFORE UPDATE ON entrada_itens
WHEN (SELECT status FROM entradas WHERE id = OLD.entrada_id) <> 'rascunho'
BEGIN SELECT RAISE(ABORT, 'Esta entrada já foi confirmada e não pode mais ser alterada.'); END;
CREATE TRIGGER trg_entrada_itens_apagar BEFORE DELETE ON entrada_itens
WHEN (SELECT status FROM entradas WHERE id = OLD.entrada_id) <> 'rascunho'
BEGIN SELECT RAISE(ABORT, 'Esta entrada já foi confirmada e não pode mais ser alterada.'); END;
CREATE TRIGGER trg_entradas_apagar BEFORE DELETE ON entradas WHEN OLD.status <> 'rascunho'
BEGIN SELECT RAISE(ABORT, 'Entrada confirmada não pode ser apagada, só cancelada.'); END;

CREATE TRIGGER trg_lancamento_caixa_fechado BEFORE INSERT ON caixa_lancamentos
WHEN (SELECT status FROM caixas WHERE id = NEW.caixa_id) = 'fechado'
BEGIN SELECT RAISE(ABORT, 'Este caixa já foi fechado.'); END;
CREATE TRIGGER trg_caixa_nao_reabre BEFORE UPDATE ON caixas WHEN OLD.status = 'fechado'
BEGIN SELECT RAISE(ABORT, 'Este caixa já foi fechado.'); END;
`;

/** Só INSERT. */
const IMUTAVEIS = [
  'movimentacoes',
  'venda_itens',
  'devolucao_itens',
  'creditos_cliente',
  'parcela_baixas',
  'pagamentos',
  'caixa_lancamentos',
];
/** Podem mudar de situação, mas nunca somem. */
const NAO_APAGAVEIS = [
  'vendas',
  'devolucoes',
  'recebimentos',
  'crediarios',
  'crediario_parcelas',
  'condicionais',
  'condicional_itens',
  'caixas',
  'caixa_conferencias',
];

const gatilhosDeProtecao = [
  ...IMUTAVEIS.map(
    (t) => `CREATE TRIGGER trg_${t}_sem_update BEFORE UPDATE ON ${t}
      BEGIN SELECT RAISE(ABORT, 'Registro definitivo: corrija com um novo lançamento.'); END;`,
  ),
  ...[...IMUTAVEIS, ...NAO_APAGAVEIS].map(
    (t) => `CREATE TRIGGER trg_${t}_sem_delete BEFORE DELETE ON ${t}
      BEGIN SELECT RAISE(ABORT, 'Este registro faz parte do histórico e não pode ser apagado.'); END;`,
  ),
].join('\n');

const DADOS_INICIAIS = `
INSERT INTO tamanhos (id, nome, ordem) VALUES
  (1, 'Único', 0), (2, 'PP', 10), (3, 'P', 20), (4, 'M', 30), (5, 'G', 40), (6, 'GG', 50), (7, 'XG', 60),
  (8, '34', 134), (9, '36', 136), (10, '38', 138), (11, '40', 140), (12, '42', 142), (13, '44', 144),
  (14, '46', 146), (15, '48', 148), (16, '50', 150);
INSERT INTO cores (id, nome, hex) VALUES
  (1, 'Única', NULL), (2, 'Preto', '#1a1a1a'), (3, 'Branco', '#ffffff'), (4, 'Cinza', '#8a8a8a'),
  (5, 'Azul', '#2458a6'), (6, 'Azul-marinho', '#1b2a49'), (7, 'Vermelho', '#c0272d'), (8, 'Rosa', '#e87ea1'),
  (9, 'Verde', '#2f7d4f'), (10, 'Amarelo', '#f2c230'), (11, 'Bege', '#d9c3a0'), (12, 'Marrom', '#6b4226'),
  (13, 'Jeans', '#4a6a8a'), (14, 'Estampado', NULL);
INSERT INTO categorias_despesa (nome) VALUES
  ('Mercadoria'), ('Aluguel'), ('Água, luz e internet'), ('Salários e comissões'), ('Impostos'), ('Outras');
`;

export const inicial: Migracao = {
  numero: 1,
  nome: 'inicial',
  aplicar: [TABELAS, VIEWS, GATILHOS_DE_REGRA, gatilhosDeProtecao, DADOS_INICIAIS].join('\n'),
};
