/** Junta banco, backup e módulos. Sem Electron aqui: os testes montam o programa inteiro com uma plataforma falsa. */
import { join } from 'node:path';
import type { SituacaoBackup } from '../compartilhado/backup';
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

export interface Aplicacao {
  ctx: ContextoOperacao;
  gerente: GerenteBanco;
  backup: ServicoBackup;
  relogio: ServicoRelogio;
  registrarErro: (onde: string, erro: unknown) => void;
  executar(nome: string, entrada: unknown): Promise<Resultado<unknown>>;
}

export async function criarAplicacao(opcoes: {
  pastaDados: string;
  pastaBackup: string;
  versao: string;
  plataforma: Plataforma;
  agora: () => string;
  aoMudarBackup?: (situacao: SituacaoBackup) => void;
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
    arquivoEstado: join(pastaDados, 'backup.json'),
    migracoes,
    agora,
    registrarErro,
    dataConfiavel: () => relogio.confiavel(),
    aoTrocarDados: () => {
      relogio.considerar(gerente.atual());
    },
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
  return {
    ctx,
    gerente,
    backup,
    relogio,
    registrarErro,
    executar: (nome, entrada) => executarOperacao(registro, ctx, nome, entrada, registrarErro),
  };
}
