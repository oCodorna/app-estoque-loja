import { chamar } from '../../../tela/ponte';
import { codigoDesconhecido, codigoRepetido, useFilaDeLeitura } from '../../../tela/componentes';
import type { Peca } from '../../comum/contrato';

/** Quatro números. Mais que isso num campo de quantidade é engano ou código de barras. */
export const MAXIMO_POR_PECA = 9999;

/** A leitura de uma peça nas telas que usam BuscaPeca: mesmo caminho e mesmas mensagens do campo de busca. */
export function useLerPeca(aoEscolher: (peca: Peca) => void): (codigo: string) => void {
  return useFilaDeLeitura(async (codigo) => {
    const peca = await chamar('comum.pecas.porCodigo', { codigo });
    if (peca) {
      aoEscolher(peca);
      return null;
    }
    const [achada, outra] = (await chamar('comum.pecas.buscar', { texto: codigo, limite: 100 })).filter((p) => p.referencia === codigo);
    if (!achada) return codigoDesconhecido(codigo);
    if (outra) return codigoRepetido(codigo);
    aoEscolher(achada);
    return null;
  });
}
