import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { combinaBusca } from '../../compartilhado/texto';
import { EstadoVazio } from './EstadoVazio';

export interface Coluna<T> {
  titulo: string;
  conteudo: (linha: T) => ReactNode;
  /** Liga a ordenação ao clicar no título. */
  ordenarPor?: (linha: T) => string | number;
  /** direita para dinheiro e quantidade. */
  alinhar?: 'esquerda' | 'direita';
  /**
   * Some abaixo de 1180 px (Windows em 125%), para preço e estoque nunca saírem da tela. Se o dado fizer falta, repita-o na
   * segunda linha de outra coluna, com a classe "so-na-estreita".
   */
  soNaLarga?: boolean;
}

const classes = (c: Coluna<never>) => [c.alinhar === 'direita' && 'direita', c.soNaLarga && 'so-na-larga'].filter(Boolean).join(' ');

const LINHAS_POR_VEZ = 200;

/**
 * Tabela com busca. Setas mudam de linha, Enter abre (aoAbrir). Na busca, seta para baixo entra na lista.
 * Lista muito grande: filtre no processo principal e passe só o resultado.
 */
export function Tabela<T>({
  rotulo,
  titulo,
  linhas,
  colunas,
  chave,
  textoBusca,
  dicaBusca = 'Buscar…',
  aoAbrir,
  carregando = false,
  vazio,
  extra,
}: {
  /** Nome da tabela para leitor de tela. */
  rotulo: string;
  /** Título visível, na mesma linha da busca e dos filtros. */
  titulo?: ReactNode;
  linhas: readonly T[] | undefined;
  colunas: readonly Coluna<T>[];
  chave: (linha: T) => string | number;
  /** Texto em que a busca procura. Sem ele, não há campo de busca. */
  textoBusca?: (linha: T) => string;
  dicaBusca?: string;
  aoAbrir?: (linha: T) => void;
  carregando?: boolean;
  /** Mostrado quando não há nenhuma linha (use EstadoVazio). */
  vazio?: ReactNode;
  /** Filtros ao lado da busca. */
  extra?: ReactNode;
}) {
  const [busca, setBusca] = useState('');
  const [ordem, setOrdem] = useState<{ coluna: number; desc: boolean } | null>(null);
  const [limite, setLimite] = useState(LINHAS_POR_VEZ);
  const [ativa, setAtiva] = useState(0);
  const corpo = useRef<HTMLTableSectionElement>(null);

  const visiveis = useMemo(() => {
    let lista = [...(linhas ?? [])];
    if (textoBusca && busca.trim()) lista = lista.filter((l) => combinaBusca(textoBusca(l), busca));
    const por = ordem === null ? undefined : colunas[ordem.coluna]?.ordenarPor;
    if (por && ordem) {
      const sinal = ordem.desc ? -1 : 1;
      lista.sort((a, b) => {
        const x = por(a);
        const y = por(b);
        return sinal * (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'pt-BR'));
      });
    }
    return lista;
  }, [linhas, textoBusca, busca, ordem, colunas]);

  const mostradas = visiveis.slice(0, limite);
  const comFoco = Math.min(ativa, Math.max(0, mostradas.length - 1));

  const irPara = (indice: number) => {
    const alvo = Math.max(0, Math.min(indice, mostradas.length - 1));
    setAtiva(alvo);
    corpo.current?.querySelectorAll<HTMLElement>(':scope > tr')[alvo]?.focus();
  };
  const teclaNaLinha = (e: KeyboardEvent<HTMLTableRowElement>, indice: number, linha: T) => {
    if (e.target !== e.currentTarget) return; // tecla num botão dentro da linha é do botão
    const destino = { ArrowDown: indice + 1, ArrowUp: indice - 1, Home: 0, End: mostradas.length - 1 }[e.key];
    if (destino !== undefined) {
      e.preventDefault();
      irPara(destino);
    } else if (e.key === 'Enter' && aoAbrir) {
      e.preventDefault();
      aoAbrir(linha);
    }
  };

  return (
    <div className="tabela-area" aria-busy={carregando}>
      {(titulo || textoBusca || extra) && (
        <div className={titulo ? 'tabela-filtros tabela-com-titulo' : 'tabela-filtros'}>
          {titulo && <h2>{titulo}</h2>}
          {textoBusca && (
            <input
              type="search"
              aria-label={`Buscar em ${rotulo}`}
              placeholder={dicaBusca}
              value={busca}
              onChange={(e) => {
                setBusca(e.target.value);
                setLimite(LINHAS_POR_VEZ);
                setAtiva(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown' && mostradas.length > 0) {
                  e.preventDefault();
                  irPara(0);
                }
              }}
            />
          )}
          {extra}
        </div>
      )}
      {linhas === undefined ? (
        // O texto e as linhas de mentira só aparecem se demorar: num computador bom, a lista vem antes.
        <div className={carregando ? 'tabela-esperando' : undefined}>
          <p className="carregando">{carregando ? 'Carregando…' : ''}</p>
        </div>
      ) : linhas.length === 0 ? (
        (vazio ?? <EstadoVazio titulo="Nada por aqui ainda." />)
      ) : visiveis.length === 0 ? (
        <EstadoVazio icone="busca" titulo={`Nada encontrado para "${busca}".`}>Confira a escrita ou busque por outra palavra.</EstadoVazio>
      ) : (
        <>
          <div className="tabela-rolagem">
            <table className={aoAbrir ? 'tabela tabela-abre' : 'tabela'} aria-label={rotulo}>
              <thead>
                <tr>
                  {colunas.map((c, i) => {
                    const direcao = ordem?.coluna === i ? (ordem.desc ? 'descending' : 'ascending') : undefined;
                    return (
                      <th key={c.titulo} scope="col" className={classes(c)} aria-sort={direcao}>
                        {c.ordenarPor ? (
                          <button
                            type="button"
                            className="tabela-ordenar"
                            onClick={() => {
                              setOrdem({ coluna: i, desc: ordem?.coluna === i ? !ordem.desc : false });
                            }}
                          >
                            {c.titulo}
                            <span aria-hidden="true">{direcao ? (ordem?.desc ? ' ▼' : ' ▲') : ''}</span>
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
                {mostradas.map((linha, i) => (
                  <tr
                    key={chave(linha)}
                    tabIndex={i === comFoco ? 0 : -1}
                    onFocus={() => {
                      setAtiva(i);
                    }}
                    onKeyDown={(e) => {
                      teclaNaLinha(e, i, linha);
                    }}
                    onClick={(e) => {
                      if (aoAbrir && !(e.target as HTMLElement).closest('button, a, input, select, label')) aoAbrir(linha);
                    }}
                  >
                    {colunas.map((c) => (
                      <td key={c.titulo} className={classes(c)}>
                        {c.conteudo(linha)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {visiveis.length > limite && (
            <button
              type="button"
              className="botao botao-comum"
              onClick={() => {
                setLimite((l) => l + LINHAS_POR_VEZ);
              }}
            >
              Mostrar mais ({visiveis.length - limite} restantes)
            </button>
          )}
        </>
      )}
    </div>
  );
}
