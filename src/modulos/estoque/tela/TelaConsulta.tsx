import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { formatarMomento } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import { rotuloMovimentacao } from '../../../compartilhado/dominio';
import { Botao, EstadoVazio, Icone, Miniatura, Pagina, PrecoEtiqueta, Tabela, type Coluna } from '../../../tela/componentes';
import { useConsulta } from '../../../tela/ponte';
import type { LinhaHistorico, ProdutoCompleto, ProdutoLinha, VariacaoCompleta } from '../contrato';
import { FiltrosProduto, GradeDoProduto, NomeDoProduto, pecas, PrecoDoProduto, useFiltro } from './comum';

const COLUNAS: Coluna<ProdutoLinha>[] = [
  {
    titulo: 'Produto',
    ordenarPor: (p) => p.nome,
    conteudo: (p) => <NomeDoProduto p={p} />,
  },
  { titulo: 'Cores e tamanhos', conteudo: (p) => <GradeDoProduto p={p} /> },
  { titulo: 'Preço', alinhar: 'direita', ordenarPor: (p) => p.precoMinCentavos, conteudo: (p) => <PrecoDoProduto p={p} /> },
  { titulo: 'Na loja', alinhar: 'direita', ordenarPor: (p) => p.disponivel, conteudo: (p) => <b className="estoque-quantos">{p.disponivel}</b> },
  { titulo: 'Em condicional', alinhar: 'direita', ordenarPor: (p) => p.condicional, conteudo: (p) => p.condicional || '–' },
  {
    titulo: 'Aviso',
    ordenarPor: (p) => -p.abaixoMinimo,
    conteudo: (p) =>
      p.abaixoMinimo > 0 && (
        <span className="estoque-atencao">
          {p.variacoes === 1 ? 'Abaixo do mínimo' : `${p.abaixoMinimo} de ${p.variacoes} abaixo do mínimo`}
        </span>
      ),
  },
];

export function TelaConsulta() {
  const navegar = useNavigate();
  const [filtro, setFiltro] = useFiltro('consulta');
  const opcoes = useConsulta('estoque.opcoes.listar');
  const produtos = useConsulta('estoque.produtos.listar', filtro);
  const somar = (campo: 'disponivel' | 'condicional') => (produtos.dados ?? []).reduce((s, p) => s + p[campo], 0);
  return (
    <Pagina titulo="Consultar estoque" descricao="Escolha um produto para ver os tamanhos, as cores e tudo o que aconteceu com ele.">
      <FiltrosProduto filtro={filtro} aoMudar={setFiltro} opcoes={opcoes.dados} comGrade autoFocus />
      {produtos.erro && <p role="alert">{produtos.erro}</p>}
      {produtos.dados && (
        <div className="estoque-totais" role="status">
          <span>
            Na loja: <b>{pecas(somar('disponivel'))}</b>
          </span>
          <span>
            Em condicional: <b>{pecas(somar('condicional'))}</b>
          </span>
        </div>
      )}
      <Tabela
        rotulo="Estoque"
        linhas={produtos.dados}
        carregando={produtos.carregando}
        colunas={COLUNAS}
        chave={(p) => p.id}
        aoAbrir={(p) => void navegar(`/estoque/consulta/${p.id}`)}
        vazio={<EstadoVazio titulo="Nenhuma peça encontrada.">Confira a escrita ou limpe os filtros.</EstadoVazio>}
      />
    </Pagina>
  );
}

export function TelaPeca() {
  const { id } = useParams();
  const produto = useConsulta('estoque.produtos.ler', { id: Number(id) });
  if (produto.dados) return <Ficha key={id} produto={produto.dados} />;
  return <Pagina titulo="Peça">{produto.erro ? <p role="alert">{produto.erro}</p> : <p className="carregando">Carregando…</p>}</Pagina>;
}

const POR_VEZ = 100;
const comSinal = (n: number) => (n > 0 ? `+${n}` : String(n));

/** Tela do documento que mexeu no estoque: [antes do número, depois do número]. Ajuste e planilha não têm tela. */
const ORIGENS: Partial<Record<LinhaHistorico['origemTipo'], [string, string]>> = {
  entrada: ['/estoque/entradas/', ''],
  venda: ['/vendas/feitas/', ''],
  devolucao: ['/vendas/trocas/feita/', ''],
  condicional: ['/rotinas/condicional/', ''],
  balanco: ['/rotinas/balanco/', '/revisao'],
};

const colunasHistorico = (abrir: (endereco: string) => void): Coluna<LinhaHistorico>[] => [
  { titulo: 'Quando', conteudo: (l) => formatarMomento(l.criadoEm) },
  { titulo: 'Peça', conteudo: (l) => l.variacao },
  {
    titulo: 'O que aconteceu',
    conteudo: (l) => (
      <span className="estoque-aconteceu">
        <Icone nome={l.deltaDisponivel < 0 ? 'saiu' : 'entrou'} tamanho={16} className={l.deltaDisponivel < 0 ? 'estoque-saiu' : 'estoque-entrou'} />
        {/* "Venda nº 330" já diz que foi venda. */}
        <b>{l.origem.startsWith(rotuloMovimentacao(l.tipo)) ? l.origem : rotuloMovimentacao(l.tipo)}</b> {l.estornada && <span className="etiqueta">Desfeito depois</span>}
        {l.origemId !== null && ORIGENS[l.origemTipo] && (
          <Botao
            tipo="discreto"
            aria-label={`Ver ${l.origem}`}
            onClick={() => {
              abrir(`${ORIGENS[l.origemTipo]?.[0] ?? '/'}${l.origemId}${ORIGENS[l.origemTipo]?.[1] ?? ''}`);
            }}
          >
            Ver
          </Botao>
        )}
        <span className="secundario">
          {!l.origem.startsWith(rotuloMovimentacao(l.tipo)) && l.origem}
          {!l.origem.startsWith(l.motivo) && ` · ${l.motivo}`}
          {l.observacao && ` · ${l.observacao}`}
        </span>
      </span>
    ),
  },
  { titulo: 'Na loja', alinhar: 'direita', conteudo: (l) => (l.deltaDisponivel === 0 ? '–' : comSinal(l.deltaDisponivel)) },
  { titulo: 'Condicional', alinhar: 'direita', conteudo: (l) => (l.deltaCondicional === 0 ? '–' : comSinal(l.deltaCondicional)) },
  { titulo: 'Ficou com', alinhar: 'direita', conteudo: (l) => <b>{l.saldoDepois}</b> },
];

function Ficha({ produto }: { produto: ProdutoCompleto }) {
  const navegar = useNavigate();
  const [escolhida, setEscolhida] = useState<VariacaoCompleta | null>(null);
  const [limite, setLimite] = useState(POR_VEZ);
  const historico = useConsulta('estoque.produtos.historico', { produtoId: produto.id, variacaoId: escolhida?.id ?? null, limite });
  const mostradas = produto.variacoes.filter((v) => v.ativo || v.disponivel !== 0 || v.condicional !== 0);
  const total = (campo: 'disponivel' | 'condicional') => mostradas.reduce((s, v) => s + v[campo], 0);
  const linhas = historico.dados?.linhas;
  return (
    <Pagina
      titulo={produto.nome}
      descricao={[produto.referencia && `Referência ${produto.referencia}`, !produto.ativo && 'Desativado'].filter(Boolean).join(' · ')}
      acoes={
        <>
          <Botao onClick={() => void navegar('/estoque/consulta')}>Voltar</Botao>
          <Botao onClick={() => void navegar(`/estoque/etiquetas?produto=${produto.id}`)}>Etiquetas</Botao>
          <Botao onClick={() => void navegar(`/estoque/produtos/${produto.id}`)}>Editar produto</Botao>
        </>
      }
    >
      <div className="cartao estoque-ficha">
        <aside className="estoque-ficha-peca">
          <Miniatura nome={produto.nome} foto={produto.foto} corHex={(escolhida ?? mostradas[0])?.corHex} tamanho={escolhida?.tamanhoNome} lado={176} />
          <PrecoEtiqueta antigoCentavos={produto.precoPromocionalCentavos === null ? null : produto.precoCentavos}>
            <span className="so-leitor">{produto.precoPromocionalCentavos === null ? 'Preço: ' : 'Promoção: '}</span>
            {formatarDinheiro(produto.precoPromocionalCentavos ?? produto.precoCentavos)}
          </PrecoEtiqueta>
        </aside>
        <div className="estoque-pilha">
          <div className="estoque-totais">
            <span>
              <b>{total('disponivel')}</b> {total('disponivel') === 1 ? 'peça na loja' : 'peças na loja'}
            </span>
            <span>
              <b>{total('condicional')}</b> em condicional
            </span>
            <span className="secundario">Clique num número para ver só aquela peça.</span>
          </div>
          <GradeSaldo
            variacoes={mostradas}
            minimo={produto.estoqueMinimo}
            escolhida={escolhida}
            aoEscolher={(v) => {
              setEscolhida(v.id === escolhida?.id ? null : v);
              setLimite(POR_VEZ);
            }}
          />
        </div>
      </div>
      {escolhida && (
        <div className="cartao estoque-bloco-topo estoque-escolhida" role="status">
          <span>
            <b>
              {escolhida.corNome} {escolhida.tamanhoNome}
            </b>{' '}
            · código {escolhida.codigoBarras} · {formatarDinheiro(escolhida.precoAtualCentavos)} · custo{' '}
            {formatarDinheiro(escolhida.custoAtualCentavos)}
          </span>
          <span className="acoes">
            {escolhida.ativo && produto.ativo && (
              <Botao onClick={() => void navegar(`/estoque/ajustes?codigo=${encodeURIComponent(escolhida.codigoBarras)}`)}>
                Ajustar esta peça
              </Botao>
            )}
            <Botao
              onClick={() => {
                setEscolhida(null);
              }}
            >
              Ver todas
            </Botao>
          </span>
        </div>
      )}
      <h2 className="estoque-historico">
        Histórico {escolhida ? `de ${escolhida.corNome} ${escolhida.tamanhoNome}` : 'de todos os tamanhos e cores'}
      </h2>
      {historico.erro && <p role="alert">{historico.erro}</p>}
      <Tabela
        rotulo="Histórico"
        linhas={linhas}
        carregando={historico.carregando}
        colunas={colunasHistorico((endereco) => void navegar(endereco))}
        chave={(l) => l.id}
        vazio={<EstadoVazio titulo="Nada aconteceu com esta peça ainda." />}
      />
      {linhas && historico.dados && historico.dados.total > linhas.length && (
        <Botao
          onClick={() => {
            setLimite((n) => n + POR_VEZ);
          }}
        >
          Mostrar mais antigos ({historico.dados.total - linhas.length})
        </Botao>
      )}
    </Pagina>
  );
}

/** Cor × tamanho com o que tem de cada. Escolher uma peça filtra o histórico. */
function GradeSaldo({
  variacoes,
  minimo,
  escolhida,
  aoEscolher,
}: {
  variacoes: VariacaoCompleta[];
  minimo: number;
  escolhida: VariacaoCompleta | null;
  aoEscolher: (v: VariacaoCompleta) => void;
}) {
  const opcoes = useConsulta('estoque.opcoes.listar');
  const cores = [...new Map(variacoes.map((v) => [v.corId, { nome: v.corNome, hex: v.corHex }]))];
  const tamanhos = (opcoes.dados?.tamanhos ?? []).filter((t) => variacoes.some((v) => v.tamanhoId === t.id));
  return (
    <div className="tabela-rolagem">
      <table className="grade estoque-saldo" aria-label="Quantidade por cor e tamanho">
        <thead>
          <tr>
            <th scope="col">Cor</th>
            {tamanhos.map((t) => (
              <th key={t.id} scope="col">
                {t.nome}
              </th>
            ))}
            <th scope="col">Total</th>
          </tr>
        </thead>
        <tbody>
          {cores.map(([corId, cor]) => (
            <tr key={corId}>
              <th scope="row">
                {cor.hex && <span className="amostra-cor" style={{ background: cor.hex }} aria-hidden="true" />}
                {cor.nome}
              </th>
              {tamanhos.map((t) => {
                const v = variacoes.find((x) => x.corId === corId && x.tamanhoId === t.id);
                if (!v) {
                  return (
                    <td key={t.id} className="grade-sem">
                      –
                    </td>
                  );
                }
                const baixo = v.disponivel < (v.estoqueMinimo ?? minimo);
                return (
                  <td key={t.id}>
                    <button
                      type="button"
                      className={baixo ? 'estoque-baixo' : v.disponivel <= 0 ? 'estoque-zerado' : ''}
                      aria-pressed={v.id === escolhida?.id}
                      aria-label={`${v.corNome} ${v.tamanhoNome}: ${v.disponivel} na loja${v.condicional ? `, ${v.condicional} em condicional` : ''}${baixo ? ', abaixo do mínimo' : ''}`}
                      onClick={() => {
                        aoEscolher(v);
                      }}
                    >
                      {v.disponivel}
                    </button>
                    {v.condicional > 0 && <small>+{v.condicional} em cond.</small>}
                  </td>
                );
              })}
              <td className="grade-total">{variacoes.filter((v) => v.corId === corId).reduce((s, v) => s + v.disponivel, 0)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
