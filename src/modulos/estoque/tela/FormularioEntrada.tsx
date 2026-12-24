import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router';
import { paraDia, somarMeses } from '../../../compartilhado/datas';
import { dividirEmParcelas, formatarDinheiro } from '../../../compartilhado/dinheiro';
import {
  AcoesDoFormulario,
  Botao,
  CampoBusca,
  CampoCaixa,
  CampoData,
  CampoDinheiro,
  CampoNumero,
  CampoTexto,
  CampoTextoLongo,
  ComPapel,
  Dados,
  Dialogo,
  EstadoVazio,
  Formulario,
  irAoValorInvalido,
  Icone,
  Miniatura,
  Pagina,
  Papel,
  Recolhido,
  SeletorGrade,
  TotalDoPapel,
  chaveGrade,
  codigoDesconhecido,
  codigoRepetido,
  useAvisos,
  useConfirmar,
  useFilaDeLeitura,
  type ValoresGrade,
} from '../../../tela/componentes';
import { focarLeitor, useLeitorNaTela } from '../../../tela/leitor';
import { useLeitorNaQuantidade } from '../../../tela/leitor-na-quantidade';
import { chamar, mensagemDoErro, useConsulta } from '../../../tela/ponte';
import type { Peca } from '../../comum/contrato';
import { formatarPontosInteiros, margemSobreVenda } from '../calculos';
import type { EntradaCompleta, EntradaParaSalvar, ParcelaCompra, ProdutoCompleto, ProdutoLinha } from '../contrato';
import { Grupo, paraEscolher, pecas, SelecaoComNovo, Sobreposto, Voltar } from './comum';
import { MAXIMO_POR_PECA } from './ler-peca';
import { FormularioProduto } from './FormularioProduto';

/** Um produto na entrada: um custo e a grade com o que chegou. */
interface Bloco {
  produto: ProdutoCompleto;
  custo: number | null;
  /** Do rascunho antigo, se a grade tinha custos diferentes: vale até a pessoa digitar outro. */
  custosPorPeca: Record<number, number>;
  quantidades: ValoresGrade;
  /** Preenchido e fechado, vira uma linha: a tela fica com o produto que está sendo digitado. */
  aberto: boolean;
}
type Achado = { tipo: 'peca'; peca: Peca } | { tipo: 'produto'; produto: ProdutoLinha };

const celula = (v: { corId: number; tamanhoId: number }) => chaveGrade(v.corId, v.tamanhoId);
const MAXIMO_PARCELAS = 60;
const nomeDoCusto = (produtoId: number) => `custo:${produtoId}`;
const temPeca = (b: Bloco) => Object.values(b.quantidades).some((q) => q > 0);

/** Nome dos campos com um texto que não é valor, para o aviso de quem saiu da tela sem acertar. */
function camposSemValor(formulario: Element | null | undefined): string[] {
  return [...(formulario?.querySelectorAll<HTMLInputElement>('input[data-invalido]') ?? [])].map((campo) => {
    const produto = campo.closest('[data-produto]')?.querySelector('h2')?.textContent;
    return `${(campo.labels?.[0]?.textContent ?? '').toLowerCase()}${produto ? ` (${produto})` : ''}`;
  });
}

function itensDosBlocos(blocos: Bloco[]) {
  return blocos.flatMap((b) =>
    b.produto.variacoes.flatMap((v) => {
      const quantidade = b.quantidades[celula(v)] ?? 0;
      return quantidade > 0 ? [{ variacaoId: v.id, quantidade, custoCentavos: b.custosPorPeca[v.id] ?? b.custo ?? 0 }] : [];
    }),
  );
}

export function FormularioEntrada({
  rascunho,
  produtoInicial,
  aoConcluir,
}: {
  rascunho: EntradaCompleta | null;
  produtoInicial: number | null;
  /** Entrada que já tinha número: o endereço não muda ao concluir, e quem abriu precisa ler de novo. */
  aoConcluir?: () => void;
}) {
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
      aberto: carregados.length <= 2,
    };
  });
  return <Editar rascunho={rascunho} blocosIniciais={blocos} aoConcluir={aoConcluir} />;
}

function Editar({
  rascunho,
  blocosIniciais,
  aoConcluir,
}: {
  rascunho: EntradaCompleta | null;
  blocosIniciais: Bloco[];
  aoConcluir: (() => void) | undefined;
}) {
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
  const contas = rascunho?.contasGuardadas ?? null;
  const [comContas, setComContas] = useState(contas !== null);
  const [quantasParcelas, setQuantasParcelas] = useState<number | null>(contas?.vezes ?? 1);
  const [primeiroVencimento, setPrimeiroVencimento] = useState(() => contas?.primeiroVencimento ?? somarMeses(hoje, 1));
  /** null = divididas pelo programa. */
  const [parcelasEditadas, setParcelasEditadas] = useState<ParcelaCompra[] | null>(contas?.parcelas ?? null);
  /** Falso depois que o total muda: as datas acima ficam e só os valores são divididos de novo. */
  const [valoresEditados, setValoresEditados] = useState(true);
  const [cadastrando, setCadastrando] = useState(false);
  const [mexeu, setMexeu] = useState(false);

  const mudar = <K extends keyof typeof cabecalho>(chave: K, valor: (typeof cabecalho)[K]) => {
    setMexeu(true);
    setCabecalho((c) => ({ ...c, [chave]: valor }));
  };
  const itens = itensDosBlocos(blocos);
  const quantidadeTotal = itens.reduce((s, i) => s + i.quantidade, 0);
  const totalPecas = itens.reduce((s, i) => s + i.quantidade * i.custoCentavos, 0);
  const total = totalPecas + cabecalho.freteCentavos - cabecalho.descontoCentavos;
  const numeroParcelas = Math.min(MAXIMO_PARCELAS, Math.max(1, quantasParcelas ?? 1));
  const parcelas =
    parcelasEditadas && valoresEditados
      ? parcelasEditadas
      : dividirEmParcelas(Math.max(0, total), parcelasEditadas?.length ?? numeroParcelas).map((valorCentavos, i) => ({
          vencimento: parcelasEditadas?.[i]?.vencimento ?? somarMeses(primeiroVencimento || hoje, i),
          valorCentavos,
        }));
  const dados: EntradaParaSalvar = {
    ...cabecalho,
    id: rascunho?.id ?? null,
    itens,
    contas: comContas ? { vezes: numeroParcelas, primeiroVencimento, parcelas: parcelasEditadas && parcelas } : null,
  };
  const somaParcelas = parcelas.reduce((s, p) => s + p.valorCentavos, 0);

  const busca = useLeitorNaTela<HTMLDivElement>();
  // Saiu da tela sem concluir nem guardar: guarda sozinho, para ninguém perder meia hora de digitação.
  const aoSair = useRef<{ dados: EntradaParaSalvar; semValor: string[] } | null>(null);
  /** Já está sendo gravada ou apagada: não grava de novo, nem no segundo clique nem ao sair da tela. */
  const encerrada = useRef(false);
  const [ocupado, setOcupado] = useState(false);
  const encerrar = (sim: boolean) => {
    encerrada.current = sim;
    setOcupado(sim);
  };
  useEffect(() => {
    aoSair.current = mexeu && dados.itens.length > 0 ? { dados, semValor: camposSemValor(busca.current?.closest('form')) } : null;
  });
  useEffect(
    () => () => {
      const pendente = aoSair.current;
      if (!pendente || encerrada.current) return;
      chamar('estoque.entradas.guardarRascunho', pendente.dados).then(
        (id) => {
          const guardei = `Guardei a entrada nº ${id} para você terminar depois.`;
          // Com campo sem valor, o aviso fica na tela até a pessoa fechar.
          if (pendente.semValor.length === 0) avisos.sucesso(guardei);
          else avisos.erro([guardei, ...pendente.semValor.map((c) => `O ${c} não foi guardado: o valor digitado não era válido.`)].join(' '));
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
    setValoresEditados(false);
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
        : [
            ...lista.map((b) => (temPeca(b) ? { ...b, aberto: false } : b)),
            { produto, custo: produto.custoCentavos, custosPorPeca: {}, quantidades: {}, aberto: true },
          ];
      if (somarEm === null) return base.map((b) => (b.produto.id === produtoId ? { ...b, aberto: true } : b));
      return base.map((b) =>
        b.produto.id === produtoId ? { ...b, quantidades: { ...b.quantidades, [somarEm]: (b.quantidades[somarEm] ?? 0) + 1 } } : b,
      );
    });
    if (somarEm === null) {
      setTimeout(() => {
        const onde = produto.custoCentavos > 0 ? '.grade input' : 'input';
        document.querySelector<HTMLInputElement>(`[data-produto="${produtoId}"] ${onde}`)?.focus();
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

  useLeitorNaQuantidade((codigo) => {
    focarLeitor(busca);
    lerCodigo(codigo);
  });

  /** Volta para a lista só depois de guardar. Se o programa recusar, a tela fica, com tudo o que foi digitado. */
  const guardar = async () => {
    if (encerrada.current) return;
    // Guardar não passa pelo Formulario.
    const invalido = irAoValorInvalido(busca.current?.closest('form'));
    if (invalido) {
      avisos.erro(`A entrada não foi guardada. Em "${invalido.labels?.[0]?.textContent ?? ''}", digite um valor como 19,90.`);
      return;
    }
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
  const voltar = async () => {
    if (mexeu && itens.length > 0) await guardar();
    else void navegar('/estoque/entradas');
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
    if (!etiquetas && aoConcluir) aoConcluir();
    else void navegar(etiquetas ? `/estoque/etiquetas?entrada=${id}` : `/estoque/entradas/${id}`);
  };

  return (
    <Pagina
      titulo={rascunho ? `Entrada nº ${rascunho.id} (para terminar)` : 'Nova entrada de mercadoria'}
      acoes={
        <>
          <Voltar aoVoltar={() => void voltar()} />
          {rascunho && (
            <Botao tipo="discreto" disabled={ocupado} onClick={() => void apagar(rascunho.id)}>
              Apagar
            </Botao>
          )}
        </>
      }
    >
      <Formulario aoSalvar={concluir} textoSalvar="Concluir entrada" acoesNoPapel>
        <ComPapel
          papel={
            <Papel
              rotulo="Conta da compra"
              pe={
                <>
                  <TotalDoPapel rotulo="Total da compra">{formatarDinheiro(total)}</TotalDoPapel>
                  <AcoesDoFormulario>
                    <Botao onClick={() => void guardar()} disabled={ocupado || itens.length === 0}>
                      Guardar para terminar depois
                    </Botao>
                  </AcoesDoFormulario>
                </>
              }
            >
              <div role="status">
                <Dados
                  itens={[
                    ['Chegaram', <b key="pecas">{pecas(quantidadeTotal)}</b>],
                    ['Valor das peças', formatarDinheiro(totalPecas)],
                  ]}
                />
              </div>
              <div className="estoque-conta-campos">
                <CampoDinheiro
                  rotulo="Frete"
                  nome="freteCentavos"
                  valor={cabecalho.freteCentavos}
                  aoMudar={(v) => {
                    mudar('freteCentavos', v ?? 0);
                    setValoresEditados(false);
                  }}
                />
                <CampoDinheiro
                  rotulo="Desconto da compra"
                  nome="descontoCentavos"
                  valor={cabecalho.descontoCentavos}
                  aoMudar={(v) => {
                    mudar('descontoCentavos', v ?? 0);
                    setValoresEditados(false);
                  }}
                />
              </div>
              <Grupo titulo="Pagamento ao fornecedor" nome="parcelas">
                <CampoCaixa
                  rotulo="Criar as contas a pagar desta compra"
                  marcado={comContas}
                  aoMudar={(sim) => {
                    setMexeu(true);
                    setComContas(sim);
                  }}
                />
                {comContas && (
                  <>
                    <div className="estoque-vezes">
                      <CampoNumero
                        rotulo="Em quantas vezes"
                        valor={quantasParcelas}
                        aoMudar={(v) => {
                          setMexeu(true);
                          setQuantasParcelas(v === null ? null : Math.min(MAXIMO_PARCELAS, v));
                          setParcelasEditadas(null);
                        }}
                      />
                      <CampoData
                        rotulo="Primeiro vencimento"
                        valor={primeiroVencimento}
                        aoMudar={(v) => {
                          setMexeu(true);
                          setPrimeiroVencimento(v);
                          setParcelasEditadas(null);
                        }}
                      />
                    </div>
                    <ol className="estoque-parcelas" aria-label="Parcelas">
                      {parcelas.map((p, i) => {
                        const mudarParcela = (parte: Partial<ParcelaCompra>) => {
                          setMexeu(true);
                          if (parte.valorCentavos !== undefined) setValoresEditados(true);
                          setParcelasEditadas(parcelas.map((x, j) => (j === i ? { ...x, ...parte } : x)));
                        };
                        return (
                          <li key={i} className="estoque-sem-rotulo">
                            <span aria-hidden="true">{i + 1}ª</span>
                            <CampoData
                              rotulo={`Vencimento da parcela ${i + 1}`}
                              nome={`parcelas.${i}.vencimento`}
                              valor={p.vencimento}
                              aoMudar={(vencimento) => {
                                mudarParcela({ vencimento });
                              }}
                            />
                            <CampoDinheiro
                              rotulo={`Valor da parcela ${i + 1}`}
                              nome={`parcelas.${i}.valorCentavos`}
                              valor={p.valorCentavos}
                              aoMudar={(v) => {
                                mudarParcela({ valorCentavos: v ?? 0 });
                              }}
                            />
                          </li>
                        );
                      })}
                    </ol>
                    {somaParcelas !== total && (
                      <p className="estoque-erro">
                        As parcelas somam {formatarDinheiro(somaParcelas)}. Precisam somar {formatarDinheiro(total)}.
                      </p>
                    )}
                  </>
                )}
              </Grupo>
              <Recolhido titulo="Observação" resumo={cabecalho.observacao} aberto={Boolean(rascunho?.observacao)}>
                <CampoTextoLongo
                  rotulo="Observação"
                  nome="observacao"
                  valor={cabecalho.observacao}
                  aoMudar={(v) => {
                    mudar('observacao', v);
                  }}
                />
              </Recolhido>
            </Papel>
          }
        >
          <div className="estoque-compra" role="group" aria-label="Compra">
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

          <Grupo titulo="Peças que chegaram" nome="itens">
            <div className="estoque-procura" ref={busca}>
              <CampoBusca<Achado>
                rotulo="Procurar produto"
                dica="Digite ou passe o leitor"
                buscar={async (texto) => {
                  const peca = await chamar('comum.pecas.porCodigo', { codigo: texto });
                  if (peca) return [{ tipo: 'peca', peca }];
                  const produtos = await chamar('estoque.produtos.listar', { texto, limite: 20 });
                  return produtos.map((produto) => ({ tipo: 'produto', produto }));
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
              <Botao
                onClick={() => {
                  setCadastrando(true);
                }}
              >
                <Icone nome="mais" tamanho={18} /> Cadastrar produto novo
              </Botao>
            </div>
            {blocos.map((b) => (
              <BlocoProduto
                key={b.produto.id}
                bloco={b}
                aoMudar={(parte) => {
                  mudarBloco(b.produto.id, parte);
                }}
                aoAbrir={(aberto) => {
                  setBlocos((lista) => lista.map((x) => (x.produto.id === b.produto.id && x.aberto !== aberto ? { ...x, aberto } : x)));
                }}
                aoTirar={() => {
                  mudarBlocos((lista) => lista.filter((x) => x.produto.id !== b.produto.id));
                }}
              />
            ))}
            {blocos.length === 0 && (
              <EstadoVazio titulo="Nenhum produto ainda.">Procure acima pelo nome ou passe o leitor: cada passada soma 1 peça.</EstadoVazio>
            )}
          </Grupo>
        </ComPapel>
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
              onde="janela"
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

/** Enter anda pelos campos do produto e, no fim, volta para a busca: dá para lançar a compra inteira sem o mouse. */
function andarComEnter(e: KeyboardEvent<HTMLElement>): void {
  if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return;
  e.preventDefault();
  const campos = [...e.currentTarget.querySelectorAll<HTMLInputElement>('input:not(:disabled)')];
  const proximo = campos[campos.indexOf(e.target) + 1] ?? document.querySelector<HTMLInputElement>('.estoque-procura input');
  proximo?.focus();
}

function BlocoProduto({
  bloco,
  aoMudar,
  aoAbrir,
  aoTirar,
}: {
  bloco: Bloco;
  aoMudar: (parte: Partial<Bloco>) => void;
  aoAbrir: (aberto: boolean) => void;
  aoTirar: () => void;
}) {
  const { produto, custo, quantidades } = bloco;
  const opcoes = useConsulta('estoque.opcoes.listar');
  const ativas = produto.variacoes.filter((v) => v.ativo || (quantidades[celula(v)] ?? 0) > 0);
  const porCelula = new Map(ativas.map((v) => [celula(v), v]));
  const cores = [...new Map(ativas.map((v) => [v.corId, { id: v.corId, nome: v.corNome, hex: v.corHex }])).values()];
  const tamanhos = (opcoes.dados?.tamanhos ?? []).filter((t) => ativas.some((v) => v.tamanhoId === t.id));
  const preco = produto.precoPromocionalCentavos ?? produto.precoCentavos;
  const margem = custo === null || custo === 0 ? null : margemSobreVenda(custo, preco);
  const custosDiferentes = Object.keys(bloco.custosPorPeca).length > 0;
  const itens = itensDosBlocos([bloco]);
  const quantas = itens.reduce((s, i) => s + i.quantidade, 0);
  const valor = itens.reduce((s, i) => s + i.quantidade * i.custoCentavos, 0);
  return (
    <details
      className="estoque-bloco"
      data-produto={produto.id}
      open={bloco.aberto}
      onToggle={(e) => {
        aoAbrir(e.currentTarget.open);
      }}
    >
      <summary>
        <Miniatura nome={produto.nome} foto={produto.foto} corHex={cores[0]?.hex} lado={40} />
        <span className="estoque-bloco-nome">
          <h2>{produto.nome}</h2>
          <small className="secundario">
            {produto.referencia && `${produto.referencia} · `}vende por {formatarDinheiro(preco)}
          </small>
        </span>
        <span className="estoque-bloco-total">
          <b>{pecas(quantas)}</b>
          {quantas > 0 && (
            <small className={valor === 0 ? 'estoque-atencao' : 'secundario'}>{valor === 0 ? 'falta o custo' : formatarDinheiro(valor)}</small>
          )}
        </span>
        <Icone nome="baixo" tamanho={20} className="estoque-bloco-seta" />
      </summary>
      <div className="estoque-bloco-dentro" onKeyDown={andarComEnter}>
        <div className="estoque-bloco-topo">
          <CampoDinheiro
            rotulo="Custo de cada peça"
            nome={nomeDoCusto(produto.id)}
            valor={custo}
            aoMudar={(v) => {
              aoMudar({ custo: v, custosPorPeca: {} });
            }}
          />
          <p className={custosDiferentes ? 'estoque-atencao' : margem !== null && margem <= 0 ? 'estoque-erro' : 'secundario'}>
            {custosDiferentes
              ? 'Esta grade tem custos diferentes. Se digitar um custo, ele vale para todas.'
              : margem === null
                ? 'Digite o custo para ver o lucro.'
                : margem > 0
                  ? `Da venda, ${formatarPontosInteiros(margem)} é lucro.`
                  : 'Com este custo não sobra lucro: reveja o preço.'}
          </p>
          <Botao tipo="discreto" aria-label={`Tirar ${produto.nome} da entrada`} onClick={aoTirar}>
            Tirar
          </Botao>
        </div>
        <SeletorGrade
          rotulo={`Quantidade que chegou de ${produto.nome}`}
          cores={cores}
          tamanhos={tamanhos}
          valores={quantidades}
          aoMudar={(v) => {
            if (Object.entries(v).some(([c, q]) => q > Math.max(MAXIMO_POR_PECA, quantidades[c] ?? 0))) return;
            aoMudar({ quantidades: v });
          }}
          existe={(c, t) => porCelula.has(chaveGrade(c, t))}
          detalhe={(c, t) => {
            const tem = porCelula.get(chaveGrade(c, t))?.disponivel ?? 0;
            return tem > 0 ? `tem ${tem}` : null;
          }}
        />
      </div>
    </details>
  );
}
