import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Botao } from './Botao';
import { Icone, type NomeIcone } from './Icone';

/**
 * Janela por cima da tela. O navegador prende o foco dentro dela e Esc fecha, a não ser que seja obrigatória.
 * O foco vai para o primeiro controle, ou para o que tiver `data-foco`. Botões: o que age fica à direita.
 */
export function Dialogo({
  titulo,
  aoFechar,
  children,
  largo = false,
  obrigatorio = false,
  icone,
}: {
  titulo: string;
  children: ReactNode;
  largo?: boolean;
  /** Símbolo ao lado do título, para avisos do programa e perguntas. Em telas de preencher, não precisa. */
  icone?: { nome: NomeIcone; nivel: 'info' | 'atencao' | 'erro' };
} & (
  | { aoFechar: () => void; obrigatorio?: false }
  /** Só sai da tela quando quem abriu tirar. */
  | { aoFechar?: undefined; obrigatorio: true }
)) {
  const ref = useRef<HTMLDialogElement>(null);
  const idTitulo = useId();
  useEffect(() => {
    const dialogo = ref.current;
    const antes = document.activeElement;
    if (dialogo && !dialogo.open) dialogo.showModal();
    // autoFocus do React age antes de o diálogo abrir e se perde; garante o foco no primeiro controle.
    const pedido = dialogo?.querySelector<HTMLElement>('[data-foco]');
    // showModal() já põe o foco no primeiro controle: quem pediu com data-foco passa na frente.
    if (pedido) pedido.focus();
    else if (dialogo && !dialogo.contains(document.activeElement)) {
      dialogo.querySelector<HTMLElement>('input, select, textarea, button')?.focus();
    }
    return () => {
      dialogo?.close();
      if (antes instanceof HTMLElement && antes.isConnected) antes.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={largo ? 'dialogo dialogo-largo' : 'dialogo'}
      aria-labelledby={idTitulo}
      onCancel={(e) => {
        e.preventDefault();
        aoFechar?.();
      }}
      onClose={() => {
        // O segundo Esc seguido fecha mesmo com o cancelamento barrado.
        if (obrigatorio && ref.current?.isConnected && !ref.current.open) ref.current.showModal();
      }}
    >
      {icone ? (
        <div className="dialogo-cabeca">
          <span className={`dialogo-icone dialogo-icone-${icone.nivel}`}>
            <Icone nome={icone.nome} tamanho={24} />
          </span>
          <h2 id={idTitulo}>{titulo}</h2>
        </div>
      ) : (
        <h2 id={idTitulo}>{titulo}</h2>
      )}
      {children}
    </dialog>
  );
}

interface Pergunta {
  titulo: string;
  mensagem: ReactNode;
  /** Diga a ação: "Cancelar venda", não "OK". */
  confirmar: string;
  cancelar?: string;
  perigo?: boolean;
}
type Confirmar = (pergunta: Pergunta) => Promise<boolean>;

const Contexto = createContext<Confirmar | null>(null);

export function ProvedorConfirmacao({ children }: { children: ReactNode }) {
  const [aberta, setAberta] = useState<{ pergunta: Pergunta; responder: (sim: boolean) => void } | null>(null);
  const confirmar = useCallback<Confirmar>(
    (pergunta) =>
      new Promise((resolver) => {
        setAberta({
          pergunta,
          responder: (sim) => {
            setAberta(null);
            resolver(sim);
          },
        });
      }),
    [],
  );
  return (
    <Contexto value={confirmar}>
      {children}
      {aberta && (
        <Dialogo
          titulo={aberta.pergunta.titulo}
          icone={aberta.pergunta.perigo ? { nome: 'alerta', nivel: 'erro' } : { nome: 'info', nivel: 'info' }}
          aoFechar={() => {
            aberta.responder(false);
          }}
        >
          <div className="dialogo-texto">{aberta.pergunta.mensagem}</div>
          <div className="acoes">
            {/* O foco fica no que não faz nada: Enter sem ler não apaga. */}
            <Botao
              data-foco
              onClick={() => {
                aberta.responder(false);
              }}
            >
              {aberta.pergunta.cancelar ?? 'Voltar'}
            </Botao>
            <Botao
              tipo={aberta.pergunta.perigo ? 'perigo' : 'principal'}
              onClick={() => {
                aberta.responder(true);
              }}
            >
              {aberta.pergunta.confirmar}
            </Botao>
          </div>
        </Dialogo>
      )}
    </Contexto>
  );
}

/** const confirmar = useConfirmar(); if (await confirmar({ ... })) { ... } */
export function useConfirmar(): Confirmar {
  const confirmar = useContext(Contexto);
  if (!confirmar) throw new Error('useConfirmar precisa estar dentro de ProvedorConfirmacao.');
  return confirmar;
}
