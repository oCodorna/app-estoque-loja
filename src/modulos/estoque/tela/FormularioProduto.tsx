import { useRef, useState } from 'react';
import {
  AcoesDoFormulario,
  BarraPresa,
  Botao,
  Campo,
  CampoDinheiro,
  CampoNumero,
  CampoTexto,
  CampoTextoLongo,
  Formulario,
  Icone,
  Miniatura,
  PrecoEtiqueta,
  Recolhido,
  Regua,
  SeletorGrade,
  chaveGrade,
  useAvisos,
  type ValoresGrade,
} from '../../../tela/componentes';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import { useLeitorNaQuantidade } from '../../../tela/leitor-na-quantidade';
import { chamar } from '../../../tela/ponte';
import { formatarPontosInteiros, lucroSobreCusto, margemSobreVenda, precoPeloLucro } from '../calculos';
import type { Opcoes, ProdutoCompleto, VariacaoParaSalvar } from '../contrato';
import { CampoPorcentagem, DialogoNome, dinheiroInvalido, erroDeValor, Grupo, paraEscolher, SelecaoComNovo, SEM_GRADE } from './comum';
import { reduzirFoto } from './foto';

interface Detalhe {
  codigoBarras: string;
  precoCentavos: number | null;
  estoqueMinimo: number | null;
}
const SEM_DETALHE: Detalhe = { codigoBarras: '', precoCentavos: null, estoqueMinimo: null };

function gradeInicial(produto: ProdutoCompleto | null, copia: boolean) {
  const ativas = produto?.variacoes.filter((v) => v.ativo || (copia && !produto.ativo)) ?? [];
  const distintos = (ids: number[]) => {
    const unicos = [...new Set(ids)];
    return unicos.length === 1 && unicos[0] === SEM_GRADE ? [] : unicos;
  };
  const tamanhos = distintos(ativas.map((v) => v.tamanhoId));
  const cores = distintos(ativas.map((v) => v.corId));
  const existem = new Set(ativas.map((v) => chaveGrade(v.corId, v.tamanhoId)));
  const fora = ativas.length
    ? (cores.length ? cores : [SEM_GRADE]).flatMap((c) =>
        (tamanhos.length ? tamanhos : [SEM_GRADE]).map((t) => chaveGrade(c, t)).filter((k) => !existem.has(k)),
      )
    : [];
  const detalhes = Object.fromEntries(
    ativas.map((v) => [
      chaveGrade(v.corId, v.tamanhoId),
      { codigoBarras: copia ? '' : v.codigoBarras, precoCentavos: v.precoCentavos, estoqueMinimo: v.estoqueMinimo },
    ]),
  ) as Record<string, Detalhe>;
  return { tamanhos, cores, fora: new Set(fora), detalhes };
}

/** Cadastro de produto. Usado na tela de produto e dentro da entrada de mercadoria. */
export function FormularioProduto({
  produto,
  copia = false,
  onde = 'tela',
  opcoes,
  aoRecarregarOpcoes,
  aoSalvar,
  aoCancelar,
}: {
  /** O que editar ou copiar; null = em branco. */
  produto: ProdutoCompleto | null;
  copia?: boolean;
  /** 'janela' quando o cadastro abre por cima de outra tela. */
  onde?: 'tela' | 'janela';
  opcoes: Opcoes;
  aoRecarregarOpcoes: () => void;
  aoSalvar: (id: number, nome: string) => void;
  aoCancelar: () => void;
}) {
  const avisos = useAvisos();
  useLeitorNaQuantidade((codigo) => {
    avisos.erro(`O código ${codigo} foi lido num campo de número, e o campo ficou como estava. Ponha o cursor em "Código de barras" para usar o leitor.`);
  }, onde);
  const editando = produto !== null && !copia;
  const [campos, setCampos] = useState({
    nome: produto ? `${produto.nome}${copia ? ' (cópia)' : ''}` : '',
    referencia: copia ? '' : (produto?.referencia ?? ''),
    descricao: produto?.descricao ?? '',
    categoriaId: produto?.categoriaId ?? null,
    marcaId: produto?.marcaId ?? null,
    colecaoId: produto?.colecaoId ?? null,
    fornecedorId: produto?.fornecedorId ?? null,
    estoqueMinimo: produto?.estoqueMinimo ?? 0,
  });
  const [custo, setCusto] = useState(produto?.custoCentavos ?? null);
  const [preco, setPreco] = useState(produto?.precoCentavos ?? null);
  const [promocional, setPromocional] = useState(copia ? null : (produto?.precoPromocionalCentavos ?? null));
  /** Enquanto a última conta foi feita pelo lucro, mudar o custo refaz o preço. */
  const [lucroFixo, setLucroFixo] = useState<number | null>(null);
  /** undefined = não mexeu. */
  const [foto, setFoto] = useState<string | null | undefined>(copia ? produto?.foto : undefined);
  const [grade, setGrade] = useState(() => gradeInicial(produto, copia));
  /** Aberta desde o começo só se o produto já tinha peça desmarcada; depois, quem abre e fecha é a pessoa. */
  const [faltavaPeca] = useState(grade.fora.size > 0);
  const [criando, setCriando] = useState<'tamanho' | 'cor' | null>(null);
  const arquivo = useRef<HTMLInputElement>(null);
  const cadastro = useRef<HTMLDivElement>(null);

  const mudar = <K extends keyof typeof campos>(chave: K, valor: (typeof campos)[K]) => {
    setCampos((c) => ({ ...c, [chave]: valor }));
  };
  const texto = (chave: 'nome' | 'referencia' | 'descricao') => ({
    nome: chave,
    valor: campos[chave],
    aoMudar: (v: string) => {
      mudar(chave, v);
    },
  });
  const criarItem = (lista: 'categorias' | 'marcas' | 'colecoes') => async (nome: string) => {
    const id = await chamar('cadastros.itens.salvar', { lista, nome });
    aoRecarregarOpcoes();
    return id;
  };

  const naOrdem = <T extends { id: number; ativo: boolean }>(lista: T[], escolhidos: number[]) =>
    lista.filter((i) => escolhidos.includes(i.id));
  const semTamanho = opcoes.tamanhos.filter((t) => t.id === SEM_GRADE);
  const semCor = opcoes.cores.filter((c) => c.id === SEM_GRADE);
  const tamanhos = grade.tamanhos.length ? naOrdem(opcoes.tamanhos, grade.tamanhos) : semTamanho;
  const cores = grade.cores.length ? naOrdem(opcoes.cores, grade.cores) : semCor;
  const celulas = cores.flatMap((c) =>
    tamanhos.map((t) => ({ cor: c, tamanho: t, chave: chaveGrade(c.id, t.id) })).filter((x) => !grade.fora.has(x.chave)),
  );
  const marcadas: ValoresGrade = Object.fromEntries(celulas.map((c) => [c.chave, 1]));

  const alternar = (qual: 'tamanhos' | 'cores', id: number, sim: boolean) => {
    setGrade((g) => ({ ...g, [qual]: sim ? [...g[qual], id] : g[qual].filter((x) => x !== id) }));
  };
  const mudarDetalhe = (chave: string, parte: Partial<Detalhe>) => {
    setGrade((g) => ({ ...g, detalhes: { ...g.detalhes, [chave]: { ...(g.detalhes[chave] ?? SEM_DETALHE), ...parte } } }));
  };
  const opcoesDaGrade = (qual: 'tamanhos' | 'cores') => {
    const lista: { id: number; nome: string; ativo: boolean; hex?: string | null }[] = opcoes[qual];
    return lista
      .filter((i) => (i.id === SEM_GRADE ? grade[qual].includes(i.id) : i.ativo || grade[qual].includes(i.id)))
      .map((i) => (
        <label key={i.id} className={qual === 'cores' ? 'estoque-opcao estoque-opcao-cor' : 'estoque-opcao'}>
          <input
            type="checkbox"
            checked={grade[qual].includes(i.id)}
            onChange={(e) => {
              alternar(qual, i.id, e.target.checked);
            }}
          />
          {qual === 'cores' && <span className="amostra-cor" style={{ background: i.hex ?? 'var(--peca-neutra)' }} aria-hidden="true" />}
          {i.nome}
        </label>
      ));
  };

  const margem = custo !== null && custo > 0 && preco !== null ? margemSobreVenda(custo, preco) : null;
  const fotoAtual = foto === undefined ? (produto?.foto ?? null) : foto;

  const salvar = async () => {
    const invalido = dinheiroInvalido(cadastro.current);
    if (invalido) throw erroDeValor(invalido);
    const variacoes: VariacaoParaSalvar[] = celulas.map(({ cor, tamanho, chave }) => ({
      corId: cor.id,
      tamanhoId: tamanho.id,
      ...(grade.detalhes[chave] ?? SEM_DETALHE),
    }));
    const id = await chamar('estoque.produtos.salvar', {
      ...campos,
      id: editando ? produto.id : null,
      custoCentavos: custo ?? 0,
      precoCentavos: preco ?? 0,
      precoPromocionalCentavos: promocional,
      ...(foto === undefined ? {} : { foto }),
      variacoes,
    });
    aoSalvar(id, campos.nome.trim());
  };

  const categoria = opcoes.categorias.find((c) => c.id === campos.categoriaId)?.nome ?? null;
  return (
    <div className="estoque-cadastro" ref={cadastro}>
    <Formulario aoSalvar={salvar} aoCancelar={aoCancelar} textoSalvar="Salvar produto" acoesNoPapel>
      <Grupo titulo="Produto">
 <div className="estoque-nome-e-referencia">
          <CampoTexto rotulo="Nome" {...texto('nome')} dica="Ex.: Camiseta básica" autoFocus />
          <CampoTexto rotulo="Referência (se tiver)" {...texto('referencia')} dica="Código do modelo" />
        </div>
        <div className="estoque-quatro">
          <SelecaoComNovo
            rotulo="Categoria"
            nome="categoriaId"
            vazio="Sem categoria"
            tituloNovo="Nova categoria"
            opcoes={paraEscolher(opcoes.categorias, campos.categoriaId)}
            valor={campos.categoriaId}
            aoMudar={(v) => {
              mudar('categoriaId', v);
            }}
            criar={criarItem('categorias')}
          />
          <SelecaoComNovo
            rotulo="Marca"
            nome="marcaId"
            vazio="Sem marca"
            tituloNovo="Nova marca"
            opcoes={paraEscolher(opcoes.marcas, campos.marcaId)}
            valor={campos.marcaId}
            aoMudar={(v) => {
              mudar('marcaId', v);
            }}
            criar={criarItem('marcas')}
          />
          <SelecaoComNovo
            rotulo="Coleção"
            nome="colecaoId"
            vazio="Sem coleção"
            tituloNovo="Nova coleção"
            opcoes={paraEscolher(opcoes.colecoes, campos.colecaoId)}
            valor={campos.colecaoId}
            aoMudar={(v) => {
              mudar('colecaoId', v);
            }}
            criar={criarItem('colecoes')}
          />
          <SelecaoComNovo
            rotulo="Fornecedor"
            nome="fornecedorId"
            vazio="Nenhum"
            tituloNovo="Novo fornecedor"
            opcoes={paraEscolher(opcoes.fornecedores, campos.fornecedorId)}
            valor={campos.fornecedorId}
            aoMudar={(v) => {
              mudar('fornecedorId', v);
            }}
            criar={async (nome) => {
              const id = await chamar('estoque.fornecedores.salvar', { nome });
              aoRecarregarOpcoes();
              return id;
            }}
          />
        </div>
      </Grupo>

      <Grupo titulo="Preço">
        <div className="estoque-quatro">
          <CampoDinheiro
            rotulo="Custo"
            nome="custoCentavos"
            ajuda="Pago por peça."
            valor={custo}
            aoMudar={(v) => {
              setCusto(v);
              if (lucroFixo !== null && v) setPreco(precoPeloLucro(v, lucroFixo));
            }}
          />
          <CampoPorcentagem
            rotulo="Lucro sobre o custo"
            nome="lucro"
            valor={lucroFixo ?? (custo !== null && preco !== null ? lucroSobreCusto(custo, preco) : null)}
            aoMudar={(v) => {
              setLucroFixo(v);
              if (v !== null && custo) setPreco(precoPeloLucro(custo, v));
            }}
            ajuda="Digite e o preço sai pronto."
          />
          <CampoDinheiro
            rotulo="Preço de venda"
            nome="precoCentavos"
            valor={preco}
            aoMudar={(v) => {
              setLucroFixo(null);
              setPreco(v);
            }}
            ajuda={margem === null ? undefined : `Da venda, ${formatarPontosInteiros(margem)} é lucro.`}
          />
          <CampoDinheiro
            rotulo="Preço de promoção"
            nome="precoPromocionalCentavos"
            valor={promocional}
            aoMudar={setPromocional}
            ajuda="Vale até você apagar."
          />
        </div>
        {editando && produto.custosDiferentes && (
          <p className="estoque-atencao">
            As últimas compras tiveram custos diferentes entre tamanhos ou cores. Se você mudar o custo aqui, ele passa a valer para todos.
          </p>
        )}
      </Grupo>

      <Grupo titulo="Tamanhos e cores" nome="variacoes">
        <div role="group" aria-label="Tamanhos">
          <p>
            <b>Tamanhos</b> <span className="secundario">(não marque nenhum se for tamanho único)</span>
          </p>
          <div className="estoque-opcoes">
            {opcoesDaGrade('tamanhos')}
            <Botao
              tipo="discreto"
              onClick={() => {
                setCriando('tamanho');
              }}
            >
              <Icone nome="mais" tamanho={18} /> Outro tamanho
            </Botao>
          </div>
        </div>
        <div role="group" aria-label="Cores">
          <p>
            <b>Cores</b> <span className="secundario">(não marque nenhuma se não tiver cor)</span>
          </p>
          <div className="estoque-opcoes">
            {opcoesDaGrade('cores')}
            <Botao
              tipo="discreto"
              onClick={() => {
                setCriando('cor');
              }}
            >
              <Icone nome="mais" tamanho={18} /> Outra cor
            </Botao>
          </div>
        </div>
        {cores.length * tamanhos.length > 1 && (
          <Recolhido
            titulo="Peças que existem"
            resumo={
              celulas.length === cores.length * tamanhos.length
                ? `todas as ${celulas.length} combinações. Falta alguma? Desmarque aqui.`
                : `${celulas.length} de ${cores.length * tamanhos.length} combinações`
            }
            aberto={faltavaPeca}
          >
            <p className="secundario">Deixe marcado só o que existe. Aqui não se diz quantas: a quantidade vem depois, em Entrada de mercadoria.</p>
            <SeletorGrade
              rotulo="Peças que existem"
              modo="marcar"
              cores={cores}
              tamanhos={tamanhos}
              valores={marcadas}
              aoMudar={(novos) => {
                setGrade((g) => {
                  const fora = new Set(g.fora);
                  for (const c of cores) {
                    for (const t of tamanhos) {
                      const chave = chaveGrade(c.id, t.id);
                      if (novos[chave] === undefined) fora.add(chave);
                      else fora.delete(chave);
                    }
                  }
                  return { ...g, fora };
                });
              }}
            />
          </Recolhido>
        )}
        <Recolhido titulo="Código de barras, preço e mínimo de cada peça (opcional)">
          <p className="secundario">
            Se a peça já veio com código, clique no campo e passe o leitor. Em branco, o programa cria o código, usa o preço de cima e o
            mínimo de cima.
          </p>
          <div className="tabela-rolagem">
            <table className="tabela estoque-sem-rotulo" aria-label="Código, preço e mínimo de cada peça">
              <thead>
                <tr>
                  <th scope="col">Peça</th>
                  <th scope="col">Código de barras</th>
                  <th scope="col">Preço diferente</th>
                  <th scope="col">Mínimo diferente</th>
                </tr>
              </thead>
              <tbody>
                {celulas.map(({ cor, tamanho, chave }) => {
                  const d = grade.detalhes[chave] ?? SEM_DETALHE;
                  const peca = `${cor.nome} ${tamanho.nome}`;
                  return (
                    <tr key={chave}>
                      <th scope="row">{peca}</th>
                      <td>
                        <Campo rotulo={`Código de barras de ${peca}`} nome={`codigo:${chave}`}>
                          {(p) => (
                            <input
                              {...p}
                              type="text"
                              autoComplete="off"
                              value={d.codigoBarras}
                              onKeyDown={(e) => {
                                // O leitor manda Enter no fim: não pode salvar o produto pela metade.
                                if (e.key === 'Enter') e.preventDefault();
                              }}
                              onChange={(e) => {
                                mudarDetalhe(chave, { codigoBarras: e.target.value });
                              }}
                            />
                          )}
                        </Campo>
                      </td>
                      <td>
                        <CampoDinheiro
                          rotulo={`Preço de ${peca}`}
                          nome={`preco:${chave}`}
                          valor={d.precoCentavos}
                          aoMudar={(v) => {
                            mudarDetalhe(chave, { precoCentavos: v });
                          }}
                        />
                      </td>
                      <td>
                        <CampoNumero
                          rotulo={`Estoque mínimo de ${peca}`}
                          valor={d.estoqueMinimo}
                          aoMudar={(v) => {
                            mudarDetalhe(chave, { estoqueMinimo: v });
                          }}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Recolhido>
        <div className="estoque-minimo">
          <CampoNumero
            rotulo="Estoque mínimo de cada tamanho e cor"
            nome="estoqueMinimo"
            valor={campos.estoqueMinimo}
            aoMudar={(v) => {
              mudar('estoqueMinimo', v ?? 0);
            }}
            ajuda="O programa avisa quando tiver menos que isso. Zero: não avisa."
          />
        </div>
      </Grupo>

      <Grupo titulo="Foto e observação" nome="foto">
        <div className="estoque-foto-e-texto">
        <div className="estoque-foto">
          {fotoAtual ? <img src={fotoAtual} alt={`Foto de ${campos.nome}`} /> : <span className="estoque-foto-vazia"><Icone nome="foto" tamanho={28} /></span>}
          <span className="estoque-foto-botoes">
          <Botao onClick={() => arquivo.current?.click()}>{fotoAtual ? 'Trocar foto' : 'Escolher foto'}</Botao>
          {fotoAtual && (
            <Botao
              tipo="discreto"
              onClick={() => {
                setFoto(null);
              }}
            >
              Tirar foto
            </Botao>
          )}
          </span>
          <input
            ref={arquivo}
            type="file"
            accept="image/*"
            hidden
            aria-label="Arquivo da foto"
            onChange={(e) => {
              const escolhido = e.target.files?.[0];
              e.target.value = '';
              if (!escolhido) return;
              reduzirFoto(escolhido).then(setFoto, () => {
                avisos.erro('Não consegui abrir esta foto. Escolha uma imagem JPG ou PNG.');
              });
            }}
          />
        </div>
        <CampoTextoLongo rotulo="Observação" {...texto('descricao')} />
        </div>
      </Grupo>
      {criando && (
        <DialogoNome
          titulo={criando === 'tamanho' ? 'Novo tamanho' : 'Nova cor'}
          ajuda={criando === 'tamanho' ? 'Ex.: G1, 52, 4 anos' : 'Ex.: Vinho, Xadrez'}
          aoFechar={() => {
            setCriando(null);
          }}
          aoCriar={async (nome) => {
            const id =
              criando === 'tamanho' ? await chamar('cadastros.tamanhos.salvar', { nome }) : await chamar('cadastros.cores.salvar', { nome });
            aoRecarregarOpcoes();
            alternar(criando === 'tamanho' ? 'tamanhos' : 'cores', id, true);
          }}
        />
      )}
      <BarraPresa>
        <span className="secundario">{celulas.length > 1 ? `${celulas.length} combinações de cor e tamanho` : ''}</span>
        <AcoesDoFormulario />
      </BarraPresa>
    </Formulario>
      <EtiquetaDaPeca
        nome={campos.nome}
        referencia={campos.referencia}
        categoria={categoria}
        foto={fotoAtual}
        preco={promocional ?? preco}
        antigo={promocional === null ? null : preco}
        cores={grade.cores.length ? cores : []}
        tamanhos={grade.tamanhos.length ? tamanhos.map((t) => ({ nome: t.nome })) : []}
        total={celulas.length}
      />
    </div>
  );
}

/** A peça tomando forma ao lado do formulário, como a etiqueta que vai pendurada nela. Só mostra o que foi preenchido. */
function EtiquetaDaPeca({
  nome,
  referencia,
  categoria,
  foto,
  preco,
  antigo,
  cores,
  tamanhos,
  total,
}: {
  nome: string;
  referencia: string;
  categoria: string | null;
  foto: string | null;
  preco: number | null;
  antigo: number | null;
  cores: readonly { id: number; nome: string; hex: string | null }[];
  tamanhos: { nome: string }[];
  total: number;
}) {
  return (
    <aside className="estoque-previa" aria-label="Como a peça vai ficar">
      <svg className="estoque-previa-fio" width="60" height="56" viewBox="0 0 60 56" aria-hidden="true">
        <path className="fio" d="M30 54C22 40 12 22 22 10S44 4 40 16 34 40 30 54" />
      </svg>
      <div className="estoque-previa-pecas">
        {(cores.length > 0 && !foto ? cores.slice(0, 3) : [null]).map((c) => (
          <Miniatura key={c?.id ?? 0} nome={nome} categoria={categoria} foto={foto} corHex={c?.hex} lado={cores.length > 1 && !foto ? 84 : 132} />
        ))}
      </div>
      <div className="estoque-previa-texto">
        <p className="estoque-previa-nome">{nome.trim() || 'Nome da peça'}</p>
        <p className="secundario">{[referencia.trim(), categoria].filter(Boolean).join(', ') || 'Sem categoria'}</p>
      </div>
      {cores.length > 0 && <p className="estoque-previa-cores">{cores.map((c) => c.nome).join(', ')}</p>}
      {tamanhos.length > 0 && <Regua tamanhos={tamanhos} rotulo="Tamanhos" />}
      <p className="secundario estoque-previa-total">{total === 1 ? 'Uma peça só, sem grade' : `${total} combinações`}</p>
      <PrecoEtiqueta antigoCentavos={antigo}>{preco === null ? 'Sem preço' : formatarDinheiro(preco)}</PrecoEtiqueta>
    </aside>
  );
}
