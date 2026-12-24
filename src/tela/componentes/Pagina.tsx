import { useEffect, useRef, type ReactNode } from 'react';

/** Moldura de toda tela: título, botões de ação à direita e conteúdo. */
export function Pagina({
  titulo,
  descricao,
  acoes,
  children,
}: {
  titulo: string;
  descricao?: ReactNode;
  acoes?: ReactNode;
  children: ReactNode;
}) {
  const cabecalho = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    document.title = `${titulo} — Estoque da Loja`;
    // Leva o foco para a tela nova, a não ser que ela já tenha posto o foco num campo.
    if (document.activeElement === document.body || document.activeElement?.closest('.menu')) {
      cabecalho.current?.focus();
    }
  }, [titulo]);
  return (
    <section className="pagina">
      <header className="pagina-cabecalho">
        <div>
          <h1 ref={cabecalho} tabIndex={-1}>
            {titulo}
          </h1>
          {descricao && <p className="pagina-descricao">{descricao}</p>}
        </div>
        {acoes && <div className="pagina-acoes">{acoes}</div>}
      </header>
      {children}
    </section>
  );
}
