import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { formatarDia, formatarMomento, somarMeses } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import { FORMAS_PAGAMENTO, type FormaPagamento } from '../../../compartilhado/dominio';
import {
  AvisoFixo,
  Botao,
  CampoCaixa,
  CampoData,
  CampoDinheiro,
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
  Recolhido,
  Situacao,
  Tabela,
  useAvisos,
  useConfirmar,
  type Coluna,
} from '../../../tela/componentes';
import { chamar, useConsulta } from '../../../tela/ponte';
import { distribuirRecebimento } from '../calculos';
import type { FichaFiado, ParcelaFiado, RecebimentoFiado } from '../contrato';
import { AvisoCaixaFechado, hojeNaTela, novoPedido, plural, useAcao } from './comuns';
import { AvisoLeituraNaJanela, LeituraNaPergunta, semGravarComEnter, useLeituraNaJanela, VoltarALista } from './condicional-fiado';
import { linhaInicial, paraEnviar } from './pagamentos';
import { Pagamentos } from './Pagamentos';

const nomeDaCompra = (p: ParcelaFiado) => (p.vendaId === null ? 'Dívida do caderno' : `Venda nº ${p.vendaId}`);
/** Terminou sem o cliente pagar nada. Se ele pagou uma parte, a linha diz quanto. */
const soPerdoada = (p: ParcelaFiado) => p.perdoadoCentavos > 0 && p.recebidoCentavos === 0;
const somar = (parcelas: readonly ParcelaFiado[]) => parcelas.reduce((s, p) => s + p.abertoCentavos, 0);

type Janela =
  | { tipo: 'receber' }
  | { tipo: 'renegociar' }
  | { tipo: 'perdoar' }
  | { tipo: 'estornar'; recebimento: RecebimentoFiado };

export function TelaFichaFiado() {
  const clienteId = Number(useParams().id);
  const navegar = useNavigate();
  const avisos = useAvisos();
  const acao = useAcao();
  const ficha = useConsulta('rotinas.fiado.ficha', { clienteId });
  /** null = a pessoa ainda não mexeu: vale a sugestão (as atrasadas, ou a próxima a vencer). */
  const [marcadas, setMarcadas] = useState<number[] | null>(null);
  const [mostrarQuitadas, setMostrarQuitadas] = useState(false);
  const [janela, setJanela] = useState<Janela | null>(null);
  const voltar = <VoltarALista aoVoltar={() => void navegar('/rotinas/fiado')} />;
  const f = ficha.dados;
  if (!f) {
    return (
      <Pagina titulo="Fiado do cliente" acoes={voltar}>
        {ficha.erro && <EstadoErro aoTentarDeNovo={ficha.recarregar}>{ficha.erro}</EstadoErro>}
      </Pagina>
    );
  }
  const abertas = f.parcelas.filter((p) => p.abertoCentavos > 0);
  const atrasadas = abertas.filter((p) => p.diasAtraso > 0);
  const sugeridas = (atrasadas.length > 0 ? atrasadas : abertas.slice(0, 1)).map((p) => p.parcelaId);
  const selecao = marcadas ?? sugeridas;
  const escolhidas = abertas.filter((p) => selecao.includes(p.parcelaId));
  const marcar = (id: number, sim: boolean) => {
    setMarcadas(sim ? [...selecao, id] : selecao.filter((x) => x !== id));
  };
  const fechar = () => {
    setJanela(null);
  };
  const aoGravar = () => {
    fechar();
    setMarcadas(null);
    ficha.recarregar();
  };
  const pdf = (gerar: () => Promise<string | null>, nome: string) =>
    acao.executar(async () => {
      if (await gerar()) avisos.sucesso(`${nome} salvo. Imprima pelo programa que abriu.`);
    });

  const colunas: Coluna<ParcelaFiado>[] = [
    {
      titulo: 'Escolher',
      conteudo: (p) =>
        p.abertoCentavos > 0 && (
          <input
            type="checkbox"
            aria-label={`Escolher ${nomeDaCompra(p)}, parcela ${p.numero}`}
            checked={selecao.includes(p.parcelaId)}
            onChange={(e) => {
              marcar(p.parcelaId, e.target.checked);
            }}
          />
        ),
    },
    {
      titulo: 'Vencimento',
      ordenarPor: (p) => p.vencimento,
      conteudo: (p) => (
        <span className="rotinas-prazo">
          {formatarDia(p.vencimento)}
          {p.diasAtraso > 0 && <Situacao nivel="erro">Atrasada {plural(p.diasAtraso, 'dia', 'dias')}</Situacao>}
          {p.vencimentoOriginal && <small>Antes era {formatarDia(p.vencimentoOriginal)}</small>}
        </span>
      ),
    },
    {
      titulo: 'Compra',
      conteudo: (p) => (
        <span className="rotinas-pessoa">
          {p.vendaId === null ? nomeDaCompra(p) : <Link to={`/vendas/feitas/${p.vendaId}`}>{nomeDaCompra(p)}</Link>}
          <small>{p.totalParcelas === 1 ? 'parcela única' : `parcela ${p.numero} de ${p.totalParcelas}`}</small>
        </span>
      ),
    },
    {
      titulo: 'Falta pagar',
      alinhar: 'direita',
      ordenarPor: (p) => p.abertoCentavos,
      // O valor da parcela só é escrito quando é outro: quase sempre falta ela inteira.
      conteudo: (p) =>
        p.abertoCentavos > 0 ? (
          <span className="rotinas-pessoa">
            <b>{formatarDinheiro(p.abertoCentavos)}</b>
            {p.abertoCentavos !== p.valorCentavos && (
              <small>
                de {formatarDinheiro(p.valorCentavos)}
                {p.recebidoCentavos > 0 && `, já pagou ${formatarDinheiro(p.recebidoCentavos)}`}
              </small>
            )}
            {p.encargosCentavos > 0 && <small>+ {formatarDinheiro(p.encargosCentavos)} de multa e juros</small>}
          </span>
        ) : (
          <span className="rotinas-pessoa">
            <span>
              {soPerdoada(p) ? <Situacao>Perdoada</Situacao> : <Situacao nivel="certo">Quitada</Situacao>}
            </span>
            <small>
              {!soPerdoada(p) && p.recebidoCentavos !== p.valorCentavos && `pagou ${formatarDinheiro(p.recebidoCentavos)} de `}
              {formatarDinheiro(p.valorCentavos)}
            </small>
          </span>
        ),
    },
  ];
  const compras = [...new Set(abertas.map((p) => p.crediarioId))].map((crediarioId) => {
    const parcelas = abertas.filter((p) => p.crediarioId === crediarioId);
    return { crediarioId, parcelas, nome: parcelas[0] ? nomeDaCompra(parcelas[0]) : '' };
  });

  const papel = (
    <Papel
      rotulo="Dívida do cliente"
      pe={
        abertas.length > 0 && (
          <>
            <Botao
              tipo="principal"
              disabled={escolhidas.length === 0}
              onClick={() => {
                setJanela({ tipo: 'receber' });
              }}
            >
              {escolhidas.length > 0 ? `Receber ${plural(escolhidas.length, 'parcela', 'parcelas')}: ${formatarDinheiro(somar(escolhidas))}` : 'Receber'}
            </Botao>
            <div className="rotinas-ficha-outras">
              <Botao
                tipo="discreto"
                disabled={escolhidas.length === 0}
                onClick={() => {
                  setJanela({ tipo: 'renegociar' });
                }}
              >
                Mudar vencimento
              </Botao>
              <Botao
                tipo="discreto"
                disabled={escolhidas.length === 0}
                onClick={() => {
                  setJanela({ tipo: 'perdoar' });
                }}
              >
                Perdoar dívida
              </Botao>
            </div>
            {escolhidas.length === 0 && <p className="secundario">Marque na lista as parcelas que o cliente vai pagar.</p>}
          </>
        )
      }
    >
      <p className="rotinas-ficha-deve">
        <span>Deve no total</span>
        <strong>{formatarDinheiro(f.abertoCentavos)}</strong>
      </p>
      <Dados
        itens={[
          ...(f.atrasadoCentavos > 0
            ? [['Atrasado', <b key="a" className="rotinas-ficha-atrasado">{formatarDinheiro(f.atrasadoCentavos)}</b>] as [string, ReactNode]]
            : []),
          ...(f.creditoCentavos > 0 ? [['Crédito na loja', formatarDinheiro(f.creditoCentavos)] as [string, ReactNode]] : []),
          ['Limite de fiado', f.limiteCentavos === null ? 'Sem limite' : formatarDinheiro(f.limiteCentavos)],
        ]}
      />
    </Papel>
  );

  return (
    <Pagina
      titulo={f.nome}
      descricao={f.telefone ?? 'Sem telefone cadastrado'}
      acoes={
        <>
          {voltar}
          <Botao onClick={() => void navegar(`/vendas/clientes/${clienteId}`)}>
            <Icone nome="pessoas" /> Cadastro e compras
          </Botao>
        </>
      }
    >
      {ficha.erro && <AvisoFixo nivel="erro">{ficha.erro}</AvisoFixo>}
      <ComPapel papel={papel}>
        <div className="rotinas-ficha-parcelas">
          <Tabela
            rotulo="Parcelas"
            titulo="Parcelas"
            linhas={mostrarQuitadas ? f.parcelas : abertas}
            carregando={ficha.carregando}
            colunas={colunas}
            chave={(p) => p.parcelaId}
            aoAbrir={(p) => {
              if (p.abertoCentavos > 0) marcar(p.parcelaId, !selecao.includes(p.parcelaId));
            }}
            extra={
              <>
                {abertas.length > 0 && (
                  <CampoCaixa
                    rotulo="Escolher todas"
                    marcado={escolhidas.length === abertas.length}
                    aoMudar={(sim) => {
                      setMarcadas(sim ? abertas.map((p) => p.parcelaId) : []);
                    }}
                  />
                )}
                <CampoCaixa rotulo="Mostrar quitadas" marcado={mostrarQuitadas} aoMudar={setMostrarQuitadas} />
              </>
            }
            vazio={
              <EstadoVazio icone="feito" titulo="Este cliente não deve nada.">
                As próximas vendas no fiado aparecem aqui sozinhas.
              </EstadoVazio>
            }
          />
        </div>
        <div>
          {compras.length > 0 && (
            <Recolhido titulo="Carnê para o cliente" resumo={plural(compras.length, 'compra em aberto', 'compras em aberto')}>
              <div className="rotinas-linha">
                {compras.map((c) => (
                  <Botao
                    key={c.crediarioId}
                    disabled={acao.ocupado}
                    onClick={() => void pdf(() => chamar('rotinas.fiado.carne', { crediarioId: c.crediarioId }), 'Carnê')}
                  >
                    <Icone nome="impressora" /> Carnê: {c.nome} ({plural(c.parcelas.length, 'parcela', 'parcelas')})
                  </Botao>
                ))}
              </div>
            </Recolhido>
          )}
          {f.recebimentos.length > 0 && (
            <Recolhido titulo="Pagamentos que o cliente fez" resumo={`${plural(f.recebimentos.length, 'pagamento', 'pagamentos')}, com recibo`}>
              <Tabela
                rotulo="Pagamentos do cliente"
                linhas={f.recebimentos}
                chave={(r) => r.id}
                colunas={[
                  { titulo: 'Data', conteudo: (r) => formatarMomento(r.criadoEm) },
                  { titulo: 'Forma', conteudo: (r) => r.formas.map((x) => FORMAS_PAGAMENTO[x].rotulo).join(' e ') },
                  {
                    titulo: 'Valor',
                    alinhar: 'direita',
                    conteudo: (r) => (
                      <>
                        {formatarDinheiro(r.totalCentavos)}
                        {r.descontoCentavos > 0 && <div className="secundario">e {formatarDinheiro(r.descontoCentavos)} de desconto</div>}
                        {r.jurosCentavos > 0 && <div className="secundario">sendo {formatarDinheiro(r.jurosCentavos)} de juros</div>}
                      </>
                    ),
                  },
                  {
                    titulo: 'Ações',
                    alinhar: 'direita',
                    conteudo: (r) =>
                      r.cancelado ? (
                        <>
                          <Situacao>Desfeito</Situacao> <span className="secundario">{r.motivoCancelamento}</span>
                        </>
                      ) : (
                        <>
                          <Botao
                            tipo="discreto"
                            disabled={acao.ocupado}
                            onClick={() => void pdf(() => chamar('rotinas.fiado.recibo', { recebimentoId: r.id }), 'Recibo')}
                          >
                            Recibo
                          </Botao>
                          <Botao
                            tipo="discreto"
                            onClick={() => {
                              setJanela({ tipo: 'estornar', recebimento: r });
                            }}
                          >
                            Desfazer
                          </Botao>
                        </>
                      ),
                  },
                ]}
              />
            </Recolhido>
          )}
          {f.renegociacoes.length > 0 && (
            <Recolhido titulo="Vencimentos mudados" resumo={plural(f.renegociacoes.length, 'mudança', 'mudanças')}>
              <Tabela
                rotulo="Vencimentos mudados"
                linhas={f.renegociacoes}
                chave={(r) => r.id}
                colunas={[
                  { titulo: 'Quando', conteudo: (r) => formatarMomento(r.criadoEm) },
                  { titulo: 'Parcela', conteudo: (r) => r.parcela },
                  { titulo: 'Mudança', conteudo: (r) => `de ${formatarDia(r.de)} para ${formatarDia(r.para)}` },
                  { titulo: 'Motivo', conteudo: (r) => r.motivo ?? '—' },
                ]}
              />
            </Recolhido>
          )}
        </div>
      </ComPapel>
      {janela?.tipo === 'receber' && <DialogoReceber ficha={f} parcelas={escolhidas} aoFechar={fechar} aoGravar={aoGravar} />}
      {janela?.tipo === 'renegociar' && (
        <DialogoRenegociar clienteId={clienteId} parcelas={escolhidas} aoFechar={fechar} aoGravar={aoGravar} />
      )}
      {(janela?.tipo === 'perdoar' || janela?.tipo === 'estornar') && (
        <DialogoMotivo
          titulo={janela.tipo === 'perdoar' ? 'Perdoar dívida' : 'Desfazer pagamento'}
          valorCentavos={janela.tipo === 'perdoar' ? somar(escolhidas) : janela.recebimento.totalCentavos}
          explicacao={
            janela.tipo === 'perdoar'
              ? `O cliente deixa de dever ${formatarDinheiro(somar(escolhidas))} (${plural(escolhidas.length, 'parcela', 'parcelas')}) sem pagar. Nada entra no caixa e não dá para desfazer.`
              : `O pagamento de ${formatarDinheiro(janela.recebimento.totalCentavos)} é desfeito: a dívida volta e o valor sai do caixa de hoje. Não dá para desfazer.`
          }
          exemplo={janela.tipo === 'perdoar' ? 'Ex.: lançada errada, cliente mudou de cidade' : 'Ex.: lancei no cliente errado'}
          botao={janela.tipo === 'perdoar' ? 'Perdoar dívida' : 'Desfazer pagamento'}
          aoFechar={fechar}
          aoConfirmar={async (motivo) => {
            if (janela.tipo === 'perdoar') {
              await chamar('rotinas.fiado.perdoar', { clienteId, parcelaIds: escolhidas.map((p) => p.parcelaId), motivo });
              avisos.sucesso('Dívida perdoada.');
            } else {
              await chamar('rotinas.fiado.estornar', { recebimentoId: janela.recebimento.id, motivo });
              avisos.sucesso('Pagamento desfeito. A dívida voltou.');
            }
            aoGravar();
          }}
        />
      )}
    </Pagina>
  );
}

function DialogoReceber({
  ficha,
  parcelas,
  aoFechar,
  aoGravar,
}: {
  ficha: FichaFiado;
  parcelas: ParcelaFiado[];
  aoFechar: () => void;
  aoGravar: () => void;
}) {
  const avisos = useAvisos();
  const confirmar = useConfirmar();
  const [pedido] = useState(novoPedido);
  const sugestao = parcelas.reduce((s, p) => s + p.encargosCentavos, 0);
  const [juros, setJuros] = useState<number | null>(sugestao || null);
  const [desconto, setDesconto] = useState<number | null>(null);
  /** null = paga tudo. */
  const [pagando, setPagando] = useState<number | null>(null);
  const [linhas, setLinhas] = useState([linhaInicial()]);
  const leuEtiqueta = useLeituraNaJanela();
  const divida = somar(parcelas);
  const total = Math.max(0, divida + (juros ?? 0) - (desconto ?? 0));
  const valor = pagando ?? total;
  const principal = valor - (juros ?? 0);
  const cabe = principal > 0 && valor <= total;
  const depois = cabe
    ? distribuirRecebimento(parcelas, principal, desconto ?? 0).reduce((s, d) => s + d.pagoCentavos + d.descontoCentavos, 0)
    : 0;
  const formas: FormaPagamento[] = ['dinheiro', 'pix', 'debito', 'credito', 'transferencia'];
  if (ficha.creditoCentavos > 0) formas.push('credito_loja');
  return (
    <Dialogo titulo={`Receber de ${ficha.nome}`} aoFechar={aoFechar} largo>
      <Formulario
        aoCancelar={aoFechar}
        textoSalvar={`Receber ${formatarDinheiro(valor)}`}
        aoSalvar={async () => {
          const r = await chamar('rotinas.fiado.receber', {
            pedido,
            clienteId: ficha.clienteId,
            parcelaIds: parcelas.map((p) => p.parcelaId),
            descontoCentavos: desconto ?? 0,
            jurosCentavos: juros ?? 0,
            pagamentos: paraEnviar(linhas, valor),
          });
          aoGravar();
          const querRecibo = await confirmar({
            titulo: 'Pagamento recebido',
            mensagem: (
              <>
                {r.trocoCentavos > 0 ? (
                  <p className="rotinas-troco">Troco: <strong>{formatarDinheiro(r.trocoCentavos)}</strong></p>
                ) : (
                  <p>O valor já está no caixa de hoje.</p>
                )}
                <LeituraNaPergunta aviso={<AvisoLeituraNaJanela />} />
              </>
            ),
            confirmar: 'Gerar recibo em PDF',
            cancelar: 'Fechar sem recibo',
          });
          if (querRecibo) await chamar('rotinas.fiado.recibo', { recebimentoId: r.recebimentoId }).catch(avisos.erro);
        }}
      >
        <AvisoCaixaFechado />
        {leuEtiqueta && <AvisoLeituraNaJanela />}
        <div className="rotinas-receber">
          <div className="rotinas-receber-conta">
            <p className="rotinas-receber-divida">
              <span>{plural(parcelas.length, 'parcela escolhida', 'parcelas escolhidas')}</span>
              <b>{formatarDinheiro(divida)}</b>
            </p>
            <div className="rotinas-campo-em-linha">
              <CampoDinheiro
                rotulo="Multa e juros"
                nome="jurosCentavos"
                ajuda={sugestao > 0 ? `Sugerido: ${formatarDinheiro(sugestao)}` : undefined}
                valor={juros}
                aoMudar={setJuros}
              />
            </div>
            <div className="rotinas-campo-em-linha">
              <CampoDinheiro rotulo="Desconto" nome="descontoCentavos" valor={desconto} aoMudar={setDesconto} />
            </div>
            <div className="rotinas-valor-grande">
              <CampoDinheiro
                rotulo="Quanto o cliente vai pagar agora"
                ajuda={
                  cabe
                    ? depois < divida
                      ? `Ficam faltando ${formatarDinheiro(divida - depois)} destas parcelas.`
                      : 'Quita todas as parcelas escolhidas.'
                    : undefined
                }
                erro={valor > total ? `O máximo é ${formatarDinheiro(total)}.` : principal <= 0 ? 'Precisa ser maior que a multa e os juros.' : null}
                valor={valor}
                aoMudar={(v) => {
                  setPagando(v ?? 0);
                }}
              />
            </div>
          </div>
          <Pagamentos emBotoes totalCentavos={valor} formas={formas} linhas={linhas} aoMudar={setLinhas} />
        </div>
      </Formulario>
    </Dialogo>
  );
}

function DialogoRenegociar({
  clienteId,
  parcelas,
  aoFechar,
  aoGravar,
}: {
  clienteId: number;
  parcelas: ParcelaFiado[];
  aoFechar: () => void;
  aoGravar: () => void;
}) {
  const avisos = useAvisos();
  const [pedido] = useState(novoPedido);
  const [primeiro, setPrimeiro] = useState(() => somarMeses(hojeNaTela(), 1));
  const [motivo, setMotivo] = useState('');
  return (
    <Dialogo titulo="Mudar vencimento" aoFechar={aoFechar}>
      <Formulario
        aoCancelar={aoFechar}
        aoSalvar={async () => {
          await chamar('rotinas.fiado.renegociar', {
            pedido,
            clienteId,
            parcelaIds: parcelas.map((p) => p.parcelaId),
            primeiroVencimento: primeiro,
            motivo,
          });
          avisos.sucesso('Vencimento mudado. A data antiga ficou guardada na ficha.');
          aoGravar();
        }}
      >
        <CampoData
          rotulo={parcelas.length > 1 ? 'Novo vencimento da primeira parcela' : 'Novo vencimento'}
          nome="primeiroVencimento"
          valor={primeiro}
          aoMudar={setPrimeiro}
        />
        {primeiro && (
          <ul className="rotinas-datas">
            {parcelas.map((p, i) => (
              <li key={p.parcelaId}>
                <span>
                  {nomeDaCompra(p)}
                  {p.totalParcelas > 1 && <small> {p.numero} de {p.totalParcelas}</small>}
                </span>
                <span className="secundario">{formatarDia(p.vencimento)}</span>
                <Icone nome="igual" tamanho={18} />
                <b>{formatarDia(somarMeses(primeiro, i))}</b>
              </li>
            ))}
          </ul>
        )}
        <CampoTexto rotulo="Motivo" nome="motivo" ajuda="Opcional" valor={motivo} aoMudar={setMotivo} />
      </Formulario>
    </Dialogo>
  );
}

function DialogoMotivo({
  titulo,
  valorCentavos,
  explicacao,
  exemplo,
  botao,
  aoFechar,
  aoConfirmar,
}: {
  titulo: string;
  valorCentavos: number;
  explicacao: string;
  exemplo: string;
  botao: string;
  aoFechar: () => void;
  aoConfirmar: (motivo: string) => Promise<void>;
}) {
  const [motivo, setMotivo] = useState('');
  const leuEtiqueta = useLeituraNaJanela();
  return (
    <Dialogo titulo={titulo} aoFechar={aoFechar} icone={{ nome: 'alerta', nivel: 'erro' }}>
      <div>
        <Formulario aoCancelar={aoFechar} textoCancelar="Voltar" textoSalvar={botao} aoSalvar={() => aoConfirmar(motivo)}>
          <p className="rotinas-pergunta-forte">{formatarDinheiro(valorCentavos)}</p>
          <p>{explicacao}</p>
          {leuEtiqueta && <AvisoLeituraNaJanela />}
          {/* Não tem volta: só o botão confirma, nunca um Enter no campo. */}
          <div onKeyDown={semGravarComEnter}>
            <CampoTexto rotulo="Motivo" nome="motivo" ajuda={exemplo} valor={motivo} aoMudar={setMotivo} autoFocus />
          </div>
        </Formulario>
      </div>
    </Dialogo>
  );
}
