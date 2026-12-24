import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { formatarDia, formatarMomento } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import {
  AvisoFixo,
  Botao,
  ComPapel,
  Dados,
  EstadoVazio,
  Icone,
  LinhaDePeca,
  Pagina,
  Papel,
  Situacao,
  Tabela,
  TotalDoPapel,
  useAvisos,
  type Coluna,
} from '../../../tela/componentes';
import { chamar, useConsulta } from '../../../tela/ponte';
import { STATUS_ENTRADA, type EntradaCompleta, type EntradaLinha } from '../contrato';
import { DialogoMotivo, pecas, plural, Voltar } from './comum';
import { FormularioEntrada } from './FormularioEntrada';

const COLUNAS: Coluna<EntradaLinha>[] = [
  { titulo: 'Data', ordenarPor: (e) => e.data, conteudo: (e) => formatarDia(e.data) },
  {
    titulo: 'Fornecedor',
    ordenarPor: (e) => e.fornecedor ?? '',
    conteudo: (e) => (
      <span className="estoque-duas-linhas">
        <span>
          <b>{e.fornecedor ?? 'Sem fornecedor'}</b>{' '}
          {e.status !== 'confirmada' && <Situacao nivel={e.status === 'rascunho' ? 'atencao' : 'neutro'}>{STATUS_ENTRADA[e.status]}</Situacao>}
        </span>
        <small className="secundario">
          Entrada nº {e.id}
          {e.numeroDocumento && ` · nota ${e.numeroDocumento}`}
        </small>
      </span>
    ),
  },
  { titulo: 'Peças', alinhar: 'direita', ordenarPor: (e) => e.pecas, conteudo: (e) => e.pecas.toLocaleString('pt-BR') },
  {
    titulo: 'Total',
    alinhar: 'direita',
    ordenarPor: (e) => e.totalCentavos,
    conteudo: (e) => <b className={e.status === 'cancelada' ? 'estoque-desfeito' : undefined}>{formatarDinheiro(e.totalCentavos)}</b>,
  },
];

/** "3 P" e "5 do 38": dois números juntos ("5 38") se leem errado. Não quebra no meio da linha. */
const quantasDoTamanho = (i: { quantidade: number; tamanhoNome: string }) =>
  `${i.quantidade}${/^\d/.test(i.tamanhoNome) ? '\u00a0do' : ''}\u00a0${i.tamanhoNome}`;

export function TelaEntradas() {
  const navegar = useNavigate();
  const entradas = useConsulta('estoque.entradas.listar');
  return (
    <Pagina
      titulo="Entrada de mercadoria"
      descricao="Chegou compra do fornecedor? Lance aqui para as peças entrarem no estoque."
      acoes={
        <Botao tipo="principal" onClick={() => void navegar('/estoque/entradas/nova')}>
          <Icone nome="mais" /> Nova entrada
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
  if (entrada.dados.status === 'rascunho') return <FormularioEntrada rascunho={entrada.dados} produtoInicial={null} aoConcluir={entrada.recarregar} />;
  return <DetalheEntrada entrada={entrada.dados} aoMudar={entrada.recarregar} />;
}

const SITUACAO_CONTA = { aberta: 'A pagar', paga: 'Paga', cancelada: 'Cancelada' };

type ItemDaEntrada = EntradaCompleta['itens'][number];
/** As peças como chegaram: um grupo por produto e, dentro, uma linha por cor. */
function porProduto(itens: readonly ItemDaEntrada[]) {
  const grupos = new Map<number, { id: number; nome: string; itens: ItemDaEntrada[]; cores: Map<string, ItemDaEntrada[]> }>();
  for (const i of itens) {
    let grupo = grupos.get(i.produtoId);
    if (!grupo) grupos.set(i.produtoId, (grupo = { id: i.produtoId, nome: i.produtoNome, itens: [], cores: new Map() }));
    grupo.itens.push(i);
    grupo.cores.set(i.corNome, [...(grupo.cores.get(i.corNome) ?? []), i]);
  }
  return [...grupos.values()].map((g) => ({
    ...g,
    quantidade: g.itens.reduce((s, i) => s + i.quantidade, 0),
    valor: g.itens.reduce((s, i) => s + i.quantidade * i.custoCentavos, 0),
    custos: [...new Set(g.itens.map((i) => i.custoCentavos))].sort((a, b) => a - b),
  }));
}

function DetalheEntrada({ entrada: e, aoMudar }: { entrada: EntradaCompleta; aoMudar: () => void }) {
  const navegar = useNavigate();
  const avisos = useAvisos();
  const opcoes = useConsulta('estoque.opcoes.listar');
  const [cancelando, setCancelando] = useState(false);
  const total = e.itens.reduce((s, i) => s + i.quantidade, 0);
  const hexDe = (cor: string) => opcoes.dados?.cores.find((c) => c.nome === cor)?.hex;
  const grupos = porProduto(e.itens);
  const valores: [string, string][] = [['Valor das peças', formatarDinheiro(grupos.reduce((s, g) => s + g.valor, 0))]];
  if (e.freteCentavos > 0) valores.push(['Frete', formatarDinheiro(e.freteCentavos)]);
  if (e.descontoCentavos > 0) valores.push(['Desconto', `− ${formatarDinheiro(e.descontoCentavos)}`]);
  return (
    <Pagina
      titulo={`Entrada nº ${e.id}`}
      descricao={[formatarDia(e.data), e.fornecedor ?? 'sem fornecedor', e.numeroDocumento && `nota ${e.numeroDocumento}`]
        .filter(Boolean)
        .join(' · ')}
      acoes={
        <>
          <Voltar aoVoltar={() => void navegar('/estoque/entradas')} />
          {e.status === 'confirmada' && (
            <Botao
              tipo="discreto"
              onClick={() => {
                setCancelando(true);
              }}
            >
              Cancelar entrada
            </Botao>
          )}
        </>
      }
    >
      {e.status === 'cancelada' && (
        <AvisoFixo nivel="atencao">
          Cancelada em {formatarMomento(e.canceladaEm ?? '')}. Motivo: {e.motivoCancelamento}. As peças saíram do estoque.
        </AvisoFixo>
      )}
      <ComPapel
        papel={
          <Papel
            rotulo="Conta da compra"
            pe={
              <>
                <TotalDoPapel rotulo="Total da compra">{formatarDinheiro(e.totalCentavos)}</TotalDoPapel>
                {e.status === 'confirmada' && (
                  <Botao tipo="principal" onClick={() => void navegar(`/estoque/etiquetas?entrada=${e.id}`)}>
                    <Icone nome="etiquetas" /> Fazer etiquetas
                  </Botao>
                )}
              </>
            }
          >
            <Dados itens={[['Chegaram', <b key="pecas">{pecas(total)}</b>], ...valores]} />
            {e.contas.length > 0 && (
              <section className="estoque-contas">
                <h2>Contas a pagar desta compra</h2>
                <ol aria-label="Contas a pagar">
                  {e.contas.map((c) => (
                    <li key={c.id}>
                      <span>{formatarDia(c.vencimento)}</span>
                      {c.status !== 'aberta' && <Situacao nivel={c.status === 'paga' ? 'certo' : 'neutro'}>{SITUACAO_CONTA[c.status]}</Situacao>}
                      <b>{formatarDinheiro(c.valorCentavos)}</b>
                    </li>
                  ))}
                </ol>
              </section>
            )}
            {e.observacao && <p className="estoque-observacao">{e.observacao}</p>}
          </Papel>
        }
      >
        <Tabela
          rotulo="Peças da entrada"
          titulo={plural(grupos.length, 'produto', 'produtos')}
          linhas={grupos}
          chave={(g) => g.id}
          colunas={[
            {
              titulo: 'Peça',
              conteudo: (g) => (
                <LinhaDePeca
                  nome={g.nome}
                  corHex={hexDe(g.itens[0]?.corNome ?? '')}
                  detalhe={
                    <>
                      {[...g.cores].map(([cor, itens]) => (
                        <span key={cor} className="estoque-chegou">
                          {cor}: {itens.map(quantasDoTamanho).join(', ')}
                        </span>
                      ))}
                      <span className="so-na-estreita">
                        Custo {formatarDinheiro(g.custos[0] ?? 0)}
                        {g.custos.length > 1 && ` até ${formatarDinheiro(g.custos.at(-1) ?? 0)}`}
                      </span>
                    </>
                  }
                />
              ),
            },
            { titulo: 'Quantidade', alinhar: 'direita', conteudo: (g) => <b>{g.quantidade}</b> },
            {
              titulo: 'Custo',
              alinhar: 'direita',
              soNaLarga: true,
              conteudo: (g) => (
                <>
                  {formatarDinheiro(g.custos[0] ?? 0)}
                  {g.custos.length > 1 && <small className="secundario estoque-ate">até {formatarDinheiro(g.custos.at(-1) ?? 0)}</small>}
                </>
              ),
            },
            { titulo: 'Total', alinhar: 'direita', conteudo: (g) => <span className="estoque-numa-linha">{formatarDinheiro(g.valor)}</span> },
          ]}
          aoAbrir={(g) => void navegar(`/estoque/consulta/${g.id}`)}
        />
      </ComPapel>
      {cancelando && (
        <DialogoMotivo
          titulo={`Cancelar a entrada nº ${e.id}?`}
          acao="Cancelar entrada"
          semVolta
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
