import type { ReactNode } from 'react';
import { Simbolo } from './Marca';

/** Lista sem nada: diga o que é e o que fazer agora. */
export function EstadoVazio({ titulo, children, acao }: { titulo: string; children?: ReactNode; acao?: ReactNode }) {
  return (
    <div className="estado-vazio">
      <Simbolo tamanho={44} />
      <p className="estado-vazio-titulo">{titulo}</p>
      {children && <p>{children}</p>}
      {acao}
    </div>
  );
}
