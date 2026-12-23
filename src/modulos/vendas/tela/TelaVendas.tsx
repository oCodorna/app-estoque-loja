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
  Dialogo,
  EstadoVazio,
  Formulario,
  Pagina,
  Tabela,
  useAvisos,
  type Coluna,
} from '../../../tela/componentes';
import { chamar, useConsulta } from '../../../tela/ponte';
import { FORMAS_VENDA, type DestinoFiadoPago, type DevolucaoResumo, type SituacaoVenda, type VendaDetalhe, type VendaResumo } from '../contrato';
import { BotoesImprimir, Dados, EtiquetaSituacao, rotuloForma, SeletorPeriodo, Voltar } from './comum';
import { datasDoPeriodo, periodo, useGuardado } from './guardado';

export const COLUNAS_VENDA: Coluna<VendaResumo>[] = [
  {
    titulo: 'Venda',
    ordenarPor: (v) => v.id,
    conteudo: (v) => (
      <>
        nº {v.id} <EtiquetaSituacao situacao={v.situacao} />
        {v.temDevolucao && <span className="etiqueta">Teve devolução</span>}
      </>
    ),
  },
  { titulo: 'Data', ordenarPor: (v) => v.criadoEm, conteudo: (v) => formatarMomento(v.criadoEm) },
  { titulo: 'Cliente', ordenarPor: (v) => v.clienteNome ?? '', conteudo: (v) => v.clienteNome ?? '—' },
  { titulo: 'Vendedor', ordenarPor: (v) => v.vendedorNome ?? '', conteudo: (v) => v.vendedorNome ?? '—' },
  { titulo: 'Pagamento', conteudo: (v) => v.formas.map(rotuloForma).join(', ') || '—' },
  { titulo: 'Total', alinhar: 'direita', ordenarPor: (v) => v.totalCentavos, conteudo: (v) => formatarDinheiro(v.totalCentavos) },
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
      <div className="campos-lado-a-lado">
        <CampoTexto
          rotulo="Buscar"
          dica="Número, cliente, peça ou leitor"
          valor={filtro.texto}
          aoMudar={(t) => {
            mudar({ texto: t });
          }}
          autoFocus
        />
        <SeletorPeriodo
          valor={filtro.periodo}
          aoMudar={(p) => {
            mudar({ periodo: p });
          }}
        />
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
          opcoes={[
            { valor: 'concluida' as SituacaoVenda, rotulo: 'Válidas' },
            { valor: 'cancelada' as SituacaoVenda, rotulo: 'Canceladas' },
          ]}
          aoMudar={(situacao) => {
            mudar({ situacao });
          }}
        />
      </div>
      {lista.erro && <p role="alert">{lista.erro}</p>}
      {lista.dados && (
        <p aria-live="polite">
          <strong>
            {lista.dados.quantidade} {lista.dados.quantidade === 1 ? 'venda válida' : 'vendas válidas'} ·{' '}
            {formatarDinheiro(lista.dados.totalCentavos)}
          </strong>
          {lista.dados.cortada && ' (a lista mostra as 500 mais novas: diminua o período para ver as outras)'}
          <br />
          <span className="secundario">Numa troca, conta só a diferença paga. Peças devolvidas não são descontadas aqui.</span>
        </p>
      )}
      <Tabela
        rotulo="Vendas feitas"
        linhas={lista.dados?.vendas}
        carregando={lista.carregando}
        colunas={COLUNAS_VENDA}
        chave={(v) => v.id}
        aoAbrir={(v) => void navegar(`/vendas/feitas/${v.id}`)}
        vazio={<EstadoVazio titulo="Nenhuma venda com esses filtros.">Mude o período ou a busca.</EstadoVazio>}
      />
    </Pagina>
  );
}

export function ListaDevolucoes({ devolucoes }: { devolucoes: DevolucaoResumo[] }) {
  const navegar = useNavigate();
  return (
    <Tabela
      rotulo="Trocas e devoluções"
      linhas={devolucoes}
      chave={(d) => d.id}
      aoAbrir={(d) => void navegar(`/vendas/trocas/feita/${d.id}`)}
      vazio={<EstadoVazio titulo="Nenhuma troca ou devolução." />}
      colunas={[
        {
          titulo: 'Número',
          conteudo: (d) => (
            <>
              nº {d.id} · {d.vendaNovaId ? 'Troca' : 'Devolução'} <EtiquetaSituacao situacao={d.situacao} />
            </>
          ),
        },
        { titulo: 'Data', conteudo: (d) => formatarMomento(d.criadoEm) },
        { titulo: 'Venda original', conteudo: (d) => (d.vendaId ? `nº ${d.vendaId}` : '—') },
        { titulo: 'Cliente', conteudo: (d) => d.clienteNome ?? '—' },
        { titulo: 'Motivo', conteudo: (d) => d.motivo },
        { titulo: 'Valor', alinhar: 'direita', conteudo: (d) => formatarDinheiro(d.totalCentavos) },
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
  if (!v) {
    return (
      <Pagina titulo={`Venda nº ${vendaId}`} acoes={<Voltar para="/vendas/feitas">Ver vendas feitas</Voltar>}>
        <p role={consulta.erro ? 'alert' : undefined}>{consulta.erro ?? 'Carregando…'}</p>
      </Pagina>
    );
  }
  const valida = v.situacao === 'concluida';
  const temDevolucao = v.devolucoes.some((d) => d.situacao === 'concluida');
  return (
    <Pagina titulo={`Venda nº ${v.id}`} descricao={formatarMomento(v.criadoEm)} acoes={<Voltar para="/vendas/feitas">Ver vendas feitas</Voltar>}>
      {!valida && (
        <AvisoFixo nivel="erro">
          Venda cancelada em {formatarMomento(v.canceladaEm ?? '')}. Motivo: {v.motivoCancelamento}
        </AvisoFixo>
      )}
      <div className="pagina-acoes">
        <BotoesImprimir documento={{ tipo: 'venda', id: v.id }} />
        {valida && <Botao onClick={() => void navegar(`/vendas/trocas/${v.id}`)}>Trocar ou devolver</Botao>}
        {valida && !temDevolucao && v.veioDaTroca === null && (
          <Botao
            tipo="perigo"
            onClick={() => {
              setCancelando(true);
            }}
          >
            Cancelar venda
          </Botao>
        )}
      </div>
      {valida && temDevolucao && (
        <p className="secundario">Para cancelar esta venda, cancele antes a troca ou devolução que está no fim da tela.</p>
      )}
      {v.veioDaTroca !== null && (
        <AvisoFixo nivel="info" acao={<Voltar para={`/vendas/trocas/feita/${v.veioDaTroca}`}>Ver a troca</Voltar>}>
          Esta venda é a parte nova da troca nº {v.veioDaTroca}.
        </AvisoFixo>
      )}
      <div className="cartao">
        <Dados
          itens={[
            ['Cliente', v.clienteId ? <Link key="k" to={`/vendas/clientes/${v.clienteId}`}>{v.clienteNome}</Link> : 'Não informado'],
            ['Vendedor', v.vendedorNome ?? 'Não informado'],
            ...(v.condicionalId
              ? [['Veio da condicional', <Link key="o" to={`/rotinas/condicional/${v.condicionalId}`}>nº {v.condicionalId}</Link>] as [string, ReactNode]]
              : []),
            ['Desconto na venda', formatarDinheiro(v.descontoCentavos)],
            ['Total', <strong key="t">{formatarDinheiro(v.totalCentavos)}</strong>],
          ]}
        />
        {v.observacao && <p className="vendas-observacao">Observação: {v.observacao}</p>}
      </div>
      <h2>Peças</h2>
      <Tabela
        rotulo="Peças da venda"
        linhas={v.itens}
        chave={(i) => i.id}
        colunas={[
          {
            titulo: 'Peça',
            conteudo: (i) => (
              <>
                {i.descricao} {i.devolvida > 0 && <span className="etiqueta">{i.devolvida} devolvida(s)</span>}
              </>
            ),
          },
          { titulo: 'Quantidade', alinhar: 'direita', conteudo: (i) => i.quantidade },
          { titulo: 'Preço', alinhar: 'direita', conteudo: (i) => formatarDinheiro(i.precoUnitarioCentavos) },
          { titulo: 'Desconto', alinhar: 'direita', conteudo: (i) => formatarDinheiro(i.quantidade * i.precoUnitarioCentavos - i.pagoCentavos) },
          { titulo: 'Pago', alinhar: 'direita', conteudo: (i) => formatarDinheiro(i.pagoCentavos) },
        ]}
      />
      <h2>Pagamento</h2>
      <ListaPagamentos venda={v} />
      {v.parcelas.length > 0 && v.clienteId && (
        <p>
          <Link to={`/rotinas/fiado/${v.clienteId}`}>Ver o fiado de {v.clienteNome}</Link>
        </p>
      )}
      {v.devolucoes.length > 0 && (
        <>
          <h2>Trocas e devoluções</h2>
          <ListaDevolucoes devolucoes={v.devolucoes} />
        </>
      )}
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

export function ListaPagamentos({ venda: v }: { venda: VendaDetalhe }) {
  return (
    <div className="cartao">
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
              {p.numero}ª parcela, {formatarDia(p.vencimento)}: {formatarDinheiro(p.valorCentavos)}{' '}
              {p.abertoCentavos === 0 ? '(quitada)' : `(faltam ${formatarDinheiro(p.abertoCentavos)})`}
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
    <Dialogo titulo={`Cancelar a venda nº ${venda.id}?`} aoFechar={aoFechar}>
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
        <p>As peças voltam para o estoque. Não dá para desfazer.</p>
        {devolver.length > 0 && (
          <div>
            Devolva ao cliente:
            <ul>
              {devolver.map((p, i) => (
                <li key={i}>
                  {formatarDinheiro(p.valorCentavos)} em {rotuloForma(p.forma).toLowerCase()}
                  {(p.forma === 'debito' || p.forma === 'credito') && ' (faça o estorno na maquininha)'}
                  {p.forma === 'credito_loja' && ' (volta sozinho para o saldo dele)'}
                </li>
              ))}
            </ul>
          </div>
        )}
        {venda.fiadoAbertoCentavos > 0 && <p>O que falta pagar do fiado ({formatarDinheiro(venda.fiadoAbertoCentavos)}) deixa de ser cobrado.</p>}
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
