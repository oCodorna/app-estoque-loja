import { useState } from 'react';
import { formatarValor, lerDinheiro } from '../../compartilhado/dinheiro';
import { Campo } from './Campos';
import { useTextoDigitado } from './texto-digitado';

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
  const [texto, setTexto] = useTextoDigitado(valor);
  const [saiu, setSaiu] = useState(false);
  const lido = texto === null ? null : lerDinheiro(texto);
  const invalido = texto !== null && texto.trim() !== '' && (lido === null || lido < 0) ? 'Digite um valor como 19,90.' : null;
  const mostrado = texto ?? (valor === null ? '' : formatarValor(valor));
  return (
    <Campo {...campo} invalido={invalido} erro={erro ?? (saiu ? invalido : null)}>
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
              setSaiu(false);
              aoMudar(centavos !== null && centavos >= 0 ? centavos : null);
            }}
            onBlur={() => {
              if (invalido) setSaiu(true);
              else setTexto(null);
            }}
          />
        </div>
      )}
    </Campo>
  );
}
