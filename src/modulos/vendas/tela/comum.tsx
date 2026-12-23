/** Peças usadas por mais de uma tela do módulo. */
import { useRef, useState, type ReactNode } from 'react';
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
  SeletorGrade,
  useAvisos,
  useConfirmar,
  type ValoresGrade,
} from '../../../tela/componentes';
import { chamar, ErroOperacao, useConsulta } from '../../../tela/ponte';
import type { Peca } from '../../comum/contrato';
import type { Desconto } from '../calculo';
import { PREFIXO_CONFIRMAR, type Confirmacao, type FormatoPapel, type SituacaoVenda } from '../contrato';
import type { Periodo } from './guardado';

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
      <Botao disabled={gerando} onClick={() => void imprimir('cupom')}>
        {rotulo} (cupom)
      </Botao>
      <Botao disabled={gerando} onClick={() => void imprimir('a4')}>
        {rotulo} (A4)
      </Botao>
    </>
  );
}

export function Voltar({ para, children }: { para: string; children: ReactNode }) {
  const navegar = useNavigate();
  return <Botao onClick={() => void navegar(para)}>{children}</Botao>;
}

export const EtiquetaSituacao = ({ situacao }: { situacao: SituacaoVenda }) =>
  situacao === 'cancelada' ? <span className="etiqueta vendas-etiqueta-cancelada">Cancelada</span> : null;

export const rotuloForma = (forma: FormaPagamento) => FORMAS_PAGAMENTO[forma].rotulo;

/** Pares "rótulo: valor" de uma tela de detalhe. */
export function Dados({ itens }: { itens: [string, ReactNode][] }) {
  return (
    <dl className="vendas-dados">
      {itens.map(([rotulo, valor]) => (
        <div key={rotulo}>
          <dt>{rotulo}</dt>
          <dd>{valor}</dd>
        </div>
      ))}
    </dl>
  );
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

/** Percentual em centésimos: a pessoa digita "7,5" e a tela recebe 750. null = vazio ou inválido. */
export function CampoPercentual({
  valor,
  aoMudar,
  ...campo
}: {
  rotulo: string;
  nome?: string;
  ajuda?: string;
  valor: number | null;
  aoMudar: (pontos: number | null) => void;
}) {
  const [texto, setTexto] = useState<string | null>(null);
  return (
    <Campo {...campo}>
      {(p) => (
        <div className="campo-dinheiro">
          <input
            {...p}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            className="numero"
            value={texto ?? (valor === null ? '' : formatarValor(valor).replace(/,00$/, ''))}
            onFocus={(e) => {
              e.target.select();
            }}
            onChange={(e) => {
              const digitado = e.target.value.replace('%', '');
              const pontos = lerDinheiro(digitado);
              setTexto(digitado);
              aoMudar(pontos !== null && pontos >= 0 && pontos <= 10_000 ? pontos : null);
            }}
            onBlur={() => {
              setTexto(null);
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
  const [tipo, setTipo] = useState(inicial.valor === 0 ? 'percentual' : inicial.tipo);
  const [valor, setValor] = useState<number | null>(inicial.valor || null);
  const [erro, setErro] = useState<string | null>(null);
  const campo = {
    valor,
    aoMudar: (v: number | null) => {
      setErro(null);
      setValor(v);
    },
  };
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
        {tipo === 'percentual' ? (
          <CampoPercentual key="p" rotulo="Desconto em %" ajuda="Deixe vazio para tirar o desconto." {...campo} />
        ) : (
          <CampoDinheiro key="v" rotulo="Desconto em R$" ajuda="Deixe vazio para tirar o desconto." {...campo} />
        )}
        <div className="acoes vendas-esquerda">
          <Botao
            onClick={() => {
              setTipo(tipo === 'percentual' ? 'valor' : 'percentual');
              setValor(null);
              setErro(null);
            }}
          >
            {tipo === 'percentual' ? 'Usar valor em R$' : 'Usar percentual (%)'}
          </Botao>
        </div>
        <p>
          De {formatarDinheiro(baseCentavos)} por <strong>{formatarDinheiro(Math.max(0, baseCentavos - reais))}</strong>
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
}: {
  aoEscolherPeca: (peca: Peca) => void;
  aoEscolherModelo: (produtoId: number) => void;
  autoFocus?: boolean;
  rotulo?: string;
}) {
  const lerCodigo = useLeitor(aoEscolherPeca, aoEscolherModelo);
  return (
    <CampoBusca<Opcao>
      rotulo={rotulo}
      dica="Passe o leitor ou digite o nome"
      autoFocus={autoFocus}
      buscar={async (texto) => agruparPorModelo(await chamar('comum.pecas.buscar', { texto, limite: 200 }))}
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
              {formatarDinheiro(o.modelo.precoCentavos)} · escolher entre {o.pecas} tamanhos e cores
            </span>
          </>
        )
      }
      aoEscolher={(o) => {
        if ('peca' in o) aoEscolherPeca(o.peca);
        else aoEscolherModelo(o.modelo.produtoId);
      }}
      aoLerCodigo={lerCodigo}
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
        <SeletorGrade
          rotulo={`Quantidades de ${dados.produtoNome}`}
          cores={dados.cores}
          tamanhos={dados.tamanhos}
          valores={valores}
          aoMudar={setMudados}
          existe={(cor, tamanho) => porCelula.has(chaveGrade(cor, tamanho))}
          detalhe={(cor, tamanho) => `tem ${porCelula.get(chaveGrade(cor, tamanho))?.disponivel ?? 0}`}
        />
      </Formulario>
    </Dialogo>
  );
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
  const avisos = useAvisos();
  return (
    <Dialogo titulo="Abrir o caixa" aoFechar={aoFechar}>
      <Formulario
        textoSalvar="Abrir caixa"
        aoCancelar={aoFechar}
        aoSalvar={async () => {
          await chamar('vendas.caixa.abrir', { trocoInicialCentavos: troco ?? 0 });
          avisos.sucesso(`Caixa aberto com ${formatarDinheiro(troco ?? 0)} de troco.`);
          aoAbrir();
        }}
      >
        <CampoDinheiro
          rotulo="Dinheiro na gaveta agora (troco)"
          nome="trocoInicialCentavos"
          valor={troco}
          aoMudar={setTroco}
          ajuda={sugestaoCentavos === null ? 'Conte o dinheiro que já está na gaveta.' : 'É o que foi contado no último fechamento. Confira.'}
        />
      </Formulario>
    </Dialogo>
  );
}
