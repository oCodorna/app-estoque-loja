import type { SituacaoBackup } from '../compartilhado/backup';
import { traduzirErro } from './nucleo/erros';

const LIMITE_MS = 90 * 1000;

/** Fecha o programa com a cópia de segurança. Sem Electron aqui, para os testes. */
export function criarEncerramento(dep: {
  dadosAbertos: () => boolean;
  /** Cópia que já estava em andamento. */
  esperarFila: () => Promise<void>;
  copiar: () => Promise<SituacaoBackup>;
  copiaPendente: () => boolean;
  /** Vai sair sem a cópia terminar: guarda o aviso para a próxima abertura. */
  anotarInacabada: () => void;
  avisarTela: (fechando: boolean) => void;
  /** A cópia falhou. true = fechar assim mesmo. */
  perguntar: (falha: string) => Promise<boolean>;
  sair: () => void;
}) {
  let fechando = false;
  let perguntando = false;
  let desligando = false;
  let inacabada = false;

  async function copiar(): Promise<string | null> {
    const demorou = () => {
      inacabada = true;
      return 'A cópia de segurança está demorando demais.';
    };
    inacabada = false;
    try {
      // O tempo da cópia que já estava em andamento (a do caixa, por exemplo) não conta para a de fechar.
      if ((await comLimite(dep.esperarFila().then(() => true), LIMITE_MS)) === null) return demorou();
      if (!dep.dadosAbertos()) return null;
      const situacao = await comLimite(dep.copiar(), LIMITE_MS);
      if (situacao === null) return demorou();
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
    if (inacabada) dep.anotarInacabada();
    dep.sair();
  }

  return {
    fechar,
    /**
     * O Windows quer desligar. true = peça para ele esperar: falta cópia em algum lugar, e o programa fecha sozinho
     * quando ela terminar. O Windows mostra que o programa está segurando, e a pessoa pode desligar assim mesmo.
     * motivos vem do Electron: "critical" (forçado) e "close-app" (instalador) não esperam.
     */
    desligar(motivos: readonly string[]): boolean {
      if (motivos.includes('critical') || motivos.includes('close-app') || perguntando) return false;
      if (!fechando && !dep.copiaPendente()) return false;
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
