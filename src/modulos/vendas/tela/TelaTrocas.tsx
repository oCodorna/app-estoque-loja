import { useDeferredValue, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { formatarMomento } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import { avisoReativados } from '../../../compartilhado/texto';
import {
  AvisoFixo,
  Botao,
  BuscaCliente,
  CampoCaixa,
  CampoSelecao,
  CampoTexto,
  ComPapel,
  Dados,
  Dialogo,
  EstadoErro,
  EstadoVazio,
  Formulario,
  Icone,
  Pagina,
  Papel,
  Situacao,
  Tabela,
  TotalDoPapel,
  Trocador,
  useAvisos,
  useConfirmar,
} from '../../../tela/componentes';
import { focarLeitor, useLeitorNaTela } from '../../../tela/leitor';
import { chamar, ErroOperacao, useConsulta } from '../../../tela/ponte';
import { PAUSA_MS, useLeitorNaQuantidade } from '../../../tela/leitor-na-quantidade';
import type { ClienteResumo, Peca } from '../../comum/contrato';
import { acertoDaSobra, precificarTroca, valorDaDevolucao } from '../calculo';
import { FORMAS_REEMBOLSO, type DevolucaoDetalhe, type FormaReembolso, type VendaDetalhe } from '../contrato';
import { BotoesImprimir, BuscaBalcao, DialogoAbrirCaixa, DialogoGrade, PecaDaLista, rotuloForma, SeletorPeriodo, useAparencias, useEnviar, useLeitor, Voltar } from './comum';
import { DialogoPagamento, type Recebimento } from './DialogoPagamento';
import { datasDoPeriodo, esquecer, novaChave, periodo, useGuardado, type LinhaPagamento } from './guardado';
import { COLUNAS_VENDA, ListaDevolucoes, ListaPagamentos } from './TelaVendas';

export function TelaTrocas() {
  const navegar = useNavigate();
  const [aba, setAba] = useGuardado<'nova' | 'feitas'>('trocas.aba', 'nova');
  const [quando, setQuando] = useGuardado('trocas.periodo', periodo('30dias'));
  const [busca, setBusca] = useGuardado('trocas.busca', '');
  const texto = useDeferredValue(busca);
  const datas = datasDoPeriodo(quando);
  const vendas = useConsulta('vendas.feitas.listar', { ...datas, texto, situacao: 'concluida' });
  const feitas = useConsulta('vendas.trocas.listar', datas);
  return (
    <Pagina
      titulo="Trocas e devoluções"
      acoes={
        <Trocador
          rotulo="O que mostrar"
          valor={aba}
          aoMudar={setAba}
          opcoes={[
            { valor: 'nova', rotulo: 'Fazer troca ou devolução' },
            { valor: 'feitas', rotulo: 'Ver as já feitas' },
          ]}
        />
      }
    >
      <div className="vendas-filtros">
        {aba === 'nova' && (
          <div
            className="vendas-filtros-busca"
            onKeyDown={(e) => {
              const unica = vendas.dados?.vendas[0];
              if (e.key === 'Enter' && !vendas.carregando && vendas.dados?.vendas.length === 1 && unica && busca.trim()) {
                void navegar(`/vendas/trocas/${unica.id}`);
              }
            }}
          >
            <CampoTexto rotulo="Buscar a venda" dica="Número do comprovante, cliente ou leitor na peça" valor={busca} aoMudar={setBusca} autoFocus />
          </div>
        )}
        <SeletorPeriodo valor={quando} aoMudar={setQuando} />
      </div>
      {aba === 'nova' ? (
        vendas.erro ? (
          <EstadoErro aoTentarDeNovo={vendas.recarregar}>{vendas.erro}</EstadoErro>
        ) : (
          <Tabela
            rotulo="Vendas"
            linhas={vendas.dados?.vendas}
            carregando={vendas.carregando}
            colunas={COLUNAS_PARA_ACHAR}
            chave={(v) => v.id}
            aoAbrir={(v) => void navegar(`/vendas/trocas/${v.id}`)}
            vazio={
              <EstadoVazio icone="busca" titulo="Nenhuma venda encontrada.">
                Aumente o período ou busque de outro jeito.
              </EstadoVazio>
            }
          />
        )
      ) : feitas.erro ? (
        <EstadoErro aoTentarDeNovo={feitas.recarregar}>{feitas.erro}</EstadoErro>
      ) : (
        <ListaDevolucoes devolucoes={feitas.dados} />
      )}
    </Pagina>
  );
}
/** Para achar a venda bastam número, data, cliente e total. */
const COLUNAS_PARA_ACHAR = COLUNAS_VENDA.filter((c) => c.titulo !== 'Vendedor' && c.titulo !== 'Pagamento');

export function TelaTroca() {
  const vendaId = Number(useParams()['id']);
  const consulta = useConsulta('vendas.feitas.obter', { vendaId });
  const v = consulta.dados;
  const voltar = <Voltar para="/vendas/trocas">Escolher outra venda</Voltar>;
  if (!v || v.situacao === 'cancelada') {
    return (
      <Pagina titulo={`Trocar ou devolver: venda nº ${vendaId}`} acoes={voltar}>
        {v ? (
          <AvisoFixo nivel="erro">Esta venda foi cancelada. Não há o que trocar.</AvisoFixo>
        ) : consulta.erro ? (
          <EstadoErro aoTentarDeNovo={consulta.recarregar}>{consulta.erro}</EstadoErro>
        ) : (
          <p className="carregando">Carregando…</p>
        )}
      </Pagina>
    );
  }
  return (
    <Pagina
      titulo={`Trocar ou devolver: venda nº ${v.id}`}
      descricao={`${formatarMomento(v.criadoEm)} · ${v.clienteNome ?? 'sem cliente'}`}
      acoes={voltar}
    >
      <FormularioTroca key={v.id} venda={v} aoMudarVenda={consulta.recarregar} />
    </Pagina>
  );
}

const MOTIVOS = ['Não serviu', 'Não gostou', 'Defeito', 'Presente repetido', 'Outro motivo'].map((m) => ({ valor: m, rotulo: m }));
/** "credito" é o cartão de crédito; o crédito para gastar na loja tem nome próprio, para um não virar o outro. */
type Destino = 'credito_loja' | FormaReembolso;

interface TrocaEmAndamento {
  chave: string;
  volta: Record<number, number>;
  defeito: Record<number, boolean>;
  novas: { peca: Peca; quantidade: number }[];
  motivo: string | null;
  manter: boolean;
  cliente: ClienteResumo | null;
  destino: Destino | null;
  pagamentos: LinhaPagamento[];
}

function FormularioTroca({ venda, aoMudarVenda }: { venda: VendaDetalhe; aoMudarVenda: () => void }) {
  const guardado = `troca.${venda.id}`;
  const [t, setT] = useGuardado<TrocaEmAndamento>(guardado, {
    chave: novaChave(),
    volta: {},
    defeito: {},
    novas: [],
    motivo: null,
    manter: true,
    cliente: null,
    destino: null,
    pagamentos: [],
  });
  const caixa = useConsulta('vendas.caixa.situacao');
  const comAparencia = useAparencias(venda.itens.map((i) => i.variacaoId));
  const [janela, setJanela] = useState<'pagamento' | 'caixa' | { produtoId: number } | null>(null);
  const avisos = useAvisos();
  const confirmar = useConfirmar();
  const enviar = useEnviar();
  const navegar = useNavigate();
  const mudar = (mudanca: Partial<TrocaEmAndamento>) => {
    setT((antes) => ({ ...antes, ...mudanca }));
  };

  const voltam = venda.itens.flatMap((i) => {
    const quantidade = Math.min(t.volta[i.id] ?? 0, i.quantidade - i.devolvida);
    if (quantidade === 0) return [];
    const valorCentavos = valorDaDevolucao({
      quantidade: i.quantidade,
      pagoCentavos: i.pagoCentavos,
      jaDevolvida: i.devolvida,
      jaDevolvidoCentavos: i.devolvidoCentavos,
      devolver: quantidade,
    });
    return [{ item: i, produtoId: i.produtoId, quantidade, valorCentavos }];
  });
  const precos = precificarTroca(
    voltam,
    t.novas.map((n) => ({ produtoId: n.peca.produtoId, quantidade: n.quantidade, precoCentavos: n.peca.precoCentavos })),
    t.manter,
  );
  const totalVolta = voltam.reduce((s, i) => s + i.valorCentavos, 0);
  const totalNovas = precos.reduce((s, p) => s + p.totalCentavos, 0);
  const diferenca = totalNovas - totalVolta;
  const { abateFiado, volta: sobra, naoPago } = acertoDaSobra(Math.max(0, -diferenca), venda.paraDevolver);
  const estornoNoCartao = t.destino === 'debito' || t.destino === 'credito';
  const mesmoModelo = t.novas.some((n) => voltam.some((v) => v.produtoId === n.peca.produtoId));

  const somarNova = (peca: Peca) => {
    setT((a) => ({
      ...a,
      novas: a.novas.some((n) => n.peca.variacaoId === peca.variacaoId)
        ? a.novas.map((n) => (n.peca.variacaoId === peca.variacaoId ? { peca, quantidade: n.quantidade + 1 } : n))
        : [...a.novas, { peca, quantidade: 1 }],
    }));
  };
  const abrirGrade = (produtoId: number) => {
    setJanela({ produtoId });
  };
  const voltaAgora = useRef(t.volta);
  const contada = useRef<number | null>(null);
  useEffect(() => {
    voltaAgora.current = t.volta;
    if (contada.current === null) return;
    // Só depois de o número mudar na tela, que desfaz a seleção.
    const campo = document.querySelector<HTMLInputElement>(`[data-volta="${contada.current}"]`);
    contada.current = null;
    campo?.focus();
    campo?.select();
  });
  /** Lida fora do campo "Peça nova": peça desta venda é a que está voltando; as outras, o cliente vai levar. */
  const somarLida = (peca: Peca) => {
    const daVenda = venda.itens.filter((i) => i.variacaoId === peca.variacaoId);
    if (daVenda.length === 0) {
      somarNova(peca);
      return;
    }
    const volta = (i: VendaDetalhe['itens'][number]) => Math.min(voltaAgora.current[i.id] ?? 0, i.quantidade - i.devolvida);
    const item = daVenda.find((i) => volta(i) < i.quantidade - i.devolvida);
    if (!item) {
      avisos.erro(`Todas as peças "${peca.descricao}" desta venda já estão contadas. Para o cliente levar outra, clique em "Peça nova" e leia.`);
      return;
    }
    voltaAgora.current = { ...voltaAgora.current, [item.id]: volta(item) + 1 };
    mudar({ volta: voltaAgora.current });
    // Com o cursor na quantidade, a próxima peça lida também conta como volta, e não como peça nova.
    contada.current = item.id;
  };
  const lerNova = useLeitor(somarNova, abrirGrade);
  const lerCodigo = useLeitor(somarLida, abrirGrade);
  const leitor = useLeitorNaTela<HTMLDivElement>();
  const leituraDeFora = useLeituraDeFora(leitor);
  useLeitorNaQuantidade((codigo) => {
    focarLeitor(leitor);
    lerCodigo(codigo);
  });
  const gravar = async ({ pagamentos, fiado }: Recebimento) => {
    try {
      const feita = await enviar((confirmacoes) =>
        chamar('vendas.trocas.registrar', {
          chave: t.chave,
          vendaId: venda.id,
          itens: voltam.map((v) => ({ vendaItemId: v.item.id, quantidade: v.quantidade, comDefeito: t.defeito[v.item.id] ?? false })),
          motivo: t.motivo ?? '',
          novas: t.novas.map((n) => ({ variacaoId: n.peca.variacaoId, quantidade: n.quantidade })),
          manterValorPago: t.manter,
          clienteId: venda.clienteId ?? t.cliente?.id ?? null,
          pagamentos,
          fiado,
          destinoSobra: sobra === 0 || !t.destino ? null : t.destino === 'credito_loja' ? { tipo: 'credito' } : { tipo: 'reembolso', forma: t.destino },
          diferencaCentavos: diferenca,
          confirmacoes,
        }),
      );
      if (!feita) return;
      esquecer(guardado);
      const { devolucaoId, trocoCentavos, reativados } = feita.valor;
      avisos.sucesso(`Troca ou devolução nº ${devolucaoId} gravada.${trocoCentavos > 0 ? ` Troco: ${formatarDinheiro(trocoCentavos)}.` : ''}`);
      if (reativados.length > 0) avisos.sucesso(avisoReativados(reativados));
      void navegar(`/vendas/trocas/feita/${devolucaoId}`);
    } catch (erro) {
      if (erro instanceof ErroOperacao && erro.campo === 'precos') {
        const atuais = await chamar('vendas.pecas.conferir', { variacaoIds: t.novas.map((n) => n.peca.variacaoId) });
        setT((a) => ({ ...a, novas: a.novas.map((n) => ({ ...n, peca: atuais.find((p) => p.variacaoId === n.peca.variacaoId) ?? n.peca })) }));
        aoMudarVenda();
      }
      throw erro;
    }
  };
  const concluir = async () => {
    const problema =
      voltam.length === 0
        ? 'Diga quantas peças voltaram.'
        : !t.motivo
          ? 'Escolha o motivo.'
          : sobra > 0 && !t.destino
            ? 'Escolha como devolver o valor ao cliente.'
            : sobra > 0 && t.destino === 'credito_loja' && !venda.clienteId && !t.cliente
              ? 'Escolha o cliente que vai ficar com o crédito.'
              : null;
    if (problema) {
      avisos.erro(problema);
      return;
    }
    if (caixa.dados && !caixa.dados.aberto) {
      setJanela('caixa');
      return;
    }
    if (diferenca > 0) {
      try {
        // Traz o crédito e a dívida de agora, que o recebimento mostra.
        if (venda.clienteId) {
          const { id, nome, telefone, dividaCentavos, creditoCentavos } = await chamar('vendas.clientes.obter', { id: venda.clienteId });
          mudar({ cliente: { id, nome, telefone, dividaCentavos, creditoCentavos } });
        }
        setJanela('pagamento');
      } catch (erro) {
        avisos.erro(erro);
      }
      return;
    }
    const sim = await confirmar({
      titulo: t.novas.length > 0 ? 'Concluir a troca?' : 'Concluir a devolução?',
      mensagem: (
        <>
          {abateFiado > 0 && <p>{formatarDinheiro(abateFiado)} serão abatidos do fiado desta compra.</p>}
          {naoPago > 0 && <p>{formatarDinheiro(naoPago)} não voltam, porque o cliente não chegou a pagar.</p>}
          {sobra > 0 && t.destino && (
            <p>
              {t.destino === 'credito_loja'
                ? `${formatarDinheiro(sobra)} ficam como crédito do cliente.`
                : `Devolva ${formatarDinheiro(sobra)} em ${rotuloForma(t.destino).toLowerCase()}.`}
            </p>
          )}
          {diferenca === 0 && <p>Não há diferença a pagar.</p>}
        </>
      ),
      confirmar: 'Concluir',
    });
    if (!sim) return;
    try {
      await gravar({ pagamentos: [], fiado: null });
    } catch (erro) {
      avisos.erro(erro);
    }
  };

  return (
    <>
      <ComPapel
        papel={
          <Papel
            rotulo="Acerto"
            pe={
              <>
                <TotalDoPapel rotulo={diferenca > 0 ? 'Cliente paga' : abateFiado + naoPago > 0 ? 'Sobra da troca ou devolução' : 'Volta para o cliente'}>
                  {formatarDinheiro(Math.abs(diferenca))}
                </TotalDoPapel>
                <Botao tipo="principal" onClick={() => void concluir()}>
                  {diferenca > 0 ? 'Receber a diferença' : t.novas.length > 0 ? 'Concluir troca' : 'Concluir devolução'}
                </Botao>
              </>
            }
          >
            <h2>3. Acerto</h2>
            <Dados
              itens={[
                ['Valor do que voltou', formatarDinheiro(totalVolta)],
                ['Valor das peças novas', formatarDinheiro(totalNovas)],
              ]}
            />
            {abateFiado > 0 && (
              <p>
                O cliente ainda deve {formatarDinheiro(venda.paraDevolver.fiadoAbertoCentavos)} desta compra. {formatarDinheiro(abateFiado)} vão
                ser abatidos dessa dívida.
              </p>
            )}
            {naoPago > 0 && (
              <p>
                {formatarDinheiro(naoPago)} não voltam para o cliente: ele não chegou a pagar esse valor, porque a dívida foi perdoada ou
                teve desconto.
              </p>
            )}
            {sobra > 0 && (
              <CampoSelecao
                rotulo={`Como devolver ${formatarDinheiro(sobra)}?`}
                valor={t.destino}
                ajuda={estornoNoCartao ? 'Faça o estorno na maquininha.' : undefined}
                opcoes={[
                  { valor: 'credito_loja' as Destino, rotulo: 'Crédito para usar na loja' },
                  ...FORMAS_REEMBOLSO.map((f) => ({
                    valor: f as Destino,
                    rotulo: f === 'dinheiro' ? 'Dinheiro de volta' : f === 'pix' ? 'Pix' : `Estorno no ${rotuloForma(f).toLowerCase()}`,
                  })),
                ]}
                aoMudar={(destino) => {
                  mudar({ destino });
                }}
              />
            )}
            {sobra > 0 && t.destino === 'credito_loja' && !venda.clienteId && (
              <EscolhaCliente
                cliente={t.cliente}
                aoMudar={(cliente) => {
                  mudar({ cliente });
                }}
              />
            )}
          </Papel>
        }
      >
        <section className="vendas-parte">
          <h2>1. Peças que voltaram</h2>
          <ul className="vendas-pecas" aria-label="Peças que voltaram">
            {venda.itens.map(comAparencia).map((i) => {
              const pode = i.quantidade - i.devolvida;
              const volta = Math.min(t.volta[i.id] ?? 0, pode);
              return (
                <li key={i.id} className={volta > 0 ? 'vendas-peca-volta' : undefined}>
                  <PecaDaLista peca={i}>
                    <span className="vendas-junto">pagou {formatarDinheiro(Math.round(i.pagoCentavos / i.quantidade))} cada</span>
                    {i.devolvida > 0 && pode > 0 && <span className="vendas-junto"> · já devolveu {i.devolvida}</span>}
                  </PecaDaLista>
                  {pode === 0 ? (
                    <Situacao>Já foi toda devolvida</Situacao>
                  ) : (
                    <>
                      {volta > 0 && (
                        <CampoCaixa
                          rotulo="Com defeito"
                          marcado={t.defeito[i.id] ?? false}
                          aoMudar={(m) => {
                            mudar({ defeito: { ...t.defeito, [i.id]: m }, ...(m && !t.motivo ? { motivo: 'Defeito' } : {}) });
                          }}
                        />
                      )}
                      <QuantasVoltaram
                        id={i.id}
                        nome={i.descricao}
                        valor={volta}
                        maximo={pode}
                        aoMudar={(n) => {
                          mudar({ volta: { ...t.volta, [i.id]: n } });
                        }}
                      />
                    </>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="vendas-motivo">
            <CampoSelecao
              rotulo="Motivo"
              valor={t.motivo}
              opcoes={MOTIVOS}
              aoMudar={(motivo) => {
                mudar({ motivo });
              }}
            />
            {voltam.some((v) => t.defeito[v.item.id]) && (
              <p className="secundario">Peça com defeito não volta para a venda: sai do estoque como perda.</p>
            )}
          </div>
        </section>

        <section className="vendas-parte">
          <h2>2. Peças que o cliente vai levar</h2>
          <div ref={leitor}>
            <BuscaBalcao
              rotulo="Peça nova"
              ajuda="Se for só devolução, pule esta parte."
              aoLerCodigo={(codigo) => {
                (leituraDeFora.current ? lerCodigo : lerNova)(codigo);
              }}
              aoEscolherPeca={(peca) => {
                (leituraDeFora.current ? somarLida : somarNova)(peca);
              }}
              aoEscolherModelo={abrirGrade}
            />
          </div>
          {t.novas.length > 0 && (
            <ul className="vendas-pecas" aria-label="Peças novas">
              {t.novas.map((n, i) => (
                <li key={n.peca.variacaoId}>
                  <PecaDaLista peca={{ descricao: n.peca.descricao, aparencia: n.peca }}>
                    <span className="vendas-junto">
                      {n.quantidade} x{' '}
                      {(precos[i]?.mantidas ?? 0) > 0 ? 'pelo valor pago na compra' : formatarDinheiro(n.peca.precoCentavos)}
                    </span>
                    {n.quantidade > n.peca.disponivel && (
                      <span className="campo-erro vendas-linha">
                        {n.peca.disponivel > 0 ? `Só tem ${n.peca.disponivel} no estoque.` : 'Sem estoque no sistema.'}
                      </span>
                    )}
                  </PecaDaLista>
                  <span className="vendas-peca-valor">
                    <b>{formatarDinheiro(precos[i]?.totalCentavos ?? 0)}</b>
                    <Botao
                      tipo="discreto"
                      aria-label={`Tirar ${n.peca.descricao}`}
                      onClick={() => {
                        mudar({ novas: t.novas.filter((o) => o !== n) });
                      }}
                    >
                      <Icone nome="fechar" tamanho={16} /> Tirar
                    </Botao>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {mesmoModelo && (
            <CampoCaixa
              rotulo="Outro tamanho ou cor do mesmo modelo sai pelo valor que o cliente pagou"
              marcado={t.manter}
              aoMudar={(manter) => {
                mudar({ manter });
              }}
            />
          )}
        </section>
      </ComPapel>

      {janela === 'pagamento' && (
        <DialogoPagamento
          titulo="Receber a diferença"
          totalCentavos={diferenca}
          cliente={t.cliente}
          aoEscolherCliente={(cliente) => {
            mudar({ cliente });
          }}
          linhas={t.pagamentos}
          aoMudar={(pagamentos) => {
            mudar({ pagamentos });
          }}
          aoFechar={() => {
            setJanela(null);
          }}
          aoConcluir={gravar}
        />
      )}
      {janela === 'caixa' && (
        <DialogoAbrirCaixa
          sugestaoCentavos={caixa.dados?.sugestaoTrocoCentavos ?? null}
          aoFechar={() => {
            setJanela(null);
          }}
          aoAbrir={() => {
            caixa.recarregar();
            setJanela(null);
          }}
        />
      )}
      {janela !== null && typeof janela === 'object' && (
        <DialogoGrade
          produtoId={janela.produtoId}
          quantidades={new Map(t.novas.map((n) => [n.peca.variacaoId, n.quantidade]))}
          textoSalvar="Colocar na troca"
          aoFechar={() => {
            setJanela(null);
          }}
          aoSalvar={(pecas, quantidades) => {
            const doModelo = new Set(pecas.map((p) => p.variacaoId));
            mudar({
              novas: [
                ...t.novas.filter((n) => !doModelo.has(n.peca.variacaoId)),
                ...pecas.flatMap((peca) => {
                  const quantidade = quantidades.get(peca.variacaoId) ?? 0;
                  return quantidade > 0 ? [{ peca, quantidade }] : [];
                }),
              ],
            });
            setJanela(null);
          }}
        />
      )}
    </>
  );
}

/**
 * Se o código que está no campo "Peça nova" começou a ser lido com o cursor fora dele: useLeitorNaTela põe o cursor lá na
 * primeira tecla. Chame depois dele, para ouvir a tecla já com o cursor no lugar.
 */
function useLeituraDeFora(leitor: RefObject<HTMLElement | null>): RefObject<boolean> {
  const deFora = useRef(false);
  useEffect(() => {
    let ultimo = -Infinity;
    const ouvir = (e: KeyboardEvent) => {
      const campo = leitor.current?.querySelector('input');
      const pausa = e.timeStamp - ultimo > PAUSA_MS;
      ultimo = e.timeStamp;
      if (e.target !== campo) deFora.current = /^\d$/.test(e.key) && document.activeElement === campo;
      else if (pausa || (e.key.length > 1 && e.key !== 'Shift')) deFora.current = false;
    };
    window.addEventListener('keydown', ouvir);
    return () => {
      window.removeEventListener('keydown', ouvir);
    };
  }, [leitor]);
  return deFora;
}

function QuantasVoltaram({ id, nome, valor, maximo, aoMudar }: { id: number; nome: string; valor: number; maximo: number; aoMudar: (n: number) => void }) {
  const campo = useRef<HTMLInputElement>(null);
  const mudar = (n: number) => {
    aoMudar(n);
    // No fim da conta o botão se apaga e o foco se perderia.
    if (n <= 0 || n >= maximo) campo.current?.focus();
  };
  return (
    <div className="vendas-quantas">
      <div className="vendas-quantidade">
        <Botao
          aria-label={`Uma a menos de ${nome}`}
          disabled={valor <= 0}
          onClick={() => {
            mudar(valor - 1);
          }}
        >
          <Icone nome="menos" tamanho={18} />
        </Botao>
        <input
          ref={campo}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          className="numero"
          aria-label={`Quantas "${nome}" voltaram`}
          data-volta={id}
          value={valor}
          onFocus={(e) => {
            e.target.select();
          }}
          // O clique põe o cursor no meio do número e desfaz a seleção: "1" antes do "0" viraria 10.
          onClick={(e) => {
            e.currentTarget.select();
          }}
          onChange={(e) => {
            aoMudar(Math.min(Number(e.target.value.replace(/\D/g, '').slice(0, 9)), maximo));
          }}
        />
        <Botao
          aria-label={`Uma a mais de ${nome}`}
          disabled={valor >= maximo}
          onClick={() => {
            mudar(valor + 1);
          }}
        >
          <Icone nome="mais" tamanho={18} />
        </Botao>
      </div>
      <small className="secundario">de {maximo}</small>
    </div>
  );
}

function EscolhaCliente({ cliente, aoMudar }: { cliente: ClienteResumo | null; aoMudar: (c: ClienteResumo | null) => void }) {
  if (!cliente) return <BuscaCliente rotulo="Cliente que fica com o crédito" aoEscolher={aoMudar} />;
  return (
    <p>
      Crédito para <strong>{cliente.nome}</strong>{' '}
      <Botao
        tipo="discreto"
        onClick={() => {
          aoMudar(null);
        }}
      >
        Trocar
      </Botao>
    </p>
  );
}

export function TelaTrocaFeita() {
  const devolucaoId = Number(useParams()['id']);
  const consulta = useConsulta('vendas.trocas.obter', { devolucaoId });
  const d = consulta.dados;
  if (d) return <TrocaFeita key={d.id} troca={d} aoCancelar={consulta.recarregar} />;
  return (
    <Pagina titulo={`Troca ou devolução nº ${devolucaoId}`} acoes={<Voltar para="/vendas/trocas">Ver trocas e devoluções</Voltar>}>
      {consulta.erro ? <EstadoErro aoTentarDeNovo={consulta.recarregar}>{consulta.erro}</EstadoErro> : <p className="carregando">Carregando…</p>}
    </Pagina>
  );
}

function TrocaFeita({ troca: d, aoCancelar }: { troca: DevolucaoDetalhe; aoCancelar: () => void }) {
  const [cancelando, setCancelando] = useState(false);
  // O que voltou não traz a variação: ela está na venda original. Sem resposta, fica o desenho sem cor.
  const original = useConsulta('vendas.feitas.obter', { vendaId: d.vendaId ?? d.vendaNovaId ?? 0 }).dados;
  const comAparencia = useAparencias([...(original?.itens ?? []), ...(d.vendaNova?.itens ?? [])].map((i) => i.variacaoId));
  const nome = d.vendaNova ? 'Troca' : 'Devolução';
  const destinos: [string, string][] = [
    ['Usado nas peças novas', d.abatidoVendaCentavos],
    ['Abatido do fiado', d.abatidoFiadoCentavos],
    ['Não volta: o cliente não tinha pago', d.naoPagoCentavos],
    ['Crédito na loja', d.creditoCentavos],
    [`Devolvido em ${rotuloForma(d.reembolsoForma ?? 'dinheiro').toLowerCase()}`, d.reembolsadoCentavos],
  ].flatMap(([rotulo, valor]) => (Number(valor) > 0 ? [[String(rotulo), formatarDinheiro(Number(valor))] as [string, string]] : []));
  const diferenca = (d.vendaNova?.totalCentavos ?? 0) - d.totalCentavos;
  // O que voltou aparece na venda nova como forma "troca"; o resto é como a diferença foi acertada.
  const acertos = d.vendaNova?.pagamentos.filter((p) => p.forma !== 'troca') ?? [];
  const noFiado = acertos.filter((p) => p.forma === 'crediario').length;
  const rotuloDiferenca = noFiado === 0 ? 'Cliente pagou' : noFiado === acertos.length ? 'Ficou no fiado' : 'Diferença da troca';
  const semVolta = d.abatidoFiadoCentavos + d.naoPagoCentavos > 0;
  return (
    <Pagina
      titulo={`${nome} nº ${d.id}`}
      descricao={formatarMomento(d.criadoEm)}
      acoes={
        <>
          <Voltar para="/vendas/trocas">Ver trocas e devoluções</Voltar>
          {d.situacao === 'concluida' && (
            <Botao
              tipo="discreto"
              onClick={() => {
                setCancelando(true);
              }}
            >
              Cancelar {nome.toLowerCase()}
            </Botao>
          )}
          <BotoesImprimir documento={{ tipo: 'troca', id: d.id }} />
        </>
      }
    >
      {d.situacao === 'cancelada' && (
        <AvisoFixo nivel="erro">
          {nome} cancelada em {formatarMomento(d.canceladaEm ?? '')}. Motivo: {d.motivoCancelamento}
        </AvisoFixo>
      )}
      <ComPapel
        papel={
          <Papel
            rotulo="Acerto"
            pe={
              <TotalDoPapel rotulo={diferenca > 0 ? rotuloDiferenca : semVolta ? 'Sobra da troca ou devolução' : 'Voltou para o cliente'}>
                {formatarDinheiro(Math.abs(diferenca))}
              </TotalDoPapel>
            }
          >
            <Dados
              itens={[
                ['Cliente', d.clienteNome ?? 'Não informado'],
                ['Motivo', d.motivo],
                ...(d.vendaId !== null
                  ? [['Venda original', <Link key="v" to={`/vendas/feitas/${d.vendaId}`}>nº {d.vendaId}</Link>] as [string, ReactNode]]
                  : []),
              ]}
            />
            <div className="vendas-pago">
              <Dados itens={[['Valor do que voltou', <b key="t">{formatarDinheiro(d.totalCentavos)}</b>], ...destinos]} />
            </div>
            {d.vendaNova && diferenca > 0 && <ListaPagamentos venda={d.vendaNova} />}
          </Papel>
        }
      >
        <section className="vendas-parte">
          <h2>Peças que voltaram</h2>
          <ul className="vendas-pecas" aria-label="Peças que voltaram">
            {d.itens.map(comAparencia).map((i, n) => (
              <li key={n}>
                <PecaDaLista peca={i} aoLado={i.comDefeito && <Situacao nivel="atencao">Com defeito</Situacao>}>
                  {i.quantidade === 1 ? '1 peça' : `${i.quantidade} peças`}
                </PecaDaLista>
                <b>{formatarDinheiro(i.totalCentavos)}</b>
              </li>
            ))}
          </ul>
        </section>
        {d.vendaNova && (
          <section className="vendas-parte">
            <h2>
              Peças novas (<Link to={`/vendas/feitas/${d.vendaNova.id}`}>venda nº {d.vendaNova.id}</Link>)
            </h2>
            <ul className="vendas-pecas" aria-label="Peças novas">
              {d.vendaNova.itens.map(comAparencia).map((i) => (
                <li key={i.id}>
                  <PecaDaLista peca={i}>{i.quantidade === 1 ? '1 peça' : `${i.quantidade} peças`}</PecaDaLista>
                  <b>{formatarDinheiro(i.pagoCentavos)}</b>
                </li>
              ))}
            </ul>
          </section>
        )}
      </ComPapel>
      {cancelando && (
        <CancelarTroca
          id={d.id}
          nome={nome}
          temPecaNova={d.vendaNova !== null}
          aoFechar={() => {
            setCancelando(false);
          }}
          aoCancelar={() => {
            setCancelando(false);
            aoCancelar();
          }}
        />
      )}
    </Pagina>
  );
}

function CancelarTroca(p: { id: number; nome: string; temPecaNova: boolean; aoFechar: () => void; aoCancelar: () => void }) {
  const [motivo, setMotivo] = useState('');
  const avisos = useAvisos();
  return (
    <Dialogo titulo={`Cancelar a ${p.nome.toLowerCase()} nº ${p.id}?`} aoFechar={p.aoFechar} icone={{ nome: 'alerta', nivel: 'erro' }}>
      <Formulario
        textoSalvar={`Cancelar a ${p.nome.toLowerCase()}`}
        textoCancelar="Voltar"
        aoCancelar={p.aoFechar}
        aoSalvar={async () => {
          const { reativados } = await chamar('vendas.trocas.cancelar', { devolucaoId: p.id, motivo });
          avisos.sucesso(`${p.nome} nº ${p.id} cancelada.`);
          if (reativados.length > 0) avisos.sucesso(avisoReativados(reativados));
          p.aoCancelar();
        }}
      >
        <ul className="vendas-o-que-volta">
          <li>As peças devolvidas voltam para o cliente.</li>
          {p.temPecaNova && <li>As peças novas voltam para a loja.</li>}
          <li>O dinheiro, o crédito e o fiado voltam a ser como antes.</li>
          <li>Não dá para desfazer.</li>
        </ul>
        <CampoTexto rotulo="Motivo" nome="motivo" valor={motivo} aoMudar={setMotivo} />
      </Formulario>
    </Dialogo>
  );
}
