import { paraMomento } from '../../compartilhado/datas';
import type { Banco } from '../banco/driver';
import type { ServicoBackup } from '../backup/servico';
import type { Plataforma } from '../plataforma';

/** O que todo serviço recebe. O relógio vem de fora para os testes e o gerador de dados poderem fixar a data. */
export interface Contexto {
  readonly banco: Banco;
  /** Momento atual, "AAAA-MM-DD HH:MM:SS". Use sempre este, nunca new Date() no serviço. */
  agora(): string;
}

/** O que cada operação de módulo recebe. */
export interface ContextoOperacao extends Contexto {
  readonly plataforma: Plataforma;
  readonly backup: ServicoBackup;
  readonly sistema: {
    versao: string;
    /** Por que os dados não abriram, ou null. Nesse caso ctx.banco lança erro e só a restauração funciona. */
    problemaNosDados(): string | null;
  };
}

export const relogioReal = () => paraMomento(new Date());
export const hoje = (ctx: Contexto) => ctx.agora().slice(0, 10);
