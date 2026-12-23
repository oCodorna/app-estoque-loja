import { useCallback, useState, useSyncExternalStore } from 'react';
import { paraDia, somarDias } from '../../../compartilhado/datas';
import type { ClienteResumo, Peca } from '../../comum/contrato';
import { SEM_DESCONTO, type Desconto } from '../calculo';
import type { FormaVenda } from '../contrato';

/** Identifica uma venda ou troca na tela. O processo principal não grava duas vezes a mesma chave. */
export const novaChave = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;

export const hojeNaTela = () => paraDia(new Date());

// ===== Memória de tela: sobrevive à troca de tela, não ao fechamento do programa =====
const memoria = new Map<string, unknown>();

/** useState que lembra o valor quando a pessoa sai da tela e volta. */
export function useGuardado<T>(chave: string, inicial: T): [T, (mudanca: T | ((antes: T) => T)) => void] {
  const [valor, setValor] = useState<T>(() => (memoria.has(chave) ? (memoria.get(chave) as T) : inicial));
  const mudar = useCallback(
    (mudanca: T | ((antes: T) => T)) => {
      setValor((antes) => {
        const novo = typeof mudanca === 'function' ? (mudanca as (a: T) => T)(antes) : mudanca;
        memoria.set(chave, novo);
        return novo;
      });
    },
    [chave],
  );
  return [valor, mudar];
}
export const esquecer = (chave: string) => memoria.delete(chave);

export interface Periodo {
  tipo: 'hoje' | '7dias' | '30dias' | 'mes' | 'escolher';
  de: string;
  ate: string;
}
/** O período é guardado pelo nome: "hoje" continua sendo hoje no dia seguinte. */
export function datasDoPeriodo(p: Periodo): { de: string; ate: string } {
  const hoje = hojeNaTela();
  if (p.tipo === 'escolher') return { de: p.de || hoje, ate: p.ate || hoje };
  if (p.tipo === 'mes') return { de: `${hoje.slice(0, 7)}-01`, ate: hoje };
  return { de: somarDias(hoje, { hoje: 0, '7dias': -6, '30dias': -29 }[p.tipo]), ate: hoje };
}
export const periodo = (tipo: Periodo['tipo']): Periodo => ({ tipo, de: hojeNaTela(), ate: hojeNaTela() });

// ===== Venda em andamento: fica no computador até ser concluída ou limpa =====
export interface ItemRascunho {
  variacaoId: number;
  produtoId: number;
  descricao: string;
  precoCentavos: number;
  precoTabelaCentavos: number;
  disponivel: number;
  quantidade: number;
  desconto: Desconto;
  /** A peça foi desativada depois de entrar na venda. */
  foraDeVenda?: boolean;
}
export interface LinhaPagamento {
  id: number;
  forma: FormaVenda;
  valor: number | null;
  entregue: number | null;
  parcelas: number | null;
  vencimento: string;
}
export interface Rascunho {
  chave: string;
  itens: ItemRascunho[];
  desconto: Desconto;
  cliente: ClienteResumo | null;
  vendedorId: number | null;
  observacao: string;
  pagamentos: LinhaPagamento[];
  /** Última peça mexida, destacada na lista. */
  ultima: number | null;
  /** Venda que acabou de ser feita, para mostrar o troco e o comprovante. */
  feita: { vendaId: number; totalCentavos: number; trocoCentavos: number } | null;
}

const CHAVE_LOCAL = 'vendas.rascunho.1';
const vazio = (): Rascunho => ({
  chave: novaChave(),
  itens: [],
  desconto: SEM_DESCONTO,
  cliente: null,
  vendedorId: null,
  observacao: '',
  pagamentos: [],
  ultima: null,
  feita: null,
});

function ler(): Rascunho {
  try {
    const texto = localStorage.getItem(CHAVE_LOCAL);
    if (texto) return { ...vazio(), ...(JSON.parse(texto) as Partial<Rascunho>) };
  } catch {
    // Rascunho ilegível não pode impedir a venda: começa uma nova.
  }
  return vazio();
}

let atual: Rascunho | null = null;
const ouvintes = new Set<() => void>();
export const rascunhoAtual = (): Rascunho => (atual ??= ler());
const assinar = (ouvinte: () => void) => {
  ouvintes.add(ouvinte);
  return () => ouvintes.delete(ouvinte);
};

export function mudarRascunho(mudanca: (antes: Rascunho) => Partial<Rascunho>): void {
  const antes = rascunhoAtual();
  atual = { ...antes, ...mudanca(antes) };
  try {
    localStorage.setItem(CHAVE_LOCAL, JSON.stringify(atual));
  } catch {
    // Sem espaço para guardar: a venda continua na memória.
  }
  for (const o of ouvintes) o();
}
export const limparRascunho = (feita: Rascunho['feita'] = null): void => {
  mudarRascunho(() => ({ ...vazio(), feita }));
};
export const useRascunho = (): Rascunho => useSyncExternalStore(assinar, rascunhoAtual);

const paraItem = (p: Peca, quantidade: number): ItemRascunho => ({
  variacaoId: p.variacaoId,
  produtoId: p.produtoId,
  descricao: p.descricao,
  precoCentavos: p.precoCentavos,
  precoTabelaCentavos: p.precoTabelaCentavos,
  disponivel: p.disponivel,
  quantidade,
  desconto: SEM_DESCONTO,
});

/** Uma leitura do código = uma peça a mais. */
export function somarPeca(peca: Peca): void {
  mudarRascunho((r) => {
    const existe = r.itens.some((i) => i.variacaoId === peca.variacaoId);
    return {
      feita: null,
      ultima: peca.variacaoId,
      itens: existe
        ? r.itens.map((i) => (i.variacaoId === peca.variacaoId ? { ...i, disponivel: peca.disponivel, quantidade: i.quantidade + 1 } : i))
        : [...r.itens, paraItem(peca, 1)],
    };
  });
}

export function mudarItem(variacaoId: number, mudanca: Partial<ItemRascunho>): void {
  mudarRascunho((r) => ({
    ultima: variacaoId,
    itens: r.itens.map((i) => (i.variacaoId === variacaoId ? { ...i, ...mudanca } : i)),
  }));
}
export const tirarItem = (variacaoId: number): void => {
  mudarRascunho((r) => ({ itens: r.itens.filter((i) => i.variacaoId !== variacaoId), ultima: null }));
};

/** Deixa a venda com exatamente estas quantidades das peças do modelo. */
export function definirDoModelo(pecas: readonly Peca[], quantidades: ReadonlyMap<number, number>): void {
  mudarRascunho((r) => {
    const doModelo = new Map(pecas.map((p) => [p.variacaoId, p]));
    const mantidos = r.itens.flatMap((i) => {
      if (!doModelo.has(i.variacaoId)) return [i];
      const quantidade = quantidades.get(i.variacaoId) ?? 0;
      return quantidade > 0 ? [{ ...i, quantidade }] : [];
    });
    const novos = pecas.flatMap((p) => {
      const quantidade = quantidades.get(p.variacaoId) ?? 0;
      return quantidade > 0 && !r.itens.some((i) => i.variacaoId === p.variacaoId) ? [paraItem(p, quantidade)] : [];
    });
    return { feita: null, itens: [...mantidos, ...novos], ultima: novos.at(-1)?.variacaoId ?? null };
  });
}

/** Põe na venda o preço e o saldo de agora. Devolve as peças em que o preço mudou. */
export function atualizarPecas(pecas: readonly Peca[]): string[] {
  const mudaram: string[] = [];
  const atuais = new Map(pecas.map((p) => [p.variacaoId, p]));
  mudarRascunho((r) => ({
    itens: r.itens.map((i) => {
      const p = atuais.get(i.variacaoId);
      if (!p) return { ...i, foraDeVenda: true };
      if (p.precoCentavos !== i.precoCentavos) mudaram.push(i.descricao);
      return { ...paraItem(p, i.quantidade), desconto: i.desconto };
    }),
  }));
  return mudaram;
}
