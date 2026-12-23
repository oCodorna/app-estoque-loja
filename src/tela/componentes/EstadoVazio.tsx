import type { ReactNode } from 'react';

/** Lista sem nada: diga o que é e o que fazer agora. */
export function EstadoVazio({ titulo, children, acao }: { titulo: string; children?: ReactNode; acao?: ReactNode }) {
  return (
    <div className="estado-vazio">
      <p className="estado-vazio-titulo">{titulo}</p>
      {children && <p>{children}</p>}
      {acao}
    </div>
  );
}
