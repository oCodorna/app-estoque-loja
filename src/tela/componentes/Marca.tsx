import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';

/** Símbolo do programa: uma etiqueta de roupa presa pela linha, com o pesponto atravessando o papel. */
export function Simbolo({ tamanho = 48 }: { tamanho?: number }) {
  return (
    <svg className="simbolo" width={tamanho} height={tamanho} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <path d="M20 14h20a4 4 0 0 1 4 4v18a4 4 0 0 1-4 4H20L9 31.5v-9Z" fill="currentColor" />
      <circle cx="18.5" cy="27" r="3" fill="var(--fundo)" />
      <path className="fio" d="M18.5 27C8 27 3 20 5 13S15 3 18 9s-5 9-9 6" />
      <path className="fio" d="M27 34h12" strokeDasharray="4 4" />
    </svg>
  );
}

/** Nome da loja na etiqueta presa ao menu. Leva ao Início. */
export function EtiquetaDaLoja({ nome }: { nome: string }) {
  return (
    <Link className="loja-etiqueta" to="/" aria-label={`${nome}, ir para o começo`}>
      <svg width="40" height="46" viewBox="0 0 40 46" aria-hidden="true">
        <path className="fio" d="M31 45C20 42 14 30 17 18S24 3 20-3" />
      </svg>
      <b>{nome}</b>
    </Link>
  );
}

/**
 * Explicação curta no "i". Aparece ao passar o mouse ou chegar com o teclado; o clique prende aberta, outro clique, um clique
 * fora ou Esc fecham. O leitor de tela lê o texto junto do botão.
 */
export function Dica({ sobre, children, lado = 'centro' }: { sobre: string; children: ReactNode; lado?: 'centro' | 'esquerda' }) {
  // null: vale o mouse e o foco. Depois do clique ou do Esc, vale o que a pessoa pediu, até ela sair dali.
  const [presa, setPresa] = useState<boolean | null>(null);
  const caixa = useRef<HTMLSpanElement>(null);
  const id = useId();
  useEffect(() => {
    if (!presa) return;
    const fora = (e: PointerEvent) => {
      if (!caixa.current?.contains(e.target as Node)) setPresa(null);
    };
    document.addEventListener('pointerdown', fora);
    return () => {
      document.removeEventListener('pointerdown', fora);
    };
  }, [presa]);
  const estado = presa === null ? '' : presa ? ' dica-aberta' : ' dica-fechada';
  return (
    <span
      ref={caixa}
      className={`${lado === 'esquerda' ? 'dica dica-esquerda' : 'dica'}${estado}`}
      onMouseLeave={() => {
        if (presa === false) setPresa(null);
      }}
      onBlur={() => {
        setPresa(null);
      }}
    >
      <button
        type="button"
        aria-label={`O que é: ${sobre}`}
        aria-describedby={id}
        onClick={() => {
          setPresa(presa ? false : true);
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || presa === false) return;
          // Dentro de um diálogo, o Esc fecha só a explicação.
          e.preventDefault();
          e.stopPropagation();
          setPresa(false);
        }}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M12 16.5v-5M12 8h.01" />
        </svg>
      </button>
      <span role="tooltip" id={id}>
        {children}
      </span>
    </span>
  );
}
