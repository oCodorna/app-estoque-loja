/** Peças para arrumar uma tela: números no alto, troca de assunto, dados, partes recolhidas, passos e situação. */
import { useContext, useLayoutEffect, useRef, type ReactNode } from 'react';
import { ContextoErros } from './contexto-formulario';
import { Icone } from './Icone';
import { Dica } from './Marca';
import { Miniatura } from './Peca';

/**
 * Uma peça numa lista: desenho de 40 px, nome forte e segunda linha fraca. Não faz consulta: passe o que a lista já trouxe.
 * <LinhaDePeca nome="Vestido midi floral" detalhe="REF007 · Branco M" corHex="#fff" tamanho="M" />
 */
export function LinhaDePeca({
  nome,
  detalhe,
  categoria,
  corHex,
  foto,
  tamanho,
  aoLado,
}: {
  nome: string;
  detalhe?: ReactNode;
  /** Ajuda a escolher o desenho quando o nome não diz o que é. */
  categoria?: string | null;
  corHex?: string | null;
  foto?: string | null;
  tamanho?: string;
  /** Depois do nome, na mesma linha: uma Situacao, por exemplo. */
  aoLado?: ReactNode;
}) {
  return (
    <span className="linha-peca">
      <Miniatura nome={nome} categoria={categoria} corHex={corHex} foto={foto} tamanho={tamanho} lado={40} />
      <span>
        <b>{nome}</b> {aoLado}
        {detalhe && <span className="linha-peca-detalhe">{detalhe}</span>}
      </span>
    </span>
  );
}

export interface OpcaoDoTrocador<T> {
  valor: T;
  rotulo: string;
  /** Embaixo do nome, menor: "3 contas, R$ 480,00". */
  detalhe?: ReactNode;
}
/** Troca o assunto ou o filtro na mesma tela. Um botão por opção; Tab passa por todos e Enter escolhe. */
export function Trocador<T extends string | number>({
  rotulo,
  opcoes,
  valor,
  aoMudar,
}: {
  /** Nome do grupo para leitor de tela: "Mostrar". */
  rotulo: string;
  opcoes: readonly OpcaoDoTrocador<T>[];
  valor: T;
  aoMudar: (valor: T) => void;
}) {
  return (
    <div className="trocador" role="group" aria-label={rotulo}>
      {opcoes.map((o) => (
        <button
          key={o.valor}
          type="button"
          aria-pressed={o.valor === valor}
          onClick={() => {
            aoMudar(o.valor);
          }}
        >
          {o.rotulo}
          {o.detalhe && <small>{o.detalhe}</small>}
        </button>
      ))}
    </div>
  );
}

export interface NumeroEmDestaque {
  rotulo: string;
  valor: ReactNode;
  detalhe?: ReactNode;
  /** Pinta o valor de vermelho: atrasado, faltando. */
  alerta?: boolean;
  /** Explicação que abre no "i". */
  dica?: ReactNode;
}
/** O número que importa, grande, e os outros menores na mesma linha. O primeiro da lista é o grande. */
export function Numeros({ itens }: { itens: readonly NumeroEmDestaque[] }) {
  return (
    <dl className="numeros">
      {itens.map((n) => (
        <div key={n.rotulo}>
          <dt>
            {n.rotulo} {n.dica && <Dica sobre={n.rotulo}>{n.dica}</Dica>}
          </dt>
          <dd className={n.alerta ? 'numero-grande numeros-alerta' : 'numero-grande'}>{n.valor}</dd>
          {n.detalhe && <dd>{n.detalhe}</dd>}
        </div>
      ))}
    </dl>
  );
}

/** Pares "rótulo: valor" de uma tela de detalhe. */
export function Dados({ itens }: { itens: [string, ReactNode][] }) {
  return (
    <dl className="dados">
      {itens.map(([rotulo, valor]) => (
        <div key={rotulo}>
          <dt>{rotulo}</dt>
          <dd>{valor}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Parte menos usada, fechada. `resumo` diz o que há dentro, para ninguém abrir à toa. Dentro de um Formulario, abre sozinha
 * quando o erro é num campo dela. No teste, abra antes de procurar por papel: click(getByText('Mais dados')).
 */
export function Recolhido({ titulo, resumo, aberto = false, children }: { titulo: string; resumo?: ReactNode; aberto?: boolean; children: ReactNode }) {
  const parte = useRef<HTMLDetailsElement>(null);
  const erro = useContext(ContextoErros);
  // Antes do Formulario pôr o foco no campo: escondido, o campo não o receberia.
  useLayoutEffect(() => {
    if (!erro?.campo || !parte.current) return;
    if ([...parte.current.querySelectorAll('[name]')].some((c) => c.getAttribute('name') === erro.campo)) parte.current.open = true;
  }, [erro]);
  return (
    <details className="recolhido" ref={parte} open={aberto}>
      <summary>
        <Icone nome="direita" tamanho={18} />
        <span>
          <b>{titulo}</b> {resumo && <span className="recolhido-resumo">{resumo}</span>}
        </span>
      </summary>
      <div className="recolhido-dentro">{children}</div>
    </details>
  );
}

export interface Passo {
  titulo: ReactNode;
  detalhe?: ReactNode;
  feito: boolean;
}
/** Passos em ordem. O atual é o primeiro que não está feito. `emLinha` põe lado a lado, no alto de uma tela em etapas. */
export function Passos({ passos, emLinha = false }: { passos: readonly Passo[]; emLinha?: boolean }) {
  const atual = passos.findIndex((p) => !p.feito);
  return (
    <ol className={emLinha ? 'passos passos-em-linha' : 'passos'}>
      {passos.map((p, i) => (
        <li key={i} className={p.feito ? 'passo-feito' : i === atual ? 'passo-atual' : undefined} aria-current={i === atual ? 'step' : undefined}>
          <span className="passo-numero" aria-hidden="true">
            {p.feito ? <Icone nome="certo" tamanho={18} /> : i + 1}
          </span>
          <span>
            <b>{p.titulo}</b>
            {p.feito && <span className="so-leitor"> Feito</span>}
            {p.detalhe && <small>{p.detalhe}</small>}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Barra presa no pé da tela, para agir sobre o que está marcado na lista. Último filho de Pagina ou de Formulario. */
export function BarraPresa({ children }: { children: ReactNode }) {
  return <div className="barra-presa">{children}</div>;
}

/** Etiqueta de situação: <Situacao nivel="erro">Atrasada 3 dias</Situacao>. Só para o que foge do normal; o normal não precisa dela. */
export function Situacao({ nivel = 'neutro', children }: { nivel?: 'certo' | 'atencao' | 'erro' | 'neutro'; children: ReactNode }) {
  return <span className={`situacao situacao-${nivel}`}>{children}</span>;
}
