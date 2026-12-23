import { useRef, useState, type ReactNode } from 'react';
import { paraDia } from '../../../compartilhado/datas';
import { AvisoFixo, Campo, useAvisos } from '../../../tela/componentes';
import { useConsulta } from '../../../tela/ponte';
import './rotinas.css';

export const hojeNaTela = () => paraDia(new Date());

/** Código do pedido: o serviço grava uma vez só, mesmo que o botão seja acionado duas vezes. */
export const novoPedido = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12).padEnd(10, '0')}`;

/** Para botão fora de formulário: uma ação de cada vez, e o erro vira aviso na tela. */
export function useAcao() {
  const [ocupado, setOcupado] = useState(false);
  const trava = useRef(false);
  const avisos = useAvisos();
  const executar = async (acao: () => Promise<void>) => {
    if (trava.current) return;
    trava.current = true;
    setOcupado(true);
    try {
      await acao();
    } catch (erro) {
      avisos.erro(erro);
    } finally {
      trava.current = false;
      setOcupado(false);
    }
  };
  return { ocupado, executar };
}

export const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

export function Prazo({ diasAtraso, children }: { diasAtraso: number; children: ReactNode }) {
  return (
    <>
      {children} {diasAtraso > 0 && <span className="rotinas-atrasado">Atrasada {plural(diasAtraso, 'dia', 'dias')}</span>}
    </>
  );
}

export function Cartao({
  rotulo,
  valor,
  detalhe,
  alerta = false,
  escolhido,
  aoEscolher,
}: {
  rotulo: string;
  valor: string;
  detalhe?: string;
  alerta?: boolean;
  escolhido?: boolean;
  aoEscolher?: () => void;
}) {
  const classe = alerta ? 'rotinas-cartao rotinas-alerta' : 'rotinas-cartao';
  const conteudo = (
    <>
      <span>{rotulo}</span>
      <strong>{valor}</strong>
      {detalhe && <span className="secundario">{detalhe}</span>}
    </>
  );
  return aoEscolher ? (
    <button type="button" className={classe} aria-pressed={escolhido ?? false} onClick={aoEscolher}>
      {conteudo}
    </button>
  ) : (
    <div className={classe}>{conteudo}</div>
  );
}

export function AvisoCaixaFechado() {
  const caixa = useConsulta('comum.caixa.atual');
  if (caixa.dados !== null) return null;
  return (
    <AvisoFixo nivel="atencao">
      O caixa está fechado. Para receber dinheiro, abra antes o caixa do dia, no menu Vendas, Caixa do dia.
    </AvisoFixo>
  );
}

/**
 * Campo do leitor de código de barras. O código sai do campo na hora do Enter e entra numa fila, então dá para
 * passar uma peça atrás da outra sem esperar a gravação.
 */
export function CampoLeitor({
  rotulo,
  ajuda,
  aoLer,
  autoFocus,
}: {
  rotulo: string;
  ajuda?: string;
  aoLer: (codigo: string) => Promise<void> | void;
  autoFocus?: boolean;
}) {
  const [texto, setTexto] = useState('');
  const fila = useRef<Promise<void>>(Promise.resolve());
  return (
    <Campo rotulo={rotulo} ajuda={ajuda}>
      {(p) => (
        <input
          {...p}
          type="text"
          autoComplete="off"
          autoFocus={autoFocus}
          value={texto}
          onChange={(e) => {
            setTexto(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            const codigo = e.currentTarget.value.trim();
            setTexto('');
            if (codigo) fila.current = fila.current.then(() => aoLer(codigo));
          }}
        />
      )}
    </Campo>
  );
}

/** Aviso sonoro de erro: quem está contando olha para a peça, não para a tela. */
export function apitar(): void {
  try {
    const audio = new AudioContext();
    const som = audio.createOscillator();
    som.frequency.value = 220;
    som.connect(audio.destination);
    som.onended = () => void audio.close();
    som.start();
    som.stop(audio.currentTime + 0.35);
  } catch {
    // Computador sem som: a mensagem na tela basta.
  }
}
