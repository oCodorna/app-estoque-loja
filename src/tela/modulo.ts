import type { ComponentType } from 'react';

export interface RotaTela {
  /** Começa com "/<pasta do módulo>". Aceita parâmetro: "/estoque/produtos/:id". */
  caminho: string;
  titulo: string;
  componente: ComponentType;
  /** Rota de detalhe, que não aparece no menu. */
  foraDoMenu?: boolean;
}

export interface ModuloTela {
  /** Título do grupo no menu. */
  grupo: string;
  rotas: RotaTela[];
}

export const definirTelas = (modulo: ModuloTela): ModuloTela => modulo;
