import { useCallback, useEffect, useRef, useState } from 'react';
import type { Entrada, Saida } from '../../compartilhado/contrato';
import type { Eventos, NomeEvento, Ponte } from '../../compartilhado/ponte';
import type { CodigoErro, ErroApp } from '../../compartilhado/resultado';
import type { Contratos } from '../../modulos/contratos';

declare global {
  interface Window {
    loja: Ponte;
  }
}

export type NomeOperacao = keyof Contratos & string;
type E<K extends NomeOperacao> = Entrada<Contratos, K>;
type S<K extends NomeOperacao> = Saida<Contratos, K>;
/** Operação sem entrada dispensa o segundo argumento. */
type Argumentos<K extends NomeOperacao> = undefined extends E<K> ? [entrada?: E<K>] : [entrada: E<K>];

/** Erro que veio do processo principal. A mensagem já está pronta para mostrar. */
export class ErroOperacao extends Error {
  override readonly name = 'ErroOperacao';
  readonly codigo: CodigoErro;
  readonly campo: string | undefined;
  constructor(erro: ErroApp) {
    super(erro.mensagem);
    this.codigo = erro.codigo;
    this.campo = erro.campo;
  }
}

/** Chama uma operação do processo principal. Em erro, lança ErroOperacao. */
export async function chamar<K extends NomeOperacao>(nome: K, ...[entrada]: Argumentos<K>): Promise<S<K>> {
  const resultado = await window.loja.chamar(nome, entrada);
  if (!resultado.ok) throw new ErroOperacao(resultado.erro);
  return resultado.valor as S<K>;
}

export function mensagemDoErro(erro: unknown): string {
  return erro instanceof ErroOperacao ? erro.message : 'Algo deu errado no programa. Tente de novo.';
}

export interface Consulta<T> {
  dados: T | undefined;
  /** Verdadeiro na primeira busca e quando a entrada muda; os dados antigos continuam até chegar o novo. */
  carregando: boolean;
  erro: string | null;
  recarregar: () => void;
}

/** Busca dados ao abrir a tela e sempre que a entrada mudar. */
export function useConsulta<K extends NomeOperacao>(nome: K, ...[entrada]: Argumentos<K>): Consulta<S<K>> {
  const [versao, setVersao] = useState(0);
  const chave = `${nome} ${JSON.stringify(entrada)} ${versao}`;
  const [resposta, setResposta] = useState<{ chave: string; dados: S<K> | undefined; erro: string | null }>({
    chave: '',
    dados: undefined,
    erro: null,
  });
  const pedido = useRef({ nome, entrada });
  useEffect(() => {
    pedido.current = { nome, entrada };
  });
  useEffect(() => {
    let vale = true;
    const { nome: n, entrada: e } = pedido.current;
    window.loja.chamar(n, e).then(
      (r) => {
        if (!vale) return;
        if (r.ok) setResposta({ chave, dados: r.valor as S<K>, erro: null });
        else setResposta((antes) => ({ chave, dados: antes.dados, erro: r.erro.mensagem }));
      },
      (falha: unknown) => {
        if (vale) setResposta((antes) => ({ chave, dados: antes.dados, erro: mensagemDoErro(falha) }));
      },
    );
    return () => {
      vale = false;
    };
  }, [chave]);
  const recarregar = useCallback(() => {
    setVersao((v) => v + 1);
  }, []);
  return { dados: resposta.dados, carregando: resposta.chave !== chave, erro: resposta.erro, recarregar };
}

export function useEvento<N extends NomeEvento>(evento: N, aoReceber: (dados: Eventos[N]) => void): void {
  const atual = useRef(aoReceber);
  useEffect(() => {
    atual.current = aoReceber;
  });
  useEffect(
    () =>
      window.loja.ouvir(evento, (dados) => {
        atual.current(dados);
      }),
    [evento],
  );
}
