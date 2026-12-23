import type { CopiaDisponivel, SituacaoBackup } from '../../compartilhado/backup';
import type { ConfigLoja } from '../../compartilhado/config-loja';
import type { Operacao } from '../../compartilhado/contrato';

export interface ContratoConfiguracoes {
  'configuracoes.loja.ler': Operacao<undefined, ConfigLoja>;
  'configuracoes.loja.gravar': Operacao<Partial<ConfigLoja>, null>;
  /** Responde mesmo se os dados não abriram. */
  'configuracoes.backup.situacao': Operacao<
    undefined,
    { versao: string; problemaNosDados: string | null; backup: SituacaoBackup }
  >;
  'configuracoes.backup.copiarAgora': Operacao<undefined, SituacaoBackup>;
  /** Abre a janela de escolher pasta. null = cancelou. */
  'configuracoes.backup.adicionarPasta': Operacao<undefined, SituacaoBackup | null>;
  'configuracoes.backup.removerPasta': Operacao<{ pasta: string }, SituacaoBackup>;
  'configuracoes.backup.listar': Operacao<undefined, CopiaDisponivel[]>;
  /** Abre a janela de escolher arquivo, para cópia guardada em outro lugar. null = cancelou. */
  'configuracoes.backup.escolherArquivo': Operacao<undefined, { caminho: string; nome: string } | null>;
  'configuracoes.backup.restaurar': Operacao<{ caminho: string }, null>;
}
