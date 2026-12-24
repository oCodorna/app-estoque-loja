import { useState } from 'react';

/**
 * O texto de um campo de valor enquanto a pessoa digita; null = vale o `valor` formatado. Se o `valor` mudar sem digitação
 * (um botão, uma conta da tela), o texto sai e vale o novo. Compara com o `valor` que a tela pôs logo depois de digitar, e não
 * com o que o campo enviou: muitas telas guardam zero no lugar do null, e o texto errado sumiria virando zero.
 */
export function useTextoDigitado(valor: number | null): [string | null, (texto: string | null) => void] {
  const [digitado, setDigitado] = useState<{ texto: string; valor?: number | null } | null>(null);
  if (digitado && digitado.valor === undefined) setDigitado({ ...digitado, valor });
  else if (digitado && digitado.valor !== valor) setDigitado(null);
  return [
    digitado?.texto ?? null,
    (texto) => {
      setDigitado(texto === null ? null : { texto });
    },
  ];
}
