import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Botao } from '../../../tela/componentes';
import { chamar, mensagemDoErro } from '../../../tela/ponte';
import type { FiltroProdutos, OrdemProdutos, ProdutoLinha, TotaisProdutos } from '../contrato';

const POR_PAGINA = 60;
/** O serviço aceita até isto de cada vez. */
const MAXIMO_POR_LEITURA = 500;
const ESPERA_MINIATURA_MS = 1000;

type Ordem = Required<Pick<FiltroProdutos, 'ordem' | 'sentido'>>;
interface Lida {
  /** Filtro e ordem a que as linhas se referem. */
  chave: string;
  linhas: ProdutoLinha[];
  totais: TotaisProdutos;
}
interface Lugar {
  /** Filtro a que a linha e a rolagem se referem. */
  filtro: string;
  ordem: Ordem;
  lida: Lida | null;
  rolagem: number;
  linha: number;
}
/** Como cada lista estava, para abrir um produto, voltar e continuar do mesmo lugar. Só até fechar o programa. */
const lugares = new Map<string, Lugar>();
const NO_COMECO: Lugar = { filtro: '', ordem: { ordem: 'nome', sentido: 'crescente' }, lida: null, rolagem: 0, linha: 0 };
const lugarDe = (tela: string) => lugares.get(tela) ?? NO_COMECO;
const lembrar = (tela: string, parte: Partial<Lugar>) => lugares.set(tela, { ...lugarDe(tela), ...parte });

const rolagem = () => document.getElementById('conteudo');

/** Lista de produtos lida aos poucos, com a ordem e os totais do serviço, para a loja de milhares de produtos abrir na hora. */
export function useListaDeProdutos(tela: string, filtro: FiltroProdutos) {
  const chaveDoFiltro = JSON.stringify(filtro);
  const [ordem, setOrdem] = useState(() => {
    // Voltou com outro filtro: o lugar lembrado era de outra lista.
    if (lugarDe(tela).filtro !== chaveDoFiltro) lembrar(tela, { linha: 0, rolagem: 0 });
    return lugarDe(tela).ordem;
  });
  const [lida, setLida] = useState(() => lugarDe(tela).lida);
  const [erro, setErro] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  const chave = JSON.stringify({ ...filtro, ...ordem });
  const agora = useRef({ chave, lida });
  const buscandoMais = useRef(false);
  useEffect(() => {
    agora.current = { chave, lida };
    lembrar(tela, { filtro: chaveDoFiltro, ordem, lida });
  });

  useEffect(() => {
    let vale = true;
    const pedido = JSON.parse(chave) as FiltroProdutos;
    const antes = agora.current.lida;
    const quantos = antes?.chave === chave ? Math.max(antes.linhas.length, POR_PAGINA) : POR_PAGINA;
    const leituras: Promise<ProdutoLinha[]>[] = [];
    for (let inicio = 0; inicio < quantos; inicio += MAXIMO_POR_LEITURA) {
      leituras.push(chamar('estoque.produtos.listar', { ...pedido, inicio, limite: Math.min(MAXIMO_POR_LEITURA, quantos - inicio) }));
    }
    Promise.all([chamar('estoque.produtos.totais', pedido), Promise.all(leituras)]).then(
      ([totais, paginas]) => {
        if (!vale) return;
        setLida({ chave, linhas: paginas.flat(), totais });
        setErro(null);
      },
      (falha: unknown) => {
        if (vale) setErro(mensagemDoErro(falha));
      },
    );
    return () => {
      vale = false;
    };
  }, [chave, versao]);

  const buscarMais = useCallback(() => {
    const { lida: antes, chave: pedida } = agora.current;
    if (buscandoMais.current || antes?.chave !== pedida || antes.linhas.length >= antes.totais.produtos) return;
    buscandoMais.current = true;
    chamar('estoque.produtos.listar', { ...(JSON.parse(pedida) as FiltroProdutos), inicio: antes.linhas.length, limite: POR_PAGINA })
      .then(
        (novas) => {
          setLida((l) => {
            if (l?.chave !== pedida) return l;
            const ja = new Set(l.linhas.map((p) => p.id));
            const linhas = [...l.linhas, ...novas.filter((p) => !ja.has(p.id))];
            // Não veio nada novo: alguém mexeu na lista. O que está na tela passa a ser tudo.
            return linhas.length === l.linhas.length ? { ...l, totais: { ...l.totais, produtos: linhas.length } } : { ...l, linhas };
          });
        },
        (falha: unknown) => {
          setErro(mensagemDoErro(falha));
        },
      )
      .finally(() => {
        buscandoMais.current = false;
      });
  }, []);

  // Foto que ainda estava sendo reduzida: lê de novo a página dela até ficar pronta.
  useEffect(() => {
    const falta = lida?.linhas.findIndex((p) => p.miniaturaPendente) ?? -1;
    if (!lida || falta < 0) return;
    let vale = true;
    const espera = setTimeout(() => {
      chamar('estoque.produtos.listar', { ...(JSON.parse(lida.chave) as FiltroProdutos), inicio: falta, limite: POR_PAGINA }).then(
        (novas) => {
          const porId = new Map(novas.map((p) => [p.id, p]));
          if (vale) {
            setLida((l) =>
              l && {
                ...l,
                linhas: l.linhas.map((p) => {
                  const nova = p.miniaturaPendente ? porId.get(p.id) : undefined;
                  return nova ? { ...p, miniatura: nova.miniatura, miniaturaPendente: nova.miniaturaPendente } : p;
                }),
              },
            );
          }
        },
        () => undefined, // fica o desenho da peça
      );
    }, ESPERA_MINIATURA_MS);
    return () => {
      vale = false;
      clearTimeout(espera);
    };
  }, [lida]);

  return {
    tela,
    filtro: chaveDoFiltro,
    ordem,
    linhas: lida?.linhas,
    totais: lida?.totais,
    carregando: lida?.chave !== chave,
    erro,
    buscarMais,
    recarregar: useCallback(() => {
      setVersao((v) => v + 1);
    }, []),
    ordenar: (nova: Ordem) => {
      lembrar(tela, { linha: 0 });
      const area = rolagem();
      if (area) area.scrollTop = 0;
      setOrdem(nova);
    },
  };
}
export type ListaLida = ReturnType<typeof useListaDeProdutos>;

export interface ColunaDeProduto {
  titulo: string;
  conteudo: (p: ProdutoLinha) => ReactNode;
  /** Clicar no título põe nesta ordem. */
  ordem?: OrdemProdutos;
  /** Quantidade: o primeiro clique mostra as maiores. */
  maiorPrimeiro?: boolean;
  classe?: string;
}

/**
 * A tabela dessas listas. Mesmo teclado da Tabela comum: setas mudam de linha, Enter abre. O cabeçalho fica no alto ao rolar,
 * e as linhas seguintes chegam sozinhas perto do fim.
 */
export function ListaDeProdutos({
  rotulo,
  lista,
  colunas,
  aoAbrir,
  vazio,
}: {
  rotulo: string;
  lista: ListaLida;
  colunas: readonly ColunaDeProduto[];
  aoAbrir: (p: ProdutoLinha) => void;
  vazio: ReactNode;
}) {
  const { tela, ordem, linhas, totais, carregando, buscarMais } = lista;
  const [ativa, setAtiva] = useState(() => lugarDe(tela).linha);
  /** Busca ou filtro novo: a seta para baixo entra na primeira linha, e não onde a pessoa estava na lista anterior. */
  const [filtro, setFiltro] = useState(lista.filtro);
  if (filtro !== lista.filtro) {
    setFiltro(lista.filtro);
    setAtiva(0);
  }
  const corpo = useRef<HTMLTableSectionElement>(null);
  const mais = useRef<HTMLButtonElement>(null);
  const quantas = linhas?.length ?? 0;
  const comFoco = Math.min(ativa, Math.max(0, quantas - 1));
  const faltam = (totais?.produtos ?? 0) - quantas;

  useEffect(() => {
    lembrar(tela, { linha: ativa });
  }, [tela, ativa]);

  useLayoutEffect(() => {
    const area = rolagem();
    if (!area) return;
    area.scrollTop = lugarDe(tela).rolagem;
    const guardar = () => {
      lembrar(tela, { rolagem: area.scrollTop });
    };
    area.addEventListener('scroll', guardar, { passive: true });
    return () => {
      area.removeEventListener('scroll', guardar);
    };
  }, [tela]);

  useEffect(() => {
    if (!mais.current || typeof IntersectionObserver === 'undefined') return;
    const olho = new IntersectionObserver(
      (vistos) => {
        if (vistos.some((v) => v.isIntersecting)) buscarMais();
      },
      { root: rolagem(), rootMargin: '900px' },
    );
    olho.observe(mais.current);
    return () => {
      olho.disconnect();
    };
  }, [quantas, faltam, buscarMais]);

  const irPara = (indice: number) => {
    const alvo = Math.max(0, Math.min(indice, quantas - 1));
    corpo.current?.querySelectorAll<HTMLElement>(':scope > tr')[alvo]?.focus();
  };
  const tecla = (e: KeyboardEvent<HTMLTableRowElement>, indice: number, p: ProdutoLinha) => {
    if (e.target !== e.currentTarget) return;
    const destino = { ArrowDown: indice + 1, ArrowUp: indice - 1, Home: 0, End: quantas - 1 }[e.key];
    if (destino !== undefined) {
      e.preventDefault();
      irPara(destino);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      aoAbrir(p);
    }
  };

  if (!linhas) return <p className="carregando">{lista.erro ? '' : 'Carregando…'}</p>;
  if (linhas.length === 0) return vazio;
  return (
    <div className="estoque-lista-area" aria-busy={carregando}>
      <table className="tabela tabela-abre estoque-lista" aria-label={rotulo} data-lista-produtos>
        <thead>
          <tr>
            {colunas.map((c) => {
              const direcao = c.ordem === ordem.ordem ? (ordem.sentido === 'decrescente' ? 'descending' : 'ascending') : undefined;
              return (
                <th key={c.titulo} scope="col" className={c.classe} aria-sort={direcao}>
                  {c.ordem ? (
                    <button
                      type="button"
                      className="tabela-ordenar"
                      onClick={() => {
                        const inicial = c.maiorPrimeiro ? 'decrescente' : 'crescente';
                        const outro = ordem.sentido === 'crescente' ? 'decrescente' : 'crescente';
                        setAtiva(0);
                        lista.ordenar({ ordem: c.ordem ?? 'nome', sentido: direcao ? outro : inicial });
                      }}
                    >
                      {c.titulo}
                      <span aria-hidden="true">{direcao ? (direcao === 'descending' ? ' ▼' : ' ▲') : ''}</span>
                    </button>
                  ) : (
                    c.titulo
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody ref={corpo}>
          {linhas.map((p, i) => (
            <tr
              key={p.id}
              tabIndex={i === comFoco ? 0 : -1}
              className={p.ativo ? undefined : 'estoque-inativo'}
              onFocus={() => {
                setAtiva(i);
              }}
              onKeyDown={(e) => {
                tecla(e, i, p);
              }}
              onClick={(e) => {
                if (!(e.target as HTMLElement).closest('button, a, input, select, label')) aoAbrir(p);
              }}
            >
              <Celulas p={p} colunas={colunas} />
            </tr>
          ))}
        </tbody>
      </table>
      {faltam > 0 && (
        <Botao ref={mais} className="estoque-mostrar-mais" onClick={buscarMais}>
          Mostrar mais ({faltam.toLocaleString('pt-BR')} restantes)
        </Botao>
      )}
    </div>
  );
}

/** À parte: chegar mais uma página não redesenha as linhas que já estavam. */
const Celulas = memo(function Celulas({ p, colunas }: { p: ProdutoLinha; colunas: readonly ColunaDeProduto[] }) {
  return colunas.map((c) => (
    <td key={c.titulo} className={c.classe}>
      {c.conteudo(p)}
    </td>
  ));
});

/** Da busca, seta para baixo entra na lista, na linha em que a pessoa estava. */
export function entrarNaLista(): void {
  document.querySelector<HTMLElement>('[data-lista-produtos] tbody tr[tabindex="0"]')?.focus();
}
