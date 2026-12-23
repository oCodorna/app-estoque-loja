import type { SituacaoBackup } from './backup';
import type { Resultado } from './resultado';

/** Avisos que o processo principal manda sem a tela pedir. */
export interface Eventos {
  'backup:situacao': SituacaoBackup;
  /** O programa está fazendo a última cópia antes de fechar. false = a pessoa desistiu de fechar. */
  'programa:fechando': boolean;
}
export type NomeEvento = keyof Eventos;

/** O único objeto que a tela recebe do processo principal (window.loja). Use pelas funções de src/tela/ponte. */
export interface Ponte {
  chamar(nome: string, entrada: unknown): Promise<Resultado<unknown>>;
  ouvir<E extends NomeEvento>(evento: E, aoReceber: (dados: Eventos[E]) => void): () => void;
}

export const CANAL_OPERACAO = 'loja:operacao';
export const CANAL_EVENTO = 'loja:evento';
