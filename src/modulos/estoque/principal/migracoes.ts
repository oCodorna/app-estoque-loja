import type { Migracao } from '../../../principal/banco/migrador';

/** Medidas de partida; as das folhas são as dos modelos A4 mais vendidos e a pessoa pode mudar tudo na tela. */
const MODELOS_INICIAIS = `
INSERT INTO etiqueta_modelos (nome, tipo, largura_mm, altura_mm, colunas, linhas, margem_esquerda_mm,
  margem_superior_mm, espaco_horizontal_mm, espaco_vertical_mm) VALUES
  ('Rolo 40 x 25 mm, 1 coluna', 'termica', 40, 25, 1, 1, 0, 0, 0, 0),
  ('Rolo 50 x 30 mm, 2 colunas', 'termica', 50, 30, 2, 1, 1, 0, 2, 0),
  ('Rolo 33 x 22 mm, 3 colunas', 'termica', 33, 22, 3, 1, 1, 0, 2, 0),
  ('Folha A4, 65 etiquetas (38,2 x 21,2 mm)', 'folha', 38.2, 21.2, 5, 13, 4.5, 10.7, 2.5, 0),
  ('Folha A4, 33 etiquetas (63,5 x 25,4 mm)', 'folha', 63.5, 25.4, 3, 11, 7.2, 8.8, 2.5, 0),
  ('Folha A4, 21 etiquetas (63,5 x 38,1 mm)', 'folha', 63.5, 38.1, 3, 7, 7.2, 15.1, 2.5, 0);
`;

export const migracoesEstoque: Migracao[] = [
  {
    numero: 100,
    nome: 'etiquetas-e-importacoes',
    aplicar: `
CREATE TABLE etiqueta_modelos (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (trim(nome) <> ''),
  tipo TEXT NOT NULL CHECK (tipo IN ('termica', 'folha')),
  largura_mm REAL NOT NULL CHECK (largura_mm > 0),
  altura_mm REAL NOT NULL CHECK (altura_mm > 0),
  colunas INTEGER NOT NULL CHECK (colunas > 0),
  linhas INTEGER NOT NULL CHECK (linhas > 0),
  margem_esquerda_mm REAL NOT NULL CHECK (margem_esquerda_mm >= 0),
  margem_superior_mm REAL NOT NULL CHECK (margem_superior_mm >= 0),
  espaco_horizontal_mm REAL NOT NULL CHECK (espaco_horizontal_mm >= 0),
  espaco_vertical_mm REAL NOT NULL CHECK (espaco_vertical_mm >= 0)
) STRICT;
-- Uma linha por planilha importada. conteudo_hash impede importar a mesma planilha duas vezes, mesmo com outro nome.
CREATE TABLE importacoes (
  id INTEGER PRIMARY KEY,
  nome_arquivo TEXT NOT NULL,
  conteudo_hash TEXT NOT NULL UNIQUE,
  linhas INTEGER NOT NULL,
  pecas INTEGER NOT NULL,
  criado_em TEXT NOT NULL
) STRICT;
${MODELOS_INICIAIS}`,
  },
  {
    numero: 500,
    nome: 'miniaturas',
    // Tabela à parte: numa coluna depois da foto, o SQLite passaria pela foto inteira para chegar à miniatura.
    // As fotos que já existem ganham a delas aos poucos (miniaturas.ts), para a atualização não demorar a abrir.
    aplicar: `
-- Cópia pequena da foto, em JPEG, para as listas. dados nulo = a foto não pôde ser reduzida.
CREATE TABLE produto_miniaturas (
  produto_id INTEGER PRIMARY KEY REFERENCES produto_fotos (produto_id) ON DELETE CASCADE,
  dados BLOB CHECK (length(dados) <= 20480)
) STRICT;
-- Foto trocada: a miniatura antiga não vale mais.
CREATE TRIGGER trg_produto_fotos_miniatura AFTER UPDATE ON produto_fotos
BEGIN
  DELETE FROM produto_miniaturas WHERE produto_id = NEW.produto_id;
END;`,
  },
  {
    numero: 502,
    nome: 'contas-da-entrada-guardada',
    // Só acrescenta uma coluna vazia: nada do que já existe muda.
    aplicar: `
-- Entrada para terminar: como a pessoa montou as contas a pagar (ContasGuardadas, em JSON). Ao concluir fica nulo.
ALTER TABLE entradas ADD COLUMN contas_guardadas TEXT CHECK (contas_guardadas IS NULL OR json_valid(contas_guardadas));`,
  },
];
