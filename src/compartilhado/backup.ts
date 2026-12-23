export type TipoBackup = 'diario' | 'fechamento' | 'manual' | 'antes-restaurar' | 'antes-atualizar';

export const ROTULO_BACKUP: Record<TipoBackup, string> = {
  diario: 'Automática do dia',
  fechamento: 'Ao fechar o programa',
  manual: 'Feita por você',
  'antes-restaurar': 'Guardada antes de restaurar',
  'antes-atualizar': 'Guardada antes de atualizar o programa',
};

export interface ResultadoPasta {
  pasta: string;
  ok: boolean;
  /** Motivo da falha, em português. */
  mensagem: string | null;
}

export interface SituacaoBackup {
  nivel: 'ok' | 'atencao' | 'erro';
  /** Frase para o aviso. null quando está tudo certo. */
  mensagem: string | null;
  ultimoSucessoEm: string | null;
  pastaLocal: string;
  pastasExtras: string[];
  ultimosResultados: ResultadoPasta[];
}

export interface CopiaDisponivel {
  caminho: string;
  pasta: string;
  criadaEm: string;
  tipo: TipoBackup;
  tamanhoBytes: number;
}
