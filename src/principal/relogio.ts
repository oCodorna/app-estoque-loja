import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { lerData, somarDias } from '../compartilhado/datas';
import type { SituacaoRelogio } from '../compartilhado/relogio';
import type { Banco } from './banco/driver';

/** Acerto automático da hora e troca de fuso ficam abaixo disto; um dia a menos, contado da noite para a manhã, passa. */
const VOLTA_ACEITA_MS = 2 * 60 * 60 * 1000;
/** Mais que férias coletivas. */
export const DIAS_SEM_USO_ACEITOS = 45;
const DIA_MS = 24 * 60 * 60 * 1000;
const PULO_ACEITO_MS = DIAS_SEM_USO_ACEITOS * DIA_MS;
/** Pulo maior que este é aceito, mas pode ser o mês trocado: a limpeza das cópias espera a data ser usada uns dias. */
const DIAS_DE_PULO = 3;
const DIAS_ATE_LIMPAR = 2;
/** De quanto em quanto tempo o último uso vai para o disco. */
const INTERVALO_GRAVACAO_MS = 10 * 60 * 1000;

const FORMATO = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

/**
 * Compara a data do computador com o último uso do programa. O último uso fica ao lado do banco, não dentro: é sobre
 * este computador, e assim um registro antigo com data errada não volta a acusar depois que a pessoa confirmou.
 */
export interface ServicoRelogio {
  /** Confere agora e, se estiver tudo certo, anota este momento como o último uso. */
  conferir(): SituacaoRelogio;
  /** Falso enquanto a data é suspeita ou não há com o que comparar: nesse caso não se apaga cópia. */
  confiavel(): boolean;
  /** Confiável e sem ter pulado há pouco: pode apagar cópia vencida. */
  assentado(): boolean;
  /** Banco aberto. Sem anotação de último uso (computador novo), vale a última gravação do banco. */
  iniciar(banco: Banco): void;
  /** Banco restaurado: a última gravação dele também conta como uso. */
  considerar(banco: Banco): void;
  /** A pessoa disse que a data está certa. */
  confirmar(): SituacaoRelogio;
  /** Ao fechar o programa. */
  gravar(): void;
}

export function criarServicoRelogio(dep: {
  arquivo: string;
  agora: () => string;
  registrarErro: (onde: string, erro: unknown) => void;
  aoMudar?: (situacao: SituacaoRelogio) => void;
}): ServicoRelogio {
  let { ultimoUso, limparDesde } = ler();
  let gravado = ultimoUso;
  let avisado = '';

  function ler(): { ultimoUso: string | null; limparDesde: string | null } {
    try {
      const lido = JSON.parse(readFileSync(dep.arquivo, 'utf8')) as { ultimoUso?: unknown; limparDesde?: unknown } | null;
      const texto = (valor: unknown) => (typeof valor === 'string' && FORMATO.test(valor) ? valor : null);
      return { ultimoUso: texto(lido?.ultimoUso), limparDesde: texto(lido?.limparDesde) };
    } catch (erro) {
      if ((erro as { code?: string }).code !== 'ENOENT') dep.registrarErro('ler último uso', erro);
      return { ultimoUso: null, limparDesde: null };
    }
  }

  function gravar(): void {
    if (ultimoUso === null || ultimoUso === gravado) return;
    try {
      writeFileSync(`${dep.arquivo}.tmp`, JSON.stringify({ ultimoUso, limparDesde }));
      renameSync(`${dep.arquivo}.tmp`, dep.arquivo);
      gravado = ultimoUso;
    } catch (erro) {
      dep.registrarErro('gravar último uso', erro);
    }
  }

  function situacao(): SituacaoRelogio {
    if (ultimoUso === null) return { problema: null };
    const agora = dep.agora();
    const diferenca = lerData(agora).getTime() - lerData(ultimoUso).getTime();
    if (diferenca < -VOLTA_ACEITA_MS) return { problema: { tipo: 'voltou', agora, ultimoUso } };
    if (diferenca > PULO_ACEITO_MS) return { problema: { tipo: 'pulou', agora, ultimoUso } };
    return { problema: null };
  }

  function conferir(): SituacaoRelogio {
    const atual = situacao();
    if (atual.problema === null && ultimoUso !== null) {
      const agora = dep.agora();
      if (pulou(agora, ultimoUso)) {
        limparDesde = depoisDoPulo(agora);
      }
      if (agora > ultimoUso) ultimoUso = agora;
      if (gravado === null || lerData(ultimoUso).getTime() - lerData(gravado).getTime() >= INTERVALO_GRAVACAO_MS) gravar();
    }
    const tipo = atual.problema?.tipo ?? '';
    if (tipo !== avisado) {
      avisado = tipo;
      dep.aoMudar?.(atual);
    }
    return atual;
  }

  return {
    conferir,
    confiavel: () => ultimoUso !== null && situacao().problema === null,
    assentado: () => {
      const agora = dep.agora();
      return ultimoUso !== null && situacao().problema === null && !pulou(agora, ultimoUso) && (limparDesde === null || agora >= limparDesde);
    },
    // Com anotação, o banco não opina: ele pode ter registro de quando a data estava errada, já confirmado pela pessoa.
    iniciar: (banco) => {
      ultimoUso ??= ultimaGravacao(banco) ?? dep.agora();
      conferir();
    },
    considerar: (banco) => {
      const doBanco = ultimaGravacao(banco) ?? dep.agora();
      if (ultimoUso === null || doBanco > ultimoUso) ultimoUso = doBanco;
      conferir();
    },
    confirmar: () => {
      const agora = dep.agora();
      // Com pressa de vender, a pessoa pode ter confirmado uma data errada.
      limparDesde = ultimoUso !== null && pulou(agora, ultimoUso) ? depoisDoPulo(agora) : null;
      ultimoUso = agora;
      gravar();
      return conferir();
    },
    gravar: () => {
      conferir();
      gravar();
    },
  };
}

const depoisDoPulo = (agora: string) => `${somarDias(agora.slice(0, 10), DIAS_ATE_LIMPAR)} 00:00:00`;
const pulou = (agora: string, ultimoUso: string) => lerData(agora).getTime() - lerData(ultimoUso).getTime() > DIAS_DE_PULO * DIA_MS;

/** Data do registro mais novo (pelo número, não pela data) de cada tabela em que o dia a dia da loja grava. */
function ultimaGravacao(banco: Banco): string | null {
  const ultimas = [
    ['movimentacoes', 'criado_em'],
    ['vendas', 'criado_em'],
    ['pagamentos', 'criado_em'],
    ['caixa_lancamentos', 'criado_em'],
    ['caixas', 'aberto_em'],
    ['produtos', 'criado_em'],
    ['clientes', 'criado_em'],
  ].map(([tabela, coluna]) =>
    banco.valor<string | undefined>(`SELECT ${coluna} FROM ${tabela} ORDER BY id DESC LIMIT 1`),
  );
  return ultimas.filter((m): m is string => m !== undefined && FORMATO.test(m)).sort().pop() ?? null;
}
