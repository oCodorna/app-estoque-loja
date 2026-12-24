import { randomUUID } from 'node:crypto';
import { codigoDaLoja, lojaVazia } from '../loja';
import type { Migracao } from '../migrador';

/** Diz de que loja são os dados. Vai junto em toda cópia, e a marca do pendrive leva o mesmo código. */
export const codigoNoBanco: Migracao = {
  numero: 501,
  nome: 'código da loja',
  aplicar: (banco) => {
    // Loja que já tem dados pode ter cópias sem o código: ele tem de sair igual nelas.
    const codigo = lojaVazia(banco) ? randomUUID() : codigoDaLoja(banco);
    banco.script('CREATE TABLE loja (id INTEGER PRIMARY KEY CHECK (id = 1), codigo TEXT NOT NULL) STRICT');
    banco.executar('INSERT INTO loja (id, codigo) VALUES (1, ?)', [codigo]);
  },
};
