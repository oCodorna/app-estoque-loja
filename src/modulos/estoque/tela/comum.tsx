import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router';
import {
  BolinhasCores,
  Botao,
  Campo,
  CampoCaixa,
  CampoNumero,
  CampoSelecao,
  CampoTexto,
  CampoTextoLongo,
  Dialogo,
  Formulario,
  Icone,
  LinhaDePeca,
  PrecoEtiqueta,
  Regua,
  Situacao,
} from '../../../tela/componentes';
import { useErroDoCampo } from '../../../tela/componentes/contexto-formulario';
import { focarLeitor, useLeitorNaTela } from '../../../tela/leitor';
import { useLeitorNaQuantidade } from '../../../tela/leitor-na-quantidade';
import { formatarDinheiro, lerDinheiro } from '../../../compartilhado/dinheiro';
import { ErroOperacao } from '../../../tela/ponte';
import { formatarPontos, lerPontos } from '../calculos';
import { SITUACOES_ESTOQUE, type FiltroProdutos, type Opcoes, type ProdutoLinha, type SituacaoEstoque } from '../contrato';
import { MAXIMO_POR_PECA } from './ler-peca';
import { entrarNaLista } from './ListaDeProdutos';

/** Tamanho e cor de base, da peça que não tem grade. */
export const SEM_GRADE = 1;

/** Janela aberta de dentro de um formulário: sai do HTML dele, e o Enter dela não grava o formulário de trás. */
export function Sobreposto({ children }: { children: ReactNode }) {
  return createPortal(
    <div
      onSubmit={(e) => {
        e.stopPropagation();
      }}
    >
      {children}
    </div>,
    document.body,
  );
}

/** Parte de um formulário, com título. Com nome, mostra e recebe o foco do erro que o serviço apontar (só então: a janela que abre daria o foco a ele). */
export function Grupo({ titulo, nome, children }: { titulo: string; nome?: string; children: ReactNode }) {
  const erro = useErroDoCampo(nome);
  return (
    <fieldset className="estoque-grupo" name={nome} tabIndex={erro ? -1 : undefined}>
      <legend>{titulo}</legend>
      {erro && (
        <span className="campo-erro" role="alert">
          {erro}
        </span>
      )}
      {children}
    </fieldset>
  );
}

/** Ativos, mais o que já estava escolhido. */
export function paraEscolher(lista: readonly { id: number; nome: string; ativo: boolean }[] | undefined, atual?: number | null) {
  return (lista ?? []).filter((i) => i.ativo || i.id === atual).map((i) => ({ valor: i.id, rotulo: i.nome }));
}

export function DialogoNome({
  titulo,
  ajuda,
  aoCriar,
  aoFechar,
}: {
  titulo: string;
  ajuda?: string;
  aoCriar: (nome: string) => Promise<void>;
  aoFechar: () => void;
}) {
  const [nome, setNome] = useState('');
  return (
    <Sobreposto>
      <Dialogo titulo={titulo} aoFechar={aoFechar}>
        <Formulario
          aoCancelar={aoFechar}
          aoSalvar={async () => {
            await aoCriar(nome);
            aoFechar();
          }}
        >
          <CampoTexto rotulo="Nome" nome="nome" valor={nome} aoMudar={setNome} ajuda={ajuda} autoFocus />
        </Formulario>
      </Dialogo>
    </Sobreposto>
  );
}

/** Lista de escolha com botão para cadastrar um item novo sem sair da tela. */
export function SelecaoComNovo({
  rotulo,
  nome,
  vazio,
  opcoes,
  valor,
  aoMudar,
  tituloNovo,
  criar,
}: {
  rotulo: string;
  nome: string;
  vazio: string;
  opcoes: { valor: number; rotulo: string }[];
  valor: number | null;
  aoMudar: (id: number | null) => void;
  tituloNovo: string;
  /** Grava, atualiza a lista e devolve o id. */
  criar: (nome: string) => Promise<number>;
}) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <Campo rotulo={rotulo} nome={nome}>
        {(p) => (
          <div className="estoque-com-novo">
            <select
              {...p}
              value={valor ?? ''}
              onChange={(e) => {
                aoMudar(e.target.value === '' ? null : Number(e.target.value));
              }}
            >
              <option value="">{vazio}</option>
              {opcoes.map((o) => (
                <option key={o.valor} value={o.valor}>
                  {o.rotulo}
                </option>
              ))}
            </select>
            <Botao
              aria-label={tituloNovo}
              title={tituloNovo}
              onClick={() => {
                setAberto(true);
              }}
            >
              <Icone nome="mais" tamanho={18} />
            </Botao>
          </div>
        )}
      </Campo>
      {aberto && (
        <DialogoNome
          titulo={tituloNovo}
          aoFechar={() => {
            setAberto(false);
          }}
          aoCriar={async (n) => {
            aoMudar(await criar(n));
          }}
        />
      )}
    </>
  );
}

/**
 * O primeiro campo de dinheiro com um texto que não é valor. O CampoDinheiro entrega null tanto para ele quanto para o
 * vazio, e o vazio é gravado como zero: confira antes de gravar. O lucro é porcentagem e não é gravado.
 */
export function dinheiroInvalido(dentro: Element | null): HTMLInputElement | null {
  const campos = dentro?.querySelectorAll<HTMLInputElement>('.campo-dinheiro input:not([name="lucro"])') ?? [];
  return (
    [...campos].find((c) => {
      const centavos = lerDinheiro(c.value);
      return c.value.trim() !== '' && (centavos === null || centavos < 0);
    }) ?? null
  );
}
/** O erro que o Formulario mostra no próprio campo. */
export const erroDeValor = (campo: HTMLInputElement) =>
  new ErroOperacao({ codigo: 'validacao', mensagem: 'Digite um valor como 19,90.', campo: campo.name });

/** Porcentagem em centésimos (3350 = 33,5%). */
export function CampoPorcentagem({
  valor,
  aoMudar,
  desativado,
  ...campo
}: {
  rotulo: string;
  nome?: string;
  ajuda?: string;
  valor: number | null;
  aoMudar: (pontos: number | null) => void;
  desativado?: boolean;
}) {
  const [texto, setTexto] = useState<string | null>(null);
  return (
    <Campo {...campo} erro={texto !== null && texto.trim() !== '' && lerPontos(texto) === null ? 'Digite um número como 100 ou 33,5.' : null}>
      {(p) => (
        <div className="campo-dinheiro">
          <input
            {...p}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            className="numero"
            disabled={desativado}
            value={texto ?? (valor === null ? '' : formatarPontos(valor).replace('%', ''))}
            onFocus={(e) => {
              e.target.select();
            }}
            onChange={(e) => {
              setTexto(e.target.value);
              aoMudar(lerPontos(e.target.value));
            }}
            onBlur={() => {
              if (texto !== null && (texto.trim() === '' || lerPontos(texto) !== null)) setTexto(null);
            }}
          />
          <span aria-hidden="true">%</span>
        </div>
      )}
    </Campo>
  );
}

/** Quantidade com um botão de cada lado, para acertar sem o teclado. */
export function Contador({
  rotulo,
  peca,
  valor,
  aoMudar,
}: {
  rotulo: string;
  peca: string;
  valor: number | null;
  aoMudar: (quantidade: number | null) => void;
}) {
  const atual = valor ?? 0;
  return (
    <span className="estoque-contador">
      <button
        type="button"
        aria-label={`Uma a menos: ${peca}`}
        disabled={atual <= 0}
        onClick={() => {
          aoMudar(atual - 1);
        }}
      >
        <Icone nome="menos" tamanho={18} />
      </button>
      <CampoNumero
        rotulo={rotulo}
        valor={valor}
        aoMudar={(q) => {
          if (q === null || q <= Math.max(MAXIMO_POR_PECA, atual)) aoMudar(q);
        }}
      />
      <button
        type="button"
        aria-label={`Uma a mais: ${peca}`}
        onClick={() => {
          aoMudar(atual + 1);
        }}
      >
        <Icone nome="mais" tamanho={18} />
      </button>
    </span>
  );
}

/** Pede o motivo antes de cancelar ou desfazer. */
export function DialogoMotivo({
  titulo,
  explicacao,
  acao,
  semVolta = false,
  aoConfirmar,
  aoFechar,
}: {
  titulo: string;
  explicacao: ReactNode;
  acao: string;
  /** Não dá para desfazer: sinal de alerta e botão vermelho. */
  semVolta?: boolean;
  aoConfirmar: (motivo: string) => Promise<void>;
  aoFechar: () => void;
}) {
  const [motivo, setMotivo] = useState('');
  return (
    <Dialogo titulo={titulo} aoFechar={aoFechar} icone={semVolta ? { nome: 'alerta', nivel: 'erro' } : undefined}>
      <Formulario textoSalvar={acao} textoCancelar="Voltar" aoCancelar={aoFechar} aoSalvar={() => aoConfirmar(motivo)}>
        <p>{explicacao}</p>
        <CampoTextoLongo rotulo="Motivo" nome="motivo" valor={motivo} aoMudar={setMotivo} dica="Ex.: lancei errado" />
      </Formulario>
    </Dialogo>
  );
}

const ESPERA_BUSCA_MS = 300;
/** Últimos filtros de cada tela, para voltar do detalhe e achar a lista como estava. */
const lembrados = new Map<string, FiltroProdutos>();

function filtroDoEndereco(endereco: URLSearchParams): FiltroProdutos | null {
  const filtro: FiltroProdutos = {};
  const texto = endereco.get('texto');
  if (texto) filtro.texto = texto;
  const situacao = endereco.get('situacao');
  if (situacao && situacao in SITUACOES_ESTOQUE) filtro.situacao = situacao as SituacaoEstoque;
  for (const campo of ['categoriaId', 'marcaId', 'colecaoId', 'fornecedorId'] as const) {
    const id = Number(endereco.get(campo));
    if (Number.isInteger(id) && id > 0) filtro[campo] = id;
  }
  return Object.keys(filtro).length > 0 ? filtro : null;
}

export function useFiltro(tela: string): [FiltroProdutos, (f: FiltroProdutos) => void] {
  const [endereco] = useSearchParams();
  const [filtro, setFiltro] = useState<FiltroProdutos>(() => {
    const pedido = filtroDoEndereco(endereco);
    // Fica lembrado: abrir uma peça da lista e voltar mantém o filtro com que o aviso abriu a tela.
    if (pedido) lembrados.set(tela, pedido);
    return lembrados.get(tela) ?? {};
  });
  return [
    filtro,
    (f) => {
      lembrados.set(tela, f);
      setFiltro(f);
    },
  ];
}

export function FiltrosProduto({
  filtro,
  aoMudar,
  opcoes,
  comGrade = false,
  semDesativados = false,
  autoFocus,
}: {
  filtro: FiltroProdutos;
  aoMudar: (f: FiltroProdutos) => void;
  opcoes: Opcoes | undefined;
  /** Mostra também tamanho, cor e situação. */
  comGrade?: boolean;
  /** Para a tela em que produto desativado não entra. */
  semDesativados?: boolean;
  autoFocus?: boolean;
}) {
  const id = useId();
  const [texto, setTexto] = useState(filtro.texto ?? '');
  const espera = useRef<ReturnType<typeof setTimeout>>(undefined);
  const atual = useRef(filtro);
  useEffect(() => {
    atual.current = filtro;
  });
  useEffect(
    () => () => {
      clearTimeout(espera.current);
    },
    [],
  );
  const escondidos = [filtro.colecaoId, filtro.fornecedorId, ...(comGrade ? [filtro.tamanhoId, filtro.corId, filtro.situacao !== 'todas' && filtro.situacao] : [])]
    .filter(Boolean).length;
  const [maisFiltros, setMaisFiltros] = useState(escondidos > 0);
  const lugar = useLeitorNaTela<HTMLDivElement>();
  const buscar = (t: string) => {
    clearTimeout(espera.current);
    aoMudar({ ...atual.current, texto: t });
  };
  useLeitorNaQuantidade((codigo) => {
    focarLeitor(lugar);
    setTexto(codigo);
    buscar(codigo);
  });
  const selecao = (
    rotulo: string,
    vazio: string,
    chave: 'categoriaId' | 'marcaId' | 'colecaoId' | 'fornecedorId' | 'tamanhoId' | 'corId',
    lista: { id: number; nome: string; ativo: boolean }[] | undefined,
  ) => (
    <CampoSelecao
      rotulo={rotulo}
      vazio={vazio}
      valor={filtro[chave] ?? null}
      opcoes={paraEscolher(lista, filtro[chave])}
      aoMudar={(v) => {
        aoMudar({ ...filtro, [chave]: v });
      }}
    />
  );
  return (
    <div className="estoque-filtros" role="search">
      <div className="campo estoque-filtro-texto" ref={lugar}>
        <label htmlFor={id}>Nome, referência ou código de barras</label>
        <input
          id={id}
          type="search"
          autoComplete="off"
          autoFocus={autoFocus}
          placeholder="Digite ou passe o leitor"
          value={texto}
          onFocus={(e) => {
            e.target.select(); // a leitura que começa fora do campo troca o que estava nele
          }}
          onChange={(e) => {
            const novo = e.target.value;
            setTexto(novo);
            clearTimeout(espera.current);
            espera.current = setTimeout(() => {
              buscar(novo);
            }, ESPERA_BUSCA_MS);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              entrarNaLista();
            }
            if (e.key !== 'Enter') return;
            e.preventDefault();
            buscar(texto);
            e.currentTarget.select(); // o próximo código do leitor substitui este
          }}
        />
      </div>
      {selecao('Categoria', 'Todas', 'categoriaId', opcoes?.categorias)}
      {selecao('Marca', 'Todas', 'marcaId', opcoes?.marcas)}
      <Botao
        tipo="discreto"
        className="estoque-mais-filtros"
        aria-expanded={maisFiltros}
        onClick={() => {
          setMaisFiltros((m) => !m);
        }}
      >
        <Icone nome="filtros" tamanho={18} /> Mais filtros
        {escondidos > 0 && <span className="estoque-conta">{escondidos}</span>}
      </Botao>
      {!semDesativados && (
        <CampoCaixa
          rotulo="Mostrar desativados"
          marcado={filtro.incluirInativos ?? false}
          aoMudar={(v) => {
            aoMudar({ ...filtro, incluirInativos: v });
          }}
        />
      )}
      {Object.entries(filtro).some(([k, v]) => v && v !== 'todas' && k !== 'incluirInativos') && (
        <Botao
          tipo="discreto"
          className="estoque-limpar"
          onClick={() => {
            clearTimeout(espera.current);
            setTexto('');
            aoMudar({ incluirInativos: filtro.incluirInativos ?? false });
          }}
        >
          Limpar filtros
        </Botao>
      )}
      {maisFiltros && (
        <div className="estoque-filtros-dentro">
          {selecao('Coleção', 'Todas', 'colecaoId', opcoes?.colecoes)}
          {selecao('Fornecedor', 'Todos', 'fornecedorId', opcoes?.fornecedores)}
          {comGrade && (
            <>
              {selecao('Tamanho', 'Todos', 'tamanhoId', opcoes?.tamanhos)}
              {selecao('Cor', 'Todas', 'corId', opcoes?.cores)}
              <CampoSelecao<SituacaoEstoque>
                rotulo="Situação"
                valor={filtro.situacao ?? 'todas'}
                opcoes={(Object.keys(SITUACOES_ESTOQUE) as SituacaoEstoque[]).map((s) => ({ valor: s, rotulo: SITUACOES_ESTOQUE[s] }))}
                aoMudar={(v) => {
                  aoMudar({ ...filtro, situacao: v ?? 'todas' });
                }}
              />
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Primeira coluna das listas de produto. Na janela estreita, categoria e marca descem para a segunda linha. */
export function NomeDoProduto({ p, completo = false }: { p: ProdutoLinha; completo?: boolean }) {
  const resto = [p.categoria, p.marca].filter(Boolean).join(' · ');
  return (
    <LinhaDePeca
      nome={p.nome}
      categoria={p.categoria}
      foto={p.miniatura}
      corHex={p.cores[0]?.hex}
      aoLado={!p.ativo && <Situacao>Desativado</Situacao>}
      detalhe={
        <>
          {p.referencia}
          {resto && (
            <span className={completo ? undefined : 'so-na-estreita'}>
              {p.referencia && ' · '}
              {resto}
            </span>
          )}
        </>
      }
    />
  );
}

const CORES_A_VISTA = 4;
/** Cartela de cores e régua de tamanhos. Peça sem grade diz isso, em vez de uma régua de um risco só. */
export function GradeDoProduto({ p }: { p: ProdutoLinha }) {
  const cores = p.cores.filter((c) => c.id !== SEM_GRADE);
  const semTamanho = p.tamanhos.every((t) => t.id === SEM_GRADE);
  const sobra = cores.length > CORES_A_VISTA + 1 ? cores.length - CORES_A_VISTA : 0;
  return (
    <span className={p.tamanhos.length > 7 ? 'estoque-grade-linha estoque-grade-longa' : 'estoque-grade-linha'}>
      <span className="estoque-cores">
        {cores.length > 0 && <BolinhasCores cores={sobra ? cores.slice(0, CORES_A_VISTA) : cores} />}
        {sobra > 0 && (
          <small title={cores.slice(CORES_A_VISTA).map((c) => c.nome).join(', ')}>
            +{sobra}
            <span className="so-leitor"> cores: {cores.slice(CORES_A_VISTA).map((c) => c.nome).join(', ')}</span>
          </small>
        )}
      </span>
      {semTamanho ? (
        <span className="secundario">Tamanho único</span>
      ) : (
        <Regua
          rotulo={`Peças de ${p.nome} por tamanho`}
          tamanhos={p.tamanhos.map((t) => {
            const baixo = t.saldo < t.minimo;
            return { nome: t.nome, quantidade: t.saldo, baixo, faltaEmCor: !baixo && t.faltaEmAlgumaCor };
          })}
        />
      )}
    </span>
  );
}

/** Preço em texto forte. A etiqueta de papel fica para a promoção, que é o que precisa saltar na lista. */
export function PrecoDoProduto({ p }: { p: ProdutoLinha }) {
  const faixa = p.precoMinCentavos !== p.precoMaxCentavos;
  const ate = faixa && <small>até {formatarDinheiro(p.precoMaxCentavos)}</small>;
  if (!p.emPromocao) {
    return (
      <span className="estoque-preco">
        <b>{formatarDinheiro(p.precoMinCentavos)}</b>
        {ate}
      </span>
    );
  }
  return (
    <span className="estoque-preco">
      <PrecoEtiqueta>
        <span className="so-leitor">Promoção: </span>
        {formatarDinheiro(p.precoMinCentavos)}
      </PrecoEtiqueta>
      {ate || (
        <small>
          <span className="so-leitor">Era </span>
          <s>{formatarDinheiro(p.precoTabelaCentavos)}</s>
        </small>
      )}
    </span>
  );
}

/** "Voltar à lista", no alto da tela: sempre o primeiro, com a seta. */
export const Voltar = ({ aoVoltar }: { aoVoltar: () => void }) => (
  <Botao className="estoque-voltar" onClick={aoVoltar}>
    <Icone nome="igual" tamanho={18} /> Voltar à lista
  </Botao>
);

export const plural = (n: number, um: string, varios: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`;
export const pecas = (n: number) => plural(n, 'peça', 'peças');
