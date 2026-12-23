import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { formatarDia, formatarMomento } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import { AvisoFixo, Botao, EstadoVazio, Pagina, Tabela, useAvisos, type Coluna } from '../../../tela/componentes';
import { chamar, useConsulta } from '../../../tela/ponte';
import { STATUS_ENTRADA, type EntradaCompleta, type EntradaLinha } from '../contrato';
import { DialogoMotivo, pecas } from './comum';
import { FormularioEntrada } from './FormularioEntrada';

const COLUNAS: Coluna<EntradaLinha>[] = [
  { titulo: 'Nº', ordenarPor: (e) => e.id, conteudo: (e) => e.id },
  { titulo: 'Data', ordenarPor: (e) => e.data, conteudo: (e) => formatarDia(e.data) },
  { titulo: 'Fornecedor', ordenarPor: (e) => e.fornecedor ?? '', conteudo: (e) => e.fornecedor ?? '–' },
  { titulo: 'Nota', conteudo: (e) => e.numeroDocumento ?? '–' },
  { titulo: 'Peças', alinhar: 'direita', ordenarPor: (e) => e.pecas, conteudo: (e) => e.pecas },
  { titulo: 'Total', alinhar: 'direita', ordenarPor: (e) => e.totalCentavos, conteudo: (e) => formatarDinheiro(e.totalCentavos) },
  {
    titulo: 'Situação',
    ordenarPor: (e) => STATUS_ENTRADA[e.status],
    conteudo: (e) => (e.status === 'confirmada' ? STATUS_ENTRADA[e.status] : <span className="etiqueta">{STATUS_ENTRADA[e.status]}</span>),
  },
];

export function TelaEntradas() {
  const navegar = useNavigate();
  const entradas = useConsulta('estoque.entradas.listar');
  return (
    <Pagina
      titulo="Entrada de mercadoria"
      descricao="Chegou compra do fornecedor? Lance aqui para as peças entrarem no estoque."
      acoes={
        <Botao tipo="principal" onClick={() => void navegar('/estoque/entradas/nova')}>
          Nova entrada
        </Botao>
      }
    >
      {entradas.erro && <p role="alert">{entradas.erro}</p>}
      <Tabela
        rotulo="Entradas"
        linhas={entradas.dados}
        carregando={entradas.carregando}
        colunas={COLUNAS}
        chave={(e) => e.id}
        textoBusca={(e) => [e.id, e.fornecedor, e.numeroDocumento, formatarDia(e.data), STATUS_ENTRADA[e.status]].join(' ')}
        dicaBusca="Fornecedor, nota ou data"
        aoAbrir={(e) => void navegar(`/estoque/entradas/${e.id}`)}
        vazio={<EstadoVazio titulo="Nenhuma entrada lançada.">Clique em &quot;Nova entrada&quot; quando chegar mercadoria.</EstadoVazio>}
      />
    </Pagina>
  );
}

/** /estoque/entradas/nova, /estoque/entradas/nova?produto=3 e /estoque/entradas/7 */
export function TelaEntrada() {
  const { id = 'nova' } = useParams();
  const [parametros] = useSearchParams();
  if (id === 'nova') return <FormularioEntrada key="nova" rascunho={null} produtoInicial={Number(parametros.get('produto')) || null} />;
  return <CarregarEntrada key={id} id={Number(id)} />;
}

function CarregarEntrada({ id }: { id: number }) {
  const entrada = useConsulta('estoque.entradas.ler', { id });
  if (!entrada.dados) {
    return (
      <Pagina titulo={`Entrada nº ${id}`}>
        {entrada.erro ? <p role="alert">{entrada.erro}</p> : <p className="carregando">Carregando…</p>}
      </Pagina>
    );
  }
  if (entrada.dados.status === 'rascunho') return <FormularioEntrada rascunho={entrada.dados} produtoInicial={null} />;
  return <DetalheEntrada entrada={entrada.dados} aoMudar={entrada.recarregar} />;
}

const SITUACAO_CONTA = { aberta: 'A pagar', paga: 'Paga', cancelada: 'Cancelada' };

function DetalheEntrada({ entrada: e, aoMudar }: { entrada: EntradaCompleta; aoMudar: () => void }) {
  const navegar = useNavigate();
  const avisos = useAvisos();
  const [cancelando, setCancelando] = useState(false);
  const total = e.itens.reduce((s, i) => s + i.quantidade, 0);
  return (
    <Pagina
      titulo={`Entrada nº ${e.id}`}
      descricao={[formatarDia(e.data), e.fornecedor ?? 'sem fornecedor', e.numeroDocumento && `nota ${e.numeroDocumento}`]
        .filter(Boolean)
        .join(' · ')}
      acoes={
        <>
          <Botao onClick={() => void navegar('/estoque/entradas')}>Voltar</Botao>
          {e.status === 'confirmada' && (
            <>
              <Botao
                onClick={() => {
                  setCancelando(true);
                }}
              >
                Cancelar entrada
              </Botao>
              <Botao tipo="principal" onClick={() => void navegar(`/estoque/etiquetas?entrada=${e.id}`)}>
                Fazer etiquetas
              </Botao>
            </>
          )}
        </>
      }
    >
      {e.status === 'cancelada' && (
        <AvisoFixo nivel="atencao">
          Cancelada em {formatarMomento(e.canceladaEm ?? '')}. Motivo: {e.motivoCancelamento}. As peças saíram do estoque.
        </AvisoFixo>
      )}
      <div className="cartao">
        <div className="estoque-totais">
          <span>
            <b>{pecas(total)}</b>
          </span>
          <span>
            Total da compra: <b>{formatarDinheiro(e.totalCentavos)}</b>
          </span>
          {e.freteCentavos > 0 && <span>Frete: {formatarDinheiro(e.freteCentavos)}</span>}
          {e.descontoCentavos > 0 && <span>Desconto: {formatarDinheiro(e.descontoCentavos)}</span>}
        </div>
        {e.observacao && <p>{e.observacao}</p>}
      </div>
      <Tabela
        rotulo="Peças da entrada"
        linhas={e.itens}
        chave={(i) => i.variacaoId}
        colunas={[
          { titulo: 'Peça', conteudo: (i) => i.descricao },
          { titulo: 'Quantidade', alinhar: 'direita', conteudo: (i) => i.quantidade },
          { titulo: 'Custo', alinhar: 'direita', conteudo: (i) => formatarDinheiro(i.custoCentavos) },
          { titulo: 'Total', alinhar: 'direita', conteudo: (i) => formatarDinheiro(i.quantidade * i.custoCentavos) },
        ]}
        aoAbrir={(i) => void navegar(`/estoque/consulta/${i.produtoId}`)}
      />
      {e.contas.length > 0 && (
        <>
          <h2>Contas a pagar desta compra</h2>
          <Tabela
            rotulo="Contas a pagar"
            linhas={e.contas}
            chave={(c) => c.id}
            colunas={[
              { titulo: 'Parcela', conteudo: (c) => `${c.parcela} de ${e.contas.length}` },
              { titulo: 'Vencimento', conteudo: (c) => formatarDia(c.vencimento) },
              { titulo: 'Valor', alinhar: 'direita', conteudo: (c) => formatarDinheiro(c.valorCentavos) },
              { titulo: 'Situação', conteudo: (c) => SITUACAO_CONTA[c.status] },
            ]}
          />
        </>
      )}
      {cancelando && (
        <DialogoMotivo
          titulo={`Cancelar a entrada nº ${e.id}?`}
          acao="Cancelar entrada"
          explicacao={`${pecas(total)} ${total === 1 ? 'sai' : 'saem'} do estoque${
            e.contas.length > 0 ? ' e as contas a pagar desta compra são canceladas' : ''
          }. Não dá para desfazer: se precisar, lance a entrada de novo.`}
          aoFechar={() => {
            setCancelando(false);
          }}
          aoConfirmar={async (motivo) => {
            await chamar('estoque.entradas.cancelar', { id: e.id, motivo });
            setCancelando(false);
            avisos.sucesso(`Entrada nº ${e.id} cancelada.`);
            aoMudar();
          }}
        />
      )}
    </Pagina>
  );
}
