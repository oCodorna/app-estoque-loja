import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router';
import {
  Botao,
  Campo,
  CampoCaixa,
  CampoSelecao,
  CampoTexto,
  CampoTextoLongo,
  Dialogo,
  Formulario,
} from '../../../tela/componentes';
import { useErroDoCampo } from '../../../tela/componentes/contexto-formulario';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import { BolinhasCores, Icone, Miniatura, PrecoEtiqueta, Regua } from '../../../tela/componentes';
import { coresDaFicha, tamanhosDaFicha, useApareceu, useFicha } from '../../../tela/fichas';
import { formatarPontos, lerPontos } from '../calculos';
import { SITUACOES_ESTOQUE, type FiltroProdutos, type Opcoes, type ProdutoLinha, type SituacaoEstoque } from '../contrato';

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

/** Parte de um formulário, com título. Com nome, mostra e recebe o foco do erro que o serviço apontar. */
export function Grupo({ titulo, nome, children }: { titulo: string; nome?: string; children: ReactNode }) {
  const erro = useErroDoCampo(nome);
  return (
    <fieldset className="estoque-grupo" name={nome} tabIndex={-1}>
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

/** Pede o motivo antes de cancelar ou desfazer. */
export function DialogoMotivo({
  titulo,
  explicacao,
  acao,
  aoConfirmar,
  aoFechar,
}: {
  titulo: string;
  explicacao: ReactNode;
  acao: string;
  aoConfirmar: (motivo: string) => Promise<void>;
  aoFechar: () => void;
}) {
  const [motivo, setMotivo] = useState('');
  return (
    <Dialogo titulo={titulo} aoFechar={aoFechar}>
      <Formulario textoSalvar={acao} aoCancelar={aoFechar} aoSalvar={() => aoConfirmar(motivo)}>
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
  autoFocus,
}: {
  filtro: FiltroProdutos;
  aoMudar: (f: FiltroProdutos) => void;
  opcoes: Opcoes | undefined;
  /** Mostra também tamanho, cor e situação. */
  comGrade?: boolean;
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
  const buscar = (t: string) => {
    clearTimeout(espera.current);
    aoMudar({ ...atual.current, texto: t });
  };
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
      <div className="campo estoque-filtro-texto">
        <label htmlFor={id}>Nome, referência ou código de barras</label>
        <input
          id={id}
          type="search"
          autoComplete="off"
          autoFocus={autoFocus}
          placeholder="Digite ou passe o leitor"
          value={texto}
          onChange={(e) => {
            const novo = e.target.value;
            setTexto(novo);
            clearTimeout(espera.current);
            espera.current = setTimeout(() => {
              buscar(novo);
            }, ESPERA_BUSCA_MS);
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            buscar(texto);
            e.currentTarget.select(); // o próximo código do leitor substitui este
          }}
        />
      </div>
      {selecao('Categoria', 'Todas', 'categoriaId', opcoes?.categorias)}
      {selecao('Marca', 'Todas', 'marcaId', opcoes?.marcas)}
      {selecao('Coleção', 'Todas', 'colecaoId', opcoes?.colecoes)}
      {selecao('Fornecedor', 'Todos', 'fornecedorId', opcoes?.fornecedores)}
      {comGrade && (
        <details className="estoque-mais-filtros" open={Boolean(filtro.tamanhoId || filtro.corId || (filtro.situacao && filtro.situacao !== 'todas')) || undefined}>
          <summary>
            <Icone nome="filtros" tamanho={18} /> Tamanho, cor e situação
          </summary>
          <div>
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
          </div>
        </details>
      )}
      <CampoCaixa
        rotulo="Mostrar desativados"
        marcado={filtro.incluirInativos ?? false}
        aoMudar={(v) => {
          aoMudar({ ...filtro, incluirInativos: v });
        }}
      />
      {Object.entries(filtro).some(([k, v]) => v && v !== 'todas' && k !== 'incluirInativos') && (
        <Botao
          tipo="discreto"
          onClick={() => {
            clearTimeout(espera.current);
            setTexto('');
            aoMudar({ incluirInativos: filtro.incluirInativos ?? false });
          }}
        >
          Limpar filtros
        </Botao>
      )}
    </div>
  );
}

export function faixaDePreco(p: { precoMinCentavos: number; precoMaxCentavos: number }): string {
  return p.precoMinCentavos === p.precoMaxCentavos
    ? formatarDinheiro(p.precoMinCentavos)
    : `${formatarDinheiro(p.precoMinCentavos)} a ${formatarDinheiro(p.precoMaxCentavos)}`;
}

/** Primeira coluna das listas de produto: a peça desenhada na cor dela, o nome e a referência. */
export function NomeDoProduto({ p }: { p: ProdutoLinha }) {
  const [alvo, visivel] = useApareceu<HTMLSpanElement>();
  const ficha = useFicha(p.id, visivel);
  return (
    <span ref={alvo} className="estoque-nome">
      <Miniatura nome={p.nome} categoria={p.categoria} foto={ficha?.foto} corHex={ficha && coresDaFicha(ficha)[0]?.hex} lado={46} />
      <span>
        <b>{p.nome}</b> {!p.ativo && <span className="etiqueta">Desativado</span>}
        {p.referencia && <span className="secundario">{p.referencia}</span>}
      </span>
    </span>
  );
}

/** Cartela de cores e régua de tamanhos. O espaço fica reservado enquanto a ficha não chega, para a lista não pular. */
export function GradeDoProduto({ p }: { p: ProdutoLinha }) {
  const [alvo, visivel] = useApareceu<HTMLSpanElement>();
  const ficha = useFicha(p.id, visivel);
  return (
    <span ref={alvo} className="estoque-grade-linha">
      {ficha && (
        <>
          <BolinhasCores cores={coresDaFicha(ficha)} />
          <Regua tamanhos={tamanhosDaFicha(ficha)} rotulo={`Peças de ${p.nome} por tamanho`} />
        </>
      )}
    </span>
  );
}

export const PrecoDoProduto = ({ p }: { p: ProdutoLinha }) => (
  <PrecoEtiqueta antigoCentavos={p.emPromocao && p.precoMinCentavos === p.precoMaxCentavos ? p.precoTabelaCentavos : null}>
    {p.emPromocao && <span className="so-leitor">Promoção: </span>}
    {faixaDePreco(p)}
  </PrecoEtiqueta>
);

export const plural = (n: number, um: string, varios: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`;
export const pecas = (n: number) => plural(n, 'peça', 'peças');
