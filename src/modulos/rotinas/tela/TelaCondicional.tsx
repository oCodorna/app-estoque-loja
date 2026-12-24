import { Fragment, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { ConfigLoja } from '../../../compartilhado/config-loja';
import { formatarDia, formatarMomento, somarMeses } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import { avisoReativados } from '../../../compartilhado/texto';
import type { FormaPagamento } from '../../../compartilhado/dominio';
import {
  AcoesDoFormulario,
  AvisoFixo,
  Botao,
  CampoData,
  CampoDinheiro,
  CampoNumero,
  ComPapel,
  Dialogo,
  EstadoErro,
  Formulario,
  Icone,
  Pagina,
  Papel,
  Situacao,
  Tabela,
  TotalDoPapel,
  useAvisos,
  useConfirmar,
  type Coluna,
} from '../../../tela/componentes';
import { esquecer, useGuardado } from '../../../tela/guardado';
import { focarLeitor, useLeitorNaTela } from '../../../tela/leitor';
import { useLeitorNaQuantidade } from '../../../tela/leitor-na-quantidade';
import { chamar, ErroOperacao, useConsulta } from '../../../tela/ponte';
import type { Condicional, CondicionalItem } from '../contrato';
import { AvisoCaixaFechado, CampoLeitor, hojeNaTela, novoPedido, plural, useAcao } from './comuns';
import { LeituraNaPergunta, PecaDaLista, semGravarComEnter, usePecasPorCodigo, VoltarALista } from './condicional-fiado';
import { linhaInicial, paraEnviar } from './pagamentos';
import { Pagamentos } from './Pagamentos';

const FORMAS: FormaPagamento[] = ['dinheiro', 'pix', 'debito', 'credito', 'crediario', 'transferencia', 'credito_loja'];

export function TelaCondicional() {
  const id = Number(useParams().id);
  const navegar = useNavigate();
  const avisos = useAvisos();
  const confirmar = useConfirmar();
  const acao = useAcao();
  const [mudandoPrazo, setMudandoPrazo] = useState(false);
  const consulta = useConsulta('rotinas.condicional.obter', { id });
  const config = useConsulta('configuracoes.loja.ler');
  const c = consulta.dados;
  const pecas = usePecasPorCodigo(c?.itens.map((i) => i.codigoBarras) ?? []);
  const voltar = <VoltarALista aoVoltar={() => void navegar('/rotinas/condicional')} />;
  if (!c || !config.dados) {
    return (
      <Pagina titulo="Condicional" acoes={voltar}>
        {(consulta.erro ?? config.erro) && (
          <EstadoErro
            aoTentarDeNovo={() => {
              consulta.recarregar();
              config.recarregar();
            }}
          >
            {consulta.erro ?? config.erro}
          </EstadoErro>
        )}
      </Pagina>
    );
  }
  const aberta = c.status === 'aberta';
  const cancelar = () =>
    acao.executar(async () => {
      const sim = await confirmar({
        titulo: `Cancelar a condicional nº ${id}?`,
        mensagem: (
          <>
            <p className="rotinas-pergunta-forte">{plural(c.pecasPendentes, 'peça volta', 'peças voltam')} para o estoque da loja.</p>
            <p>Use só se o cliente devolveu tudo ou se foi lançada por engano. Não dá para desfazer.</p>
            <LeituraNaPergunta />
          </>
        ),
        confirmar: 'Cancelar condicional',
        perigo: true,
      });
      if (!sim) return;
      const { reativados } = await chamar('rotinas.condicional.cancelar', { id });
      avisos.sucesso('Condicional cancelada. As peças voltaram para o estoque.');
      if (reativados.length > 0) avisos.sucesso(avisoReativados(reativados));
      consulta.recarregar();
    });
  const comprovante = () =>
    acao.executar(async () => {
      const caminho = await chamar('rotinas.condicional.comprovante', { id });
      if (caminho) avisos.sucesso('Comprovante salvo. Imprima pelo programa que abriu.');
    });
  return (
    <Pagina
      titulo={`Condicional nº ${id}`}
      acoes={
        <>
          {voltar}
          {aberta && c.itens.every((i) => i.vendida === 0) && (
            <Botao tipo="discreto" disabled={acao.ocupado} onClick={() => void cancelar()}>
              Cancelar condicional
            </Botao>
          )}
          {c.status !== 'cancelada' && (
            <Botao disabled={acao.ocupado} onClick={() => void comprovante()}>
              <Icone nome="impressora" /> Comprovante em PDF
            </Botao>
          )}
        </>
      }
    >
      {consulta.erro && <AvisoFixo nivel="erro">{consulta.erro}</AvisoFixo>}
      <dl className="rotinas-quem">
        <div>
          <dt>Cliente</dt>
          <dd>
            <Link to={`/vendas/clientes/${c.clienteId}`}>{c.clienteNome}</Link>
            {c.telefone && <small>{c.telefone}</small>}
          </dd>
        </div>
        <div>
          <dt>Levou em</dt>
          <dd>
            {formatarMomento(c.criadoEm)}
            {c.vendedorNome && <small>com {c.vendedorNome}</small>}
          </dd>
        </div>
        <div>
          <dt>Devolver até</dt>
          <dd>
            {formatarDia(c.retornoPrevisto)}
            {c.diasAtraso > 0 && <Situacao nivel="erro">Atrasada {plural(c.diasAtraso, 'dia', 'dias')}</Situacao>}
            {aberta && (
              <Botao
                tipo="discreto"
                onClick={() => {
                  setMudandoPrazo(true);
                }}
              >
                Mudar prazo
              </Botao>
            )}
          </dd>
        </div>
        {!aberta && (
          <div>
            <dt>Situação</dt>
            <dd>
              <Situacao>{c.status === 'encerrada' ? 'Encerrada' : 'Cancelada'}</Situacao>
            </dd>
          </div>
        )}
        {c.vendas.length > 0 && (
          <div>
            <dt>Vendas</dt>
            <dd>
              {c.vendas.map((v) => (
                <Fragment key={v.id}>
                  <Link to={`/vendas/feitas/${v.id}`}>Venda nº {v.id}</Link>
                  <small>
                    {formatarDinheiro(v.totalCentavos)}
                    {v.cancelada && ' (cancelada)'}
                  </small>
                </Fragment>
              ))}
            </dd>
          </div>
        )}
        {c.observacao && (
          <div className="rotinas-quem-observacao">
            <dt>Observação</dt>
            <dd>{c.observacao}</dd>
          </div>
        )}
      </dl>
      {aberta ? (
        // Depois de um acerto parcial as quantidades mudam e o formulário começa limpo.
        <Acerto
          key={c.itens.map((i) => i.pendente).join()}
          condicional={c}
          config={config.dados}
          pecas={pecas}
          aoGravar={consulta.recarregar}
        />
      ) : (
        <Tabela
          rotulo="Peças"
          linhas={c.itens}
          chave={(i) => i.id}
          colunas={[
            {
              titulo: 'Peça',
              conteudo: (i) => <PecaDaLista peca={pecas.get(i.codigoBarras)} descricao={i.descricao} detalhe={formatarDinheiro(i.precoCentavos)} />,
            },
            { titulo: 'Levou', alinhar: 'direita', conteudo: (i) => i.quantidade },
            { titulo: 'Voltou', alinhar: 'direita', conteudo: (i) => <Quantas n={i.devolvida} /> },
            { titulo: 'Comprou', alinhar: 'direita', conteudo: (i) => <Quantas n={i.vendida} /> },
          ]}
        />
      )}
      {mudandoPrazo && (
        <MudarPrazo
          condicional={c}
          aoFechar={() => {
            setMudandoPrazo(false);
          }}
          aoGravar={() => {
            setMudandoPrazo(false);
            consulta.recarregar();
          }}
        />
      )}
    </Pagina>
  );
}

/** Zero apagado: o que aconteceu salta aos olhos. */
const Quantas = ({ n }: { n: number }) => (n > 0 ? <b>{n}</b> : <span className="secundario">—</span>);

function MudarPrazo({ condicional, aoFechar, aoGravar }: { condicional: Condicional; aoFechar: () => void; aoGravar: () => void }) {
  const hoje = hojeNaTela();
  const [dia, setDia] = useState(condicional.retornoPrevisto > hoje ? condicional.retornoPrevisto : hoje);
  const avisos = useAvisos();
  return (
    <Dialogo titulo="Mudar prazo de devolução" aoFechar={aoFechar}>
      <Formulario
        aoCancelar={aoFechar}
        aoSalvar={async () => {
          await chamar('rotinas.condicional.mudarPrazo', { id: condicional.id, retornoPrevisto: dia });
          avisos.sucesso(`Novo prazo: ${formatarDia(dia)}.`);
          aoGravar();
        }}
      >
        <p>
          {plural(condicional.pecasPendentes, 'peça', 'peças')} com {condicional.clienteNome}. O prazo de agora é{' '}
          <b>{formatarDia(condicional.retornoPrevisto)}</b>.
        </p>
        <CampoData rotulo="Devolver até" nome="retornoPrevisto" valor={dia} aoMudar={setDia} />
      </Formulario>
    </Dialogo>
  );
}

type Quantidades = Record<number, { voltou: number | null; comprou: number | null }>;

function Acerto({
  condicional,
  config,
  pecas,
  aoGravar,
}: {
  condicional: Condicional;
  config: ConfigLoja;
  pecas: ReturnType<typeof usePecasPorCodigo>;
  aoGravar: () => void;
}) {
  const avisos = useAvisos();
  const confirmar = useConfirmar();
  const hoje = hojeNaTela();
  const leitor = useLeitorNaTela<HTMLDivElement>();
  const pendentes = condicional.itens.filter((i) => i.pendente > 0);
  // Com as quantidades na chave, o que foi digitado antes de outro acerto não volta.
  const guardado = `rotinas.acerto.${condicional.id}.${condicional.itens.map((i) => i.pendente).join()}`;
  const [t, setT] = useGuardado(guardado, {
    pedido: novoPedido(),
    quantidades: {} as Quantidades,
    desconto: null as number | null,
    linhas: [linhaInicial()],
    parcelas: 1 as number | null,
    vencimento: somarMeses(hoje, 1),
    novoRetorno: null as string | null,
  });
  const { pedido, quantidades, desconto, linhas, parcelas, vencimento } = t;
  const novoRetorno = t.novoRetorno ?? (condicional.retornoPrevisto > hoje ? condicional.retornoPrevisto : hoje);
  const guardar =
    <C extends keyof typeof t>(campo: C) =>
    (valor: (typeof t)[C]) => {
      setT((antes) => ({ ...antes, [campo]: valor }));
    };
  const setQuantidades = (mudanca: (antes: Quantidades) => Quantidades) => {
    setT((antes) => ({ ...antes, quantidades: mudanca(antes.quantidades) }));
  };

  const de = (i: CondicionalItem) => ({ voltou: quantidades[i.id]?.voltou ?? 0, comprou: quantidades[i.id]?.comprou ?? 0 });
  const mudar = (i: CondicionalItem, partes: Partial<Quantidades[number]>) => {
    setQuantidades((q) => ({ ...q, [i.id]: { voltou: q[i.id]?.voltou ?? null, comprou: q[i.id]?.comprou ?? null, ...partes } }));
  };
  /** Preenche só o que falta: o que já foi marcado do outro lado fica como está. */
  const oResto = (qual: 'voltou' | 'comprou') => {
    const outro = qual === 'voltou' ? 'comprou' : 'voltou';
    setQuantidades((q) =>
      Object.fromEntries(
        pendentes.map((i) => {
          const antes = q[i.id] ?? { voltou: null, comprou: null };
          return [i.id, { ...antes, [qual]: Math.max(0, i.pendente - (antes[outro] ?? 0)) || null }];
        }),
      ),
    );
  };
  const lerDevolvida = (codigo: string) => {
    const item = pendentes.find((i) => i.codigoBarras === codigo);
    if (!item) {
      avisos.erro(`A peça de código ${codigo} não está nesta condicional.`);
      return;
    }
    if (de(item).voltou >= item.pendente) {
      avisos.erro(
        `Nesta condicional só há ${plural(item.pendente, 'peça', 'peças')} de ${item.descricao} com o cliente. A leitura a mais não foi marcada: veja se a peça é de outra condicional.`,
      );
      return;
    }
    // Todas já marcadas: a peça está na mão de quem lê, então não foi comprada.
    if (de(item).voltou + de(item).comprou >= item.pendente) {
      avisos.sucesso(`1 peça de ${item.descricao} passou de “Comprou” para “Voltaram”.`);
    }
    setQuantidades((q) => {
      const antes = q[item.id] ?? { voltou: null, comprou: null };
      const voltou = Math.min(item.pendente, (antes.voltou ?? 0) + 1);
      return { ...q, [item.id]: { voltou, comprou: Math.min(antes.comprou ?? 0, item.pendente - voltou) || null } };
    });
  };

  useLeitorNaQuantidade((codigo) => {
    focarLeitor(leitor);
    lerDevolvida(codigo);
  });

  const pecasVoltaram = pendentes.reduce((s, i) => s + de(i).voltou, 0);
  const pecasCompradas = pendentes.reduce((s, i) => s + de(i).comprou, 0);
  const marcadas = pecasVoltaram + pecasCompradas;
  const continuam = condicional.pecasPendentes - marcadas;
  const subtotal = pendentes.reduce((s, i) => s + de(i).comprou * i.precoCentavos, 0);
  const total = Math.max(0, subtotal - (desconto ?? 0));
  const temFiado = pecasCompradas > 0 && linhas.some((l) => l.forma === 'crediario');

  const colunas: Coluna<CondicionalItem>[] = [
    {
      titulo: 'Peça',
      conteudo: (i) => (
        <PecaDaLista
          peca={pecas.get(i.codigoBarras)}
          descricao={i.descricao}
          detalhe={
            <>
              {formatarDinheiro(i.precoCentavos)} · está com <b>{i.pendente}</b>
            </>
          }
        />
      ),
    },
    {
      titulo: 'Voltaram',
      conteudo: (i) => (
        <div className={de(i).voltou > 0 ? 'rotinas-marcou-voltou' : undefined}>
          <CampoNumero
            rotulo={`Voltaram: ${i.descricao}`}
            valor={quantidades[i.id]?.voltou ?? null}
            erro={de(i).voltou + de(i).comprou > i.pendente ? `Só levou ${i.pendente}` : null}
            aoMudar={(voltou) => {
              mudar(i, { voltou });
            }}
          />
        </div>
      ),
    },
    {
      titulo: 'Comprou',
      conteudo: (i) => (
        <div className={de(i).comprou > 0 ? 'rotinas-marcou-comprou' : undefined}>
          <CampoNumero
            rotulo={`Comprou: ${i.descricao}`}
            valor={quantidades[i.id]?.comprou ?? null}
            aoMudar={(comprou) => {
              mudar(i, { comprou });
            }}
          />
        </div>
      ),
    },
    {
      titulo: 'Continua',
      alinhar: 'direita',
      conteudo: (i) => {
        const n = Math.max(0, i.pendente - de(i).voltou - de(i).comprou);
        return n > 0 ? <b className={marcadas > 0 ? 'rotinas-continua' : undefined}>{n}</b> : <Icone nome="certo" className="rotinas-resolvida" />;
      },
    },
  ];

  const gravar = async () => {
    const descontoAlto = subtotal > 0 && ((desconto ?? 0) * 10_000) / subtotal > config['vendas.desconto_maximo_pontos'];
    const pagamentos = pecasCompradas > 0 ? paraEnviar(linhas, total) : [];
    const troco = pagamentos.reduce((s, p) => s + Math.max(0, (p.entregueCentavos ?? p.valorCentavos) - p.valorCentavos), 0);
    const partes = [
      pecasVoltaram > 0 && `${plural(pecasVoltaram, 'peça volta', 'peças voltam')} para a loja.`,
      pecasCompradas > 0 && `${plural(pecasCompradas, 'peça vendida', 'peças vendidas')} por ${formatarDinheiro(total)}.`,
      troco > 0 && `Troco para o cliente: ${formatarDinheiro(troco)}.`,
      continuam > 0 && `${plural(continuam, 'peça continua', 'peças continuam')} com o cliente até ${formatarDia(novoRetorno)} e não ${continuam === 1 ? 'está sendo cobrada' : 'estão sendo cobradas'}. Se o cliente ficou com ${continuam === 1 ? 'ela' : 'elas'}, volte e use “Comprou o resto”.`,
      descontoAlto && 'Atenção: o desconto está acima do combinado para a loja.',
    ].filter((p) => p !== false);
    if (pecasVoltaram + pecasCompradas > 0) {
      const sim = await confirmar({
        titulo: 'Gravar o acerto?',
        mensagem: (
          <>
            {partes.map((p, i) => (
              <p key={p} className={i === 0 ? 'rotinas-pergunta-forte' : p.includes('continua') ? 'rotinas-pergunta-continua' : undefined}>
                {p}
              </p>
            ))}
            <LeituraNaPergunta />
          </>
        ),
        confirmar: 'Gravar acerto',
      });
      if (!sim) return;
    }
    const enviar = (ignorarLimite: boolean) =>
      chamar('rotinas.condicional.acertar', {
        pedido,
        id: condicional.id,
        itens: pendentes.map((i) => ({ itemId: i.id, devolver: de(i).voltou, vender: de(i).comprou })),
        descontoCentavos: pecasCompradas > 0 ? (desconto ?? 0) : 0,
        pagamentos,
        ...(temFiado ? { fiado: { parcelas: parcelas ?? 0, primeiroVencimento: vencimento, ignorarLimite } } : {}),
        novoRetorno: continuam > 0 ? novoRetorno : null,
      });
    const r = await enviar(false).catch(async (erro: unknown) => {
      const passouDoLimite = erro instanceof ErroOperacao && erro.codigo === 'conflito' && erro.campo === 'fiado';
      if (!passouDoLimite) throw erro;
      const sim = await confirmar({
        titulo: 'Passar do limite de fiado?',
        mensagem: (
          <>
            <p>Com esta venda, o cliente fica devendo mais que o limite combinado para ele.</p>
            <LeituraNaPergunta />
          </>
        ),
        confirmar: 'Vender mesmo assim',
      });
      return sim ? enviar(true) : null;
    });
    if (!r) return;
    esquecer(guardado);
    avisos.sucesso(
      [
        r.vendaId ? `Venda nº ${r.vendaId} gravada.` : 'Devolução gravada.',
        r.trocoCentavos > 0 && `Troco: ${formatarDinheiro(r.trocoCentavos)}.`,
        r.encerrada && 'Condicional encerrada.',
      ]
        .filter(Boolean)
        .join(' '),
    );
    if (r.reativados.length > 0) avisos.sucesso(avisoReativados(r.reativados));
    aoGravar();
  };

  const papel = (
    <Papel
      rotulo="Acerto"
      pe={
        <>
          <Restante quantas={continuam} marcou={marcadas > 0}>
            <CampoData
              rotulo={`Novo prazo para ${plural(continuam, 'peça que continua', 'peças que continuam')} com o cliente`}
              nome="novoRetorno"
              valor={novoRetorno}
              aoMudar={guardar('novoRetorno')}
            />
          </Restante>
          {pecasCompradas > 0 && <TotalDoPapel rotulo="Total a pagar">{formatarDinheiro(total)}</TotalDoPapel>}
          <AcoesDoFormulario />
        </>
      }
    >
      <h2>Acerto</h2>
      {marcadas === 0 ? (
        <p className="secundario">Diga quantas peças voltaram e quantas o cliente comprou.</p>
      ) : (
        <dl className="rotinas-contas-do-acerto">
          <div>
            <dt>Voltaram</dt>
            <dd>{plural(pecasVoltaram, 'peça', 'peças')}</dd>
          </div>
          <div>
            <dt>Comprou</dt>
            <dd>
              {plural(pecasCompradas, 'peça', 'peças')}
              {pecasCompradas > 0 && <b>{formatarDinheiro(subtotal)}</b>}
            </dd>
          </div>
        </dl>
      )}
      {pecasCompradas > 0 && (
        <>
          <AvisoCaixaFechado />
          <div className="rotinas-campo-em-linha">
            <CampoDinheiro
              rotulo="Desconto"
              nome="descontoCentavos"
              valor={desconto}
              erro={(desconto ?? 0) > subtotal ? 'É maior que a venda.' : null}
              aoMudar={guardar('desconto')}
            />
          </div>
          <Pagamentos totalCentavos={total} formas={FORMAS} linhas={linhas} aoMudar={guardar('linhas')} />
          {temFiado && (
            <div className="rotinas-campo-em-linha rotinas-combinado">
              <CampoNumero
                rotulo="Parcelas do fiado"
                nome="fiado"
                ajuda={config['crediario.max_parcelas'] > 0 ? `Até ${config['crediario.max_parcelas']}` : undefined}
                valor={parcelas}
                aoMudar={guardar('parcelas')}
              />
              <CampoData rotulo="Primeiro vencimento" nome="fiado.primeiroVencimento" valor={vencimento} aoMudar={guardar('vencimento')} />
            </div>
          )}
        </>
      )}
    </Papel>
  );

  return (
    <Formulario textoSalvar="Gravar acerto" aoSalvar={gravar} acoesNoPapel>
      <ComPapel
        papel={papel}
        topo={
          <div ref={leitor} className="rotinas-leitor">
            <CampoLeitor
              rotulo="Passe o leitor nas peças que voltaram"
              ajuda="Ou digite as quantidades na lista abaixo."
              aoLer={lerDevolvida}
              autoFocus
            />
          </div>
        }
      >
        <div className="rotinas-tabela-campos rotinas-acerto-pecas" onKeyDown={semGravarComEnter}>
          <Tabela
            rotulo="Peças com o cliente"
            titulo="Peças com o cliente"
            linhas={pendentes}
            colunas={colunas}
            chave={(i) => i.id}
            extra={
              <div className="rotinas-botoes-do-resto">
                <Botao
                  tipo="discreto"
                  disabled={marcadas === 0}
                  onClick={() => {
                    setQuantidades(() => ({}));
                  }}
                >
                  Limpar
                </Botao>
                <Botao
                  onClick={() => {
                    oResto('voltou');
                  }}
                >
                  O resto voltou
                </Botao>
                <Botao
                  onClick={() => {
                    oResto('comprou');
                  }}
                >
                  Comprou o resto
                </Botao>
              </div>
            }
          />
        </div>
      </ComPapel>
    </Formulario>
  );
}

/** O que ainda fica com o cliente, logo acima do botão de gravar: é onde mais se erra. */
function Restante({ quantas, marcou, children }: { quantas: number; marcou: boolean; children: ReactNode }) {
  if (quantas <= 0) {
    return (
      <p className="rotinas-restante rotinas-restante-nada" role="status">
        <Icone nome="feito" tamanho={24} /> <span>Nenhuma peça continua com o cliente</span>
      </p>
    );
  }
  return (
    <div className={marcou ? 'rotinas-restante rotinas-restante-atencao' : 'rotinas-restante'}>
      <p role="status">
        <strong key={quantas} className="numero-vivo">
          {quantas}
        </strong>{' '}
        <span>{quantas === 1 ? 'peça continua com o cliente' : 'peças continuam com o cliente'}</span>
      </p>
      {marcou && (
        <div className="rotinas-novo-prazo">
          <span aria-hidden="true">Novo prazo</span>
          {children}
        </div>
      )}
    </div>
  );
}
