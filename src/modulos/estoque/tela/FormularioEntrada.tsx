import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { paraDia, somarMeses } from '../../../compartilhado/datas';
import { dividirEmParcelas, formatarDinheiro } from '../../../compartilhado/dinheiro';
import {
  Botao,
  CampoBusca,
  CampoCaixa,
  CampoData,
  CampoDinheiro,
  CampoNumero,
  CampoTexto,
  CampoTextoLongo,
  Dialogo,
  Formulario,
  Pagina,
  SeletorGrade,
  chaveGrade,
  codigoDesconhecido,
  codigoRepetido,
  useAvisos,
  useConfirmar,
  useFilaDeLeitura,
  type ValoresGrade,
} from '../../../tela/componentes';
import { chamar, mensagemDoErro, useConsulta } from '../../../tela/ponte';
import type { Peca } from '../../comum/contrato';
import { formatarPontosInteiros, margemSobreVenda } from '../calculos';
import type { EntradaCompleta, EntradaParaSalvar, ParcelaCompra, ProdutoCompleto, ProdutoLinha } from '../contrato';
import { Grupo, paraEscolher, pecas, SelecaoComNovo, Sobreposto } from './comum';
import { FormularioProduto } from './FormularioProduto';

/** Um produto na entrada: um custo e a grade com o que chegou. */
interface Bloco {
  produto: ProdutoCompleto;
  custo: number | null;
  /** Do rascunho antigo, se a grade tinha custos diferentes: vale até a pessoa digitar outro. */
  custosPorPeca: Record<number, number>;
  quantidades: ValoresGrade;
}
type Achado = { tipo: 'peca'; peca: Peca } | { tipo: 'produto'; produto: ProdutoLinha };

const celula = (v: { corId: number; tamanhoId: number }) => chaveGrade(v.corId, v.tamanhoId);
const MAXIMO_PARCELAS = 60;

function itensDosBlocos(blocos: Bloco[]) {
  return blocos.flatMap((b) =>
    b.produto.variacoes.flatMap((v) => {
      const quantidade = b.quantidades[celula(v)] ?? 0;
      return quantidade > 0 ? [{ variacaoId: v.id, quantidade, custoCentavos: b.custosPorPeca[v.id] ?? b.custo ?? 0 }] : [];
    }),
  );
}

export function FormularioEntrada({ rascunho, produtoInicial }: { rascunho: EntradaCompleta | null; produtoInicial: number | null }) {
  const idsIniciais = rascunho ? [...new Set(rascunho.itens.map((i) => i.produtoId))] : produtoInicial ? [produtoInicial] : [];
  const [carregados, setCarregados] = useState<ProdutoCompleto[] | null>(idsIniciais.length === 0 ? [] : null);
  const [erro, setErro] = useState<string | null>(null);
  const pedir = useRef(idsIniciais);
  useEffect(() => {
    if (pedir.current.length === 0) return;
    let vale = true;
    Promise.all(pedir.current.map((id) => chamar('estoque.produtos.ler', { id }))).then(
      (lista) => {
        if (vale) setCarregados(lista);
      },
      (falha: unknown) => {
        if (vale) setErro(mensagemDoErro(falha));
      },
    );
    return () => {
      vale = false;
    };
  }, []);
  const opcoes = useConsulta('estoque.opcoes.listar');
  if (!carregados || !opcoes.dados) {
    const falha = erro ?? opcoes.erro;
    return <Pagina titulo="Entrada de mercadoria">{falha ? <p role="alert">{falha}</p> : <p className="carregando">Carregando…</p>}</Pagina>;
  }
  const blocos = carregados.map((produto): Bloco => {
    const itens = rascunho?.itens.filter((i) => i.produtoId === produto.id) ?? [];
    const custos = new Set(itens.map((i) => i.custoCentavos));
    const porId = new Map(produto.variacoes.map((v) => [v.id, celula(v)]));
    return {
      produto,
      custo: itens[0]?.custoCentavos ?? produto.custoCentavos,
      custosPorPeca: custos.size > 1 ? Object.fromEntries(itens.map((i) => [i.variacaoId, i.custoCentavos])) : {},
      quantidades: Object.fromEntries(itens.map((i) => [porId.get(i.variacaoId) ?? '', i.quantidade])),
    };
  });
  return <Editar rascunho={rascunho} blocosIniciais={blocos} />;
}

function Editar({ rascunho, blocosIniciais }: { rascunho: EntradaCompleta | null; blocosIniciais: Bloco[] }) {
  const navegar = useNavigate();
  const avisos = useAvisos();
  const confirmar = useConfirmar();
  const opcoes = useConsulta('estoque.opcoes.listar');
  const [hoje] = useState(() => paraDia(new Date()));
  const [cabecalho, setCabecalho] = useState({
    fornecedorId: rascunho?.fornecedorId ?? null,
    numeroDocumento: rascunho?.numeroDocumento ?? '',
    data: rascunho?.data ?? hoje,
    freteCentavos: rascunho?.freteCentavos ?? 0,
    descontoCentavos: rascunho?.descontoCentavos ?? 0,
    observacao: rascunho?.observacao ?? '',
  });
  const [blocos, setBlocos] = useState(blocosIniciais);
  const [comContas, setComContas] = useState(false);
  const [quantasParcelas, setQuantasParcelas] = useState<number | null>(1);
  const [primeiroVencimento, setPrimeiroVencimento] = useState(() => somarMeses(hoje, 1));
  /** null = divididas pelo programa. */
  const [parcelasEditadas, setParcelasEditadas] = useState<ParcelaCompra[] | null>(null);
  const [cadastrando, setCadastrando] = useState(false);

  const mudar = <K extends keyof typeof cabecalho>(chave: K, valor: (typeof cabecalho)[K]) => {
    setCabecalho((c) => ({ ...c, [chave]: valor }));
  };
  const itens = itensDosBlocos(blocos);
  const quantidadeTotal = itens.reduce((s, i) => s + i.quantidade, 0);
  const totalPecas = itens.reduce((s, i) => s + i.quantidade * i.custoCentavos, 0);
  const total = totalPecas + cabecalho.freteCentavos - cabecalho.descontoCentavos;
  const dados: EntradaParaSalvar = { ...cabecalho, id: rascunho?.id ?? null, itens };

  const numeroParcelas = Math.min(MAXIMO_PARCELAS, Math.max(1, quantasParcelas ?? 1));
  const parcelas =
    parcelasEditadas ??
    dividirEmParcelas(Math.max(0, total), numeroParcelas).map((valorCentavos, i) => ({
      vencimento: somarMeses(primeiroVencimento || hoje, i),
      valorCentavos,
    }));
  const somaParcelas = parcelas.reduce((s, p) => s + p.valorCentavos, 0);

  // Saiu da tela sem concluir nem guardar: guarda sozinho, para ninguém perder meia hora de digitação.
  const aoSair = useRef<EntradaParaSalvar | null>(null);
  const [mexeu, setMexeu] = useState(false);
  /** Já está sendo gravada ou apagada: não grava de novo, nem no segundo clique nem ao sair da tela. */
  const encerrada = useRef(false);
  const [ocupado, setOcupado] = useState(false);
  const encerrar = (sim: boolean) => {
    encerrada.current = sim;
    setOcupado(sim);
  };
  useEffect(() => {
    aoSair.current = mexeu && dados.itens.length > 0 ? dados : null;
  });
  useEffect(
    () => () => {
      const pendente = aoSair.current;
      if (!pendente || encerrada.current) return;
      chamar('estoque.entradas.guardarRascunho', pendente).then(
        (id) => {
          avisos.sucesso(`Guardei a entrada nº ${id} para você terminar depois.`);
        },
        (erro: unknown) => {
          avisos.erro(`A entrada não foi guardada. ${mensagemDoErro(erro)}`);
        },
      );
    },
    [avisos],
  );

  const mudarBlocos = (f: (antes: Bloco[]) => Bloco[]) => {
    setMexeu(true);
    setParcelasEditadas(null);
    setBlocos(f);
  };
  const mudarBloco = (id: number, parte: Partial<Bloco>) => {
    mudarBlocos((lista) => lista.map((b) => (b.produto.id === id ? { ...b, ...parte } : b)));
  };
  const acrescentar = async (produtoId: number, somarEm: string | null) => {
    const produto = blocos.find((b) => b.produto.id === produtoId)?.produto ?? (await chamar('estoque.produtos.ler', { id: produtoId }));
    mudarBlocos((lista) => {
      const base = lista.some((b) => b.produto.id === produtoId)
        ? lista
        : [...lista, { produto, custo: produto.custoCentavos, custosPorPeca: {}, quantidades: {} }];
      if (somarEm === null) return base;
      return base.map((b) =>
        b.produto.id === produtoId ? { ...b, quantidades: { ...b.quantidades, [somarEm]: (b.quantidades[somarEm] ?? 0) + 1 } } : b,
      );
    });
    if (somarEm === null) {
      setTimeout(() => {
        document.querySelector<HTMLInputElement>(`[data-produto="${produtoId}"] .grade input`)?.focus();
      }, 50);
    }
  };

  const lerCodigo = useFilaDeLeitura(async (codigo) => {
    const peca = await chamar('comum.pecas.porCodigo', { codigo });
    if (peca) {
      await acrescentar(peca.produtoId, celula(peca));
      return null;
    }
    // Referência só de números também é digitada aqui.
    const [achado, outro] = (await chamar('estoque.produtos.listar', { texto: codigo })).filter((p) => p.referencia === codigo);
    if (!achado) return codigoDesconhecido(codigo);
    if (outro) return codigoRepetido(codigo);
    await acrescentar(achado.id, null);
    return null;
  });

  const guardar = async () => {
    if (encerrada.current) return;
    encerrar(true);
    try {
      const id = await chamar('estoque.entradas.guardarRascunho', dados);
      avisos.sucesso(`Entrada nº ${id} guardada. Ela fica no alto da lista até você terminar.`);
      void navegar('/estoque/entradas');
    } catch (erro) {
      encerrar(false);
      avisos.erro(erro);
    }
  };
  const apagar = async (id: number) => {
    const sim = await confirmar({
      titulo: 'Apagar esta entrada?',
      mensagem: 'O que você digitou será perdido. O estoque não muda.',
      confirmar: 'Apagar',
      perigo: true,
    });
    if (!sim || encerrada.current) return;
    encerrar(true);
    try {
      await chamar('estoque.entradas.apagarRascunho', { id });
      avisos.sucesso('Entrada apagada.');
      void navegar('/estoque/entradas');
    } catch (erro) {
      encerrar(false);
      avisos.erro(erro);
    }
  };
  const concluir = async () => {
    const semCusto = itens.filter((i) => i.custoCentavos === 0).length;
    if (itens.length > 0) {
      const sim = await confirmar({
        titulo: 'Concluir a entrada?',
        mensagem: (
          <>
            <p>
              Entram <b>{pecas(quantidadeTotal)}</b> no estoque. Total da compra: <b>{formatarDinheiro(total)}</b>.
            </p>
            {comContas && <p>Serão criadas {parcelas.length === 1 ? '1 conta' : `${parcelas.length} contas`} a pagar.</p>}
            {semCusto > 0 && <p className="estoque-atencao">Atenção: tem peça com custo zero. O lucro dela vai aparecer errado.</p>}
          </>
        ),
        confirmar: 'Concluir entrada',
      });
      if (!sim) return;
    }
    if (encerrada.current) return;
    encerrar(true);
    let id: number;
    try {
      id = await chamar('estoque.entradas.concluir', { ...dados, parcelas: comContas ? parcelas : [] });
    } catch (erro) {
      encerrar(false);
      throw erro;
    }
    avisos.sucesso(`Entrada nº ${id} concluída: ${pecas(quantidadeTotal)} no estoque.`);
    const etiquetas = await confirmar({
      titulo: 'Fazer as etiquetas agora?',
      mensagem: `Uma etiqueta para cada uma das ${pecas(quantidadeTotal)} que chegaram. Você ainda pode mudar as quantidades.`,
      confirmar: 'Fazer etiquetas',
      cancelar: 'Agora não',
    });
    void navegar(etiquetas ? `/estoque/etiquetas?entrada=${id}` : `/estoque/entradas/${id}`);
  };

  return (
    <Pagina
      titulo={rascunho ? `Entrada nº ${rascunho.id} (para terminar)` : 'Nova entrada de mercadoria'}
      acoes={
        <>
          {rascunho && (
            <Botao disabled={ocupado} onClick={() => void apagar(rascunho.id)}>
              Apagar
            </Botao>
          )}
          <Botao onClick={() => void guardar()} disabled={ocupado || itens.length === 0}>
            Guardar para terminar depois
          </Botao>
        </>
      }
    >
      <Formulario aoSalvar={concluir} textoSalvar="Concluir entrada">
        <Grupo titulo="Compra">
          <div className="campos-lado-a-lado">
            <SelecaoComNovo
              rotulo="Fornecedor"
              nome="fornecedorId"
              vazio="Sem fornecedor"
              tituloNovo="Novo fornecedor"
              opcoes={paraEscolher(opcoes.dados?.fornecedores, cabecalho.fornecedorId)}
              valor={cabecalho.fornecedorId}
              aoMudar={(v) => {
                mudar('fornecedorId', v);
              }}
              criar={async (nome) => {
                const id = await chamar('estoque.fornecedores.salvar', { nome });
                opcoes.recarregar();
                return id;
              }}
            />
            <CampoTexto
              rotulo="Número da nota (se tiver)"
              nome="numeroDocumento"
              valor={cabecalho.numeroDocumento}
              aoMudar={(v) => {
                mudar('numeroDocumento', v);
              }}
            />
            <CampoData
              rotulo="Data da chegada"
              nome="data"
              valor={cabecalho.data}
              aoMudar={(v) => {
                mudar('data', v);
              }}
            />
          </div>
        </Grupo>

        <Grupo titulo="Peças que chegaram" nome="itens">
          <div className="estoque-bloco-topo">
            <div style={{ flex: '1 1 22rem' }}>
              <CampoBusca<Achado>
                rotulo="Procurar produto"
                dica="Digite o nome ou passe o leitor"
                ajuda="Com o leitor, cada passada soma 1 peça."
                buscar={async (texto) => {
                  const peca = await chamar('comum.pecas.porCodigo', { codigo: texto });
                  if (peca) return [{ tipo: 'peca', peca }];
                  const produtos = await chamar('estoque.produtos.listar', { texto });
                  return produtos.slice(0, 20).map((produto) => ({ tipo: 'produto', produto }));
                }}
                chave={(a) => (a.tipo === 'peca' ? `v${a.peca.variacaoId}` : `p${a.produto.id}`)}
                mostrar={(a) =>
                  a.tipo === 'peca' ? (
                    <span>{a.peca.descricao}</span>
                  ) : (
                    <>
                      <span>{a.produto.nome}</span>
                      <span className="secundario">{a.produto.referencia ?? a.produto.marca ?? ''}</span>
                    </>
                  )
                }
                aoEscolher={(a) => {
                  const feito = a.tipo === 'peca' ? acrescentar(a.peca.produtoId, celula(a.peca)) : acrescentar(a.produto.id, null);
                  feito.catch(avisos.erro);
                }}
                aoLerCodigo={lerCodigo}
              />
            </div>
            <Botao
              onClick={() => {
                setCadastrando(true);
              }}
            >
              Cadastrar produto novo
            </Botao>
          </div>
          {blocos.map((b) => (
            <BlocoProduto
              key={b.produto.id}
              bloco={b}
              aoMudar={(parte) => {
                mudarBloco(b.produto.id, parte);
              }}
              aoTirar={() => {
                mudarBlocos((lista) => lista.filter((x) => x.produto.id !== b.produto.id));
              }}
            />
          ))}
          {blocos.length === 0 && <p className="secundario">Nenhum produto ainda. Procure acima ou cadastre um novo.</p>}
        </Grupo>

        <Grupo titulo="Valores">
          <div className="campos-lado-a-lado">
            <CampoDinheiro
              rotulo="Frete"
              nome="freteCentavos"
              valor={cabecalho.freteCentavos}
              aoMudar={(v) => {
                mudar('freteCentavos', v ?? 0);
                setParcelasEditadas(null);
              }}
            />
            <CampoDinheiro
              rotulo="Desconto da compra"
              nome="descontoCentavos"
              valor={cabecalho.descontoCentavos}
              aoMudar={(v) => {
                mudar('descontoCentavos', v ?? 0);
                setParcelasEditadas(null);
              }}
            />
          </div>
          <div className="estoque-totais" role="status">
            <span>
              Chegaram: <b>{pecas(quantidadeTotal)}</b>
            </span>
            <span>
              Total da compra: <b>{formatarDinheiro(total)}</b>
            </span>
          </div>
        </Grupo>

        <Grupo titulo="Pagamento ao fornecedor" nome="parcelas">
          <CampoCaixa rotulo="Criar as contas a pagar desta compra" marcado={comContas} aoMudar={setComContas} />
          {comContas && (
            <>
              <div className="campos-lado-a-lado">
                <CampoNumero
                  rotulo="Em quantas vezes"
                  valor={quantasParcelas}
                  aoMudar={(v) => {
                    setQuantasParcelas(v === null ? null : Math.min(MAXIMO_PARCELAS, v));
                    setParcelasEditadas(null);
                  }}
                />
                <CampoData
                  rotulo="Primeiro vencimento"
                  valor={primeiroVencimento}
                  aoMudar={(v) => {
                    setPrimeiroVencimento(v);
                    setParcelasEditadas(null);
                  }}
                />
              </div>
              <div className="tabela-rolagem">
                <table className="tabela estoque-sem-rotulo" aria-label="Parcelas">
                  <thead>
                    <tr>
                      <th scope="col">Parcela</th>
                      <th scope="col">Vencimento</th>
                      <th scope="col">Valor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parcelas.map((p, i) => {
                      const mudarParcela = (parte: Partial<ParcelaCompra>) => {
                        setParcelasEditadas(parcelas.map((x, j) => (j === i ? { ...x, ...parte } : x)));
                      };
                      return (
                        <tr key={i}>
                          <th scope="row">{i + 1}</th>
                          <td>
                            <CampoData
                              rotulo={`Vencimento da parcela ${i + 1}`}
                              nome={`parcelas.${i}.vencimento`}
                              valor={p.vencimento}
                              aoMudar={(vencimento) => {
                                mudarParcela({ vencimento });
                              }}
                            />
                          </td>
                          <td>
                            <CampoDinheiro
                              rotulo={`Valor da parcela ${i + 1}`}
                              nome={`parcelas.${i}.valorCentavos`}
                              valor={p.valorCentavos}
                              aoMudar={(v) => {
                                mudarParcela({ valorCentavos: v ?? 0 });
                              }}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {somaParcelas !== total && (
                <p className="estoque-erro">
                  As parcelas somam {formatarDinheiro(somaParcelas)}. Precisam somar {formatarDinheiro(total)}.
                </p>
              )}
            </>
          )}
        </Grupo>
        <CampoTextoLongo
          rotulo="Observação"
          nome="observacao"
          valor={cabecalho.observacao}
          aoMudar={(v) => {
            mudar('observacao', v);
          }}
        />
      </Formulario>
      {cadastrando && opcoes.dados && (
        <Sobreposto>
          <Dialogo
            largo
            titulo="Cadastrar produto novo"
            aoFechar={() => {
              setCadastrando(false);
            }}
          >
            <FormularioProduto
              produto={null}
              opcoes={opcoes.dados}
              aoRecarregarOpcoes={opcoes.recarregar}
              aoCancelar={() => {
                setCadastrando(false);
              }}
              aoSalvar={(id, nome) => {
                setCadastrando(false);
                avisos.sucesso(`"${nome}" cadastrado. Agora digite quantas peças chegaram.`);
                acrescentar(id, null).catch(avisos.erro);
              }}
            />
          </Dialogo>
        </Sobreposto>
      )}
    </Pagina>
  );
}

function BlocoProduto({ bloco, aoMudar, aoTirar }: { bloco: Bloco; aoMudar: (parte: Partial<Bloco>) => void; aoTirar: () => void }) {
  const { produto, custo, quantidades } = bloco;
  const opcoes = useConsulta('estoque.opcoes.listar');
  const ativas = produto.variacoes.filter((v) => v.ativo || (quantidades[celula(v)] ?? 0) > 0);
  const porCelula = new Map(ativas.map((v) => [celula(v), v]));
  const cores = [...new Map(ativas.map((v) => [v.corId, { id: v.corId, nome: v.corNome, hex: v.corHex }])).values()];
  const tamanhos = (opcoes.dados?.tamanhos ?? []).filter((t) => ativas.some((v) => v.tamanhoId === t.id));
  const preco = produto.precoPromocionalCentavos ?? produto.precoCentavos;
  const margem = custo === null || custo === 0 ? null : margemSobreVenda(custo, preco);
  const custosDiferentes = Object.keys(bloco.custosPorPeca).length > 0;
  return (
    <div className="cartao" data-produto={produto.id}>
      <div className="estoque-bloco-topo">
        <h2>{produto.nome}</h2>
        <CampoDinheiro
          rotulo="Custo de cada peça"
          valor={custo}
          aoMudar={(v) => {
            aoMudar({ custo: v, custosPorPeca: {} });
          }}
        />
        <Botao tipo="discreto" aria-label={`Tirar ${produto.nome} da entrada`} onClick={aoTirar}>
          Tirar
        </Botao>
      </div>
      {custosDiferentes && <p className="estoque-atencao">Esta grade tem custos diferentes. Se digitar um custo, ele vale para todas.</p>}
      <SeletorGrade
        rotulo={`Quantidade que chegou de ${produto.nome}`}
        cores={cores}
        tamanhos={tamanhos}
        valores={quantidades}
        aoMudar={(v) => {
          aoMudar({ quantidades: v });
        }}
        existe={(c, t) => porCelula.has(chaveGrade(c, t))}
        detalhe={(c, t) => `tem ${porCelula.get(chaveGrade(c, t))?.disponivel ?? 0}`}
      />
      <p className={margem !== null && margem <= 0 ? 'estoque-erro' : 'secundario'}>
        Vende por {formatarDinheiro(preco)}.{' '}
        {custo === 0 && 'Digite o custo para ver o lucro.'}
        {margem !== null && (margem > 0 ? `Da venda, ${formatarPontosInteiros(margem)} é lucro.` : 'Com este custo não sobra lucro: reveja o preço.')}
      </p>
    </div>
  );
}
