import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { formatarMomento, lerData } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import { AvisoFixo, Botao, Dica, Icone, Pagina, useAvisos, type NomeIcone } from '../../../tela/componentes';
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
      {erro && <AvisoFixo nivel="erro">{erro}</AvisoFixo>}
      {!p && !erro && <p className="carregando">Carregando…</p>}
      {p?.primeirosPassos && <PrimeirosPassos passos={p.primeirosPassos} />}
      {p?.primeirosPassos && p.alertas.length > 0 && <Alertas alertas={p.alertas} />}
      {p && !p.primeirosPassos && (
        <>
          <Resumo p={p} />
          <div className="relatorios-meio">
            <Grafico dados={p.ultimosDias} />
            <Alertas alertas={p.alertas} />
          </div>
          <DetalheDoMes />
        </>
      )}
    </Pagina>
  );
}

function PrimeirosPassos({ passos }: { passos: PassoInicial[] }) {
  const proximo = passos.findIndex((s) => !s.feito);
  return (
    <section className="cartao">
      <h2>Siga estes passos, na ordem</h2>
      <p>
        Já usava em outro computador? <Link to="/configuracoes/backup">Restaure a cópia</Link> antes de começar.
      </p>
      <ol className="relatorios-passos">
        {passos.map((s, i) => (
          <li key={s.destino} className={s.feito ? 'relatorios-passo-feito' : i === proximo ? 'relatorios-passo-atual' : ''}>
            <span className="relatorios-passo-numero" aria-hidden="true">
              {s.feito ? <Icone nome="certo" /> : i + 1}
            </span>
            <span>
              <Link to={s.destino}>{s.titulo}</Link>
              {s.feito && <span className="etiqueta">Feito</span>}
              <small>{s.detalhe}</small>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

const vendas = (n: number) => `${n} ${n === 1 ? 'venda' : 'vendas'}`;

/** O dia numa etiqueta grande; o mês e o caixa ao lado, sem moldura, para o dia ser o que se vê primeiro. */
function Resumo({ p }: { p: Painel }) {
  return (
    <div className="relatorios-topo">
      <section className="relatorios-hoje">
        <svg className="relatorios-hoje-fio" width="64" height="120" viewBox="0 0 64 120" aria-hidden="true">
          <path className="fio" d="M62 60C44 60 40 88 26 86S16 58 26 54 30 86 0 74" />
        </svg>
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

function Medida({ titulo, ajuda, valor, negativo = false, children }: { titulo: string; ajuda: string; valor: string; negativo?: boolean; children?: ReactNode }) {
  return (
    <div>
      <dt>
        {titulo} <Dica sobre={titulo}>{ajuda}</Dica>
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

/** Resolver, olhar e, no fim, a cópia de segurança que só pede atenção: essa já está sempre no pé do menu. */
const pesoDoAlerta = (a: Alerta) => (a.nivel === 'erro' ? 0 : a.tipo === 'backup' ? 2 : 1);
const ALERTAS_ABERTOS = 4;

/** Os quatro mais importantes ficam à vista; o resto abre num clique, para o quadro caber na primeira tela. */
function Alertas({ alertas }: { alertas: Alerta[] }) {
  const emOrdem = [...alertas].sort((a, b) => pesoDoAlerta(a) - pesoDoAlerta(b));
  // Esconder um só não poupa nada.
  const corte = emOrdem.length > ALERTAS_ABERTOS + 1 ? ALERTAS_ABERTOS : emOrdem.length;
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
          {corte < emOrdem.length && (
            <details className="relatorios-mais-alertas">
              <summary>
                <Icone nome="baixo" tamanho={18} /> Mais {emOrdem.length - corte} avisos
              </summary>
              <LinhasDeAlerta alertas={emOrdem.slice(corte)} />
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

const DETALHES: { id: IdRelatorio; rotulo: string }[] = [
  { id: 'mais-vendidos', rotulo: 'Mais vendidos' },
  { id: 'vendas-por', rotulo: 'Categorias' },
  { id: 'vendas-formas', rotulo: 'Formas de pagamento' },
];

/** Um quadro só, que troca de assunto: os mesmos relatórios do menu, no mês de agora. */
function DetalheDoMes() {
  const [id, setId] = useState<IdRelatorio>('mais-vendidos');
  const { dados: r, erro } = useConsulta('relatorios.relatorio.gerar', { id, filtros: { periodo: 'mes' } });
  return (
    <section className="cartao relatorios-detalhe">
      <header>
        <h2>O mês em detalhe</h2>
        <div className="relatorios-trocar" role="group" aria-label="O que ver do mês">
          {DETALHES.map((d) => (
            <button
              key={d.id}
              type="button"
              aria-pressed={d.id === id}
              onClick={() => {
                setId(d.id);
              }}
            >
              {d.rotulo}
            </button>
          ))}
        </div>
        <Link to={`/relatorios/${id}`}>Abrir o relatório</Link>
      </header>
      {erro && <p role="alert">{erro}</p>}
      {r?.id === id && (r.grafico ? <Barras key={id} dados={{ ...r.grafico, pontos: r.grafico.pontos.slice(0, 6) }} /> : <p className="secundario">Ainda há pouca venda neste mês para comparar.</p>)}
    </section>
  );
}
