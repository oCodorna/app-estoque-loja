import type { SituacaoBackup } from '../compartilhado/backup';
import { traduzirErro } from './nucleo/erros';

const LIMITE_MS = 90 * 1000;

/** Fecha o programa com a cópia de segurança. Sem Electron aqui, para os testes. */
export function criarEncerramento(dep: {
  dadosAbertos: () => boolean;
  copiar: () => Promise<SituacaoBackup>;
  temGravacaoNova: () => boolean;
  avisarTela: (fechando: boolean) => void;
  /** A cópia falhou. true = fechar assim mesmo. */
  perguntar: (falha: string) => Promise<boolean>;
  sair: () => void;
}) {
  let fechando = false;
  let perguntando = false;
  let desligando = false;

  async function copiar(): Promise<string | null> {
    if (!dep.dadosAbertos()) return null;
    try {
      const situacao = await comLimite(dep.copiar(), LIMITE_MS);
      if (situacao === null) return 'A cópia de segurança está demorando demais.';
      return situacao.nivel === 'erro' ? situacao.mensagem : null;
    } catch (erro) {
      return traduzirErro(erro).mensagem;
    }
  }

  async function fechar(): Promise<void> {
    if (fechando) return;
    fechando = true;
    dep.avisarTela(true);
    const falha = await copiar();
    // Com o Windows desligando não há quem responda. O aviso de falha fica guardado e aparece quando abrir de novo.
    if (falha !== null && !desligando) {
      perguntando = true;
      const sair = await dep.perguntar(falha);
      perguntando = false;
      if (!sair) {
        fechando = false;
        dep.avisarTela(false);
        return;
      }
    }
    dep.sair();
  }

  return {
    fechar,
    /**
     * O Windows quer desligar. true = peça para ele esperar: há gravação sem cópia, e o programa fecha sozinho quando ela
     * terminar. O Windows mostra que o programa está segurando, e a pessoa pode desligar assim mesmo.
     * motivos vem do Electron: "critical" (forçado) e "close-app" (instalador) não esperam.
     */
    desligar(motivos: readonly string[]): boolean {
      if (motivos.includes('critical') || motivos.includes('close-app') || perguntando) return false;
      if (!fechando && !dep.temGravacaoNova()) return false;
      desligando = true;
      void fechar();
      return true;
    },
  };
}

/** null = passou do limite. */
function comLimite<T>(promessa: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((ok, falhou) => {
    const relogio = setTimeout(() => {
      ok(null);
    }, ms);
    promessa.then(ok, falhou).finally(() => {
      clearTimeout(relogio);
    });
  });
}
