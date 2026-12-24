import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { formatarMomento, lerData } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import { Botao, Dica, EstadoErro, Icone, Pagina, Passos, Trocador, useAvisos, type NomeIcone } from '../../../tela/componentes';
import { useApareceu } from '../../../tela/fichas';
import { chamar, useConsulta } from '../../../tela/ponte';
import type { Alerta, Comparacao, IdRelatorio, Painel, PassoInicial, TipoAlerta } from '../contrato';
import { formatarValorDe } from '../formatar';
import { Barras, Grafico } from './Grafico';
import './relatorios.css';

const porExtenso = (dia: string) => {
  const texto = lerData(dia).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  return texto.charAt(0).toUpperCase() + texto.slice(1);
};

export function TelaPainel() {
  const navegar = useNavigate();
  const { erro: avisarErro } = useAvisos();
  const { dados: p, erro, recarregar } = useConsulta('relatorios.painel.ler');
  // As despesas de todo mês nascem ao abrir o programa, para o aviso de contas já contar com elas. Repetir não duplica.
  useEffect(() => {
    chamar('rotinas.contas.gerarFixas').then((criadas) => {
      if (criadas > 0) recarregar();
    }, avisarErro);
  }, [recarregar, avisarErro]);
  return (
    <Pagina
      titulo={p?.primeirosPassos ? 'Vamos começar' : 'Início'}
      descricao={p && porExtenso(p.hoje)}
      acoes={
        p && !p.primeirosPassos ? (
          <Botao tipo="principal" onClick={() => void navegar('/vendas/nova')}>
            <Icone nome="vender" /> Nova venda
          </Botao>
        ) : undefined
      }
    >
      {erro && <EstadoErro aoTentarDeNovo={recarregar}>{erro}</EstadoErro>}
      {!p && !erro && <p className="carregando">Carregando…</p>}
      {p?.primeirosPassos && <PrimeirosPassos passos={p.primeirosPassos} alertas={p.alertas} />}
      {p && !p.primeirosPassos && (
        <>
          <Resumo p={p} />
          <div className="relatorios-meio">
            <Grafico dados={p.ultimosDias} comHoje />
            <Alertas alertas={p.alertas} />
          </div>
          <DetalheDoMes />
        </>
      )}
    </Pagina>
  );
}

/** Loja nova: o passo da vez em destaque; ao lado, o que pede atenção e a saída para quem está trocando de computador. */
function PrimeirosPassos({ passos, alertas }: { passos: PassoInicial[]; alertas: Alerta[] }) {
  return (
    <div className="relatorios-comeco">
      <section className="cartao relatorios-passos">
        <h2>Siga estes passos, na ordem</h2>
        <Passos passos={passos.map((s) => ({ titulo: <Link to={s.destino}>{s.titulo}</Link>, detalhe: s.detalhe, feito: s.feito }))} />
      </section>
      <div className="relatorios-comeco-lado">
        {alertas.length > 0 && <Alertas alertas={alertas} />}
        <p className="relatorios-outro-computador">
          Já usava em outro computador? <Link to="/configuracoes/backup">Restaure a cópia</Link> antes de começar.
        </p>
      </div>
    </div>
  );
}

const vendas = (n: number) => `${n} ${n === 1 ? 'venda' : 'vendas'}`;

/** O dia numa etiqueta grande; o mês e o caixa ao lado, sem moldura, para o dia ser o que se vê primeiro. */
function Resumo({ p }: { p: Painel }) {
  return (
    <div className="relatorios-topo">
      <section className="relatorios-hoje">
        <h2>
          Vendas de hoje <Dica sobre="Vendas de hoje">Já com descontos, trocas e devoluções.</Dica>
        </h2>
        <strong className="numero-grande">
          <Dinheiro centavos={p.vendasHoje.valorCentavos} />
        </strong>
        <Diferenca c={p.vendasHoje} />
        <p className="relatorios-hoje-pe">
          <span>
            <b>{p.numeroVendasHoje}</b> {p.numeroVendasHoje === 1 ? 'venda' : 'vendas'}
          </span>
          <span>
            Lucro bruto <b>{formatarDinheiro(p.lucroHojeCentavos)}</b>
          </span>
        </p>
      </section>
      <dl className="relatorios-mes">
        <Medida titulo="Vendas do mês" ajuda={`${vendas(p.numeroVendasMes)}, do dia 1 até agora.`} valor={formatarDinheiro(p.vendasMes.valorCentavos)}>
          <Diferenca c={p.vendasMes} />
        </Medida>
        <Medida
          titulo="Lucro bruto do mês"
          naBorda
          ajuda="Vendas menos o custo das peças. Ainda falta tirar as despesas."
          valor={formatarDinheiro(p.lucroMesCentavos)}
          negativo={p.lucroMesCentavos < 0}
        >
          {p.margemMes !== null && (
            <>
              <span className="relatorios-margem" aria-hidden="true">
                <i style={{ width: `${Math.max(0, Math.min(1, p.margemMes)) * 100}%` }} />
              </span>
              {formatarValorDe('percentual', p.margemMes)} das vendas
            </>
          )}
        </Medida>
        <Medida
          titulo="Ticket médio do mês"
          ajuda="Quanto cada cliente gasta, em média, por compra. Na troca, só conta a diferença paga."
          valor={formatarValorDe('dinheiro', p.ticketMesCentavos)}
        >
          em {vendas(p.numeroVendasMes)}
        </Medida>
        <Medida
          titulo="Caixa"
          naBorda
          ajuda={
            p.caixa
              ? `Aberto em ${formatarMomento(p.caixa.abertoEm)}. Em Pix, cartão e outras formas: ${formatarDinheiro(p.caixa.outrasFormasCentavos)}.`
              : 'Para vender, abra o caixa do dia.'
          }
          valor={p.caixa ? 'Aberto' : 'Fechado'}
        >
          {p.caixa && <>Na gaveta: {formatarDinheiro(p.caixa.dinheiroCentavos)}. </>}
          <Link to="/vendas/caixa">{p.caixa ? 'Ver o caixa' : 'Abrir o caixa'}</Link>
        </Medida>
      </dl>
    </div>
  );
}

/** "R$" e os centavos menores: o olho cai no valor. */
function Dinheiro({ centavos }: { centavos: number }) {
  const [, antes = '', inteiro = '', depois = ''] = /^(\D*)([\d.]+)(,\d+)$/.exec(formatarDinheiro(centavos)) ?? [];
  return (
    <span className={centavos < 0 ? 'relatorios-negativo' : undefined}>
      <small>{antes}</small>
      {inteiro}
      <small>{depois}</small>
    </span>
  );
}

function Medida({
  titulo,
  ajuda,
  valor,
  negativo = false,
  naBorda = false,
  children,
}: {
  titulo: string;
  ajuda: string;
  valor: string;
  negativo?: boolean;
  /** Na coluna da direita, a explicação abre para o lado de dentro. */
  naBorda?: boolean;
  children?: ReactNode;
}) {
  return (
    <div>
      <dt>
        {titulo}{' '}
        <Dica sobre={titulo} lado={naBorda ? 'esquerda' : 'centro'}>
          {ajuda}
        </Dica>
      </dt>
      <dd className={negativo ? 'numero-grande relatorios-negativo' : 'numero-grande'}>{valor}</dd>
      <dd>{children}</dd>
    </div>
  );
}

/** Seta e palavra dizem se subiu ou desceu; a cor só reforça. */
function Diferenca({ c }: { c: Comparacao }) {
  if (c.variacao === null) return <span className="relatorios-diferenca">Sem vendas para comparar ({c.comparadoCom}).</span>;
  const subiu = c.variacao >= 0;
  const quanto = formatarValorDe('percentual', Math.abs(c.variacao));
  return (
    <span className="relatorios-diferenca" title={`Antes: ${formatarDinheiro(c.anteriorCentavos)}`}>
      <b className={c.variacao === 0 ? '' : subiu ? 'relatorios-subiu' : 'relatorios-negativo'}>
        {c.variacao === 0 ? 'Igual' : subiu ? `▲ ${quanto} a mais` : `▼ ${quanto} a menos`}
      </b>{' '}
      que {c.comparadoCom}
    </span>
  );
}

const ICONE_ALERTA: Record<TipoAlerta, NomeIcone> = {
  backup: 'copiaAtencao',
  caixa: 'caixa',
  fiado: 'fiado',
  contas: 'contas',
  condicional: 'condicional',
  estoque_baixo: 'caixas',
  grade_furada: 'gradeFurada',
  pecas_paradas: 'parada',
};

/**
 * Cópia que falhou vem antes de tudo, para nunca ficar entre os recolhidos. Depois resolver, olhar e, no fim, a cópia que só
 * pede atenção: essa já está sempre no pé do menu.
 */
const pesoDoAlerta = (a: Alerta) => (a.tipo === 'backup' ? (a.nivel === 'erro' ? 0 : 3) : a.nivel === 'erro' ? 1 : 2);
const emLista = new Intl.ListFormat('pt-BR');
const ALERTAS_ABERTOS = 4;

/** Os quatro mais importantes ficam à vista; o resto abre num clique, para o quadro caber na primeira tela. */
function Alertas({ alertas }: { alertas: Alerta[] }) {
  const emOrdem = [...alertas].sort((a, b) => pesoDoAlerta(a) - pesoDoAlerta(b));
  // Esconder um só não poupa nada.
  const corte = emOrdem.length > ALERTAS_ABERTOS + 1 ? ALERTAS_ABERTOS : emOrdem.length;
  const recolhidos = emOrdem.slice(corte);
  return (
    <section className="cartao relatorios-alertas">
      <h2>
        Precisa de atenção {alertas.length > 0 && <span className="etiqueta">{alertas.length}</span>}
      </h2>
      {alertas.length === 0 ? (
        <p className="relatorios-tudo-em-dia">
          <Icone nome="feito" /> Tudo em dia. Nenhum aviso agora.
        </p>
      ) : (
        <>
          <LinhasDeAlerta alertas={emOrdem.slice(0, corte)} />
          {recolhidos.length > 0 && (
            <details className="relatorios-mais-alertas">
              <summary>
                <Icone nome="baixo" tamanho={18} />
                <span>
                  Mais {recolhidos.length}: <span>{emLista.format(recolhidos.map((a) => a.titulo))}</span>
                </span>
              </summary>
              <LinhasDeAlerta alertas={recolhidos} />
            </details>
          )}
        </>
      )}
    </section>
  );
}

function LinhasDeAlerta({ alertas }: { alertas: Alerta[] }) {
  return (
    <ul>
      {alertas.map((a) => (
        <li key={a.tipo}>
          <Link className={`relatorios-alerta relatorios-alerta-${a.nivel}`} to={a.destino}>
            <span className="relatorios-alerta-marca">
              <Icone nome={ICONE_ALERTA[a.tipo]} />
              <span className="so-leitor">{a.nivel === 'erro' ? 'Resolver' : 'Olhar'}</span>
            </span>
            <span>
              <b>{a.titulo}</b>
              <span>{a.detalhe}</span>
            </span>
            <Icone nome="direita" tamanho={18} />
          </Link>
        </li>
      ))}
    </ul>
  );
}

const DETALHES: { valor: IdRelatorio; rotulo: string }[] = [
  { valor: 'mais-vendidos', rotulo: 'Mais vendidos' },
  { valor: 'vendas-por', rotulo: 'Categorias' },
  { valor: 'vendas-formas', rotulo: 'Formas de pagamento' },
];

/** Um quadro só, que troca de assunto: os mesmos relatórios do menu, no mês de agora. Só faz a conta quando aparece na tela. */
function DetalheDoMes() {
  const [id, setId] = useState<IdRelatorio>('mais-vendidos');
  const [quadro, apareceu] = useApareceu<HTMLElement>();
  return (
    <section className="cartao relatorios-detalhe" ref={quadro}>
      <header>
        <h2>O mês em detalhe</h2>
        <Trocador rotulo="O que ver do mês" opcoes={DETALHES} valor={id} aoMudar={setId} />
        <Link to={`/relatorios/${id}`}>Abrir o relatório</Link>
      </header>
      <div className="relatorios-detalhe-corpo">{apareceu && <BarrasDoMes key={id} id={id} />}</div>
    </section>
  );
}

function BarrasDoMes({ id }: { id: IdRelatorio }) {
  const { dados: r, erro } = useConsulta('relatorios.relatorio.gerar', { id, filtros: { periodo: 'mes' } });
  if (erro) return <p role="alert">{erro}</p>;
  if (!r) return <p className="carregando">Carregando…</p>;
  if (!r.grafico) return <p className="secundario">Ainda há pouca venda neste mês para comparar.</p>;
  return <Barras dados={{ ...r.grafico, pontos: r.grafico.pontos.slice(0, 6) }} />;
}
