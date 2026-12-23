import { memo, useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { useSearchParams } from 'react-router';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import {
  Botao,
  BuscaPeca,
  Campo,
  CampoCaixa,
  CampoNumero,
  CampoSelecao,
  CampoTexto,
  Dialogo,
  EstadoVazio,
  Formulario,
  Pagina,
  useAvisos,
  useConfirmar,
} from '../../../tela/componentes';
import { chamar, useConsulta } from '../../../tela/ponte';
import type { Peca } from '../../comum/contrato';
import { dividirEmPartes } from '../calculos';
import { MAXIMO_ETIQUETAS, type ModeloEtiqueta, type PecaEtiqueta } from '../contrato';
import { Grupo, paraEscolher, plural } from './comum';

/** Só do computador da loja: a última etiqueta usada já vem escolhida. */
const CHAVE_MODELO = 'estoque.etiqueta';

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
  if (!modelos.dados || !sugestao.dados) {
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
  const modelo = modelos.find((m) => m.id === modeloId) ?? modelos[0];
  useEffect(() => {
    if (modeloId !== null) localStorage.setItem(CHAVE_MODELO, String(modeloId));
  }, [modeloId]);

  const total = itens.reduce((s, i) => s + (i.quantidade ?? 0), 0);
  const porFolha = modelo?.tipo === 'folha' ? modelo.colunas * modelo.linhas : 0;
  const inicio = Math.min(Math.max(1, posicao ?? 1), porFolha || 1);
  const folhas = porFolha ? Math.ceil((total + inicio - 1) / porFolha) : 0;

  const partes = dividirEmPartes(
    itens.map((i) => ({ variacaoId: i.peca.variacaoId, quantidade: i.quantidade ?? 0 })),
    { maximo: MAXIMO_ETIQUETAS, porPagina: porFolha || (modelo?.colunas ?? 1), inicio },
  );
  const parte = Math.min(parteEscolhida, partes.length);

  const gerar = async (destino: 'abrir' | 'salvar') => {
    const feito = await chamar('estoque.etiquetas.gerar', {
      modeloId: modelo?.id ?? 0,
      itens: partes[parte - 1] ?? [],
      posicaoInicial: parte === 1 ? inicio : 1,
      mostrarPreco,
      mostrarLoja,
      destino,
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
      <Formulario aoSalvar={() => gerar('abrir')} textoSalvar="Abrir para imprimir">
        <Grupo titulo="Peças" nome="itens">
          <BuscaPeca
            rotulo="Acrescentar peça"
            autoFocus={iniciais.length === 0}
            aoEscolher={(peca) => {
              setItens((lista) =>
                lista.some((i) => i.peca.variacaoId === peca.variacaoId)
                  ? lista.map((i) => (i.peca.variacaoId === peca.variacaoId ? { ...i, quantidade: (i.quantidade ?? 0) + 1 } : i))
                  : [...lista, { peca, quantidade: 1 }],
              );
            }}
          />
          <div className="estoque-opcoes">
            <Botao
              onClick={() => {
                setTrazendo(true);
              }}
            >
              Trazer peças com estoque
            </Botao>
          </div>
          {itens.length === 0 ? (
            <EstadoVazio titulo="Nenhuma peça escolhida.">
              Procure acima, ou abra uma entrada de mercadoria e clique em &quot;Fazer etiquetas&quot;.
            </EstadoVazio>
          ) : (
            <div className="tabela-rolagem">
              <table className="tabela estoque-sem-rotulo" aria-label="Peças para etiquetar">
                <thead>
                  <tr>
                    <th scope="col">Peça</th>
                    <th scope="col">Código</th>
                    <th scope="col" className="direita">
                      Preço
                    </th>
                    <th scope="col">Etiquetas</th>
                    <th scope="col">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {itens.map((i) => (
                    <LinhaEtiqueta key={i.peca.variacaoId} item={i} setItens={setItens} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Grupo>
        <Grupo titulo="Papel">
          <CampoSelecao
            rotulo="Tipo de etiqueta"
            nome="modeloId"
            valor={modelo?.id ?? null}
            aoMudar={setModeloId}
            opcoes={modelos.map((m) => ({ valor: m.id, rotulo: m.nome }))}
            ajuda="Na primeira vez, imprima uma folha comum e confira por cima da etiqueta."
          />
          {modelo && (
            <div className="estoque-opcoes">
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
          )}
          {modelo?.tipo === 'folha' && (
            <>
              <CampoNumero
                rotulo="Começar em qual etiqueta da folha"
                nome="posicaoInicial"
                valor={posicao}
                aoMudar={setPosicao}
                ajuda="Folha já usada? Clique abaixo na primeira etiqueta que ainda está colada."
              />
              <div
                className="estoque-posicoes"
                style={{ gridTemplateColumns: `repeat(${modelo.colunas}, auto)` }}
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
            </>
          )}
          <CampoCaixa rotulo="Mostrar o preço" marcado={mostrarPreco} aoMudar={setMostrarPreco} />
          <CampoCaixa rotulo="Mostrar o nome da loja" marcado={mostrarLoja} aoMudar={setMostrarLoja} />
        </Grupo>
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
            ajuda={`${plural(total, 'etiqueta', 'etiquetas')} são muitas para um arquivo só: o programa faz até ${MAXIMO_ETIQUETAS.toLocaleString('pt-BR')} de cada vez. Imprima esta parte; depois o programa passa para a próxima.`}
          />
        )}
        <div className="estoque-bloco-topo">
          <span role="status">
            <b>{plural(total, 'etiqueta', 'etiquetas')}</b>
            {folhas > 0 && total > 0 && ` em ${plural(folhas, 'folha', 'folhas')}`}
          </span>
          <Botao onClick={() => void gerar('salvar').catch(avisos.erro)}>Salvar em PDF…</Botao>
        </div>
      </Formulario>
      {trazendo && (
        <TrazerPecas
          aoFechar={() => {
            setTrazendo(false);
          }}
          aoTrazer={(novas) => {
            setTrazendo(false);
            setParte(1);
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
      <th scope="row">{i.peca.descricao}</th>
      <td>{i.peca.codigoBarras}</td>
      <td className="direita">{formatarDinheiro(i.peca.precoCentavos)}</td>
      <td className="estoque-coluna-numero">
        <CampoNumero
          rotulo={`Etiquetas de ${i.peca.descricao}`}
          valor={i.quantidade}
          aoMudar={(quantidade) => {
            setItens((lista) => lista.map((x) => (x === i ? { ...x, quantidade } : x)));
          }}
        />
      </td>
      <td>
        <Botao
          tipo="discreto"
          aria-label={`Tirar ${i.peca.descricao}`}
          onClick={() => {
            setItens((lista) => lista.filter((x) => x !== i));
          }}
        >
          Tirar
        </Botao>
      </td>
    </tr>
  );
});

function TrazerPecas({ aoFechar, aoTrazer }: { aoFechar: () => void; aoTrazer: (pecas: PecaEtiqueta[]) => void }) {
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
          if (pecas.length > 0) aoTrazer(pecas);
        }}
      >
        <p>Vem uma etiqueta para cada peça que está na loja. Depois você pode mudar as quantidades.</p>
        <CampoSelecao rotulo="Categoria" vazio="Todas" valor={categoriaId} aoMudar={setCategoria} opcoes={paraEscolher(opcoes.dados?.categorias)} />
        <CampoSelecao rotulo="Marca" vazio="Todas" valor={marcaId} aoMudar={setMarca} opcoes={paraEscolher(opcoes.dados?.marcas)} />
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
        <p className="secundario">As medidas estão na embalagem das etiquetas. Tudo em milímetros.</p>
        <div className="campos-lado-a-lado">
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
        <div className="campos-lado-a-lado">
          {medida('Largura da etiqueta', 'larguraMm')}
          {medida('Altura da etiqueta', 'alturaMm')}
          {contagem('Etiquetas lado a lado', 'colunas')}
          {folha && contagem('Fileiras na folha', 'linhas')}
          {medida('Espaço entre colunas', 'espacoHorizontalMm')}
          {folha && medida('Espaço entre fileiras', 'espacoVerticalMm')}
          {medida('Margem da esquerda', 'margemEsquerdaMm')}
          {medida('Margem de cima', 'margemSuperiorMm')}
        </div>
      </Formulario>
    </Dialogo>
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
