import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { formatarDia } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import {
  AvisoFixo,
  Botao,
  BuscaCliente,
  CampoSelecao,
  CampoTexto,
  EstadoVazio,
  Icone,
  Miniatura,
  Pagina,
  useAvisos,
  useConfirmar,
} from '../../../tela/componentes';
import { useFicha } from '../../../tela/fichas';
import { chamar, ErroOperacao, useConsulta } from '../../../tela/ponte';
import { totalizar } from '../calculo';
import { BotoesImprimir, BuscaBalcao, DialogoAbrirCaixa, DialogoDesconto, DialogoGrade, useEnviar, useLeitor } from './comum';
import { DialogoPagamento, type Recebimento } from './DialogoPagamento';
import { DialogoCliente } from './FormularioCliente';
import {
  atualizarPecas,
  definirDoModelo,
  limparRascunho,
  mudarItem,
  mudarRascunho,
  rascunhoAtual,
  somarPeca,
  tirarItem,
  useRascunho,
  type ItemRascunho,
} from './guardado';

type Janela =
  | { tipo: 'pagamento' | 'desconto' | 'caixa' | 'cliente' }
  | { tipo: 'grade'; produtoId: number }
  | { tipo: 'desconto_item'; variacaoId: number };

const focar = (seletor: string) => {
  // Depois de a janela por cima fechar e devolver o foco.
  setTimeout(() => {
    const alvo = document.querySelector<HTMLElement>(seletor);
    alvo?.focus();
  }, 0);
};
const focarBusca = () => {
  focar('.vendas-busca input');
};

export function TelaVender() {
  const venda = useRascunho();
  const caixa = useConsulta('vendas.caixa.situacao');
  const vendedores = useConsulta('comum.vendedores.listar');
  const [janela, setJanela] = useState<Janela | null>(null);
  const [erroVendedor, setErroVendedor] = useState<string | null>(null);
  const avisos = useAvisos();
  const confirmar = useConfirmar();
  const enviar = useEnviar();
  const navegar = useNavigate();
  const abrirGrade = (produtoId: number) => {
    setJanela({ tipo: 'grade', produtoId });
  };
  const lerCodigo = useLeitor(somarPeca, abrirGrade);

  const totais = totalizar(venda.itens, venda.desconto);
  const pecas = venda.itens.reduce((s, i) => s + i.quantidade, 0);
  const unico = vendedores.dados?.length === 1 ? (vendedores.dados[0]?.id ?? null) : null;
  // Vendedor guardado que foi desativado não vale mais.
  const vendedorId = vendedores.dados?.some((v) => v.id === venda.vendedorId) ? venda.vendedorId : unico;

  /** Traz preço, saldo e situação do cliente de agora: a venda pode estar parada na tela há horas. */
  const conferir = useCallback(async () => {
    const { itens, cliente } = rascunhoAtual();
    if (itens.length > 0) {
      const mudaram = atualizarPecas(await chamar('vendas.pecas.conferir', { variacaoIds: itens.map((i) => i.variacaoId) }));
      if (mudaram.length > 0) avisos.erro(`O preço mudou no cadastro: ${mudaram.join(', ')}. Confira o total.`);
    }
    if (cliente) {
      const achado = await chamar('vendas.clientes.obter', { id: cliente.id }).catch((erro: unknown) => {
        // Não existe mais (cópia restaurada). Qualquer outra falha não pode tirar o cliente da venda.
        if (erro instanceof ErroOperacao && erro.codigo === 'nao_encontrado') return null;
        throw erro;
      });
      // A pessoa pode ter trocado de cliente enquanto a resposta não vinha.
      if (rascunhoAtual().cliente?.id !== cliente.id) return;
      if (achado?.ativo) {
        const { id, nome, telefone, dividaCentavos, creditoCentavos } = achado;
        mudarRascunho(() => ({ cliente: { id, nome, telefone, dividaCentavos, creditoCentavos } }));
      } else {
        mudarRascunho(() => ({ cliente: null }));
        avisos.erro(`${cliente.nome} saiu desta venda, porque o cadastro foi ${achado ? 'desativado' : 'apagado'}. Escolha o cliente de novo.`);
      }
    }
  }, [avisos]);
  useEffect(() => {
    // A venda fica como estava: a gravação confere tudo de novo.
    conferir().catch(() => {
      avisos.erro('Não deu para conferir os preços e o cliente desta venda. Confira antes de receber.');
    });
  }, [conferir, avisos]);

  const fechar = () => {
    setJanela(null);
    focarBusca();
  };
  const receber = () => {
    if (venda.itens.length === 0) {
      avisos.erro('Inclua pelo menos uma peça na venda.');
      focarBusca();
    } else if (venda.itens.some((i) => i.foraDeVenda)) {
      avisos.erro('Há peça que não está mais à venda. Tire-a da lista para continuar.');
    } else if (caixa.dados && !caixa.dados.aberto) setJanela({ tipo: 'caixa' });
    else if (vendedorId === null && (vendedores.dados?.length ?? 0) > 0) {
      setErroVendedor('Escolha o vendedor.');
      focar('.vendas-vendedor select');
    } else setJanela({ tipo: 'pagamento' });
  };
  const gravar = async ({ pagamentos, fiado }: Recebimento) => {
    try {
      const feita = await enviar((confirmacoes) =>
        chamar('vendas.venda.registrar', {
          chave: venda.chave,
          clienteId: venda.cliente?.id ?? null,
          vendedorId,
          itens: venda.itens.map((i, n) => ({
            variacaoId: i.variacaoId,
            quantidade: i.quantidade,
            precoUnitarioCentavos: i.precoCentavos,
            descontoCentavos: totais.descontosItens[n] ?? 0,
          })),
          descontoCentavos: totais.descontoCentavos,
          pagamentos,
          fiado,
          observacao: venda.observacao,
          confirmacoes,
        }),
      );
      if (!feita) return;
      limparRascunho(feita.valor);
      caixa.recarregar();
      fechar();
    } catch (erro) {
      if (erro instanceof ErroOperacao && erro.codigo === 'caixa_fechado') caixa.recarregar();
      if (erro instanceof ErroOperacao && erro.campo === 'precos') await conferir();
      throw erro;
    }
  };
  const limpar = async () => {
    if (venda.itens.length === 0 && !venda.cliente) return;
    const sim = await confirmar({
      titulo: 'Limpar esta venda?',
      mensagem: 'As peças que estão na tela saem da venda. Nada foi gravado ainda.',
      confirmar: 'Limpar a venda',
      perigo: true,
    });
    if (sim) limparRascunho();
    focarBusca();
  };

  const atalho = useRef<(e: KeyboardEvent) => void>(() => undefined);
  useEffect(() => {
    atalho.current = (e) => {
      if (document.querySelector('dialog[open]')) return;
      const acoes: Record<string, () => void> = {
        F2: focarBusca,
        F3: () => {
          focar('.vendas-item-ultimo .vendas-quantidade input, .vendas-item:last-child .vendas-quantidade input');
        },
        F4: () => {
          if (venda.cliente) mudarRascunho(() => ({ cliente: null }));
          focar('.vendas-cliente input');
        },
        F6: () => {
          focar('.vendas-vendedor select');
        },
        F8: () => {
          if (venda.itens.length > 0) setJanela({ tipo: 'desconto' });
        },
        F9: receber,
      };
      const acao = acoes[e.key];
      if (acao) {
        e.preventDefault();
        acao();
        return;
      }
      // Leitor usado com o foco num botão: a leitura vai para o campo da peça.
      const alvo = e.target as HTMLElement;
      if (/^[\da-z]$/i.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey && !alvo.closest('input, select, textarea')) {
        document.querySelector<HTMLElement>('.vendas-busca input')?.focus();
      }
    };
  });
  useEffect(() => {
    const ouvir = (e: KeyboardEvent) => {
      atalho.current(e);
    };
    window.addEventListener('keydown', ouvir);
    return () => {
      window.removeEventListener('keydown', ouvir);
    };
  }, []);

  const itemDoDesconto = janela?.tipo === 'desconto_item' ? venda.itens.find((i) => i.variacaoId === janela.variacaoId) : undefined;

  return (
    <Pagina
      titulo="Vender"
      acoes={
        <Botao tipo="discreto" onClick={() => void limpar()}>
          <Icone nome="lixo" /> Limpar venda
        </Botao>
      }
    >
      {caixa.dados && !caixa.dados.aberto && (
        <AvisoFixo
          nivel="atencao"
          acao={
            <Botao
              onClick={() => {
                setJanela({ tipo: 'caixa' });
              }}
            >
              Abrir caixa
            </Botao>
          }
        >
          O caixa está fechado. Abra o caixa para vender.
        </AvisoFixo>
      )}
      {caixa.dados?.esquecido && caixa.dados.aberto && (
        <AvisoFixo nivel="atencao" acao={<Botao onClick={() => void navegar('/vendas/caixa')}>Ir para o caixa</Botao>}>
          O caixa do dia {formatarDia(caixa.dados.aberto.abertoEm)} ficou aberto. Feche-o e abra o de hoje, para as vendas não
          se misturarem.
        </AvisoFixo>
      )}
      {venda.feita && (
        <div className="vendas-feita" role="status">
          <svg className="vendas-feita-selo" width="52" height="52" viewBox="0 0 52 52" fill="none" aria-hidden="true">
            <circle cx="26" cy="26" r="24" pathLength="1" />
            <path d="M15 27l8 8 15-17" pathLength="1" />
          </svg>
          <p>
            Venda nº {venda.feita.vendaId} gravada: <strong>{formatarDinheiro(venda.feita.totalCentavos)}</strong>
          </p>
          <p className="vendas-feita-troco">
            {venda.feita.trocoCentavos > 0 ? (
              <>
                Troco: <strong>{formatarDinheiro(venda.feita.trocoCentavos)}</strong>
              </>
            ) : (
              'Sem troco'
            )}
          </p>
          <div className="acoes">
            <BotoesImprimir documento={{ tipo: 'venda', id: venda.feita.vendaId }} />
          </div>
        </div>
      )}
      <div className="vendas-balcao">
        <div className="vendas-lista">
          <div className="vendas-busca">
            <BuscaBalcao
              autoFocus
              aoEscolherPeca={somarPeca}
              aoEscolherModelo={abrirGrade}
            />
          </div>
          {venda.itens.length === 0 ? (
            <EstadoVazio titulo="Nenhuma peça na venda.">Passe o leitor na etiqueta ou digite o nome da peça.</EstadoVazio>
          ) : (
            <ListaDeItens
              itens={venda.itens}
              descontos={totais.descontosItens}
              ultima={venda.ultima}
              aoAbrir={setJanela}
              aoLerCodigo={lerCodigo}
            />
          )}
        </div>
        <div className="vendas-resumo">
          <div className="vendas-cliente">
            {venda.cliente ? (
              <div className="vendas-escolhido">
                <div>
                  <span className="secundario">Cliente (F4)</span>
                  <strong>{venda.cliente.nome}</strong>
                  {venda.cliente.dividaCentavos > 0 && <span>Deve {formatarDinheiro(venda.cliente.dividaCentavos)}</span>}
                  {venda.cliente.creditoCentavos > 0 && <span>Tem {formatarDinheiro(venda.cliente.creditoCentavos)} de crédito</span>}
                </div>
                <Botao
                  tipo="discreto"
                  onClick={() => {
                    mudarRascunho(() => ({ cliente: null }));
                    focar('.vendas-cliente input');
                  }}
                >
                  Trocar
                </Botao>
              </div>
            ) : (
              <>
                <BuscaCliente
                  rotulo="Cliente (F4), se quiser"
                  aoEscolher={(cliente) => {
                    mudarRascunho(() => ({ cliente }));
                    focarBusca();
                  }}
                />
                <Botao
                  tipo="discreto"
                  onClick={() => {
                    setJanela({ tipo: 'cliente' });
                  }}
                >
                  <Icone nome="mais" tamanho={18} /> Cadastrar cliente novo
                </Botao>
              </>
            )}
          </div>
          {(vendedores.dados?.length ?? 0) > 0 && (
            <div className="vendas-vendedor">
              <CampoSelecao
                rotulo="Vendedor (F6)"
                valor={vendedorId}
                opcoes={(vendedores.dados ?? []).map((v) => ({ valor: v.id, rotulo: v.nome }))}
                aoMudar={(id) => {
                  setErroVendedor(null);
                  mudarRascunho(() => ({ vendedorId: id }));
                }}
              />
              {erroVendedor && vendedorId === null && (
                <p role="alert" className="campo-erro">
                  {erroVendedor}
                </p>
              )}
            </div>
          )}
          <LinhasDaComanda itens={venda.itens} descontos={totais.descontosItens} ultima={venda.ultima} />
          <dl className="vendas-totais">
            <div>
              <dt>{pecas === 1 ? '1 peça' : `${pecas} peças`}</dt>
              <dd>{formatarDinheiro(totais.subtotalCentavos)}</dd>
            </div>
            <div>
              <dt>
                <Botao
                  tipo="discreto"
                  disabled={venda.itens.length === 0}
                  onClick={() => {
                    setJanela({ tipo: 'desconto' });
                  }}
                >
                  Desconto (F8)
                </Botao>
              </dt>
              <dd>{totais.descontoCentavos > 0 ? `- ${formatarDinheiro(totais.descontoCentavos)}` : formatarDinheiro(0)}</dd>
            </div>
            <div className="vendas-total">
              <dt>Total</dt>
              <dd key={totais.totalCentavos} className="numero-vivo">
                {formatarDinheiro(totais.totalCentavos)}
              </dd>
            </div>
          </dl>
          <div className="vendas-observacao-campo">
            <CampoTexto
              rotulo="Observação"
              valor={venda.observacao}
              aoMudar={(observacao) => {
                mudarRascunho(() => ({ observacao }));
              }}
            />
          </div>
          <Botao tipo="principal" className="vendas-receber" onClick={receber}>
            Receber (F9)
          </Botao>
        </div>
      </div>
      <p className="secundario vendas-atalhos">
        <span>Teclas:</span> <kbd>F2</kbd> peça <kbd>F3</kbd> quantidade da última peça <kbd>F4</kbd> cliente <kbd>F6</kbd> vendedor <kbd>F8</kbd> desconto{' '}
        <kbd>F9</kbd> receber
      </p>

      {janela?.tipo === 'pagamento' && (
        <DialogoPagamento
          titulo="Receber"
          totalCentavos={totais.totalCentavos}
          cliente={venda.cliente}
          aoEscolherCliente={(cliente) => {
            mudarRascunho(() => ({ cliente }));
          }}
          linhas={venda.pagamentos}
          aoMudar={(pagamentos) => {
            mudarRascunho(() => ({ pagamentos }));
          }}
          aoFechar={fechar}
          aoConcluir={gravar}
        />
      )}
      {janela?.tipo === 'desconto' && (
        <DialogoDesconto
          titulo="Desconto na venda"
          baseCentavos={totais.subtotalCentavos}
          inicial={venda.desconto}
          aoFechar={fechar}
          aoSalvar={(desconto) => {
            mudarRascunho(() => ({ desconto }));
            fechar();
          }}
        />
      )}
      {itemDoDesconto && (
        <DialogoDesconto
          titulo={`Desconto em ${itemDoDesconto.descricao}`}
          baseCentavos={itemDoDesconto.precoCentavos * itemDoDesconto.quantidade}
          inicial={itemDoDesconto.desconto}
          aoFechar={fechar}
          aoSalvar={(desconto) => {
            mudarItem(itemDoDesconto.variacaoId, { desconto });
            fechar();
          }}
        />
      )}
      {janela?.tipo === 'grade' && (
        <DialogoGrade
          produtoId={janela.produtoId}
          quantidades={new Map(venda.itens.map((i) => [i.variacaoId, i.quantidade]))}
          aoFechar={fechar}
          aoSalvar={(doModelo, quantidades) => {
            definirDoModelo(doModelo, quantidades);
            fechar();
          }}
        />
      )}
      {janela?.tipo === 'caixa' && (
        <DialogoAbrirCaixa
          sugestaoCentavos={caixa.dados?.sugestaoTrocoCentavos ?? null}
          aoFechar={fechar}
          aoAbrir={() => {
            caixa.recarregar();
            fechar();
          }}
        />
      )}
      {janela?.tipo === 'cliente' && (
        <DialogoCliente
          cliente={null}
          aoFechar={fechar}
          aoSalvar={(id, nome) => {
            mudarRascunho(() => ({ cliente: { id, nome, telefone: null, dividaCentavos: 0, creditoCentavos: 0 } }));
            fechar();
          }}
        />
      )}
    </Pagina>
  );
}

/** O que já está na venda, como numa comanda. A lista ao lado tem os mesmos itens com os botões: aqui é só para conferir. */
function LinhasDaComanda({ itens, descontos, ultima }: { itens: ItemRascunho[]; descontos: number[]; ultima: number | null }) {
  const lista = useRef<HTMLUListElement>(null);
  useEffect(() => {
    // Só a lista da comanda rola: a tela fica onde está.
    const alvo = lista.current?.querySelector<HTMLElement>('.vendas-comanda-ultima');
    if (alvo && lista.current) lista.current.scrollTop = alvo.offsetTop - lista.current.offsetTop;
  }, [ultima, itens.length]);
  return (
    <ul ref={lista} className="vendas-comanda" aria-hidden="true">
      {itens.length === 0 && <li className="secundario">As peças da venda aparecem aqui.</li>}
      {itens.map((i, n) => {
        const valor = i.precoCentavos * i.quantidade - (descontos[n] ?? 0);
        return (
          <li key={i.variacaoId} className={i.variacaoId === ultima ? 'vendas-comanda-ultima' : undefined}>
            <span>{i.quantidade}</span>
            <span>{i.descricao}</span>
            <span key={valor} className="numero-vivo">
              {formatarDinheiro(valor)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function FotoDoItem({ item }: { item: ItemRascunho }) {
  const ficha = useFicha(item.produtoId);
  const variacao = ficha?.variacoes.find((v) => v.id === item.variacaoId);
  return <Miniatura nome={item.descricao} foto={ficha?.foto} corHex={variacao?.corHex} tamanho={variacao?.tamanhoNome} lado={60} />;
}

function ListaDeItens({
  itens,
  descontos,
  ultima,
  aoAbrir,
  aoLerCodigo,
}: {
  itens: ItemRascunho[];
  descontos: number[];
  ultima: number | null;
  aoAbrir: (janela: Janela) => void;
  aoLerCodigo: (codigo: string) => void;
}) {
  const tabela = useRef<HTMLTableElement>(null);
  useEffect(() => {
    tabela.current?.querySelector('.vendas-item-ultimo')?.scrollIntoView({ block: 'nearest' });
  }, [ultima, itens.length]);
  return (
    <div className="tabela-rolagem">
      <table ref={tabela} className="tabela vendas-itens" aria-label="Peças da venda">
        <thead>
          <tr>
            <th scope="col" colSpan={2}>
              Peça
            </th>
            <th scope="col">Quantidade</th>
            <th scope="col" className="direita">
              Total
            </th>
          </tr>
        </thead>
        {itens.map((i, n) => {
          const desconto = descontos[n] ?? 0;
          return (
            <tbody key={i.variacaoId} className={i.variacaoId === ultima ? 'vendas-item vendas-item-ultimo' : 'vendas-item'}>
              <tr>
                <td rowSpan={2} className="vendas-item-foto">
                  <FotoDoItem item={i} />
                </td>
                <td>
                  <strong>{i.descricao}</strong>
                  <div className="secundario">
                    {formatarDinheiro(i.precoCentavos)} cada
                    {i.precoCentavos < i.precoTabelaCentavos && ` (promoção, era ${formatarDinheiro(i.precoTabelaCentavos)})`}
                  </div>
                  {i.foraDeVenda ? (
                    <p className="campo-erro">Esta peça não está mais à venda. Tire-a da lista.</p>
                  ) : (
                    i.quantidade > i.disponivel && (
                      <p className="campo-erro">{i.disponivel > 0 ? `Só tem ${i.disponivel} no estoque.` : 'Sem estoque no sistema.'}</p>
                    )
                  )}
                </td>
                <td>
                  <Quantidade item={i} aoLerCodigo={aoLerCodigo} />
                </td>
                <td className="direita">
                  {desconto > 0 && <div className="secundario">- {formatarDinheiro(desconto)}</div>}
                  <strong>{formatarDinheiro(i.precoCentavos * i.quantidade - desconto)}</strong>
                </td>
              </tr>
              <tr>
                <td colSpan={3} className="vendas-item-rodape">
                  <div className="vendas-item-acoes">
                    <Botao
                      tipo="discreto"
                      aria-label={`Desconto em ${i.descricao}`}
                      onClick={() => {
                        aoAbrir({ tipo: 'desconto_item', variacaoId: i.variacaoId });
                      }}
                    >
                      <Icone nome="porcento" tamanho={16} /> Desconto
                    </Botao>
                    <Botao
                      tipo="discreto"
                      aria-label={`Mudar tamanho ou cor de ${i.descricao}`}
                      onClick={() => {
                        aoAbrir({ tipo: 'grade', produtoId: i.produtoId });
                      }}
                    >
                      <Icone nome="tamanhos" tamanho={16} /> Tamanho e cor
                    </Botao>
                    <Botao
                      tipo="discreto"
                      aria-label={`Tirar ${i.descricao}`}
                      onClick={() => {
                        tirarItem(i.variacaoId);
                        focarBusca();
                      }}
                    >
                      <Icone nome="fechar" tamanho={16} /> Tirar
                    </Botao>
                  </div>
                </td>
              </tr>
            </tbody>
          );
        })}
      </table>
    </div>
  );
}

/** Só vale ao sair do campo ou no Enter. Leitura de código com o foco aqui soma a peça lida, não vira quantidade. */
function Quantidade({ item, aoLerCodigo }: { item: ItemRascunho; aoLerCodigo: (codigo: string) => void }) {
  const [texto, setTexto] = useState<string | null>(null);
  const mudar = (quantidade: number) => {
    if (quantidade >= 1) mudarItem(item.variacaoId, { quantidade });
  };
  const valer = () => {
    if (texto !== null && texto.length < 6) mudar(Number(texto));
    setTexto(null);
  };
  return (
    <div className="vendas-quantidade">
      <Botao
        aria-label={`Uma a menos de ${item.descricao}`}
        disabled={item.quantidade <= 1}
        onClick={() => {
          mudar(item.quantidade - 1);
        }}
      >
        <Icone nome="menos" tamanho={18} />
      </Botao>
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        className="numero"
        aria-label={`Quantidade de ${item.descricao}`}
        value={texto ?? item.quantidade}
        onFocus={(e) => {
          e.target.select();
        }}
        onChange={(e) => {
          setTexto(e.target.value.replace(/\D/g, '').slice(0, 20));
        }}
        onBlur={valer}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setTexto(null);
          if (e.key !== 'Enter') return;
          e.preventDefault();
          const lido = e.currentTarget.value;
          if (texto !== null && lido.length >= 6) {
            aoLerCodigo(lido);
            setTexto(null);
          }
          focarBusca();
        }}
      />
      <Botao
        aria-label={`Uma a mais de ${item.descricao}`}
        onClick={() => {
          mudar(item.quantidade + 1);
        }}
      >
        <Icone nome="mais" tamanho={18} />
      </Botao>
    </div>
  );
}
