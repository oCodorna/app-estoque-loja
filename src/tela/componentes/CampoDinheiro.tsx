import { useState } from 'react';
import { formatarValor, lerDinheiro } from '../../compartilhado/dinheiro';
import { Campo } from './Campos';

/**
 * Valor em reais. A pessoa digita "20", "19,9" ou "1.234,50" e a tela recebe centavos inteiros.
 * null = vazio ou texto que não é um valor (com a mensagem no próprio campo).
 */
export function CampoDinheiro({
  valor,
  aoMudar,
  autoFocus,
  desativado,
  erro,
  ...campo
}: {
  rotulo: string;
  nome?: string;
  ajuda?: string;
  erro?: string | null;
  valor: number | null;
  aoMudar: (centavos: number | null) => void;
  autoFocus?: boolean;
  desativado?: boolean;
}) {
  // Enquanto digita, vale o texto; fora do campo, vale o número formatado.
  const [texto, setTexto] = useState<string | null>(null);
  const [invalido, setInvalido] = useState(false);
  const mostrado = texto ?? (valor === null ? '' : formatarValor(valor));
  return (
    <Campo {...campo} erro={erro ?? (invalido ? 'Digite um valor como 19,90.' : null)}>
      {(p) => (
        <div className="campo-dinheiro">
          <span aria-hidden="true">R$</span>
          <input
            {...p}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            className="numero"
            value={mostrado}
            autoFocus={autoFocus}
            disabled={desativado}
            onFocus={(e) => {
              e.target.select();
            }}
            onChange={(e) => {
              const digitado = e.target.value;
              const centavos = lerDinheiro(digitado);
              setTexto(digitado);
              setInvalido(false);
              aoMudar(centavos !== null && centavos >= 0 ? centavos : null);
            }}
            onBlur={() => {
              if (texto === null) return;
              const centavos = lerDinheiro(texto);
              const ruim = texto.trim() !== '' && (centavos === null || centavos < 0);
              setInvalido(ruim);
              if (!ruim) setTexto(null);
            }}
          />
        </div>
      )}
    </Campo>
  );
}
