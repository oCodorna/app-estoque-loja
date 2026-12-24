import { useDeferredValue, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { formatarDia, formatarMomento } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import { avisoReativados } from '../../../compartilhado/texto';
import type { FormaPagamento } from '../../../compartilhado/dominio';
import {
  AvisoFixo,
  Botao,
  CampoSelecao,
  CampoTexto,
  ComPapel,
  Dados,
  Dialogo,
  EstadoErro,
  EstadoVazio,
  Formulario,
  Icone,
  Numeros,
  Pagina,
  Papel,
  Situacao,
  Tabela,
  TotalDoPapel,
  useAvisos,
  type Coluna,
} from '../../../tela/componentes';
import { chamar, useConsulta } from '../../../tela/ponte';
import { FORMAS_VENDA, type DestinoFiadoPago, type DevolucaoResumo, type SituacaoVenda, type VendaDetalhe, type VendaResumo } from '../contrato';
import { BotoesImprimir, EtiquetaSituacao, PecaDaLista, rotuloForma, SeletorPeriodo, useAparencias, Voltar } from './comum';
import { datasDoPeriodo, periodo, useGuardado } from './guardado';

const formasDe = (v: VendaResumo) => v.formas.map(rotuloForma).join(', ') || '—';
export const COLUNAS_VENDA: Coluna<VendaResumo>[] = [
  {
    titulo: 'Venda',
    ordenarPor: (v) => v.id,
    conteudo: (v) => (
      <>
        <b>nº {v.id}</b> <EtiquetaSituacao situacao={v.situacao} />
        {v.temDevolucao && <Situacao>Teve devolução</Situacao>}
      </>
    ),
  },
  { titulo: 'Data', ordenarPor: (v) => v.criadoEm, conteudo: (v) => formatarMomento(v.criadoEm) },
  { titulo: 'Cliente', ordenarPor: (v) => v.clienteNome ?? '', conteudo: (v) => v.clienteNome ?? <span className="secundario">Sem cliente</span> },
  { titulo: 'Vendedor', soNaLarga: true, ordenarPor: (v) => v.vendedorNome ?? '', conteudo: (v) => v.vendedorNome ?? '—' },
  { titulo: 'Pagamento', conteudo: formasDe },
  { titulo: 'Total', alinhar: 'direita', ordenarPor: (v) => v.totalCentavos, conteudo: (v) => <b>{formatarDinheiro(v.totalCentavos)}</b> },
];

const SITUACOES: { valor: SituacaoVenda; rotulo: string }[] = [
  { valor: 'concluida', rotulo: 'Válidas' },
  { valor: 'cancelada', rotulo: 'Canceladas' },
];

export function TelaVendas() {
  const navegar = useNavigate();
  const [filtro, setFiltro] = useGuardado('vendas.filtro', {
    periodo: periodo('hoje'),
    texto: '',
    vendedorId: null as number | null,
    forma: null as FormaPagamento | null,
    situacao: null as SituacaoVenda | null,
  });
  const texto = useDeferredValue(filtro.texto);
  const usados = [filtro.forma, filtro.vendedorId, filtro.situacao].filter(Boolean).length;
  const [maisFiltros, setMaisFiltros] = useState(usados > 0);
  const vendedores = useConsulta('vendas.vendedores.listar', { incluirInativos: true });
  const lista = useConsulta('vendas.feitas.listar', {
    ...datasDoPeriodo(filtro.periodo),
    texto,
    vendedorId: filtro.vendedorId,
    forma: filtro.forma,
    situacao: filtro.situacao,
  });
  const mudar = (mudanca: Partial<typeof filtro>) => {
    setFiltro((f) => ({ ...f, ...mudanca }));
  };
  return (
    <Pagina titulo="Vendas feitas">
      <div className="vendas-filtros">
        <div className="vendas-filtros-busca">
          <CampoTexto
            rotulo="Buscar"
            dica="Número, cliente, peça ou leitor"
            valor={filtro.texto}
            aoMudar={(t) => {
              mudar({ texto: t });
            }}
            autoFocus
          />
        </div>
        <SeletorPeriodo
          valor={filtro.periodo}
          aoMudar={(p) => {
            mudar({ periodo: p });
          }}
        />
        <Botao
          tipo="discreto"
          aria-expanded={maisFiltros}
          onClick={() => {
            setMaisFiltros((m) => !m);
          }}
        >
          <Icone nome="filtros" tamanho={18} /> Mais filtros{usados > 0 && ` (${usados})`}
        </Botao>
        {maisFiltros && (
          <div className="vendas-mais-filtros">
            <CampoSelecao
              rotulo="Pagamento"
              vazio="Todos"
              valor={filtro.forma}
              opcoes={FORMAS_VENDA.map((f) => ({ valor: f as FormaPagamento, rotulo: rotuloForma(f) }))}
              aoMudar={(forma) => {
                mudar({ forma });
              }}
            />
            <CampoSelecao
              rotulo="Vendedor"
              vazio="Todos"
              valor={filtro.vendedorId}
              opcoes={(vendedores.dados ?? []).map((v) => ({ valor: v.id, rotulo: v.nome }))}
              aoMudar={(vendedorId) => {
                mudar({ vendedorId });
              }}
            />
            <CampoSelecao
              rotulo="Situação"
              vazio="Todas"
              valor={filtro.situacao}
              opcoes={SITUACOES}
              aoMudar={(situacao) => {
                mudar({ situacao });
              }}
            />
          </div>
        )}
      </div>
      {lista.erro && <EstadoErro aoTentarDeNovo={lista.recarregar}>{lista.erro}</EstadoErro>}
      {lista.dados && (
        <div aria-live="polite">
          <Numeros
            itens={[
              {
                rotulo: 'Total do período',
                valor: formatarDinheiro(lista.dados.totalCentavos),
                dica: 'Numa troca, conta só a diferença paga. Peças devolvidas não são descontadas aqui.',
              },
              { rotulo: lista.dados.quantidade === 1 ? 'Venda válida' : 'Vendas válidas', valor: lista.dados.quantidade },
            ]}
          />
          {lista.dados.cortada && <p className="secundario">A lista mostra as 500 mais novas. Diminua o período para ver as outras.</p>}
        </div>
      )}
      <Tabela
        rotulo="Vendas feitas"
        linhas={lista.dados?.vendas}
        carregando={lista.carregando}
        colunas={COLUNAS_VENDA}
        chave={(v) => v.id}
        aoAbrir={(v) => void navegar(`/vendas/feitas/${v.id}`)}
        vazio={<EstadoVazio icone="busca" titulo="Nenhuma venda com esses filtros.">Mude o período ou a busca.</EstadoVazio>}
      />
    </Pagina>
  );
}

/** `daVenda`: dentro da tela da venda, sem repetir de quem e de qual venda é. */
export function ListaDevolucoes({ devolucoes, daVenda = false }: { devolucoes: DevolucaoResumo[] | undefined; daVenda?: boolean }) {
  const navegar = useNavigate();
  return (
    <Tabela
      rotulo="Trocas e devoluções"
      linhas={devolucoes}
      carregando={devolucoes === undefined}
      chave={(d) => d.id}
      aoAbrir={(d) => void navegar(`/vendas/trocas/feita/${d.id}`)}
      vazio={<EstadoVazio titulo="Nenhuma troca ou devolução." />}
      colunas={[
        {
          titulo: 'Número',
          conteudo: (d) => (
            <>
              <b>
                {d.vendaNovaId ? 'Troca' : 'Devolução'} nº {d.id}
              </b>{' '}
              <EtiquetaSituacao situacao={d.situacao} />
            </>
          ),
        },
        { titulo: 'Data', conteudo: (d) => formatarMomento(d.criadoEm) },
        ...(daVenda
          ? []
          : [
              { titulo: 'Venda original', soNaLarga: true, conteudo: (d: DevolucaoResumo) => (d.vendaId ? `nº ${d.vendaId}` : '—') },
              { titulo: 'Cliente', conteudo: (d: DevolucaoResumo) => d.clienteNome ?? <span className="secundario">Sem cliente</span> },
            ]),
        { titulo: 'Motivo', soNaLarga: true, conteudo: (d) => d.motivo },
        { titulo: 'Valor', alinhar: 'direita', conteudo: (d) => <b>{formatarDinheiro(d.totalCentavos)}</b> },
      ]}
    />
  );
}

export function TelaVendaDetalhe() {
  const vendaId = Number(useParams()['id']);
  const consulta = useConsulta('vendas.feitas.obter', { vendaId });
  const [cancelando, setCancelando] = useState(false);
  const navegar = useNavigate();
  const v = consulta.dados;
  const comAparencia = useAparencias(v?.itens.map((i) => i.variacaoId) ?? []);
  const voltar = <Voltar para="/vendas/feitas">Ver vendas feitas</Voltar>;
  if (!v) {
    return (
      <Pagina titulo={`Venda nº ${vendaId}`} acoes={voltar}>
        {consulta.erro ? <EstadoErro aoTentarDeNovo={consulta.recarregar}>{consulta.erro}</EstadoErro> : <p className="carregando">Carregando…</p>}
      </Pagina>
    );
  }
  const valida = v.situacao === 'concluida';
  const temDevolucao = v.devolucoes.some((d) => d.situacao === 'concluida');
  return (
    <Pagina
      titulo={`Venda nº ${v.id}`}
      descricao={formatarMomento(v.criadoEm)}
      acoes={
        <>
          {voltar}
          {valida && !temDevolucao && v.veioDaTroca === null && (
            <Botao
              tipo="discreto"
              onClick={() => {
                setCancelando(true);
              }}
            >
              Cancelar venda
            </Botao>
          )}
          <BotoesImprimir documento={{ tipo: 'venda', id: v.id }} />
          {valida && (
            <Botao onClick={() => void navegar(`/vendas/trocas/${v.id}`)}>
              <Icone nome="troca" tamanho={18} /> Trocar ou devolver
            </Botao>
          )}
        </>
      }
    >
      {!valida && (
        <AvisoFixo nivel="erro">
          Venda cancelada em {formatarMomento(v.canceladaEm ?? '')}. Motivo: {v.motivoCancelamento}
        </AvisoFixo>
      )}
      {v.veioDaTroca !== null && (
        <AvisoFixo nivel="info" acao={<Botao onClick={() => void navegar(`/vendas/trocas/feita/${v.veioDaTroca}`)}>Ver a troca</Botao>}>
          Esta venda é a parte nova da troca nº {v.veioDaTroca}.
        </AvisoFixo>
      )}
      <ComPapel
        papel={
          <Papel rotulo="Conta da venda" pe={<TotalDoPapel rotulo="Total">{formatarDinheiro(v.totalCentavos)}</TotalDoPapel>}>
            <Dados
              itens={[
                ['Cliente', v.clienteId ? <Link key="k" to={`/vendas/clientes/${v.clienteId}`}>{v.clienteNome}</Link> : 'Não informado'],
                ['Vendedor', v.vendedorNome ?? 'Não informado'],
                ...(v.condicionalId
                  ? [['Veio da condicional', <Link key="o" to={`/rotinas/condicional/${v.condicionalId}`}>nº {v.condicionalId}</Link>] as [string, ReactNode]]
                  : []),
                ...(v.descontoCentavos > 0 ? [['Desconto na venda', `- ${formatarDinheiro(v.descontoCentavos)}`] as [string, ReactNode]] : []),
              ]}
            />
            <ListaPagamentos venda={v} />
            {v.parcelas.length > 0 && v.clienteId && (
              <p>
                <Link to={`/rotinas/fiado/${v.clienteId}`}>Ver o fiado de {v.clienteNome}</Link>
              </p>
            )}
            {v.observacao && <p className="vendas-observacao">Observação: {v.observacao}</p>}
          </Papel>
        }
      >
        <Tabela
          rotulo="Peças da venda"
          linhas={v.itens.map(comAparencia)}
          chave={(i) => i.id}
          colunas={[
            {
              titulo: 'Peça',
              conteudo: (i) => {
                const desconto = i.quantidade * i.precoUnitarioCentavos - i.pagoCentavos;
                return (
                  <PecaDaLista peca={i} aoLado={i.devolvida > 0 && <Situacao>{i.devolvida === 1 ? '1 devolvida' : `${i.devolvida} devolvidas`}</Situacao>}>
                    <span className="vendas-junto">{formatarDinheiro(i.precoUnitarioCentavos)} cada</span>
                    {/* O espaço fica fora do trecho que não quebra: é ali que a linha muda na tela estreita. */}
                    {desconto > 0 && <> <span className="vendas-junto">· desconto de {formatarDinheiro(desconto)}</span></>}
                  </PecaDaLista>
                );
              },
            },
            { titulo: 'Quantidade', alinhar: 'direita', conteudo: (i) => i.quantidade },
            { titulo: 'Pago', alinhar: 'direita', conteudo: (i) => <b>{formatarDinheiro(i.pagoCentavos)}</b> },
          ]}
        />
        {v.devolucoes.length > 0 && (
          <>
            <h2>Trocas e devoluções</h2>
            <ListaDevolucoes devolucoes={v.devolucoes} daVenda />
          </>
        )}
        {valida && temDevolucao && <p className="secundario">Para cancelar esta venda, cancele antes a troca ou devolução desta lista.</p>}
      </ComPapel>
      {cancelando && (
        <DialogoCancelar
          venda={v}
          aoFechar={() => {
            setCancelando(false);
          }}
          aoCancelar={() => {
            setCancelando(false);
            consulta.recarregar();
          }}
        />
      )}
    </Pagina>
  );
}

/** Como foi pago, dentro do papel da venda ou da troca. */
export function ListaPagamentos({ venda: v }: { venda: VendaDetalhe }) {
  return (
    <div className="vendas-pago">
      <h2>Pagamento</h2>
      {v.pagamentos.length === 0 && <p>Sem pagamento.</p>}
      <Dados
        itens={[
          ...v.pagamentos.map((p, i): [string, string] => [
            `${v.pagamentos.length > 1 ? `${i + 1}. ` : ''}${rotuloForma(p.forma)}${p.parcelasCartao > 1 ? ` em ${p.parcelasCartao}x` : ''}`,
            formatarDinheiro(p.valorCentavos),
          ]),
          ...(v.trocoCentavos > 0 ? ([['Troco', formatarDinheiro(v.trocoCentavos)]] as [string, string][]) : []),
        ]}
      />
      {v.parcelas.length > 0 && (
        <ul className="vendas-parcelas">
          {v.parcelas.map((p) => (
            <li key={p.numero}>
              <span>
                {p.numero}ª parcela, {formatarDia(p.vencimento)}
              </span>
              <span>
                {p.abertoCentavos === 0
                  ? 'Quitada'
                  : p.abertoCentavos === p.valorCentavos
                    ? formatarDinheiro(p.valorCentavos)
                    : `Faltam ${formatarDinheiro(p.abertoCentavos)} de ${formatarDinheiro(p.valorCentavos)}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function DialogoCancelar({ venda, aoFechar, aoCancelar }: { venda: VendaDetalhe; aoFechar: () => void; aoCancelar: () => void }) {
  const [motivo, setMotivo] = useState('');
  const [destino, setDestino] = useState<DestinoFiadoPago | null>(null);
  const avisos = useAvisos();
  const devolver = venda.pagamentos.filter((p) => p.forma !== 'crediario' && p.forma !== 'troca');
  return (
    <Dialogo titulo={`Cancelar a venda nº ${venda.id}?`} aoFechar={aoFechar} icone={{ nome: 'alerta', nivel: 'erro' }}>
      <Formulario
        textoSalvar="Cancelar a venda"
        textoCancelar="Voltar"
        aoCancelar={aoFechar}
        aoSalvar={async () => {
          const { reativados } = await chamar('vendas.feitas.cancelar', { vendaId: venda.id, motivo, devolverFiadoPagoEm: destino });
          avisos.sucesso(`Venda nº ${venda.id} cancelada.`);
          if (reativados.length > 0) avisos.sucesso(avisoReativados(reativados));
          aoCancelar();
        }}
      >
        <ul className="vendas-o-que-volta">
          <li>As peças voltam para o estoque.</li>
          {devolver.map((p, i) => (
            <li key={i}>
              Devolva ao cliente <b>{formatarDinheiro(p.valorCentavos)}</b> em {rotuloForma(p.forma).toLowerCase()}
              {(p.forma === 'debito' || p.forma === 'credito') && ' (faça o estorno na maquininha)'}
              {p.forma === 'credito_loja' && ' (volta sozinho para o saldo dele)'}.
            </li>
          ))}
          {venda.fiadoAbertoCentavos > 0 && (
            <li>
              O que falta pagar do fiado, <b>{formatarDinheiro(venda.fiadoAbertoCentavos)}</b>, deixa de ser cobrado.
            </li>
          )}
          <li>Não dá para desfazer.</li>
        </ul>
        {venda.fiadoPagoCentavos > 0 && (
          <CampoSelecao
            rotulo={`O cliente já pagou ${formatarDinheiro(venda.fiadoPagoCentavos)} do fiado. Como devolver?`}
            nome="devolverFiadoPagoEm"
            valor={destino}
            aoMudar={setDestino}
            opcoes={[
              { valor: 'credito', rotulo: 'Deixar como crédito na loja' },
              { valor: 'dinheiro', rotulo: 'Devolver em dinheiro' },
              { valor: 'pix', rotulo: 'Devolver por Pix' },
            ]}
          />
        )}
        <CampoTexto rotulo="Motivo" nome="motivo" valor={motivo} aoMudar={setMotivo} dica="Ex.: cliente desistiu" />
      </Formulario>
    </Dialogo>
  );
}
