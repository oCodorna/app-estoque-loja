/** Uma operação do processo principal: o que recebe e o que devolve. */
export interface Operacao<Entrada, Saida> {
  entrada: Entrada;
  saida: Saida;
}

/** Forma de todo contrato de módulo: nome da operação → Operacao. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Contrato<C> = { [K in keyof C]: Operacao<any, any> };

export type Entrada<C extends Contrato<C>, K extends keyof C> = C[K]['entrada'];
export type Saida<C extends Contrato<C>, K extends keyof C> = C[K]['saida'];
