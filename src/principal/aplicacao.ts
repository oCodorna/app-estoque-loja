/** Junta banco, backup e módulos. Sem Electron aqui: os testes montam o programa inteiro com uma plataforma falsa. */
import { join } from 'node:path';
import type { SituacaoBackup } from '../compartilhado/backup';
import { lerData } from '../compartilhado/datas';
import type { SituacaoRelogio } from '../compartilhado/relogio';
import type { Resultado } from '../compartilhado/resultado';
import { modulos } from '../modulos/principal';
import { criarServicoBackup, type ServicoBackup } from './backup/servico';
import { criarGerenteBanco, type GerenteBanco } from './banco/gerente';
import { migracoesDoPrograma } from './banco/migracoes';
import { criarLog } from './log';
import type { ContextoOperacao } from './nucleo/contexto';
import type { Plataforma } from './plataforma';
import { criarServicoRelogio, type ServicoRelogio } from './relogio';
import { executarOperacao, montarRegistro } from './registro';

/** Fim do dia de trabalho: a cópia sai logo depois, sem segurar a resposta para a tela. */
const COPIAR_DEPOIS = new Set(['vendas.caixa.fechar']);
/** Sem pedido da tela por este tempo, a cópia não atrapalha o balcão. */
const PARADO_MS = 2 * 60 * 1000;

export interface Aplicacao {
  ctx: ContextoOperacao;
  gerente: GerenteBanco;
  backup: ServicoBackup;
  relogio: ServicoRelogio;
  registrarErro: (onde: string, erro: unknown) => void;
  executar(nome: string, entrada: unknown): Promise<Resultado<unknown>>;
  /** Chamada de minuto em minuto: faz mais uma cópia durante o dia, se for hora. */
  conferirCopia(): Promise<void>;
}

export async function criarAplicacao(opcoes: {
  pastaDados: string;
  /** null = o Windows não disse onde fica Documentos: as cópias vão para dentro da pasta de dados. */
  pastaBackup: string | null;
  versao: string;
  plataforma: Plataforma;
  agora: () => string;
  aoMudarBackup?: (situacao: SituacaoBackup) => void;
  /** Só para teste: onde procurar o pendrive que mudou de letra. */
  outrosLugares?: (pasta: string) => string[];
  /** Só para teste: espaço em disco. */
  espaco?: (pasta: string) => Promise<{ livre: number; total: number }>;
  aoMudarRelogio?: (situacao: SituacaoRelogio) => void;
}): Promise<Aplicacao> {
  const { pastaDados, agora } = opcoes;
  const registro = montarRegistro(modulos);
  const migracoes = migracoesDoPrograma(modulos);
  const registrarErro = criarLog(join(pastaDados, 'erros.log'), agora);

  const relogio = criarServicoRelogio({
    arquivo: join(pastaDados, 'relogio.json'),
    agora,
    registrarErro,
    ...(opcoes.aoMudarRelogio ? { aoMudar: opcoes.aoMudarRelogio } : {}),
  });
  const gerente: GerenteBanco = criarGerenteBanco({
    caminho: join(pastaDados, 'loja.db'),
    migracoes,
    agora,
    registrarErro,
    jaFoiUsado: () => backup.jaFoiUsado(),
    antesDeAtualizar: (banco) => backup.copiarAntesDeAtualizar(banco),
  });
  const backup: ServicoBackup = criarServicoBackup({
    gerente: () => gerente,
    pastaLocal: opcoes.pastaBackup,
    pastaReserva: join(pastaDados, 'copias'),
    arquivoEstado: join(pastaDados, 'backup.json'),
    migracoes,
    agora,
    registrarErro,
    dataConfiavel: () => relogio.confiavel(),
    podeLimpar: () => relogio.assentado(),
    aoTrocarDados: () => {
      relogio.considerar(gerente.atual());
    },
    ...(opcoes.outrosLugares ? { outrosLugares: opcoes.outrosLugares } : {}),
    ...(opcoes.espaco ? { espaco: opcoes.espaco } : {}),
    ...(opcoes.aoMudarBackup ? { aoMudar: opcoes.aoMudarBackup } : {}),
  });
  await gerente.abrir();
  if (gerente.problema() === null) relogio.iniciar(gerente.atual());

  const ctx: ContextoOperacao = {
    get banco() {
      return gerente.atual();
    },
    agora,
    relogio,
    plataforma: opcoes.plataforma,
    backup,
    sistema: { versao: opcoes.versao, problemaNosDados: () => gerente.problema() },
  };
  let ultimoPedido = agora();
  return {
    ctx,
    gerente,
    backup,
    relogio,
    registrarErro,
    executar: async (nome, entrada) => {
      ultimoPedido = agora();
      const resultado = await executarOperacao(registro, ctx, nome, entrada, registrarErro);
      if (resultado.ok && COPIAR_DEPOIS.has(nome)) void backup.copiarSeMudou();
      return resultado;
    },
    conferirCopia: () => backup.verificarDuranteODia(lerData(agora()).getTime() - lerData(ultimoPedido).getTime() >= PARADO_MS),
  };
}
