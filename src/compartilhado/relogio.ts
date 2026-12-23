export interface SituacaoRelogio {
  /** null = a data do computador combina com o último uso. */
  problema: {
    tipo: 'voltou' | 'pulou';
    /** O que o relógio do computador mostra. */
    agora: string;
    ultimoUso: string;
  } | null;
}
