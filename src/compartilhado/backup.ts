export type TipoBackup = 'diario' | 'fechamento' | 'manual' | 'antes-restaurar' | 'antes-atualizar';

export const ROTULO_BACKUP: Record<TipoBackup, string> = {
  diario: 'Automática do dia',
  fechamento: 'Ao fechar o programa',
  manual: 'Feita por você',
  'antes-restaurar': 'Guardada antes de restaurar',
  'antes-atualizar': 'Guardada antes de atualizar o programa',
};

/** Uma linha da tabela "Onde as cópias são guardadas". */
export interface LugarDaCopia {
  /** O caminho não serve para identificar: dois pendrives podem estar com a mesma letra. */
  id: string;
  pasta: string;
  /** Pendrive ou pasta que a pessoa escolheu. Falso = neste computador. */
  extra: boolean;
  /** null = ainda não copiou. */
  ok: boolean | null;
  /** Motivo da falha, em português. */
  mensagem: string | null;
  /** O Windows mudou a letra: como a pessoa tinha escolhido. */
  antes?: string;
}

export interface SituacaoBackup {
  nivel: 'ok' | 'atencao' | 'erro';
  /** Frase para o aviso. null quando está tudo certo. */
  mensagem: string | null;
  ultimoSucessoEm: string | null;
  pastaLocal: string;
  /** Pasta dentro dos dados do programa, em uso porque a pastaLocal não aceitou a cópia. */
  pastaReserva?: string;
  pastasExtras: string[];
  lugares: LugarDaCopia[];
}

export interface CopiaDisponivel {
  caminho: string;
  pasta: string;
  criadaEm: string;
  tipo: TipoBackup;
  tamanhoBytes: number;
  /** Data no futuro: feita com o relógio do computador errado. Vai para o fim da lista. */
  dataErrada?: boolean;
}

/** A pasta escolhida tem cópias de outra loja. */
export interface OutraLoja {
  /** A última que foi feita, com alguma coisa dentro. */
  copia: CopiaDisponivel;
  /** Último lançamento que está na cópia. */
  copiaAte: string;
  /** Último lançamento dos dados abertos. null = loja vazia. */
  dadosAte: string | null;
  /** Falso = os dados abertos são mais novos: restaurar jogaria fora o que já foi feito. */
  podeRestaurar: boolean;
  /** Só quando a cópia tem data depois de hoje: o que o relógio deste computador mostra, para a pessoa conferir. */
  dataDoComputador?: string;
}

/** Arquivo que não deu para ler fica fora das cópias, e a tela diz qual é. */
export interface ListaDeCopias {
  copias: CopiaDisponivel[];
  ilegiveis: string[];
}
