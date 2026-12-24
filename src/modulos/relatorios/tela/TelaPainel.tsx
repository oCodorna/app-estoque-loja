import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router';
import { formatarDia, formatarMomento } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import { AvisoFixo, Botao, Pagina, useAvisos } from '../../../tela/componentes';
import { chamar, useConsulta } from '../../../tela/ponte';
import type { Alerta, Comparacao, Painel, PassoInicial } from '../contrato';
import { formatarValorDe } from '../formatar';
import { Grafico } from './Grafico';
import './relatorios.css';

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
      descricao={p ? `${p.loja}, ${formatarDia(p.hoje)}` : undefined}
      acoes={
        p && !p.primeirosPassos ? (
          <>
            {p.alertas.length > 0 && (
              <Botao
                onClick={() => {
                  const avisos = document.getElementById('relatorios-avisos');
                  avisos?.scrollIntoView();
                  avisos?.focus();
                }}
              >
                {p.alertas.length === 1 ? 'Ver 1 aviso' : `Ver ${p.alertas.length} avisos`}
              </Botao>
            )}
            <Botao tipo="principal" onClick={() => void navegar('/vendas/nova')}>
              Nova venda
            </Botao>
          </>
        ) : undefined
      }
    >
      {erro && <AvisoFixo nivel="erro">{erro}</AvisoFixo>}
      {!p && !erro && <p className="carregando">Carregando…</p>}
      {p?.primeirosPassos && <PrimeirosPassos passos={p.primeirosPassos} />}
      {p && !p.primeirosPassos && <Resumo p={p} />}
      {p && (p.alertas.length > 0 || !p.primeirosPassos) && <Alertas alertas={p.alertas} />}
      {p && !p.primeirosPassos && <Grafico dados={p.ultimosDias} />}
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
              {s.feito ? '✓' : i + 1}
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

function Resumo({ p }: { p: Painel }) {
  return (
    <ul className="relatorios-numeros">
      <li className="cartao">
        <span>Vendas de hoje</span>
        <strong>{formatarDinheiro(p.vendasHoje.valorCentavos)}</strong>
        <Diferenca c={p.vendasHoje} />
        <small>
          {p.numeroVendasHoje} {p.numeroVendasHoje === 1 ? 'venda' : 'vendas'}. Já com descontos, trocas e devoluções.
        </small>
      </li>
      <li className="cartao">
        <span>Vendas do mês</span>
        <strong>{formatarDinheiro(p.vendasMes.valorCentavos)}</strong>
        <Diferenca c={p.vendasMes} />
        <small>
          {p.numeroVendasMes} {p.numeroVendasMes === 1 ? 'venda' : 'vendas'}, do dia 1 até agora.
        </small>
      </li>
      <li className="cartao">
        <span>Lucro bruto do mês</span>
        <strong className={p.lucroMesCentavos < 0 ? 'relatorios-negativo' : ''}>{formatarDinheiro(p.lucroMesCentavos)}</strong>
        <span>Hoje: {formatarDinheiro(p.lucroHojeCentavos)}</span>
        <small>
          Vendas menos o custo das peças{p.margemMes === null ? '' : ` (${formatarValorDe('percentual', p.margemMes)} das vendas)`}. Ainda falta tirar as
          despesas.
        </small>
      </li>
      <li className="cartao">
        <span>Ticket médio do mês</span>
        <strong>{formatarValorDe('dinheiro', p.ticketMesCentavos)}</strong>
        <small>Quanto cada cliente gasta, em média, por compra. Na troca, só conta a diferença paga.</small>
      </li>
      <li className="cartao">
        <span>Caixa</span>
        <strong>{p.caixa ? 'Aberto' : 'Fechado'}</strong>
        {p.caixa ? (
          <>
            <span>Dinheiro na gaveta: {formatarDinheiro(p.caixa.dinheiroCentavos)}</span>
            <small>
              Aberto em {formatarMomento(p.caixa.abertoEm)}. Em Pix, cartão e outras formas: {formatarDinheiro(p.caixa.outrasFormasCentavos)}.
            </small>
          </>
        ) : (
          <small>Para vender, abra o caixa do dia.</small>
        )}
        <Link to="/vendas/caixa">{p.caixa ? 'Ver o caixa' : 'Abrir o caixa'}</Link>
      </li>
    </ul>
  );
}

/** Seta e palavra dizem se subiu ou desceu; a cor só reforça. */
function Diferenca({ c }: { c: Comparacao }) {
  if (c.variacao === null) return <span className="relatorios-diferenca">Sem vendas para comparar ({c.comparadoCom}).</span>;
  const subiu = c.variacao >= 0;
  const quanto = formatarValorDe('percentual', Math.abs(c.variacao));
  return (
    <span className="relatorios-diferenca">
      <b className={c.variacao === 0 ? '' : subiu ? 'relatorios-subiu' : 'relatorios-negativo'}>
        {c.variacao === 0 ? 'Igual' : subiu ? `▲ ${quanto} a mais` : `▼ ${quanto} a menos`}
      </b>{' '}
      que {c.comparadoCom} ({formatarDinheiro(c.anteriorCentavos)}).
    </span>
  );
}

function Alertas({ alertas }: { alertas: Alerta[] }) {
  return (
    <section className="relatorios-alertas">
      <h2 id="relatorios-avisos" tabIndex={-1}>
        Precisa de atenção
      </h2>
      {alertas.length === 0 ? (
        <p className="cartao">Tudo em dia. Nenhum aviso agora.</p>
      ) : (
        <ul>
          {alertas.map((a) => (
            <li key={a.tipo}>
              <Link className={`relatorios-alerta relatorios-alerta-${a.nivel}`} to={a.destino}>
                <span className="relatorios-alerta-marca">{a.nivel === 'erro' ? 'Resolver' : 'Olhar'}</span>
                <span>
                  <b>{a.titulo}</b>
                  <span>{a.detalhe}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
