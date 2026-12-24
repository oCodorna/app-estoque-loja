import type { ReactNode } from 'react';
import { Botao } from './Botao';
import { Icone, type NomeIcone } from './Icone';
import { Simbolo } from './Marca';

/** Lista sem nada: diga o que é e o que fazer agora. `icone` no lugar da etiqueta, quando ajudar a entender. */
export function EstadoVazio({ titulo, children, acao, icone }: { titulo: string; children?: ReactNode; acao?: ReactNode; icone?: NomeIcone }) {
  return (
    <div className="estado-vazio">
      {icone ? (
        <span className="estado-icone">
          <Icone nome={icone} tamanho={28} />
        </span>
      ) : (
        <Simbolo tamanho={44} />
      )}
      <p className="estado-vazio-titulo">{titulo}</p>
      {children && <p>{children}</p>}
      {acao}
    </div>
  );
}

/** Não deu para ler os dados da tela: <EstadoErro aoTentarDeNovo={consulta.recarregar}>{consulta.erro}</EstadoErro> */
export function EstadoErro({ children, aoTentarDeNovo }: { children: ReactNode; aoTentarDeNovo: () => void }) {
  return (
    <div className="estado-vazio" role="alert">
      <span className="estado-icone estado-icone-erro">
        <Icone nome="alerta" tamanho={28} />
      </span>
      <p className="estado-vazio-titulo">Não foi possível mostrar</p>
      <p>{children}</p>
      <Botao onClick={aoTentarDeNovo}>Tentar de novo</Botao>
    </div>
  );
}
