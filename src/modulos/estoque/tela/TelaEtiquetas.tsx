import { memo, useEffect, useRef, useState, type CSSProperties, type Dispatch, type SetStateAction } from 'react';
import { useSearchParams } from 'react-router';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import {
  AcoesDoFormulario,
  Botao,
  BuscaPeca,
  Campo,
  CampoCaixa,
  CampoNumero,
  CampoSelecao,
  CampoTexto,
  ComPapel,
  Dialogo,
  EstadoVazio,
  Formulario,
  Icone,
  LinhaDePeca,
  Pagina,
  Recolhido,
  TotalDoPapel,
  useAvisos,
  useConfirmar,
} from '../../../tela/componentes';
import { focarLeitor, useLeitorNaTela } from '../../../tela/leitor';
import { useLeitorNaQuantidade } from '../../../tela/leitor-na-quantidade';
import { chamar, useConsulta } from '../../../tela/ponte';
import type { Peca } from '../../comum/contrato';
import { dividirEmPartes } from '../calculos';
import { MAXIMO_ETIQUETAS, MAXIMO_FILEIRAS_ROLO, type ModeloEtiqueta, type PecaEtiqueta } from '../contrato';
import { Contador, Grupo, paraEscolher, plural } from './comum';
import { useLerPeca } from './ler-peca';

/** Só do computador da loja: a última etiqueta usada já vem escolhida. */
const CHAVE_MODELO = 'estoque.etiqueta';
/** A loja inteira passa de 2.000 linhas: a tela desenha aos poucos. A conta e o PDF usam sempre a lista toda. */
const LINHAS_POR_VEZ = 60;
/** Daqui para cima, pergunta antes: pode ser um número digitado a mais. */
const PERGUNTAR_ACIMA_DE = 1000;
const emMm = (m: Pick<ModeloEtiqueta, 'larguraMm' | 'alturaMm'>) =>
  `${m.larguraMm.toLocaleString('pt-BR')} × ${m.alturaMm.toLocaleString('pt-BR')} mm`;

interface ItemEtiqueta {
  peca: Peca;
  quantidade: number | null;
}

/** /estoque/etiquetas, ?entrada=7 (peças que chegaram), ?produto=3 e ?todas=1 (a loja inteira) */
export function TelaEtiquetas() {
  const [parametros] = useSearchParams();
  const entradaId = Number(parametros.get('entrada')) || undefined;
  const produtoId = Number(parametros.get('produto')) || undefined;
  const todas = parametros.get('todas') === '1';
  const modelos = useConsulta('estoque.etiquetas.modelos');
  const sugestao = useConsulta('estoque.etiquetas.sugerir', todas ? { todas: {} } : { entradaId, produtoId });
  const erro = modelos.erro ?? sugestao.erro;
  // Trocou de endereço: espera as peças novas, em vez de montar a lista com as antigas.
  if (!modelos.dados || !sugestao.dados || sugestao.carregando || sugestao.erro) {
    return <Pagina titulo="Etiquetas">{erro ? <p role="alert">{erro}</p> : <p className="carregando">Carregando…</p>}</Pagina>;
  }
  return (
    <Etiquetas
      key={`${entradaId}-${produtoId}-${todas}`}
      iniciais={sugestao.dados}
      modelos={modelos.dados}
      aoMudarModelos={modelos.recarregar}
      descricao={entradaId ? `Peças da entrada nº ${entradaId}.` : 'Escolha as peças e quantas etiquetas de cada uma.'}
    />
  );
}

function Etiquetas({
  iniciais,
  modelos,
  aoMudarModelos,
  descricao,
}: {
  iniciais: PecaEtiqueta[];
  modelos: ModeloEtiqueta[];
  aoMudarModelos: () => void;
  descricao: string;
}) {
  const avisos = useAvisos();
  const confirmar = useConfirmar();
  const [itens, setItens] = useState<ItemEtiqueta[]>(iniciais);
  const [modeloId, setModeloId] = useState(() => Number(localStorage.getItem(CHAVE_MODELO)) || null);
  const [posicao, setPosicao] = useState<number | null>(1);
  const [mostrarPreco, setMostrarPreco] = useState(true);
  const [mostrarLoja, setMostrarLoja] = useState(false);
  const [editando, setEditando] = useState<ModeloEtiqueta | 'novo' | null>(null);
  const [trazendo, setTrazendo] = useState(false);
  const [parteEscolhida, setParte] = useState(1);
  const [limite, setLimite] = useState(LINHAS_POR_VEZ);
  /** A última passada no leitor: numa lista comprida, a linha dela pode estar longe. */
  const [ultima, setUltima] = useState<number | null>(null);
  const mais = useRef<HTMLButtonElement>(null);
  /** Um arquivo por vez: o segundo clique abriria outra janela de salvar com a mesma parte. */
  const ocupado = useRef(false);
  const [preparando, setPreparando] = useState(false);
  const modelo = modelos.find((m) => m.id === modeloId) ?? modelos[0];
  const acrescentar = (peca: Peca) => {
    setUltima(peca.variacaoId);
    setItens((lista) =>
      lista.some((i) => i.peca.variacaoId === peca.variacaoId)
        ? lista.map((i) => (i.peca.variacaoId === peca.variacaoId ? { ...i, quantidade: (i.quantidade ?? 0) + 1 } : i))
        : [...lista, { peca, quantidade: 1 }],
    );
  };
  const lerPeca = useLerPeca(acrescentar);
  const busca = useLeitorNaTela<HTMLDivElement>();
  useLeitorNaQuantidade((codigo) => {
    focarLeitor(busca);
    lerPeca(codigo);
  });
  useEffect(() => {
    if (modeloId !== null) localStorage.setItem(CHAVE_MODELO, String(modeloId));
  }, [modeloId]);

  const faltam = itens.length - limite;
  useEffect(() => {
    if (!mais.current || typeof IntersectionObserver === 'undefined') return;
    const olho = new IntersectionObserver(
      (vistos) => {
        if (vistos.some((v) => v.isIntersecting)) setLimite((l) => l + LINHAS_POR_VEZ);
      },
      { root: mais.current.closest('.com-papel-trabalho'), rootMargin: '700px' },
    );
    olho.observe(mais.current);
    return () => {
      olho.disconnect();
    };
  }, [limite, faltam]);

  const total = itens.reduce((s, i) => s + (i.quantidade ?? 0), 0);
  const porFileira = modelo?.colunas ?? 1;
  const porFolha = modelo?.tipo === 'folha' ? modelo.colunas * modelo.linhas : 0;
  const inicio = Math.min(Math.max(1, posicao ?? 1), porFolha || 1);
  const folhas = porFolha ? Math.ceil((total + inicio - 1) / porFolha) : 0;

  const partes = dividirEmPartes(
    itens.map((i) => ({ variacaoId: i.peca.variacaoId, quantidade: i.quantidade ?? 0 })),
    { maximo: porFolha ? MAXIMO_ETIQUETAS : Math.min(MAXIMO_ETIQUETAS, MAXIMO_FILEIRAS_ROLO * porFileira), porPagina: porFolha || porFileira, inicio },
  );
  const parte = Math.min(parteEscolhida, partes.length);

  const lida = itens.find((i) => i.peca.variacaoId === ultima);

  const gerar = async (destino: 'abrir' | 'salvar') => {
    if (ocupado.current) return;
    ocupado.current = true;
    try {
      if (total > PERGUNTAR_ACIMA_DE && parte === 1) {
        const maior = itens.reduce((a, b) => ((b.quantidade ?? 0) > (a.quantidade ?? 0) ? b : a));
        const sim = await confirmar({
          titulo: `Fazer ${plural(total, 'etiqueta', 'etiquetas')}?`,
          mensagem: `É bastante etiqueta. A peça com mais é ${maior.peca.descricao}, com ${(maior.quantidade ?? 0).toLocaleString('pt-BR')}.`,
          confirmar: 'Fazer as etiquetas',
        });
        if (!sim) return;
      }
      setPreparando(true);
      await gerarParte(destino);
    } finally {
      ocupado.current = false;
      setPreparando(false);
    }
  };
  const limpar = async () => {
    const sim = await confirmar({
      titulo: 'Limpar a lista?',
      mensagem: `${plural(itens.length, 'peça sai', 'peças saem')} da lista de etiquetas. O estoque não muda.`,
      confirmar: 'Limpar a lista',
    });
    if (!sim) return;
    setItens([]);
    setUltima(null);
    setParte(1);
  };
  const gerarParte = async (destino: 'abrir' | 'salvar') => {
    const feito = await chamar('estoque.etiquetas.gerar', {
      modeloId: modelo?.id ?? 0,
      itens: partes[parte - 1] ?? [],
      posicaoInicial: parte === 1 ? inicio : 1,
      mostrarPreco,
      mostrarLoja,
      destino,
      ...(partes.length > 1 ? { parte } : {}),
    });
    if (feito) {
      const ultima = parte === partes.length;
      const seguinte = partes.length === 1 ? '' : ultima ? ' Esta foi a última parte.' : ` Agora faça a parte ${parte + 1}.`;
      avisos.sucesso(
        (destino === 'abrir'
          ? 'Abri as etiquetas em outra janela. Na hora de imprimir, escolha "Tamanho real" (100%).'
          : `Etiquetas salvas em ${feito.caminho}${seguinte && '.'}`) + seguinte,
      );
      if (!ultima) setParte(parte + 1);
    }
  };
  const apagarModelo = async (m: ModeloEtiqueta) => {
    if (!(await confirmar({ titulo: `Apagar "${m.nome}"?`, mensagem: 'Só as medidas são apagadas.', confirmar: 'Apagar', perigo: true }))) return;
    try {
      await chamar('estoque.etiquetas.apagarModelo', { id: m.id });
      aoMudarModelos();
    } catch (erro) {
      avisos.erro(erro);
    }
  };

  return (
    <Pagina titulo="Etiquetas" descricao={descricao}>
      <Formulario aoSalvar={() => gerar('abrir')} textoSalvar="Abrir para imprimir" acoesNoPapel>
        <ComPapel
          topo={
            <>
              <div className="estoque-procura" ref={busca}>
                <BuscaPeca
                  rotulo="Acrescentar peça"
                  autoFocus={iniciais.length === 0}
                  aoEscolher={acrescentar}
                />
                <Botao
                  onClick={() => {
                    setTrazendo(true);
                  }}
                >
                  <Icone nome="caixas" tamanho={18} /> Trazer peças com estoque
                </Botao>
              </div>
              <div className="estoque-ultima">
                <p className="secundario" role="status">
                  {lida && `Última: ${lida.peca.descricao}, ${plural(lida.quantidade ?? 0, 'etiqueta', 'etiquetas')}`}
                </p>
                {itens.length > 0 && (
                  <Botao tipo="discreto" onClick={() => void limpar()}>
                    Limpar a lista
                  </Botao>
                )}
              </div>
            </>
          }
          papel={
            // Sem a barra picotada do Papel: aqui não há conta para fechar.
            <aside className="papel estoque-painel" aria-label="Como imprimir">
              <div className="papel-miolo">
                {modelo && <Exemplo modelo={modelo} peca={itens[0]?.peca} mostrarPreco={mostrarPreco} mostrarLoja={mostrarLoja} />}
                <CampoSelecao
                  rotulo="Tipo de etiqueta"
                  nome="modeloId"
                  valor={modelo?.id ?? null}
                  aoMudar={setModeloId}
                  opcoes={modelos.map((m) => ({ valor: m.id, rotulo: m.nome }))}
                />
                {partes.length > 1 && (
                  <CampoSelecao
                    rotulo="Parte"
                    valor={parte}
                    aoMudar={(v) => {
                      setParte(v ?? 1);
                    }}
                    opcoes={partes.map((p, i) => ({
                      valor: i + 1,
                      rotulo: `Parte ${i + 1} de ${partes.length}: ${plural(p.reduce((s, x) => s + x.quantidade, 0), 'etiqueta', 'etiquetas')}`,
                    }))}
                    ajuda={`${plural(total, 'etiqueta', 'etiquetas')} são muitas para um arquivo só. Imprima esta parte; depois o programa passa para a próxima. Faça todas antes de sair desta tela: se vender no meio, a divisão muda.`}
                  />
                )}
                <div>
                  <CampoCaixa rotulo="Mostrar o preço" marcado={mostrarPreco} aoMudar={setMostrarPreco} />
                  <CampoCaixa rotulo="Mostrar o nome da loja" marcado={mostrarLoja} aoMudar={setMostrarLoja} />
                </div>
                <div>
                  {modelo?.tipo === 'folha' && (
                    <Recolhido titulo="Folha já usada?" resumo={`começa na ${inicio}ª`}>
                      <CampoNumero
                        rotulo="Começar em qual etiqueta da folha"
                        nome="posicaoInicial"
                        valor={posicao}
                        aoMudar={setPosicao}
                        ajuda="Ou clique na primeira que ainda está colada."
                      />
                      <div
                        className="estoque-posicoes"
                        style={{ gridTemplateColumns: `repeat(${modelo.colunas}, minmax(0, 1fr))` }}
                        role="group"
                        aria-label="Desenho da folha"
                      >
                        {Array.from({ length: porFolha }, (_, i) => i + 1).map((n) => (
                          <button
                            key={n}
                            type="button"
                            tabIndex={-1}
                            aria-label={`Começar na etiqueta ${n}`}
                            className={n < inicio ? 'estoque-usada' : n === inicio ? 'estoque-inicio' : ''}
                            onClick={() => {
                              setPosicao(n);
                            }}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                    </Recolhido>
                  )}
                  {modelo && (
                    <Recolhido titulo="Medidas" resumo={emMm(modelo)}>
                      <p className="secundario">Na primeira vez, imprima uma folha comum e confira por cima da etiqueta.</p>
                      <div className="estoque-medidas-botoes">
                        <Botao
                          onClick={() => {
                            setEditando(modelo);
                          }}
                        >
                          Mudar as medidas
                        </Botao>
                        <Botao
                          onClick={() => {
                            setEditando('novo');
                          }}
                        >
                          Novo tipo de etiqueta
                        </Botao>
                        <Botao tipo="discreto" onClick={() => void apagarModelo(modelo)}>
                          Apagar este tipo
                        </Botao>
                      </div>
                    </Recolhido>
                  )}
                </div>
              </div>
              <div className="papel-pe">
                <div role="status">
                  <TotalDoPapel rotulo="Total">{plural(total, 'etiqueta', 'etiquetas')}</TotalDoPapel>
                  {folhas > 0 && total > 0 && <p className="secundario estoque-folhas">em {plural(folhas, 'folha', 'folhas')}</p>}
                </div>
                {preparando && (
                  <p className="secundario" role="status">
                    Preparando as etiquetas. {total > 500 ? 'Pode levar alguns minutos.' : ''}
                  </p>
                )}
                <AcoesDoFormulario>
                  <Botao disabled={total === 0 || preparando} onClick={() => void gerar('salvar').catch(avisos.erro)}>
                    Salvar em PDF…
                  </Botao>
                </AcoesDoFormulario>
              </div>
            </aside>
          }
        >
          <Grupo titulo="Peças" nome="itens">
            {itens.length === 0 ? (
              <EstadoVazio titulo="Nenhuma peça escolhida.">
                Procure acima, ou abra uma entrada de mercadoria e clique em &quot;Fazer etiquetas&quot;.
              </EstadoVazio>
            ) : (
              <>
                <table className="tabela estoque-lista estoque-sem-rotulo" aria-label="Peças para etiquetar">
                  <thead>
                    <tr>
                      <th scope="col">Peça</th>
                      <th scope="col" className="direita so-na-larga">
                        Preço
                      </th>
                      <th scope="col" className="estoque-coluna-numero">
                        Etiquetas
                      </th>
                      <th scope="col">
                        <span className="so-leitor">Ações</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {itens.slice(0, limite).map((i) => (
                      <LinhaEtiqueta key={i.peca.variacaoId} item={i} setItens={setItens} />
                    ))}
                  </tbody>
                </table>
                {faltam > 0 && (
                  <Botao
                    ref={mais}
                    className="estoque-mostrar-mais"
                    onClick={() => {
                      setLimite((l) => l + LINHAS_POR_VEZ);
                    }}
                  >
                    Mostrar mais ({faltam.toLocaleString('pt-BR')} restantes)
                  </Botao>
                )}
              </>
            )}
          </Grupo>
        </ComPapel>
      </Formulario>
      {trazendo && (
        <TrazerPecas
          naLista={itens.length}
          aoFechar={() => {
            setTrazendo(false);
          }}
          aoTrazer={(novas, trocar) => {
            setTrazendo(false);
            setParte(1);
            if (trocar) {
              setUltima(null);
              setItens(novas);
              return;
            }
            setItens((lista) => {
              const quantas = new Map(novas.map((n) => [n.peca.variacaoId, n]));
              const antigas = lista.map((i) => quantas.get(i.peca.variacaoId) ?? i);
              const ja = new Set(lista.map((i) => i.peca.variacaoId));
              return [...antigas, ...novas.filter((n) => !ja.has(n.peca.variacaoId))];
            });
          }}
        />
      )}
      {editando && (
        <EditarModelo
          modelo={editando === 'novo' ? null : editando}
          aoFechar={() => {
            setEditando(null);
          }}
          aoSalvar={(id) => {
            setEditando(null);
            setModeloId(id);
            aoMudarModelos();
          }}
        />
      )}
    </Pagina>
  );
}

/** Separada e memorizada: com a loja inteira na lista, mudar uma quantidade não redesenha as outras linhas. */
const LinhaEtiqueta = memo(function LinhaEtiqueta({
  item: i,
  setItens,
}: {
  item: ItemEtiqueta;
  setItens: Dispatch<SetStateAction<ItemEtiqueta[]>>;
}) {
  return (
    <tr>
      <th scope="row">
        <LinhaDePeca
          nome={i.peca.descricao}
          detalhe={
            <>
              {i.peca.codigoBarras}
              <span className="so-na-estreita"> · {formatarDinheiro(i.peca.precoCentavos)}</span>
            </>
          }
          corHex={i.peca.corHex}
          tamanho={i.peca.tamanhoNome}
        />
      </th>
      <td className="direita so-na-larga">{formatarDinheiro(i.peca.precoCentavos)}</td>
      <td className="estoque-coluna-numero">
        <Contador
          rotulo={`Etiquetas de ${i.peca.descricao}`}
          peca={i.peca.descricao}
          valor={i.quantidade}
          aoMudar={(quantidade) => {
            setItens((lista) => lista.map((x) => (x.peca.variacaoId === i.peca.variacaoId ? { ...x, quantidade } : x)));
          }}
        />
      </td>
      <td className="direita">
        <Botao
          tipo="discreto"
          aria-label={`Tirar ${i.peca.descricao}`}
          title="Tirar"
          onClick={() => {
            setItens((lista) => lista.filter((x) => x.peca.variacaoId !== i.peca.variacaoId));
          }}
        >
          <Icone nome="fechar" tamanho={18} />
        </Botao>
      </td>
    </tr>
  );
});

/** Largura do desenho no painel, em pixels. A proporção é a da etiqueta de verdade. */
const LARGURA_EXEMPLO = 210;
const PECA_EXEMPLO = { produtoNome: 'Nome da peça', corNome: 'Cor', tamanhoNome: 'M', precoCentavos: 9990, codigoBarras: '2000000000000' };
/** Riscos de enfeite, em larguras de um código de verdade. O código que o leitor lê sai só no PDF. */
const LARGURAS = '1 1 2 1 1 3 1 2 1 1 3 1 1 2 1 1 2 3 1 1 1 2 2 1 1 3 1 1 2 1 1 1 3 1 2 1 1 2 1'.split(' ').map(Number);
const somaAte = (n: number) => LARGURAS.slice(0, n).reduce((s, l) => s + l, 0);
const RISCOS = LARGURAS.map((l, i) => (i % 2 === 0 ? `M${somaAte(i)} 0h${l}v10h-${l}z` : '')).join('');

function Exemplo({
  modelo: m,
  peca = PECA_EXEMPLO,
  mostrarPreco,
  mostrarLoja,
}: {
  modelo: ModeloEtiqueta;
  peca?: Pick<Peca, 'produtoNome' | 'corNome' | 'tamanhoNome' | 'precoCentavos' | 'codigoBarras'> | undefined;
  mostrarPreco: boolean;
  mostrarLoja: boolean;
}) {
  const loja = useConsulta('configuracoes.loja.ler');
  // Etiqueta alta (gôndola, tag) encolhe para não tomar o painel.
  const pontosPorMm = Math.min(LARGURA_EXEMPLO / m.larguraMm, 130 / m.alturaMm);
  return (
    <figure className="estoque-exemplo" aria-hidden="true">
      <div style={{ width: m.larguraMm * pontosPorMm, height: m.alturaMm * pontosPorMm, fontSize: (m.alturaMm / 11) * pontosPorMm } as CSSProperties}>
        {mostrarLoja && <span>{loja.dados?.['loja.nome']}</span>}
        <b>{peca.produtoNome}</b>
        <span>
          {[peca.corNome, peca.tamanhoNome].filter((n) => n !== 'Única' && n !== 'Único').join(' · ')}
          {mostrarPreco && <b>{formatarDinheiro(peca.precoCentavos)}</b>}
        </span>
        <svg viewBox={`0 0 ${somaAte(LARGURAS.length)} 10`} preserveAspectRatio="none">
          <path d={RISCOS} />
        </svg>
        <small>{peca.codigoBarras}</small>
      </div>
    </figure>
  );
}

function TrazerPecas({
  naLista,
  aoFechar,
  aoTrazer,
}: {
  naLista: number;
  aoFechar: () => void;
  aoTrazer: (pecas: PecaEtiqueta[], trocar: boolean) => void;
}) {
  const [trocar, setTrocar] = useState(false);
  const opcoes = useConsulta('estoque.opcoes.listar');
  const [categoriaId, setCategoria] = useState<number | null>(null);
  const [marcaId, setMarca] = useState<number | null>(null);
  const [nenhuma, setNenhuma] = useState(false);
  return (
    <Dialogo titulo="Trazer peças com estoque" aoFechar={aoFechar}>
      <Formulario
        textoSalvar="Trazer peças"
        aoCancelar={aoFechar}
        aoSalvar={async () => {
          const pecas = await chamar('estoque.etiquetas.sugerir', { todas: { categoriaId, marcaId } });
          setNenhuma(pecas.length === 0);
          if (pecas.length > 0) aoTrazer(pecas, trocar);
        }}
      >
        <p>Vem uma etiqueta para cada peça que está na loja. Depois você pode mudar as quantidades.</p>
        <div className="estoque-dois">
          <CampoSelecao rotulo="Categoria" vazio="Todas" valor={categoriaId} aoMudar={setCategoria} opcoes={paraEscolher(opcoes.dados?.categorias)} />
          <CampoSelecao rotulo="Marca" vazio="Todas" valor={marcaId} aoMudar={setMarca} opcoes={paraEscolher(opcoes.dados?.marcas)} />
        </div>
        {naLista > 0 && <CampoCaixa rotulo={`Tirar antes o que já está na lista (${plural(naLista, 'peça', 'peças')})`} marcado={trocar} aoMudar={setTrocar} />}
        {(nenhuma || opcoes.erro) && <p role="alert">{opcoes.erro ?? 'Nenhuma peça com estoque nessa escolha.'}</p>}
      </Formulario>
    </Dialogo>
  );
}

const NOVO: Omit<ModeloEtiqueta, 'id'> = {
  nome: '',
  tipo: 'termica',
  larguraMm: 40,
  alturaMm: 25,
  colunas: 1,
  linhas: 1,
  margemEsquerdaMm: 0,
  margemSuperiorMm: 0,
  espacoHorizontalMm: 0,
  espacoVerticalMm: 0,
};
type Medida = 'larguraMm' | 'alturaMm' | 'margemEsquerdaMm' | 'margemSuperiorMm' | 'espacoHorizontalMm' | 'espacoVerticalMm';

function EditarModelo({ modelo, aoFechar, aoSalvar }: { modelo: ModeloEtiqueta | null; aoFechar: () => void; aoSalvar: (id: number) => void }) {
  const [valores, setValores] = useState<Omit<ModeloEtiqueta, 'id'>>(modelo ?? NOVO);
  const mudar = (parte: Partial<ModeloEtiqueta>) => {
    setValores((v) => ({ ...v, ...parte }));
  };
  const medida = (rotulo: string, chave: Medida) => (
    <CampoMedida
      rotulo={rotulo}
      nome={chave}
      valor={valores[chave]}
      aoMudar={(v) => {
        mudar({ [chave]: v });
      }}
    />
  );
  const contagem = (rotulo: string, chave: 'colunas' | 'linhas') => (
    <CampoNumero
      rotulo={rotulo}
      nome={chave}
      valor={valores[chave]}
      aoMudar={(v) => {
        mudar({ [chave]: v ?? 0 });
      }}
    />
  );
  const folha = valores.tipo === 'folha';
  return (
    <Dialogo titulo={modelo ? 'Medidas da etiqueta' : 'Novo tipo de etiqueta'} aoFechar={aoFechar} largo>
      <Formulario
        aoCancelar={aoFechar}
        aoSalvar={async () => {
          aoSalvar(await chamar('estoque.etiquetas.salvarModelo', { ...valores, id: modelo?.id ?? null }));
        }}
      >
        <div className="estoque-modelo">
          <div className="estoque-pilha">
            <div className="estoque-dois">
              <CampoTexto
                rotulo="Nome"
                nome="nome"
                valor={valores.nome}
                aoMudar={(nome) => {
                  mudar({ nome });
                }}
                autoFocus
              />
              <CampoSelecao<ModeloEtiqueta['tipo']>
                rotulo="Impressora"
                nome="tipo"
                valor={valores.tipo}
                aoMudar={(tipo) => {
                  mudar({ tipo: tipo ?? 'termica' });
                }}
                opcoes={[
                  { valor: 'termica', rotulo: 'De etiqueta (rolo)' },
                  { valor: 'folha', rotulo: 'Comum (folha A4)' },
                ]}
              />
            </div>
            <p className="secundario">As medidas estão na embalagem das etiquetas. Tudo em milímetros.</p>
            <div className="estoque-dois">
              {medida('Largura da etiqueta', 'larguraMm')}
              {medida('Altura da etiqueta', 'alturaMm')}
              {contagem('Etiquetas lado a lado', 'colunas')}
              {folha ? contagem('Fileiras na folha', 'linhas') : medida('Espaço entre colunas', 'espacoHorizontalMm')}
              {folha && medida('Espaço entre colunas', 'espacoHorizontalMm')}
              {folha && medida('Espaço entre fileiras', 'espacoVerticalMm')}
              {medida('Margem da esquerda', 'margemEsquerdaMm')}
              {medida('Margem de cima', 'margemSuperiorMm')}
            </div>
          </div>
          <DesenhoDaFolha modelo={valores} />
        </div>
      </Formulario>
    </Dialogo>
  );
}

/** A folha (ou a fileira do rolo) com as medidas digitadas, na proporção certa. O que passa da folha aparece passando. */
function DesenhoDaFolha({ modelo: m }: { modelo: Omit<ModeloEtiqueta, 'id'> }) {
  const n = (v: number, minimo = 0) => (Number.isFinite(v) ? Math.max(minimo, v) : minimo);
  const colunas = Math.min(20, n(m.colunas, 1));
  const linhas = m.tipo === 'folha' ? Math.min(40, n(m.linhas, 1)) : 1;
  const [w, h] = [n(m.larguraMm, 1), n(m.alturaMm, 1)];
  const [folhaW, folhaH] =
    m.tipo === 'folha'
      ? [210, 297]
      : [2 * n(m.margemEsquerdaMm) + colunas * w + (colunas - 1) * n(m.espacoHorizontalMm), n(m.margemSuperiorMm) + h];
  return (
    <figure className="estoque-desenho">
      <svg viewBox={`-2 -2 ${folhaW + 4} ${folhaH + 4}`} role="img" aria-label="Desenho com as medidas digitadas">
        <rect className="estoque-desenho-folha" width={folhaW} height={folhaH} />
        {Array.from({ length: colunas * linhas }, (_, i) => (
          <rect
            key={i}
            className="estoque-desenho-etiqueta"
            x={n(m.margemEsquerdaMm) + (i % colunas) * (w + n(m.espacoHorizontalMm))}
            y={n(m.margemSuperiorMm) + Math.floor(i / colunas) * (h + n(m.espacoVerticalMm))}
            width={w}
            height={h}
            rx={Math.min(1.5, h / 8)}
          />
        ))}
      </svg>
      <figcaption className="secundario">{m.tipo === 'folha' ? 'Uma folha A4' : 'Uma fileira do rolo'}</figcaption>
    </figure>
  );
}

/** Milímetros, com vírgula. */
function CampoMedida({ rotulo, nome, valor, aoMudar }: { rotulo: string; nome: string; valor: number; aoMudar: (v: number) => void }) {
  const [texto, setTexto] = useState(() => (Number.isNaN(valor) ? '' : String(valor).replace('.', ',')));
  return (
    <Campo rotulo={rotulo} nome={nome}>
      {(p) => (
        <input
          {...p}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          className="numero"
          value={texto}
          onFocus={(e) => {
            e.target.select();
          }}
          onChange={(e) => {
            const t = e.target.value;
            setTexto(t);
            // Texto que não é número vira NaN, e o serviço responde "Informe a medida".
            aoMudar(/^\d+([.,]\d+)?$/.test(t.trim()) ? Number(t.trim().replace(',', '.')) : Number.NaN);
          }}
        />
      )}
    </Campo>
  );
}
