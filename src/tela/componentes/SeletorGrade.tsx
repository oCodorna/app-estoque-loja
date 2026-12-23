import { useRef, type KeyboardEvent } from 'react';

interface Item {
  id: number;
  nome: string;
}
interface Cor extends Item {
  hex?: string | null;
}

/** Quantidade por célula. A chave vem de chaveGrade(corId, tamanhoId); célula sem valor não está no objeto. */
export type ValoresGrade = Readonly<Record<string, number>>;
export const chaveGrade = (corId: number, tamanhoId: number) => `${corId}:${tamanhoId}`;

const TECLAS: Record<string, [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

/**
 * Grade cor × tamanho. Setas andam entre as células.
 * modo "quantidade": digita quantas peças. modo "marcar": escolhe quais variações existem (valor 1).
 */
export function SeletorGrade({
  rotulo,
  cores,
  tamanhos,
  valores,
  aoMudar,
  modo = 'quantidade',
  existe,
  detalhe,
}: {
  rotulo: string;
  cores: readonly Cor[];
  tamanhos: readonly Item[];
  valores: ValoresGrade;
  aoMudar: (valores: ValoresGrade) => void;
  modo?: 'quantidade' | 'marcar';
  /** Falso para célula sem variação cadastrada: aparece vazia e não aceita valor. */
  existe?: (corId: number, tamanhoId: number) => boolean;
  /** Texto pequeno embaixo da célula, ex.: "tem 3". */
  detalhe?: (corId: number, tamanhoId: number) => string | null;
}) {
  const tabela = useRef<HTMLTableElement>(null);

  const mudar = (chave: string, valor: number | null) => {
    const novos: Record<string, number> = { ...valores };
    if (valor === null) Reflect.deleteProperty(novos, chave);
    else novos[chave] = valor;
    aoMudar(novos);
  };
  const andar = (e: KeyboardEvent, linha: number, coluna: number) => {
    const passo = TECLAS[e.key];
    if (!passo) return;
    e.preventDefault();
    let l = linha + passo[0];
    let c = coluna + passo[1];
    while (l >= 0 && l < cores.length && c >= 0 && c < tamanhos.length) {
      const alvo = tabela.current?.querySelector<HTMLInputElement>(`[data-celula="${l}-${c}"]`);
      if (alvo) {
        alvo.focus();
        return;
      }
      l += passo[0];
      c += passo[1];
    }
  };
  const somar = (filtro: (cor: number, tamanho: number) => boolean) =>
    cores.reduce(
      (total, cor) =>
        total +
        tamanhos.reduce((s, t) => s + (filtro(cor.id, t.id) ? (valores[chaveGrade(cor.id, t.id)] ?? 0) : 0), 0),
      0,
    );

  return (
    <div className="tabela-rolagem">
      <table ref={tabela} className="grade" aria-label={rotulo}>
        <thead>
          <tr>
            <th scope="col">Cor</th>
            {tamanhos.map((t) => (
              <th key={t.id} scope="col">
                {t.nome}
              </th>
            ))}
            <th scope="col">Total</th>
          </tr>
        </thead>
        <tbody>
          {cores.map((cor, l) => (
            <tr key={cor.id}>
              <th scope="row">
                {cor.hex && <span className="amostra-cor" style={{ background: cor.hex }} aria-hidden="true" />}
                {cor.nome}
              </th>
              {tamanhos.map((t, c) => {
                const chave = chaveGrade(cor.id, t.id);
                const nome = `${cor.nome}, tamanho ${t.nome}`;
                if (existe && !existe(cor.id, t.id)) {
                  return (
                    <td key={t.id} className="grade-sem">
                      <span aria-label={`${nome}: não cadastrado`}>–</span>
                    </td>
                  );
                }
                const texto = detalhe?.(cor.id, t.id);
                return (
                  <td key={t.id}>
                    {modo === 'marcar' ? (
                      <input
                        type="checkbox"
                        aria-label={nome}
                        data-celula={`${l}-${c}`}
                        checked={valores[chave] !== undefined}
                        onKeyDown={(e) => {
                          andar(e, l, c);
                        }}
                        onChange={(e) => {
                          mudar(chave, e.target.checked ? 1 : null);
                        }}
                      />
                    ) : (
                      <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        className="numero"
                        aria-label={nome}
                        data-celula={`${l}-${c}`}
                        value={valores[chave] ?? ''}
                        onFocus={(e) => {
                          e.target.select();
                        }}
                        onKeyDown={(e) => {
                          andar(e, l, c);
                        }}
                        onChange={(e) => {
                          const digitos = e.target.value.replace(/\D/g, '').slice(0, 6);
                          mudar(chave, digitos === '' ? null : Number(digitos));
                        }}
                      />
                    )}
                    {texto && <small>{texto}</small>}
                  </td>
                );
              })}
              <td className="grade-total">{somar((idCor) => idCor === cor.id)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Total</th>
            {tamanhos.map((t) => (
              <td key={t.id} className="grade-total">
                {somar((_cor, tamanho) => tamanho === t.id)}
              </td>
            ))}
            <td className="grade-total">{somar(() => true)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
