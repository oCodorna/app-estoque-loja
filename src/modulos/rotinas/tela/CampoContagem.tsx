import { useRef, useState } from 'react';
import { Campo } from '../../../tela/componentes';

/** Tanto dígito assim é código de barras; a pessoa não digita tão rápido quanto o leitor. */
const DIGITOS_DE_CODIGO = 6;
const LEITOR_MS = 50;
const DIGITOS_SEGUIDOS = 3;

/**
 * Quantidade contada. Com o foco aqui, o leitor escreveria o código (ou um pedaço dele) como quantidade: a leitura
 * é percebida pelo tamanho ou pela rapidez, o campo volta ao que era e aoLerCodigo avisa a pessoa.
 */
export function CampoContagem({
  rotulo,
  nome,
  ajuda,
  valor,
  aoMudar,
  aoLerCodigo,
}: {
  rotulo: string;
  nome: string;
  ajuda: string;
  valor: number | null;
  aoMudar: (valor: number | null) => void;
  aoLerCodigo: () => void;
}) {
  const [texto, setTexto] = useState(valor === null ? '' : String(valor));
  /** Dígitos que chegaram em seguida, e o que havia no campo antes deles. */
  const seguidos = useRef({ antes: '', quantos: 0, ultimo: -Infinity });
  const mudar = (novo: string) => {
    setTexto(novo);
    aoMudar(novo === '' ? null : Number(novo));
  };
  /** Desfaz a leitura, se foi uma. */
  const foiLeitura = (agora: number, lido: string): boolean => {
    const s = seguidos.current;
    const rapido = s.quantos >= DIGITOS_SEGUIDOS && agora - s.ultimo < LEITOR_MS;
    if (!rapido && lido.length < DIGITOS_DE_CODIGO) return false;
    mudar(s.antes.length < DIGITOS_DE_CODIGO ? s.antes : '');
    seguidos.current = { antes: '', quantos: 0, ultimo: -Infinity };
    aoLerCodigo();
    return true;
  };
  return (
    <Campo rotulo={rotulo} nome={nome} ajuda={ajuda}>
      {(p) => (
        <input
          {...p}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          className="numero"
          autoFocus
          value={texto}
          onFocus={(e) => {
            e.target.select();
          }}
          onChange={(e) => {
            const s = seguidos.current;
            const emSeguida = e.timeStamp - s.ultimo < LEITOR_MS;
            seguidos.current = {
              antes: emSeguida ? s.antes : texto,
              quantos: emSeguida ? s.quantos + 1 : 1,
              ultimo: e.timeStamp,
            };
            mudar(e.target.value.replace(/\D/g, '').slice(0, 20));
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && foiLeitura(e.timeStamp, e.currentTarget.value)) e.preventDefault();
          }}
          onBlur={(e) => {
            foiLeitura(e.timeStamp, e.currentTarget.value);
          }}
        />
      )}
    </Campo>
  );
}
