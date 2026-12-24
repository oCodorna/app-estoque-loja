import { useCallback, useLayoutEffect, useRef } from 'react';
import { useAvisos } from './Avisos';

/** Som curto de erro: quem passa o leitor olha para a peça, não para a tela. */
function apitar(): void {
  try {
    const audio = new AudioContext();
    const som = audio.createOscillator();
    som.frequency.value = 220;
    som.connect(audio.destination);
    som.onended = () => void audio.close();
    som.start();
    som.stop(audio.currentTime + 0.3);
  } catch {
    // Computador sem som: a mensagem na tela basta.
  }
}

/**
 * Para o `aoLerCodigo` do CampoBusca: uma leitura de cada vez, na ordem em que foram feitas, mesmo com o computador
 * lento. `ler` devolve a mensagem para quem está lendo, se algo não deu certo.
 */
export function useFilaDeLeitura(ler: (codigo: string) => Promise<string | null>): (codigo: string) => void {
  const avisos = useAvisos();
  const fila = useRef(Promise.resolve());
  const atual = useRef(ler);
  useLayoutEffect(() => {
    atual.current = ler;
  });
  return useCallback(
    (codigo) => {
      fila.current = fila.current.then(async () => {
        try {
          const problema = await atual.current(codigo);
          if (problema === null) return;
          apitar();
          avisos.erro(problema);
        } catch (erro) {
          apitar();
          avisos.erro(erro);
        }
      });
    },
    [avisos],
  );
}

export const codigoDesconhecido = (codigo: string) =>
  `O código ${codigo} não está cadastrado. Confira a etiqueta ou procure pelo nome.`;
export const codigoRepetido = (codigo: string) =>
  `Mais de uma peça tem a referência ${codigo}. Digite de novo, espere a lista e escolha.`;
