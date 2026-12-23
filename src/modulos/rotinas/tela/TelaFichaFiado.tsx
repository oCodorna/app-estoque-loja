import { useState } from 'react';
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
  Dialogo,
  EstadoVazio,
  Formulario,
  Pagina,
  Tabela,
  useAvisos,
  useConfirmar,
  type Coluna,
} from '../../../tela/componentes';
import { chamar, useConsulta } from '../../../tela/ponte';
import { distribuirRecebimento } from '../calculos';
import type { FichaFiado, ParcelaFiado, RecebimentoFiado } from '../contrato';
import { AvisoCaixaFechado, Cartao, hojeNaTela, novoPedido, plural, Prazo, useAcao } from './comuns';
import { linhaInicial, paraEnviar } from './pagamentos';
import { Pagamentos } from './Pagamentos';

const nomeDaCompra = (p: ParcelaFiado) => (p.vendaId === null ? 'Dívida do caderno' : `Venda nº ${p.vendaId}`);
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
  const voltar = <Botao onClick={() => void navegar('/rotinas/fiado')}>Voltar à lista</Botao>;
  const f = ficha.dados;
  if (!f) {
    return (
      <Pagina titulo="Fiado do cliente" acoes={voltar}>
        {ficha.erro && <AvisoFixo nivel="erro">{ficha.erro}</AvisoFixo>}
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
        <>
          <Prazo diasAtraso={p.diasAtraso}>{formatarDia(p.vencimento)}</Prazo>
          {p.vencimentoOriginal && <div className="secundario">Antes era {formatarDia(p.vencimentoOriginal)}</div>}
        </>
      ),
    },
    { titulo: 'Compra', conteudo: (p) => (p.vendaId === null ? nomeDaCompra(p) : <Link to={`/vendas/feitas/${p.vendaId}`}>{nomeDaCompra(p)}</Link>) },
    { titulo: 'Parcela', conteudo: (p) => `${p.numero} de ${p.totalParcelas}` },
    { titulo: 'Valor', alinhar: 'direita', conteudo: (p) => formatarDinheiro(p.valorCentavos) },
    { titulo: 'Já pagou', alinhar: 'direita', conteudo: (p) => (p.recebidoCentavos > 0 ? formatarDinheiro(p.recebidoCentavos) : '—') },
    {
      titulo: 'Falta pagar',
      alinhar: 'direita',
      ordenarPor: (p) => p.abertoCentavos,
      conteudo: (p) =>
        p.abertoCentavos > 0 ? (
          <>
            <strong>{formatarDinheiro(p.abertoCentavos)}</strong>
            {p.encargosCentavos > 0 && <div className="secundario">+ {formatarDinheiro(p.encargosCentavos)} de multa e juros</div>}
          </>
        ) : (
          <span className="rotinas-ok">Quitada</span>
        ),
    },
  ];
  const compras = [...new Set(abertas.map((p) => p.crediarioId))].map((crediarioId) => {
    const parcelas = abertas.filter((p) => p.crediarioId === crediarioId);
    return { crediarioId, parcelas, nome: parcelas[0] ? nomeDaCompra(parcelas[0]) : '' };
  });

  return (
    <Pagina
      titulo={f.nome}
      descricao={f.telefone ?? 'Sem telefone cadastrado'}
      acoes={
        <>
          {voltar}
          <Botao onClick={() => void navegar(`/vendas/clientes/${clienteId}`)}>Cadastro e compras</Botao>
        </>
      }
    >
      {ficha.erro && <AvisoFixo nivel="erro">{ficha.erro}</AvisoFixo>}
      <div className="rotinas-cartoes">
        <Cartao
          rotulo="Deve no total"
          valor={formatarDinheiro(f.abertoCentavos)}
          detalhe={f.limiteCentavos === null ? 'Sem limite de fiado' : `Limite de ${formatarDinheiro(f.limiteCentavos)}`}
        />
        <Cartao rotulo="Atrasado" alerta={f.atrasadoCentavos > 0} valor={formatarDinheiro(f.atrasadoCentavos)} />
        {f.creditoCentavos > 0 && <Cartao rotulo="Crédito na loja" valor={formatarDinheiro(f.creditoCentavos)} />}
      </div>
      <Tabela
        rotulo="Parcelas"
        linhas={mostrarQuitadas ? f.parcelas : abertas}
        carregando={ficha.carregando}
        colunas={colunas}
        chave={(p) => p.parcelaId}
        extra={
          <>
            <Botao
              tipo="principal"
              disabled={escolhidas.length === 0}
              onClick={() => {
                setJanela({ tipo: 'receber' });
              }}
            >
              Receber {escolhidas.length > 0 && `${plural(escolhidas.length, 'parcela', 'parcelas')}: ${formatarDinheiro(somar(escolhidas))}`}
            </Botao>
            <Botao
              disabled={escolhidas.length === 0}
              onClick={() => {
                setJanela({ tipo: 'renegociar' });
              }}
            >
              Mudar vencimento
            </Botao>
            <Botao
              disabled={escolhidas.length === 0}
              onClick={() => {
                setJanela({ tipo: 'perdoar' });
              }}
            >
              Perdoar dívida
            </Botao>
            <CampoCaixa
              rotulo="Escolher todas"
              marcado={abertas.length > 0 && escolhidas.length === abertas.length}
              aoMudar={(sim) => {
                setMarcadas(sim ? abertas.map((p) => p.parcelaId) : []);
              }}
            />
            <CampoCaixa rotulo="Mostrar quitadas" marcado={mostrarQuitadas} aoMudar={setMostrarQuitadas} />
          </>
        }
        vazio={<EstadoVazio titulo="Este cliente não deve nada." />}
      />
      {compras.length > 0 && (
        <section className="rotinas-secao">
          <h2>Carnê para o cliente</h2>
          <div className="rotinas-linha">
            {compras.map((c) => (
              <Botao
                key={c.crediarioId}
                disabled={acao.ocupado}
                onClick={() => void pdf(() => chamar('rotinas.fiado.carne', { crediarioId: c.crediarioId }), 'Carnê')}
              >
                Carnê: {c.nome} ({plural(c.parcelas.length, 'parcela', 'parcelas')})
              </Botao>
            ))}
          </div>
        </section>
      )}
      {f.recebimentos.length > 0 && (
        <section className="rotinas-secao">
          <h2>Pagamentos que o cliente fez</h2>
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
                      <span className="etiqueta">Desfeito</span> <span className="secundario">{r.motivoCancelamento}</span>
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
        </section>
      )}
      {f.renegociacoes.length > 0 && (
        <section className="rotinas-secao">
          <h2>Vencimentos mudados</h2>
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
        </section>
      )}
      {janela?.tipo === 'receber' && <DialogoReceber ficha={f} parcelas={escolhidas} aoFechar={fechar} aoGravar={aoGravar} />}
      {janela?.tipo === 'renegociar' && (
        <DialogoRenegociar clienteId={clienteId} parcelas={escolhidas} aoFechar={fechar} aoGravar={aoGravar} />
      )}
      {(janela?.tipo === 'perdoar' || janela?.tipo === 'estornar') && (
        <DialogoMotivo
          titulo={janela.tipo === 'perdoar' ? 'Perdoar dívida' : 'Desfazer pagamento'}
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
            mensagem: r.trocoCentavos > 0 ? <p className="rotinas-total">Troco: {formatarDinheiro(r.trocoCentavos)}</p> : 'O valor já está no caixa de hoje.',
            confirmar: 'Gerar recibo em PDF',
            cancelar: 'Fechar sem recibo',
          });
          if (querRecibo) await chamar('rotinas.fiado.recibo', { recebimentoId: r.recebimentoId }).catch(avisos.erro);
        }}
      >
        <AvisoCaixaFechado />
        <div className="campos-lado-a-lado">
          <div className="campo">
            <span>{plural(parcelas.length, 'parcela escolhida', 'parcelas escolhidas')}</span>
            <span className="rotinas-total">{formatarDinheiro(divida)}</span>
          </div>
          <CampoDinheiro
            rotulo="Multa e juros"
            nome="jurosCentavos"
            ajuda={sugestao > 0 ? `Sugerido: ${formatarDinheiro(sugestao)}` : 'Opcional'}
            valor={juros}
            aoMudar={setJuros}
          />
          <CampoDinheiro rotulo="Desconto" nome="descontoCentavos" ajuda="Opcional" valor={desconto} aoMudar={setDesconto} />
        </div>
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
        <Pagamentos totalCentavos={valor} formas={formas} linhas={linhas} aoMudar={setLinhas} />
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
        {parcelas.length > 1 && primeiro && (
          <p>
            As {parcelas.length} parcelas ficam para:{' '}
            {parcelas.map((_, i) => formatarDia(somarMeses(primeiro, i))).join(', ')}.
          </p>
        )}
        <CampoTexto rotulo="Motivo" nome="motivo" ajuda="Opcional" valor={motivo} aoMudar={setMotivo} />
      </Formulario>
    </Dialogo>
  );
}

export function DialogoMotivo({
  titulo,
  explicacao,
  exemplo,
  botao,
  aoFechar,
  aoConfirmar,
}: {
  titulo: string;
  explicacao: string;
  exemplo: string;
  botao: string;
  aoFechar: () => void;
  aoConfirmar: (motivo: string) => Promise<void>;
}) {
  const [motivo, setMotivo] = useState('');
  return (
    <Dialogo titulo={titulo} aoFechar={aoFechar}>
      <Formulario aoCancelar={aoFechar} textoSalvar={botao} aoSalvar={() => aoConfirmar(motivo)}>
        <p>{explicacao}</p>
        <CampoTexto rotulo="Motivo" nome="motivo" ajuda={exemplo} valor={motivo} aoMudar={setMotivo} autoFocus />
      </Formulario>
    </Dialogo>
  );
}
