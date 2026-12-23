import type { z } from 'zod';
import type { Contrato, Entrada, Saida } from '../compartilhado/contrato';
import type { Resultado } from '../compartilhado/resultado';
import type { Migracao } from './banco/migrador';
import { dataSuspeita, type ContextoOperacao } from './nucleo/contexto';
import { ErroNegocio, traduzirErro } from './nucleo/erros';

/** Definição de uma operação. Crie com consulta(), gravacao() ou tarefa(). */
export interface DefinicaoOperacao<E, S> {
  tipo: 'consulta' | 'gravacao' | 'tarefa';
  executar(ctx: ContextoOperacao, entrada: unknown): S | Promise<S>;
  /** Só para o compilador conferir a entrada contra o contrato. Nunca existe em execução. */
  _entrada?: (entrada: E) => void;
}

/** Só lê o banco. */
export function consulta<Lido, E, S>(
  esquema: z.ZodType<Lido, E>,
  fn: (ctx: ContextoOperacao, entrada: Lido) => S,
): DefinicaoOperacao<E, S> {
  return { tipo: 'consulta', executar: (ctx, e) => fn(ctx, esquema.parse(e)) };
}

/** Grava no banco. Roda inteira dentro de uma transação: qualquer erro desfaz tudo. Não pode ser async. */
export function gravacao<Lido, E, S>(
  esquema: z.ZodType<Lido, E>,
  fn: (ctx: ContextoOperacao, entrada: Lido) => S,
): DefinicaoOperacao<E, S> {
  return {
    tipo: 'gravacao',
    executar: (ctx, e) => {
      const lido = esquema.parse(e);
      return ctx.banco.transacao(() => fn(ctx, lido));
    },
  };
}

/** Trabalho demorado fora do banco (PDF, planilha, janela de arquivo). Se gravar, use ctx.banco.transacao(). */
export function tarefa<Lido, E, S>(
  esquema: z.ZodType<Lido, E>,
  fn: (ctx: ContextoOperacao, entrada: Lido) => Promise<S>,
): DefinicaoOperacao<E, S> {
  return { tipo: 'tarefa', executar: async (ctx, e) => fn(ctx, esquema.parse(e)) };
}

export interface ModuloPrincipal {
  nome: string;
  operacoes: Record<string, DefinicaoOperacao<never, unknown>>;
  migracoes: Migracao[];
}

/** Liga o contrato do módulo ao código. Faltou operação ou o tipo não bate: não compila. */
export function definirModulo<C extends Contrato<C>>(modulo: {
  /** Igual ao nome da pasta. Toda operação começa com "<nome>.". */
  nome: string;
  operacoes: { [K in keyof C]: DefinicaoOperacao<Entrada<C, K>, Saida<C, K>> };
  migracoes?: Migracao[];
}): ModuloPrincipal {
  return {
    nome: modulo.nome,
    operacoes: modulo.operacoes as unknown as ModuloPrincipal['operacoes'],
    migracoes: modulo.migracoes ?? [],
  };
}

export type Registro = ReadonlyMap<string, DefinicaoOperacao<never, unknown>>;

export function montarRegistro(modulos: readonly ModuloPrincipal[]): Registro {
  const registro = new Map<string, DefinicaoOperacao<never, unknown>>();
  for (const modulo of modulos) {
    for (const [nome, definicao] of Object.entries(modulo.operacoes)) {
      if (!nome.startsWith(`${modulo.nome}.`)) {
        throw new Error(`Operação "${nome}" precisa começar com "${modulo.nome}.".`);
      }
      if (registro.has(nome)) throw new Error(`Operação "${nome}" registrada duas vezes.`);
      registro.set(nome, definicao);
    }
  }
  return registro;
}

/** Executa uma operação pedida pela tela. Nunca lança: todo erro vira mensagem em português. */
export async function executarOperacao(
  registro: Registro,
  ctx: ContextoOperacao,
  nome: string,
  entrada: unknown,
  registrarErro: (nome: string, erro: unknown) => void,
): Promise<Resultado<unknown>> {
  try {
    const definicao = registro.get(nome);
    if (!definicao) throw new Error(`Operação desconhecida: ${nome}`);
    if (ctx.backup.emManutencao() && !nome.startsWith('configuracoes.backup.')) {
      throw new ErroNegocio('Os dados estão sendo restaurados. Aguarde terminar.', 'manutencao');
    }
    // Venda gravada com data errada não tem conserto. A tela mostra o aviso com a saída (configuracoes.relogio.*).
    if (dataSuspeita(ctx) && definicao.tipo !== 'consulta' && !nome.startsWith('configuracoes.')) {
      throw new ErroNegocio('A data do computador parece errada. Acerte o relógio antes de continuar. Nada foi gravado.', 'conflito');
    }
    return { ok: true, valor: await definicao.executar(ctx, entrada) };
  } catch (erro) {
    const traduzido = traduzirErro(erro);
    if (traduzido.codigo === 'interno' || traduzido.codigo === 'disco') registrarErro(nome, erro);
    return { ok: false, erro: traduzido };
  }
}
