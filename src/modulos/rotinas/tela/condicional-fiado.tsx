/** Peças só das telas de Condicional e Fiado. */
import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import { AvisoFixo, Botao, Icone, LinhaDePeca } from '../../../tela/componentes';
import { chamar } from '../../../tela/ponte';
import type { Peca } from '../../comum/contrato';
import './condicional-fiado.css';

/** "Voltar à lista": sempre o primeiro do alto da tela, com a seta. */
export const VoltarALista = ({ aoVoltar }: { aoVoltar: () => void }) => (
  <Botao className="rotinas-voltar" onClick={aoVoltar}>
    <Icone nome="igual" tamanho={18} /> Voltar à lista
  </Botao>
);

/** Peça com o desenho. A condicional só guarda a descrição: a cor, o tamanho e a foto chegam depois, sem mexer no texto. */
export function PecaDaLista({ peca, descricao, detalhe }: { peca: Peca | undefined; descricao: string; detalhe: ReactNode }) {
  return <LinhaDePeca nome={descricao} detalhe={detalhe} corHex={peca?.corHex} foto={peca?.miniatura} tamanho={peca?.tamanhoNome} />;
}

/** Cor, tamanho e miniatura das peças, pelo código. Sem resposta, fica o desenho neutro. */
export function usePecasPorCodigo(codigos: readonly string[]): ReadonlyMap<string, Peca> {
  const [pecas, setPecas] = useState<ReadonlyMap<string, Peca>>(new Map());
  const chave = codigos.join();
  useEffect(() => {
    let vale = true;
    void Promise.all(chave.split(',').filter(Boolean).map((codigo) => chamar('comum.pecas.porCodigo', { codigo }).catch(() => null))).then((achadas) => {
      if (vale) setPecas(new Map(achadas.filter((p) => p !== null).map((p) => [p.codigoBarras, p])));
    });
    return () => {
      vale = false;
    };
  }, [chave]);
  return pecas;
}

/**
 * Enter num campo da lista ou da busca não grava a tela: o leitor manda Enter no fim de cada código, e às vezes dois.
 * Gravar é pelo botão, ou com Enter nos campos do papel.
 */
export function semGravarComEnter(e: KeyboardEvent<HTMLElement>): void {
  if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault();
}

const DIGITOS_DE_CODIGO = 6;
/** Bem mais devagar que qualquer leitor. Numa pergunta não há o que digitar: não confunde com a pessoa. */
const SEGUIDOS_MS = 500;

/**
 * Dentro da mensagem de uma pergunta: leitura feita com ela aberta não a responde. Sem isto, o Enter do leitor apertaria o
 * botão com o foco. A leitura não é marcada, e a pergunta diz isso.
 */
export function LeituraNaPergunta() {
  const [leu, setLeu] = useState(false);
  useEffect(() => {
    let digitos = 0;
    let ultimo = -Infinity;
    const ouvir = (e: globalThis.KeyboardEvent) => {
      if (/^\d$/.test(e.key)) {
        digitos = e.timeStamp - ultimo < SEGUIDOS_MS ? digitos + 1 : 1;
        ultimo = e.timeStamp;
        return;
      }
      if (e.key === 'Enter' && digitos >= DIGITOS_DE_CODIGO && e.timeStamp - ultimo < SEGUIDOS_MS) {
        e.preventDefault();
        e.stopPropagation();
        setLeu(true);
      }
      digitos = 0;
    };
    window.addEventListener('keydown', ouvir, true);
    return () => {
      window.removeEventListener('keydown', ouvir, true);
    };
  }, []);
  return leu ? <AvisoFixo nivel="atencao">A peça lida agora não foi marcada. Clique em “Voltar” e passe o leitor de novo.</AvisoFixo> : null;
}
