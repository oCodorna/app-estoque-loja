import type { ReactNode } from 'react';

/**
 * Trabalho à esquerda, papel à direita. A tela ocupa a altura da janela e só o trabalho rola: `topo` (a busca da peça) e o
 * papel ficam sempre à vista. Abaixo de 980 px vira uma coluna, com o pé do papel preso embaixo.
 *
 *   <Pagina titulo="…">
 *     <ComPapel topo={<BuscaPeca … />} papel={<Papel rotulo="Conta" pe={<Botao tipo="principal">Receber (F9)</Botao>}>…</Papel>}>
 *       lista de peças
 *     </ComPapel>
 *   </Pagina>
 *
 * Tem de ser filho direto de Pagina, ou de um Formulario que seja filho direto de Pagina (aí use acoesNoPapel).
 */
export function ComPapel({ papel, topo, children }: { papel: ReactNode; topo?: ReactNode; children: ReactNode }) {
  return (
    <div className="com-papel">
      <div className="com-papel-esquerda">
        {topo && <div className="com-papel-topo">{topo}</div>}
        <div className="com-papel-trabalho">{children}</div>
      </div>
      {papel}
    </div>
  );
}

/**
 * Papel com a barra picotada: só para conta que vai ser fechada (venda, troca, entrada, acerto). O miolo rola se precisar;
 * o `pe` (total e botão principal) nunca sai da vista.
 */
export function Papel({ rotulo, pe, children }: { /** Nome para leitor de tela. */ rotulo: string; pe?: ReactNode; children: ReactNode }) {
  return (
    <aside className="papel" aria-label={rotulo}>
      <div className="papel-miolo">{children}</div>
      {pe && <div className="papel-pe">{pe}</div>}
    </aside>
  );
}

/** Linha de total no pé do papel: <TotalDoPapel rotulo="Total">{formatarDinheiro(x)}</TotalDoPapel>. A troca do valor se anima sozinha. */
export function TotalDoPapel({ rotulo, children }: { rotulo: string; children: string }) {
  return (
    <p className="papel-total">
      <span>{rotulo}</span>
      <strong key={children} className="numero-vivo">
        {children}
      </strong>
    </p>
  );
}
