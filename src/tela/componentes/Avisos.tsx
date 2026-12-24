import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { mensagemDoErro } from '../ponte';
import { Botao } from './Botao';
import { Icone } from './Icone';

interface Aviso {
  id: number;
  tipo: 'sucesso' | 'erro';
  mensagem: string;
}
interface Avisos {
  sucesso: (mensagem: string) => void;
  /** Aceita texto ou o erro que chamar() lançou. Fica na tela até a pessoa fechar. */
  erro: (erro: unknown) => void;
}

const Contexto = createContext<Avisos | null>(null);
const DURACAO_SUCESSO_MS = 5000;

export function ProvedorAvisos({ children }: { children: ReactNode }) {
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  const proximo = useRef(1);
  const fechar = useCallback((id: number) => {
    setAvisos((lista) => lista.filter((a) => a.id !== id));
  }, []);
  const valor = useMemo<Avisos>(() => {
    const mostrar = (tipo: Aviso['tipo'], mensagem: string) => {
      const id = proximo.current++;
      setAvisos((lista) => [...lista.filter((a) => a.mensagem !== mensagem), { id, tipo, mensagem }]);
      if (tipo === 'sucesso') {
        setTimeout(() => {
          fechar(id);
        }, DURACAO_SUCESSO_MS);
      }
    };
    return {
      sucesso: (mensagem) => {
        mostrar('sucesso', mensagem);
      },
      erro: (erro) => {
        mostrar('erro', typeof erro === 'string' ? erro : mensagemDoErro(erro));
      },
    };
  }, [fechar]);
  // A tela ganha esta folga embaixo: dá para rolar o fim da lista para cima dos avisos.
  const pilha = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const raiz = document.documentElement;
    if (avisos.length > 0 && pilha.current) raiz.style.setProperty('--altura-dos-avisos', `${pilha.current.offsetHeight + 12}px`);
    else raiz.style.removeProperty('--altura-dos-avisos');
  }, [avisos]);
  return (
    <Contexto value={valor}>
      {children}
      <div ref={pilha} className="avisos" role="status" aria-live="polite">
        {avisos.map((a) => (
          <div key={a.id} className={`aviso aviso-${a.tipo}`} role={a.tipo === 'erro' ? 'alert' : undefined}>
            <Icone nome={a.tipo === 'erro' ? 'alerta' : 'feito'} />
            <span>{a.mensagem}</span>
            <Botao
              tipo="discreto"
              onClick={() => {
                fechar(a.id);
              }}
            >
              Fechar
            </Botao>
          </div>
        ))}
      </div>
    </Contexto>
  );
}

export function useAvisos(): Avisos {
  const avisos = useContext(Contexto);
  if (!avisos) throw new Error('useAvisos precisa estar dentro de ProvedorAvisos.');
  return avisos;
}

/** Aviso que fica no lugar, dentro da tela (backup atrasado, caixa fechado). */
export function AvisoFixo({
  nivel,
  children,
  acao,
}: {
  nivel: 'info' | 'atencao' | 'erro';
  children: ReactNode;
  acao?: ReactNode;
}) {
  return (
    <div className={`aviso-fixo aviso-fixo-${nivel}`} role={nivel === 'erro' ? 'alert' : 'status'}>
      <span>{children}</span>
      {acao}
    </div>
  );
}
