import type { Migracao } from '../../../principal/banco/migrador';

export const migracoes: Migracao[] = [
  {
    numero: 200,
    nome: 'vendas-chaves',
    // Uma linha por venda ou troca gravada pela tela. Repetir a mesma chave devolve o resultado guardado, sem gravar
    // de novo: protege de clique duplo e de resposta perdida.
    aplicar: `
      CREATE TABLE vendas_chaves (
        chave TEXT PRIMARY KEY,
        conteudo TEXT NOT NULL,
        resultado TEXT NOT NULL CHECK (json_valid(resultado)),
        criado_em TEXT NOT NULL
      ) STRICT, WITHOUT ROWID;`,
  },
];
