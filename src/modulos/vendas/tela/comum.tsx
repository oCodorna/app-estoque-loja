/** Peças usadas por mais de uma tela do módulo. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { formatarDinheiro, formatarValor, lerDinheiro } from '../../../compartilhado/dinheiro';
import { FORMAS_PAGAMENTO, type FormaPagamento } from '../../../compartilhado/dominio';
import {
  Botao,
  Campo,
  CampoBusca,
  CampoData,
  CampoDinheiro,
  CampoSelecao,
  chaveGrade,
  Dialogo,
  Formulario,
  Icone,
  LinhaDePeca,
  Miniatura,
  SeletorGrade,
  Situacao,
  Trocador,
  useAvisos,
  useConfirmar,
  type ValoresGrade,
  useTextoDigitado,
} from '../../../tela/componentes';
import { chamar, ErroOperacao, useConsulta } from '../../../tela/ponte';
import { escreverNoCampo } from '../../../tela/leitor';
import { campoDeNumero, useLeitorNaQuantidade } from '../../../tela/leitor-na-quantidade';
import type { Peca } from '../../comum/contrato';
import type { Desconto } from '../calculo';
import { PREFIXO_CONFIRMAR, type Confirmacao, type FormatoPapel, type SituacaoVenda } from '../contrato';
import type { ItemRascunho, Periodo } from './guardado';

const PERGUNTAS: Record<Confirmacao, { titulo: string; confirmar: string }> = {
  sem_saldo: { titulo: 'Vender peça sem estoque?', confirmar: 'Vender assim mesmo' },
  desconto: { titulo: 'Desconto alto', confirmar: 'Dar o desconto' },
  limite_fiado: { titulo: 'Passa do limite de fiado', confirmar: 'Vender fiado mesmo assim' },
  prazo_troca: { titulo: 'Fora do prazo de troca', confirmar: 'Aceitar a troca' },
  diferenca_caixa: { titulo: 'O caixa não bateu', confirmar: 'Fechar com diferença' },
};

/** Envia; se o programa pedir confirmação, pergunta e envia de novo. null = a pessoa desistiu. */
export function useEnviar() {
  const confirmar = useConfirmar();
  return async <T,>(enviar: (confirmacoes: Confirmacao[]) => Promise<T>): Promise<{ valor: T } | null> => {
    const dadas: Confirmacao[] = [];
    for (;;) {
      try {
        return { valor: await enviar([...dadas]) };
      } catch (erro) {
        const campo = erro instanceof ErroOperacao ? (erro.campo ?? '') : '';
        const nome = campo.slice(PREFIXO_CONFIRMAR.length) as Confirmacao;
        if (!(erro instanceof ErroOperacao) || !campo.startsWith(PREFIXO_CONFIRMAR) || dadas.includes(nome)) throw erro;
        if (!(await confirmar({ ...PERGUNTAS[nome], mensagem: erro.message }))) return null;
        dadas.push(nome);
      }
    }
  };
}

type Documento = { tipo: 'venda' | 'troca' | 'caixa'; id: number };

export function BotoesImprimir({ documento, rotulo = 'Comprovante' }: { documento: Documento; rotulo?: string }) {
  const avisos = useAvisos();
  const [gerando, setGerando] = useState(false);
  const imprimir = async (formato: FormatoPapel) => {
    setGerando(true);
    try {
      if (documento.tipo === 'venda') await chamar('vendas.feitas.comprovante', { vendaId: documento.id, formato });
      else if (documento.tipo === 'troca') await chamar('vendas.trocas.comprovante', { devolucaoId: documento.id, formato });
      else await chamar('vendas.caixa.resumo', { caixaId: documento.id, formato });
      avisos.sucesso('O PDF foi aberto. Imprima por ele.');
    } catch (erro) {
      avisos.erro(erro);
    } finally {
      setGerando(false);
    }
  };
  return (
    <>
      <Botao className="vendas-imprimir" disabled={gerando} onClick={() => void imprimir('cupom')}>
        <Icone nome="impressora" tamanho={18} /> {rotulo} (cupom)
      </Botao>
      <Botao disabled={gerando} onClick={() => void imprimir('a4')}>
        <Icone nome="impressora" tamanho={18} /> {rotulo} (A4)
      </Botao>
    </>
  );
}

/** Volta para a lista de onde a tela veio. Primeiro botão do alto. */
export function Voltar({ para, children }: { para: string; children: ReactNode }) {
  const navegar = useNavigate();
  return (
    <Botao onClick={() => void navegar(para)}>
      <Icone nome="igual" className="vendas-seta-volta" tamanho={18} /> {children}
    </Botao>
  );
}

export const EtiquetaSituacao = ({ situacao }: { situacao: SituacaoVenda }) =>
  situacao === 'cancelada' ? (
    <span className="vendas-cancelada">
      <Situacao>Cancelada</Situacao>
    </span>
  ) : null;

/** Entrou em verde com "+", saiu em vermelho com "-". */
export const ValorComSinal = ({ centavos }: { centavos: number }) => (
  <b className={centavos < 0 ? 'vendas-saiu' : 'vendas-entrou'}>
    {centavos > 0 && '+ '}
    {centavos < 0 && '- '}
    {formatarDinheiro(Math.abs(centavos))}
  </b>
);

export const rotuloForma = (forma: FormaPagamento) => FORMAS_PAGAMENTO[forma].rotulo;

interface PecaParaMostrar {
  descricao: string;
  aparencia?: ItemRascunho['aparencia'];
}
export const DesenhoDaPeca = ({ peca: { descricao, aparencia: a } }: { peca: PecaParaMostrar }) => (
  <Miniatura nome={descricao} foto={a?.miniatura} corHex={a?.corHex} tamanho={a?.tamanhoNome} />
);
/** Nome forte; cor, tamanho e o que mais vier na segunda linha. */
export function NomeDaPeca({ peca: { descricao, aparencia: a }, children }: { peca: PecaParaMostrar; children?: ReactNode }) {
  return (
    <>
      <strong className="vendas-peca-nome">{a?.produtoNome ?? descricao}</strong>
      <div className="secundario">
        {a && `${a.corNome} ${a.tamanhoNome}`}
        {a && children && ' · '}
        {children}
      </div>
    </>
  );
}
export function PecaDaLista({ peca: { descricao, aparencia: a }, aoLado, children }: { peca: PecaParaMostrar; aoLado?: ReactNode; children?: ReactNode }) {
  return (
    <LinhaDePeca
      nome={a?.produtoNome ?? descricao}
      foto={a?.miniatura ?? null}
      corHex={a?.corHex ?? null}
      {...(a ? { tamanho: a.tamanhoNome } : {})}
      aoLado={aoLado}
      detalhe={
        <>
          {a && `${a.corNome} ${a.tamanhoNome}`}
          {a && children && ' · '}
          {children}
        </>
      }
    />
  );
}

/**
 * Cor, tamanho e foto das peças de uma venda já feita, numa consulta só. Peça que saiu do cadastro, ou que mudou de nome
 * depois, fica com a descrição gravada na venda.
 */
export function useAparencias(variacaoIds: readonly number[]): <T extends { descricao: string }>(item: T) => T & PecaParaMostrar {
  const pecas = useConsulta('vendas.pecas.conferir', { variacaoIds: [...new Set(variacaoIds)] }).dados;
  return (item) => {
    const p = pecas?.find((o) => o.descricao === item.descricao && (!('variacaoId' in item) || o.variacaoId === item.variacaoId));
    return p ? { ...item, aparencia: p } : item;
  };
}

const PERIODOS = [
  { valor: 'hoje', rotulo: 'Hoje' },
  { valor: '7dias', rotulo: 'Últimos 7 dias' },
  { valor: '30dias', rotulo: 'Últimos 30 dias' },
  { valor: 'mes', rotulo: 'Este mês' },
  { valor: 'escolher', rotulo: 'Escolher datas' },
] as const;

export function SeletorPeriodo({ valor, aoMudar }: { valor: Periodo; aoMudar: (p: Periodo) => void }) {
  return (
    <>
      <CampoSelecao
        rotulo="Período"
        valor={valor.tipo}
        opcoes={PERIODOS}
        aoMudar={(tipo) => {
          if (tipo) aoMudar({ ...valor, tipo });
        }}
      />
      {valor.tipo === 'escolher' && (
        <>
          <CampoData
            rotulo="De"
            valor={valor.de}
            aoMudar={(de) => {
              aoMudar({ ...valor, de });
            }}
          />
          <CampoData
            rotulo="Até"
            valor={valor.ate}
            aoMudar={(ate) => {
              aoMudar({ ...valor, ate });
            }}
          />
        </>
      )}
    </>
  );
}

const lerPercentual = (texto: string) => {
  const pontos = lerDinheiro(texto);
  return pontos !== null && pontos >= 0 && pontos <= 10_000 ? pontos : null;
};

/** Percentual em centésimos: a pessoa digita "7,5" e a tela recebe 750. null = vazio ou inválido (com a mensagem no campo). */
export function CampoPercentual({
  valor,
  aoMudar,
  autoFocus,
  ...campo
}: {
  rotulo: string;
  nome?: string;
  ajuda?: string;
  autoFocus?: boolean;
  valor: number | null;
  aoMudar: (pontos: number | null) => void;
}) {
  const [texto, setTexto] = useTextoDigitado(valor);
  const [saiu, setSaiu] = useState(false);
  const invalido = texto !== null && texto.trim() !== '' && lerPercentual(texto) === null ? 'Digite um número de 0 a 100, como 7,5.' : null;
  return (
    <Campo {...campo} invalido={invalido} erro={saiu ? invalido : null}>
      {(p) => (
        <div className="campo-dinheiro">
          <input
            {...p}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            className="numero"
            autoFocus={autoFocus}
            value={texto ?? (valor === null ? '' : formatarValor(valor).replace(/,00$/, ''))}
            onFocus={(e) => {
              e.target.select();
            }}
            onChange={(e) => {
              const digitado = e.target.value.replace('%', '');
              setTexto(digitado);
              setSaiu(false);
              aoMudar(lerPercentual(digitado));
            }}
            onBlur={() => {
              if (invalido) setSaiu(true);
              else setTexto(null);
            }}
          />
          <span aria-hidden="true">%</span>
        </div>
      )}
    </Campo>
  );
}

/** Desconto em reais ou em percentual, para uma peça ou para a venda inteira. */
export function DialogoDesconto({
  titulo,
  baseCentavos,
  inicial,
  aoFechar,
  aoSalvar,
}: {
  titulo: string;
  baseCentavos: number;
  inicial: Desconto;
  aoFechar: () => void;
  aoSalvar: (desconto: Desconto) => void;
}) {
  const [tipo, setTipo] = useState<Desconto['tipo']>(inicial.valor === 0 ? 'percentual' : inicial.tipo);
  const [valor, setValor] = useState<number | null>(inicial.valor || null);
  const [erro, setErro] = useState<string | null>(null);
  const campo = {
    valor,
    aoMudar: (v: number | null) => {
      setErro(null);
      setValor(v);
    },
  };
  useLeitorNaQuantidade(() => {
    setErro('O código lido não entrou no desconto. Para incluir outra peça, volte para a venda com a tecla Esc.');
  }, 'janela');
  const reais = tipo === 'valor' ? (valor ?? 0) : Math.round((baseCentavos * (valor ?? 0)) / 10_000);
  return (
    <Dialogo titulo={titulo} aoFechar={aoFechar}>
      <Formulario
        textoSalvar="Aplicar"
        aoCancelar={aoFechar}
        aoSalvar={async () => {
          if (reais > baseCentavos) {
            setErro(`O desconto não pode passar de ${formatarDinheiro(baseCentavos)}.`);
            return;
          }
          aoSalvar({ tipo, valor: valor ?? 0 });
        }}
      >
        <div className="vendas-desconto">
          {tipo === 'percentual' ? (
            <CampoPercentual key="p" rotulo="Desconto em %" ajuda="Deixe vazio para tirar o desconto." autoFocus {...campo} />
          ) : (
            <CampoDinheiro key="v" rotulo="Desconto em R$" ajuda="Deixe vazio para tirar o desconto." autoFocus {...campo} />
          )}
          <Trocador
            rotulo="Dar o desconto em"
            valor={tipo}
            opcoes={[
              { valor: 'percentual', rotulo: 'Em %' },
              { valor: 'valor', rotulo: 'Em R$' },
            ]}
            aoMudar={(novo) => {
              if (novo === tipo) return;
              setTipo(novo);
              setValor(null);
              setErro(null);
            }}
          />
        </div>
        <p className="vendas-de-por" aria-live="polite">
          <span>
            De <s>{formatarDinheiro(baseCentavos)}</s> por
          </span>
          <strong key={reais} className="numero-vivo">
            {formatarDinheiro(Math.max(0, baseCentavos - reais))}
          </strong>
        </p>
        {erro && (
          <p role="alert" className="campo-erro">
            {erro}
          </p>
        )}
      </Formulario>
    </Dialogo>
  );
}

/** Acha a peça de um código lido. As leituras entram em fila, para as peças aparecerem na ordem em que foram lidas. */
export function useLeitor(aoEscolherPeca: (peca: Peca) => void, aoEscolherModelo: (produtoId: number) => void) {
  const avisos = useAvisos();
  const fila = useRef(Promise.resolve());
  const achar = async (codigo: string) => {
    try {
      const peca = await chamar('comum.pecas.porCodigo', { codigo });
      if (peca) {
        aoEscolherPeca(peca);
        return;
      }
      // Referência só de números também é digitada aqui.
      const achadas = (await chamar('comum.pecas.buscar', { texto: codigo, limite: 100 })).filter((p) => p.referencia === codigo);
      const [primeira] = achadas;
      if (!primeira) {
        apitar();
        avisos.erro(`O código ${codigo} não está cadastrado. Confira a etiqueta ou busque a peça pelo nome.`);
      } else if (achadas.length === 1) aoEscolherPeca(primeira);
      else aoEscolherModelo(primeira.produtoId);
    } catch (erro) {
      apitar();
      avisos.erro(erro);
    }
  };
  return (codigo: string) => {
    fila.current = fila.current.then(() => achar(codigo));
  };
}

type Opcao = { modelo: Peca; pecas: number } | { peca: Peca };

/**
 * Busca do balcão. Leitor: soma direto. Nome: se sobrou uma peça, soma; se sobraram vários tamanhos ou cores do
 * mesmo modelo, abre a grade para escolher.
 */
export function BuscaBalcao({
  aoEscolherPeca,
  aoEscolherModelo,
  autoFocus,
  rotulo = 'Peça (F2)',
  ajuda,
  aoLerCodigo,
}: {
  /** `pelosNumeros`: a lista abriu com o código lido, porque o Enter do leitor demorou. */
  aoEscolherPeca: (peca: Peca, pelosNumeros?: boolean) => void;
  aoEscolherModelo: (produtoId: number) => void;
  autoFocus?: boolean;
  rotulo?: string;
  ajuda?: string;
  /** Sem isto, o código lido escolhe a peça. */
  aoLerCodigo?: (codigo: string) => void;
}) {
  const lerCodigo = useLeitor(aoEscolherPeca, aoEscolherModelo);
  const procurado = useRef('');
  return (
    <CampoBusca<Opcao>
      rotulo={rotulo}
      ajuda={ajuda}
      dica="Passe o leitor ou digite o nome"
      autoFocus={autoFocus}
      buscar={async (texto) => {
        procurado.current = texto.trim();
        return agruparPorModelo(await chamar('comum.pecas.buscar', { texto, limite: 200 }));
      }}
      chave={(o) => ('peca' in o ? o.peca.variacaoId : `modelo-${o.modelo.produtoId}`)}
      mostrar={(o) =>
        'peca' in o ? (
          <>
            <span>{o.peca.descricao}</span>
            <span className="secundario">
              {formatarDinheiro(o.peca.precoCentavos)} · tem {o.peca.disponivel}
            </span>
          </>
        ) : (
          <>
            <span>{o.modelo.produtoNome}</span>
            <span className="secundario">
              {formatarDinheiro(o.modelo.precoCentavos)} · {o.pecas} tamanhos e cores
            </span>
          </>
        )
      }
      aoEscolher={(o) => {
        if ('peca' in o) aoEscolherPeca(o.peca, /^\d{6,}$/.test(procurado.current));
        else aoEscolherModelo(o.modelo.produtoId);
      }}
      aoLerCodigo={aoLerCodigo ?? lerCodigo}
    />
  );
}

export function agruparPorModelo(pecas: readonly Peca[]): Opcao[] {
  const modelos = new Map<number, Peca[]>();
  for (const p of pecas) modelos.set(p.produtoId, [...(modelos.get(p.produtoId) ?? []), p]);
  return [...modelos.values()].flatMap((lista): Opcao[] => {
    const [primeira] = lista;
    if (!primeira) return [];
    return [lista.length === 1 ? { peca: primeira } : { modelo: primeira, pecas: lista.length }];
  });
}

/** Som curto de erro, para quem está olhando para a peça e não para a tela. */
function apitar(): void {
  try {
    const audio = new AudioContext();
    const som = audio.createOscillator();
    som.frequency.value = 220;
    som.connect(audio.destination);
    som.start();
    som.stop(audio.currentTime + 0.25);
    som.onended = () => void audio.close();
  } catch {
    // Computador sem som: a mensagem na tela basta.
  }
}

/** Escolhe tamanho, cor e quantidade de um modelo. */
export function DialogoGrade({
  produtoId,
  quantidades,
  textoSalvar = 'Colocar na venda',
  aoFechar,
  aoSalvar,
}: {
  produtoId: number;
  textoSalvar?: string;
  /** Quanto já há de cada variação. */
  quantidades: ReadonlyMap<number, number>;
  aoFechar: () => void;
  aoSalvar: (pecas: Peca[], quantidades: Map<number, number>) => void;
}) {
  const grade = useConsulta('vendas.pecas.grade', { produtoId });
  const [mudados, setMudados] = useState<ValoresGrade | null>(null);
  const dados = grade.dados;
  const [erroLeitura, setErroLeitura] = useState(false);
  useLeitorNaQuantidade(() => {
    setErroLeitura(true);
  }, 'janela');
  const lugar = useRef<HTMLDivElement>(null);
  const jaNaVenda = useRef(quantidades);
  // Quando a grade chega: sem estoque em cinza, e o cursor na peça que já está na venda ou na primeira com estoque.
  useEffect(() => {
    if (!dados) return;
    let comEstoque: HTMLInputElement | undefined;
    let escolhida: HTMLInputElement | undefined;
    for (const celula of lugar.current?.querySelectorAll<HTMLInputElement>('[data-celula]') ?? []) {
      const [cor = 0, tamanho = 0] = (celula.dataset['celula'] ?? '').split('-').map(Number);
      const peca = dados.pecas.find((p) => p.corId === dados.cores[cor]?.id && p.tamanhoId === dados.tamanhos[tamanho]?.id);
      if (!peca) continue;
      celula.closest('td')?.classList.toggle('vendas-sem-estoque', peca.disponivel <= 0);
      if (peca.disponivel > 0) comEstoque ??= celula;
      if (jaNaVenda.current.has(peca.variacaoId)) escolhida ??= celula;
    }
    (escolhida ?? comEstoque)?.focus();
  }, [dados]);
  if (!dados) {
    return (
      <Dialogo titulo="Tamanho e cor" aoFechar={aoFechar}>
        <p>{grade.erro ?? 'Carregando…'}</p>
        <div className="acoes">
          <Botao onClick={aoFechar}>Voltar</Botao>
        </div>
      </Dialogo>
    );
  }
  const porCelula = new Map(dados.pecas.map((p) => [chaveGrade(p.corId, p.tamanhoId), p]));
  const iniciais = Object.fromEntries(
    dados.pecas.flatMap((p) => {
      const q = quantidades.get(p.variacaoId);
      return q ? [[chaveGrade(p.corId, p.tamanhoId), q]] : [];
    }),
  );
  const valores = mudados ?? iniciais;
  return (
    // A chave troca quando a grade chega, para o foco cair na primeira célula.
    <Dialogo key="grade" titulo={dados.produtoNome} aoFechar={aoFechar} largo>
      <Formulario
        textoSalvar={textoSalvar}
        aoCancelar={aoFechar}
        aoSalvar={async () => {
          const escolhidas = new Map(dados.pecas.map((p) => [p.variacaoId, valores[chaveGrade(p.corId, p.tamanhoId)] ?? 0]));
          aoSalvar(dados.pecas, escolhidas);
        }}
      >
        <p>Digite quantas peças de cada tamanho e cor. As setas do teclado andam na grade.</p>
        <div ref={lugar} className="vendas-grade">
        <SeletorGrade
          rotulo={`Quantidades de ${dados.produtoNome}`}
          cores={dados.cores}
          tamanhos={dados.tamanhos}
          valores={valores}
          aoMudar={(v) => {
            setErroLeitura(false);
            setMudados(v);
          }}
          existe={(cor, tamanho) => porCelula.has(chaveGrade(cor, tamanho))}
          detalhe={(cor, tamanho) => {
            const tem = porCelula.get(chaveGrade(cor, tamanho))?.disponivel ?? 0;
            return tem > 0 ? `tem ${tem}` : 'não tem';
          }}
        />
        </div>
        {erroLeitura && (
          <p role="alert" className="campo-erro">
            O código lido não entrou nas quantidades. Para incluir outra peça, feche esta janela com a tecla Esc.
          </p>
        )}
      </Formulario>
    </Dialogo>
  );
}

/** Num texto, a pessoa também escreve números: só é leitura com oito ou mais seguidos, mais depressa do que se digita. */
const LEITURA_NO_TEXTO = { digitos: 8, intervaloMs: 100 };

/** Numa janela do caixa: o código lido por engano não vira valor nem texto e não grava, e a janela diz por quê. */
export function useCodigoNoValor(): { aviso: ReactNode; limpar: () => void } {
  const [leu, setLeu] = useState<'valor' | 'texto' | null>(null);
  useLeitorNaQuantidade(() => {
    setLeu('valor');
  }, 'janela');
  useEffect(() => {
    let campo: HTMLInputElement | null = null;
    let antes = '';
    let digitos = 0;
    let ultimo = -Infinity;
    const ouvir = (e: KeyboardEvent) => {
      if (e.key === 'Shift') return;
      const alvo = e.target;
      if (!(alvo instanceof HTMLInputElement) || campoDeNumero(e.target) || !alvo.closest('dialog')) {
        campo = null;
        return;
      }
      const seguido = campo === alvo && e.timeStamp - ultimo <= LEITURA_NO_TEXTO.intervaloMs;
      ultimo = e.timeStamp;
      if (/^\d$/.test(e.key)) {
        if (!seguido) {
          campo = alvo;
          antes = alvo.value;
          digitos = 0;
        }
        digitos += 1;
        return;
      }
      if (seguido && (e.key === 'Enter' || e.key === 'Tab') && digitos >= LEITURA_NO_TEXTO.digitos) {
        e.preventDefault();
        e.stopPropagation();
        escreverNoCampo(alvo, antes);
        setLeu('texto');
      }
      campo = null;
    };
    // Na captura: chega antes do Enter que grava o formulário.
    window.addEventListener('keydown', ouvir, true);
    return () => {
      window.removeEventListener('keydown', ouvir, true);
    };
  }, []);
  return {
    aviso: leu && (
      <p role="alert" className="campo-erro">
        {leu === 'valor' ? 'O código lido não entrou no valor. Digite o valor em dinheiro.' : 'O código lido não entrou no texto. Nada foi gravado.'}
      </p>
    ),
    limpar: () => {
      setLeu(null);
    },
  };
}

/** Abre o caixa do dia. Também aparece na venda, para não perder o que está na tela. */
export function DialogoAbrirCaixa({
  sugestaoCentavos,
  aoFechar,
  aoAbrir,
}: {
  sugestaoCentavos: number | null;
  aoFechar: () => void;
  aoAbrir: () => void;
}) {
  const [troco, setTroco] = useState<number | null>(sugestaoCentavos);
  const leitura = useCodigoNoValor();
  const avisos = useAvisos();
  return (
    <Dialogo titulo="Abrir o caixa" aoFechar={aoFechar}>
      <Formulario
        textoSalvar="Abrir o caixa"
        aoCancelar={aoFechar}
        aoSalvar={async () => {
          await chamar('vendas.caixa.abrir', { trocoInicialCentavos: troco ?? 0 });
          avisos.sucesso(`Caixa aberto com ${formatarDinheiro(troco ?? 0)} de troco.`);
          aoAbrir();
        }}
      >
        <div className="vendas-valor-grande">
          <CampoDinheiro
            rotulo="Dinheiro na gaveta agora (troco)"
            nome="trocoInicialCentavos"
            valor={troco}
            aoMudar={(v) => {
              leitura.limpar();
              setTroco(v);
            }}
            ajuda={
              sugestaoCentavos !== null && troco === sugestaoCentavos
                ? 'É o que foi contado no último fechamento. Confira.'
                : 'Conte o dinheiro que já está na gaveta.'
            }
          />
          {leitura.aviso}
        </div>
        {sugestaoCentavos !== null && troco !== sugestaoCentavos && (
          <Botao
            tipo="discreto"
            className="vendas-sugestao"
            onClick={() => {
              setTroco(sugestaoCentavos);
            }}
          >
            Usar {formatarDinheiro(sugestaoCentavos)}, contado no último fechamento
          </Botao>
        )}
      </Formulario>
    </Dialogo>
  );
}
