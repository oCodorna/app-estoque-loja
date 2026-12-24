import type { Banco } from '../../../principal/banco/driver';
import type { Migracao } from '../../../principal/banco/migrador';

const DE_LETRAS = ['PP', 'P', 'M', 'G', 'GG', 'XG'];
const NOVOS = ['G1', 'G2', 'G3'];

/**
 * Cada um entra logo depois do último tamanho de letras em uso (o XG, na loja que não mexeu na lista) e dos anteriores a ele.
 * O que a loja já tem fica como está: nome, ordem e se está em uso.
 */
function acrescentar(banco: Banco): void {
  NOVOS.forEach((nome, i) => {
    if (banco.um('SELECT 1 FROM tamanhos WHERE normalizar(nome) = normalizar(?)', [nome])) return;
    const antes = [...DE_LETRAS, ...NOVOS.slice(0, i)];
    const ultimo = banco.valor<number>(
      `SELECT COALESCE(MAX(ordem) FILTER (WHERE ativo = 1), MAX(ordem), (SELECT MAX(ordem) FROM tamanhos)) FROM tamanhos
       WHERE normalizar(nome) IN (${antes.map(() => 'normalizar(?)').join(', ')})`,
      antes,
    );
    const seguinte = banco.valor<number | null>('SELECT MIN(ordem) FROM tamanhos WHERE ordem > ?', [ultimo]);
    // A tela numera de 10 em 10: entre dois vizinhos sempre cabem os três.
    const ordem = seguinte === null || seguinte - ultimo > 10 ? ultimo + 10 : ultimo + 1;
    banco.executar('INSERT INTO tamanhos (nome, ordem) VALUES (?, ?)', [nome, ordem]);
  });
}

export const migracoesCadastros: Migracao[] = [{ numero: 503, nome: 'tamanhos-g1-a-g3', aplicar: acrescentar }];
