/** Peças só das telas de Condicional e Fiado. */
import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import { AvisoFixo, Botao, Icone, LinhaDePeca } from '../../../tela/componentes';
import { escreverNoCampo, foiLeitorNoTexto } from '../../../tela/leitor';
import { campoDeNumero, useLeitorNaQuantidade } from '../../../tela/leitor-na-quantidade';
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
 * Gravar é pelo botão.
 */
export function semGravarComEnter(e: KeyboardEvent<HTMLElement>): void {
  if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault();
}

const DIGITOS_DE_CODIGO = 6;
/** Bem mais devagar que qualquer leitor: a pessoa parou, e o que vier é outra coisa. */
const SEGUIDOS_MS = 500;

/**
 * Leitura feita com uma janela aberta: o código sai do campo em que caiu, e o Enter dele não grava, não confirma e não aperta
 * o botão com o foco. Diz se houve alguma, para a janela avisar. Num texto, número digitado pela pessoa fica onde está.
 */
export function useLeituraNaJanela(): boolean {
  const [leu, setLeu] = useState(false);
  useLeitorNaQuantidade(() => {
    setLeu(true);
  }, 'janela');
  useEffect(() => {
    let campo: HTMLInputElement | HTMLSelectElement | null = null;
    let antes = '';
    let digitos = '';
    let primeiro = 0;
    let ultimo = -Infinity;
    const ouvir = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Shift') return;
      const seguido = digitos !== '' && e.timeStamp - ultimo < SEGUIDOS_MS;
      const alvo = e.target;
      // Quantidade e valor são com useLeitorNaQuantidade, aqui em cima.
      if (/^\d$/.test(e.key) && !campoDeNumero(alvo)) {
        if (!seguido) {
          campo = alvo instanceof HTMLInputElement || alvo instanceof HTMLSelectElement ? alvo : null;
          antes = campo?.value ?? '';
          digitos = '';
          primeiro = e.timeStamp;
        }
        digitos += e.key;
        ultimo = e.timeStamp;
        return;
      }
      const leitura =
        campo instanceof HTMLInputElement ? foiLeitorNoTexto(digitos, e.timeStamp - primeiro) : digitos.length >= DIGITOS_DE_CODIGO;
      if (e.key === 'Enter' && seguido && leitura) {
        e.preventDefault();
        e.stopPropagation();
        if (campo) escreverNoCampo(campo, antes);
        setLeu(true);
      }
      digitos = '';
    };
    // Na captura: chega antes do Enter que grava o formulário ou aperta o botão.
    window.addEventListener('keydown', ouvir, true);
    return () => {
      window.removeEventListener('keydown', ouvir, true);
    };
  }, []);
  return leu;
}

/** Para as janelas do Fiado, onde não há peça para receber. */
export const AvisoLeituraNaJanela = () => (
  <AvisoFixo nivel="atencao">Uma etiqueta foi lida com esta janela aberta. O código lido não foi usado.</AvisoFixo>
);

/** Dentro da mensagem de uma pergunta: leitura feita com ela aberta não a responde. A leitura não é marcada, e a pergunta diz isso. */
export function LeituraNaPergunta({
  aviso = <AvisoFixo nivel="atencao">A peça lida agora não foi marcada. Clique em “Voltar” e passe o leitor de novo.</AvisoFixo>,
}: {
  aviso?: ReactNode;
}) {
  const leu = useLeituraNaJanela();
  return leu ? aviso : null;
}
