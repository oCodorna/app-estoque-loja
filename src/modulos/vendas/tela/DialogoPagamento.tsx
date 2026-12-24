import { useEffect, useRef, useState, type FormEvent } from 'react';
import { formatarDia, somarMeses } from '../../../compartilhado/datas';
import { dividirEmParcelas, formatarDinheiro } from '../../../compartilhado/dinheiro';
import { AvisoFixo, Botao, BuscaCliente, CampoData, CampoDinheiro, CampoNumero, Dialogo, Icone, irAoValorInvalido, type NomeIcone } from '../../../tela/componentes';
import { mensagemDoErro } from '../../../tela/ponte';
import { campoDeNumero, minimoDoCodigo, PAUSA_MS } from '../../../tela/leitor-na-quantidade';
import type { ClienteResumo } from '../../comum/contrato';
import { FORMAS_VENDA, type FiadoTela, type FormaVenda, type PagamentoTela } from '../contrato';
import { rotuloForma } from './comum';
import { hojeNaTela, type LinhaPagamento } from './guardado';

/** Formas que aparecem uma vez só; cartão e Pix podem repetir (dois cartões, por exemplo). */
const UMA_VEZ: readonly FormaVenda[] = ['dinheiro', 'crediario', 'credito_loja'];
/**
 * Um leitor de código de barras digita 8 ou mais números seguidos, muito mais rápido que uma pessoa.
 * Num campo de data ou de texto, só a velocidade diz que é o leitor: oito números seguidos são normais.
 * Com o cursor num botão ninguém digita número: ali vale também o leitor lento.
 */
const LEITOR = { digitos: 8, intervaloMs: 50, intervaloNoBotaoMs: 500 };
const pausaDoLeitor = (alvo: EventTarget | null) =>
  campoDeNumero(alvo)
    ? PAUSA_MS
    : alvo instanceof Element && alvo.closest('input, select, textarea')
      ? LEITOR.intervaloMs
      : LEITOR.intervaloNoBotaoMs;

const ICONES: Record<FormaVenda, NomeIcone> = {
  dinheiro: 'dinheiro',
  pix: 'pix',
  debito: 'cartao',
  credito: 'cartao',
  crediario: 'fiado',
  credito_loja: 'credito',
};

export interface Recebimento {
  pagamentos: PagamentoTela[];
  fiado: FiadoTela | null;
}

/** Recebe um valor em uma ou mais formas. Só fecha quando aoConcluir gravar. */
export function DialogoPagamento({
  titulo,
  totalCentavos,
  cliente,
  aoEscolherCliente,
  linhas,
  aoMudar,
  aoFechar,
  aoConcluir,
}: {
  titulo: string;
  totalCentavos: number;
  cliente: ClienteResumo | null;
  /** Sem isto, o cliente não pode ser escolhido aqui. */
  aoEscolherCliente?: (cliente: ClienteResumo) => void;
  linhas: LinhaPagamento[];
  aoMudar: (linhas: LinhaPagamento[]) => void;
  aoFechar: () => void;
  aoConcluir: (recebimento: Recebimento) => Promise<void>;
}) {
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [versao, setVersao] = useState(0);
  const [esperando, setEsperando] = useState<FormaVenda>('crediario');
  const travado = useRef(false);
  const formulario = useRef<HTMLFormElement>(null);
  const focoPedido = useRef<string | null>(null);
  const leitura = useRef<{ digitos: number; ultimo: number; antes: LinhaPagamento[]; alvo: EventTarget | null }>({
    digitos: 0,
    ultimo: -Infinity,
    antes: linhas,
    alvo: null,
  });

  useEffect(() => {
    if (!focoPedido.current) return;
    formulario.current?.querySelector<HTMLElement>(`[data-foco="${focoPedido.current}"] input, button[data-foco="${focoPedido.current}"]`)?.focus();
    focoPedido.current = null;
  });

  const somado = linhas.reduce((s, l) => s + (l.valor ?? 0), 0);
  const falta = totalCentavos - somado;
  const dinheiro = linhas.find((l) => l.forma === 'dinheiro');
  const troco = dinheiro?.entregue != null && dinheiro.valor !== null ? dinheiro.entregue - dinheiro.valor : 0;
  const creditoDisponivel = cliente?.creditoCentavos ?? 0;

  const adicionar = (forma: FormaVenda) => {
    setErro(null);
    if ((forma === 'crediario' || forma === 'credito_loja') && !cliente) {
      setErro('Escolha o cliente primeiro.');
      focoPedido.current = 'cliente';
      setEsperando(forma);
      return;
    }
    if (forma === 'credito_loja' && creditoDisponivel <= 0) {
      setErro(`${cliente?.nome ?? 'O cliente'} não tem crédito na loja.`);
      return;
    }
    const existente = UMA_VEZ.includes(forma) ? linhas.find((l) => l.forma === forma) : undefined;
    const id = existente?.id ?? Math.max(0, ...linhas.map((l) => l.id)) + 1;
    if (!existente) {
      if (falta <= 0) {
        setErro('O valor já está completo. Para usar outra forma, diminua ou tire uma das que estão na lista.');
        return;
      }
      const valor = forma === 'credito_loja' ? Math.min(falta, creditoDisponivel) : falta;
      aoMudar([...linhas, { id, forma, valor, entregue: null, parcelas: 1, vencimento: somarMeses(hojeNaTela(), 1) }]);
    }
    focoPedido.current = { dinheiro: `entregue-${id}`, credito: `parcelas-${id}`, crediario: `parcelas-${id}`, pix: 'concluir', debito: 'concluir', credito_loja: 'concluir' }[forma];
  };
  const escolherCliente = (escolhido: ClienteResumo) => {
    setErro(null);
    // Volta para a forma que pediu o cliente: Enter continua.
    focoPedido.current = `forma-${esperando}`;
    aoEscolherCliente?.(escolhido);
  };
  const mudarLinha = (id: number, mudanca: Partial<LinhaPagamento>) => {
    setErro(null);
    aoMudar(linhas.map((l) => (l.id === id ? { ...l, ...mudanca } : l)));
  };

  const problema = (): string | null => {
    if (linhas.some((l) => !l.valor)) return 'Preencha o valor de cada forma de pagamento, ou tire a que não vai usar.';
    if (falta > 0) return `Ainda faltam ${formatarDinheiro(falta)}. Escolha a forma de pagamento.`;
    if (falta < 0) {
      return `Os pagamentos passam ${formatarDinheiro(-falta)} do total. Se for o dinheiro que o cliente deu, digite em "Cliente entregou".`;
    }
    if (troco < 0) {
      return 'O dinheiro entregue é menor que o valor em dinheiro. Se o resto vai ser pago de outro jeito, diminua o "Valor a pagar em dinheiro" e escolha a outra forma.';
    }
    if (linhas.some((l) => (l.forma === 'credito' || l.forma === 'crediario') && !l.parcelas)) return 'Informe o número de parcelas.';
    return null;
  };
  const concluir = async () => {
    // Trava na hora: Enter ou clique duplo não envia duas vezes.
    if (travado.current) return;
    const invalido = irAoValorInvalido(formulario.current);
    if (invalido) {
      setErro(`Em "${invalido.labels?.[0]?.textContent ?? ''}", digite um valor como 19,90.`);
      return;
    }
    const falha = problema();
    if (falha) {
      setErro(falha);
      return;
    }
    travado.current = true;
    setEnviando(true);
    setErro(null);
    const fiado = linhas.find((l) => l.forma === 'crediario');
    try {
      await aoConcluir({
        pagamentos: linhas.map((l) => ({
          forma: l.forma,
          valorCentavos: l.valor ?? 0,
          ...(l.forma === 'credito' ? { parcelasCartao: l.parcelas ?? 1 } : {}),
          ...(l.forma === 'dinheiro' ? { entregueCentavos: l.entregue } : {}),
        })),
        fiado: fiado ? { parcelas: fiado.parcelas ?? 1, primeiroVencimento: fiado.vencimento } : null,
      });
    } catch (falhou) {
      setErro(mensagemDoErro(falhou));
    } finally {
      travado.current = false;
      setEnviando(false);
    }
  };

  const tecla = useRef<(e: KeyboardEvent) => void>(() => undefined);
  const teclaDeAgora = (e: KeyboardEvent) => {
    // Com uma pergunta aberta por cima, as teclas são dela.
    if ([...document.querySelectorAll('dialog[open]')].at(-1) !== formulario.current?.closest('dialog')) return;
    const forma = /^F[1-6]$/.test(e.key) ? FORMAS_VENDA[Number(e.key[1]) - 1] : undefined;
    if (forma) {
      e.preventDefault();
      adicionar(forma);
    } else if (e.key === 'F9') {
      e.preventDefault();
      void concluir();
    } else if (/^\d$/.test(e.key)) {
      const agora = e.timeStamp;
      if (e.target !== leitura.current.alvo || agora - leitura.current.ultimo > pausaDoLeitor(e.target)) {
        leitura.current = { digitos: 0, ultimo: agora, antes: linhas, alvo: e.target };
      }
      leitura.current.digitos += 1;
      leitura.current.ultimo = agora;
    } else if ((e.key === 'Enter' || e.key === 'Tab') && leitura.current.digitos >= (campoDeNumero(e.target) ? minimoDoCodigo(e.target) : LEITOR.digitos)) {
      // Passaram o leitor com o recebimento aberto: não é um valor.
      e.preventDefault();
      aoMudar(leitura.current.antes);
      leitura.current.digitos = 0;
      setVersao((v) => v + 1);
      focoPedido.current = 'concluir';
      setErro('Para incluir outra peça, volte para a venda com a tecla Esc.');
    } else if (e.key !== 'Shift') {
      leitura.current.digitos = 0;
      leitura.current.ultimo = -Infinity;
    }
  };

  useEffect(() => {
    tecla.current = teclaDeAgora;
  });
  useEffect(() => {
    // Na janela inteira: vale mesmo se o foco saiu dos campos.
    const ouvir = (e: KeyboardEvent) => {
      tecla.current(e);
    };
    window.addEventListener('keydown', ouvir, true);
    return () => {
      window.removeEventListener('keydown', ouvir, true);
    };
  }, []);

  return (
    <Dialogo titulo={titulo} aoFechar={aoFechar} largo>
      <form
        ref={formulario}
        className="formulario vendas-pagar"
        noValidate
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void concluir();
        }}
      >
        <div className="vendas-placar-fixo">
          <div className={falta === 0 ? 'vendas-placar vendas-placar-completo' : 'vendas-placar'} aria-live="polite">
            <p>
              Total <strong>{formatarDinheiro(totalCentavos)}</strong>
            </p>
            {linhas.length > 0 && (
              <ul className="vendas-placar-formas" aria-hidden="true">
                {linhas.map((l) => (
                  <li key={l.id}>
                    <span>{rotuloForma(l.forma)}</span>
                    <span>{formatarDinheiro(l.valor ?? 0)}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className={falta === 0 ? '' : 'vendas-placar-falta'}>
              {falta < 0 ? 'Passou' : 'Falta'}{' '}
              <strong key={falta} className="numero-vivo">
                {formatarDinheiro(Math.abs(falta))}
              </strong>
            </p>
            <p className={troco > 0 ? 'vendas-placar-troco' : ''}>
              Troco <strong>{formatarDinheiro(Math.max(0, troco))}</strong>
            </p>
          </div>
          {erro && <AvisoFixo nivel="erro">{erro}</AvisoFixo>}
        </div>
        <div className="vendas-pagar-corpo">
        <div className="vendas-formas" role="group" aria-label="Formas de pagamento">
          {FORMAS_VENDA.map((forma, i) => {
            const usada = linhas.some((l) => l.forma === forma);
            return (
              <Botao
                key={forma}
                className={usada ? 'vendas-forma-usada' : ''}
                data-foco={`forma-${forma}`}
                onClick={() => {
                  adicionar(forma);
                }}
              >
                <Icone nome={usada ? 'feito' : ICONES[forma]} />
                <span>
                  {rotuloForma(forma)}
                  {forma === 'credito_loja' && cliente ? ` (${formatarDinheiro(creditoDisponivel)})` : ''}
                  {usada && <span className="so-leitor">, já usada</span>}
                </span>
                <kbd>F{i + 1}</kbd>
              </Botao>
            );
          })}
        </div>
        {cliente ? (
          <p>
            Cliente: <strong>{cliente.nome}</strong>
            {cliente.dividaCentavos > 0 && (
              <>
                {' · '}
                <b className="vendas-deve">já deve {formatarDinheiro(cliente.dividaCentavos)}</b>
              </>
            )}
          </p>
        ) : (
          aoEscolherCliente && (
            <div data-foco="cliente">
              <BuscaCliente rotulo="Cliente (obrigatório no fiado e no crédito da loja)" aoEscolher={escolherCliente} />
            </div>
          )
        )}
        {linhas.map((l) => (
          <LinhaDoPagamento
            key={`${l.id}-${versao}`}
            linha={l}
            aoMudar={(m) => {
              mudarLinha(l.id, m);
            }}
            aoTirar={() => {
              setErro(null);
              focoPedido.current = 'concluir';
              aoMudar(linhas.filter((o) => o.id !== l.id));
            }}
          />
        ))}
        </div>
        <div className="acoes">
          <Botao onClick={aoFechar}>Voltar (Esc)</Botao>
          <Botao tipo="principal" enviar data-foco="concluir" aria-disabled={enviando}>
            {enviando ? 'Gravando…' : 'Concluir (F9)'}
          </Botao>
        </div>
      </form>
    </Dialogo>
  );
}

function LinhaDoPagamento({
  linha,
  aoMudar,
  aoTirar,
}: {
  linha: LinhaPagamento;
  aoMudar: (mudanca: Partial<LinhaPagamento>) => void;
  aoTirar: () => void;
}) {
  const { id, forma, valor } = linha;
  const rotulo = rotuloForma(forma);
  const parcelas = linha.parcelas && valor ? dividirEmParcelas(valor, Math.min(linha.parcelas, 60)) : [];
  const [primeira] = parcelas;
  return (
    <fieldset className="vendas-pagamento">
      <legend>
        <Icone nome={ICONES[forma]} /> {rotulo}
      </legend>
      <CampoDinheiro
        rotulo={forma === 'dinheiro' ? 'Valor a pagar em dinheiro' : 'Valor'}
        valor={valor}
        aoMudar={(v) => {
          aoMudar({ valor: v });
        }}
      />
      {forma === 'dinheiro' && (
        <div data-foco={`entregue-${id}`}>
          <CampoDinheiro
            rotulo="Cliente entregou"
            ajuda="Vazio = valor certo, sem troco."
            valor={linha.entregue}
            aoMudar={(entregue) => {
              aoMudar({ entregue });
            }}
          />
        </div>
      )}
      {(forma === 'credito' || forma === 'crediario') && (
        <div data-foco={`parcelas-${id}`}>
          <CampoNumero
            rotulo="Parcelas"
            ajuda={primeira !== undefined ? `${parcelas.length}x de ${formatarDinheiro(primeira)}` : undefined}
            valor={linha.parcelas}
            aoMudar={(n) => {
              aoMudar({ parcelas: n });
            }}
          />
        </div>
      )}
      {forma === 'crediario' && (
        <CampoData
          rotulo="Primeiro vencimento"
          ajuda={parcelas.length > 1 && linha.vencimento ? `Última em ${formatarDia(somarMeses(linha.vencimento, parcelas.length - 1))}` : undefined}
          valor={linha.vencimento}
          aoMudar={(vencimento) => {
            aoMudar({ vencimento });
          }}
        />
      )}
      <Botao tipo="discreto" aria-label={`Tirar ${rotulo}`} onClick={aoTirar}>
        <Icone nome="fechar" tamanho={18} /> Tirar
      </Botao>
    </fieldset>
  );
}
