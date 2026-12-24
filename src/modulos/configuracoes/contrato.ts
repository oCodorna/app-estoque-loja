import type { CopiaDisponivel, ListaDeCopias, SituacaoBackup } from '../../compartilhado/backup';
import type { ConfigLoja } from '../../compartilhado/config-loja';
import type { Operacao } from '../../compartilhado/contrato';
import type { SituacaoRelogio } from '../../compartilhado/relogio';

export interface ContratoConfiguracoes {
  'configuracoes.loja.ler': Operacao<undefined, ConfigLoja>;
  'configuracoes.loja.gravar': Operacao<Partial<ConfigLoja>, null>;
  /** Responde mesmo se os dados não abriram. */
  'configuracoes.backup.situacao': Operacao<
    undefined,
    { versao: string; problemaNosDados: string | null; podeComecarDoZero: boolean; backup: SituacaoBackup }
  >;
  'configuracoes.backup.copiarAgora': Operacao<undefined, SituacaoBackup>;
  /**
   * Sem entrada, abre a janela de escolher pasta; null = cancelou. Se a resposta traz `restaurar`, nada foi adicionado: a
   * pasta já tem cópias com dados, e a loja está vazia ou as cópias são de outro computador. Para usar a pasta assim mesmo,
   * repita com ela e assimMesmo.
   */
  'configuracoes.backup.adicionarPasta': Operacao<
    { pasta: string; assimMesmo: boolean } | undefined,
    (SituacaoBackup & { restaurar?: CopiaDisponivel }) | null
  >;
  'configuracoes.backup.removerPasta': Operacao<{ pasta: string }, SituacaoBackup>;
  'configuracoes.backup.listar': Operacao<undefined, ListaDeCopias>;
  /** Abre a janela de escolher arquivo, para cópia guardada em outro lugar. null = cancelou. */
  'configuracoes.backup.escolherArquivo': Operacao<undefined, { caminho: string; nome: string } | null>;
  'configuracoes.backup.restaurar': Operacao<{ caminho: string }, null>;
  /** Só quando os dados sumiram (podeComecarDoZero). */
  'configuracoes.backup.comecarDoZero': Operacao<undefined, null>;
  'configuracoes.relogio.situacao': Operacao<undefined, SituacaoRelogio>;
  /** A pessoa conferiu e a data do computador está certa. */
  'configuracoes.relogio.confirmar': Operacao<undefined, SituacaoRelogio>;
}
