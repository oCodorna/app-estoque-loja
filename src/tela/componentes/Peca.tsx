/** A peça como peça: foto ou desenho na cor dela, bolinhas das cores, régua de tamanhos e etiqueta de preço. */
import { useId, type CSSProperties, type ReactNode } from 'react';
import { formatarDinheiro } from '../../compartilhado/dinheiro';
import { normalizar } from '../../compartilhado/texto';

interface Desenho {
  corpo: string;
  costuras: string;
}
const DESENHOS = {
  camiseta: {
    corpo: 'M22 9 10 15 4 28l10 5 2-3v26h32V30l2 3 10-5-6-13L42 9c-1 5-5 8-10 8S23 14 22 9Z',
    costuras: 'M19 52h26M20 11c2 7 7 10 12 10s10-3 12-10M6 25l10 5M58 25l-10 5',
  },
  regata: {
    corpo: 'M21 7v8c0 7-3 10-5 11v30h32V26c-2-1-5-4-5-11V7h-6v6c0 5-2 8-5 8s-5-3-5-8V7Z',
    costuras: 'M19 52h26M24 9v6c0 6 3 9 8 9s8-3 8-9V9',
  },
  camisa: {
    corpo: 'M24 8 11 14 4 45l9 2 4-17v26h30V30l4 17 9-2-7-31-13-6-8 6Z',
    costuras: 'M32 15v41M24 8l3 11 5-5 5 5 3-11M5 41l9 2M59 41l-9 2',
  },
  calca: {
    corpo: 'M20 3h24l4 58H36.5L32 23l-4.5 38H16Z',
    costuras: 'M19.5 9h25M32 9v9M22 10c0 4-1 5-4 6M42 10c0 4 1 5 4 6M17 57h10.500M36.5 57H47',
  },
  short: {
    corpo: 'M17 14h30l6 34H36l-4-14-4 14H11Z',
    costuras: 'M16 20h32M32 20v9M20 21c0 4-1 6-5 7M44 21c0 4 1 6 5 7M12 44h16M36 44h16',
  },
  saia: {
    corpo: 'M22 11h20l13 40c-8 5-38 5-46 0Z',
    costuras: 'M20 17h24M27 18l-6 35M32 18v36M37 18l6 35',
  },
  vestido: {
    corpo: 'M24 5v7c0 4-3 6-4 8l4 10-13 25c8 4 34 4 42 0L40 30l4-10c-1-2-4-4-4-8V5h-4c0 5-1 8-4 8s-4-3-4-8Z',
    costuras: 'M24 30h16M27 33l-6 23M37 33l6 23',
  },
  jaqueta: {
    corpo: 'M24 9 11 15 4 44l9 2 3-14v20h32V32l3 14 9-2-7-29-13-6-8 5Z',
    costuras: 'M32 14v38M16 47h32M20 25h8v8h-8ZM36 25h8v8h-8ZM24 9l3 9 5-4 5 4 3-9',
  },
  moletom: {
    corpo: 'M23 12 11 17 4 46l9 2 4-16v23h30V32l4 16 9-2-7-29-12-5c0-9-18-9-18 0Z',
    costuras: 'M23 12c0 11 18 11 18 0M24 39h16l4 10H20ZM17 51h30M29 21v7M35 21v7',
  },
  cinto: {
    corpo: 'M4 27h38v-4h16v18H42v-4H4Z',
    costuras: 'M7 30h32M7 34h32M46 27h8v10h-8Z',
  },
  bolsa: {
    corpo: 'M12 24h9c0-22 22-22 22 0h9l4 32H8Zm13 0h14c0-16-14-16-14 0Z',
    costuras: 'M12 29h40M10 52h44',
  },
  outra: {
    corpo: 'M30 20c0-3 5-3 5-7a4 4 0 0 0-8 0h-3a7 7 0 1 1 10 6v2l23 17c4 3 2 8-2 8H9c-4 0-6-5-2-8Zm2 6L14 41h36Z',
    costuras: '',
  },
} satisfies Record<string, Desenho>;

/** Do mais específico para o mais geral: "camiseta" antes de "camisa". */
const PALAVRAS: [RegExp, keyof typeof DESENHOS][] = [
  [/regata|cropped|\btop\b/, 'regata'],
  [/camiset|blusa|polo|body/, 'camiseta'],
  [/moletom|cardiga|trico|sueter/, 'moletom'],
  [/jaqueta|casaco|blazer|colete/, 'jaqueta'],
  [/camis/, 'camisa'],
  [/short|bermuda/, 'short'],
  [/calca|legging|pantalona/, 'calca'],
  [/saia/, 'saia'],
  [/vestido|macac/, 'vestido'],
  [/cinto/, 'cinto'],
  [/bolsa|mochila|carteira/, 'bolsa'],
];

/** Escolhe o desenho pelo nome da peça e, se não der, pela categoria. */
function desenhoDe(nome: string, categoria?: string | null): Desenho {
  for (const texto of [nome, categoria ?? '']) {
    const limpo = normalizar(texto);
    const achado = PALAVRAS.find(([palavra]) => palavra.test(limpo));
    if (achado) return DESENHOS[achado[1]];
  }
  return DESENHOS.outra;
}

/** O que o nome da peça diz da estampa. Sem palavra conhecida, tecido liso. */
const ESTAMPAS: [RegExp, 'flores' | 'listras' | 'xadrez' | 'pontos'][] = [
  [/flora|flor(es|ido|ida)?\b/, 'flores'],
  [/listra/, 'listras'],
  [/xadrez/, 'xadrez'],
  [/estampad|\bpoa\b|bolinha/, 'pontos'],
];
const TRACOS_DA_ESTAMPA = {
  flores: <path d="M4 1.200v5.600M1.2 4h5.600M10 7.200v5.600M7.2 10h5.6" strokeWidth="2.1" />,
  listras: <path d="M0 3.500h14M0 10.500h14" strokeWidth="2.2" />,
  xadrez: <path d="M0 3.500h14M0 10.500h14M3.5 0v14M10.5 0v14" strokeWidth="1.3" />,
  pontos: <path d="M3.5 3.500h.01M10.5 10.500h.01" strokeWidth="3.4" />,
};

const luz = (hex: string) => {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return r * 0.299 + g * 0.587 + b * 0.114;
};

export function Miniatura({
  nome,
  categoria,
  foto,
  corHex,
  tamanho,
  lado,
}: {
  nome: string;
  categoria?: string | null;
  foto?: string | null;
  /** Cor do tecido. Sem ela, um cinza neutro. */
  corHex?: string | null;
  /** Etiquetinha no canto, ex.: "M". */
  tamanho?: string | undefined;
  lado?: number;
}) {
  const desenho = desenhoDe(nome, categoria);
  const cor = corHex ?? 'var(--peca-neutra)';
  const claro = corHex ? luz(corHex) >= 140 : false;
  const limpo = normalizar(nome);
  const estampa = ESTAMPAS.find(([palavra]) => palavra.test(limpo))?.[1];
  const idEstampa = useId();
  return (
    <span className="peca-mini" style={lado ? ({ '--lado': `${lado}px` } as CSSProperties) : undefined} aria-hidden="true">
      {foto ? (
        <img src={foto} alt="" />
      ) : (
        <svg viewBox="0 0 64 64" fill="none" strokeLinejoin="round" strokeLinecap="round">
          <path d={desenho.corpo} fill={cor} fillRule="evenodd" />
          {estampa && (
            <>
              <pattern id={idEstampa} width="14" height="14" patternUnits="userSpaceOnUse" stroke={claro ? 'rgb(0 0 0 / 0.3)' : 'rgb(255 255 255 / 0.5)'}>
                {TRACOS_DA_ESTAMPA[estampa]}
              </pattern>
              <path d={desenho.corpo} fill={`url(#${idEstampa})`} fillRule="evenodd" />
            </>
          )}
          {/* Peça quase branca some no fundo claro: o contorno dela leva mais do traço. */}
          <path
            d={desenho.corpo}
            stroke={`color-mix(in oklab, ${cor} ${corHex && luz(corHex) > 215 ? 32 : 55}%, var(--traco))`}
            strokeWidth="1.8"
          />
          <path
            d={desenho.costuras}
            stroke={claro ? 'rgb(0 0 0 / 0.42)' : 'rgb(255 255 255 / 0.62)'}
            strokeWidth="1.3"
            strokeDasharray="2.6 2.2"
          />
        </svg>
      )}
      {tamanho && <span className="peca-tamanho">{tamanho}</span>}
    </span>
  );
}

/** Cartela de cores. O nome de cada uma fica no texto para leitor de tela e ao passar o mouse. */
export function BolinhasCores({ cores }: { cores: readonly { nome: string; hex: string | null }[] }) {
  const nomes = cores.map((c) => c.nome).join(', ');
  return (
    <span className="peca-cores" title={nomes}>
      {cores.slice(0, 7).map((c) => (
        <span key={c.nome} className="amostra-cor" style={{ background: c.hex ?? 'var(--peca-neutra)' }} aria-hidden="true" />
      ))}
      <span className="so-leitor">{nomes}</span>
    </span>
  );
}

export interface TamanhoNaRegua {
  nome: string;
  /** Sem ela, a régua mostra só o nome: use quando o assunto é quais tamanhos existem, não quantas peças há. */
  quantidade?: number;
  /** Somando as cores, menos que o mínimo. */
  baixo?: boolean;
  /** No total dá, mas alguma cor está abaixo do mínimo dela. */
  faltaEmCor?: boolean;
}
/** Fita métrica: um risco por tamanho e, embaixo, quantas peças há. Âmbar é tamanho em falta; o ponto, só uma cor dele. */
export function Regua({ tamanhos, rotulo }: { tamanhos: readonly TamanhoNaRegua[]; rotulo: string }) {
  return (
    <ul className="regua" aria-label={rotulo}>
      {tamanhos.map((t) => (
        <li key={t.nome} className={classeNaRegua(t)} title={t.faltaEmCor ? 'Falta em alguma cor' : undefined}>
          <span>{t.nome}</span>
          {t.quantidade !== undefined && <b>{t.quantidade}</b>}
          {t.faltaEmCor && <span className="so-leitor">Falta em alguma cor</span>}
        </li>
      ))}
    </ul>
  );
}

function classeNaRegua(t: TamanhoNaRegua): string {
  if (t.quantidade === undefined) return '';
  if (t.quantidade <= 0) return 'regua-zero';
  if (t.baixo) return 'regua-baixo';
  return t.faltaEmCor ? 'regua-falta' : '';
}

/** Preço numa etiqueta de papel com furo. Com preço antigo, mostra os dois. */
export function PrecoEtiqueta({ antigoCentavos, children }: { antigoCentavos?: number | null; children: ReactNode }) {
  return (
    <span className="preco-etiqueta">
      {antigoCentavos != null && (
        <s>
          <span className="so-leitor">Era </span>
          {formatarDinheiro(antigoCentavos)}
        </s>
      )}
      {children}
    </span>
  );
}
