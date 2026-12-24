import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { formatarMomento } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import { rotuloMovimentacao } from '../../../compartilhado/dominio';
import { Botao, EstadoVazio, Icone, Miniatura, Pagina, PrecoEtiqueta, Situacao, Tabela, type Coluna } from '../../../tela/componentes';
import { useConsulta } from '../../../tela/ponte';
import type { LinhaHistorico, ProdutoCompleto, VariacaoCompleta } from '../contrato';
import { FiltrosProduto, GradeDoProduto, NomeDoProduto, pecas, plural, PrecoDoProduto, useFiltro, Voltar } from './comum';
import { ListaDeProdutos, useListaDeProdutos, type ColunaDeProduto } from './ListaDeProdutos';

const COLUNAS: ColunaDeProduto[] = [
  { titulo: 'Produto', ordem: 'nome', conteudo: (p) => <NomeDoProduto p={p} completo /> },
  { titulo: 'Cores e tamanhos', conteudo: (p) => <GradeDoProduto p={p} /> },
  { titulo: 'Preço', ordem: 'preco', classe: 'direita', conteudo: (p) => <PrecoDoProduto p={p} /> },
  {
    titulo: 'Em condicional',
    ordem: 'condicional',
    maiorPrimeiro: true,
    classe: 'direita so-na-larga',
    conteudo: (p) => (p.condicional > 0 ? p.condicional : <span className="secundario">–</span>),
  },
  {
    titulo: 'Na loja',
    ordem: 'disponivel',
    maiorPrimeiro: true,
    classe: 'direita',
    conteudo: (p) => (
      <span className="estoque-na-loja">
        <b className={p.disponivel > 0 ? 'estoque-quantos' : 'estoque-quantos secundario'}>{p.disponivel}</b>
        {p.condicional > 0 && <small className="so-na-estreita">+{p.condicional} em cond.</small>}
        {p.abaixoMinimo > 0 && (
          <small className="estoque-falta" title={`${plural(p.abaixoMinimo, 'combinação', 'combinações')} abaixo do mínimo`}>
            {p.variacoes > 1 && `${p.abaixoMinimo} `}abaixo<span className="so-leitor"> do mínimo</span>
          </small>
        )}
      </span>
    ),
  },
];

export function TelaConsulta() {
  const navegar = useNavigate();
  const [filtro, setFiltro] = useFiltro('consulta');
  const opcoes = useConsulta('estoque.opcoes.listar');
  const lista = useListaDeProdutos('consulta', filtro);
  return (
    <Pagina
      titulo="Consultar estoque"
      descricao={
        lista.totais && (
          <span role="status">
            {pecas(lista.totais.disponivel)} na loja
            {lista.totais.condicional > 0 && ` e ${lista.totais.condicional.toLocaleString('pt-BR')} em condicional`}, em{' '}
            {plural(lista.totais.produtos, 'produto', 'produtos')}
          </span>
        )
      }
    >
      <FiltrosProduto filtro={filtro} aoMudar={setFiltro} opcoes={opcoes.dados} comGrade autoFocus />
      {lista.erro && <p role="alert">{lista.erro}</p>}
      <ListaDeProdutos
        rotulo="Estoque"
        lista={lista}
        colunas={COLUNAS}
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

const Variou = ({ n }: { n: number }) =>
  n === 0 ? <span className="secundario">–</span> : <b className={n < 0 ? 'estoque-saiu' : 'estoque-entrou'}>{comSinal(n)}</b>;

/** "Entrada nº 3 (Malharia Modelo)" já diz que foi entrada; nos outros casos o tipo vem antes da origem. */
function OQueAconteceu({ l, abrir }: { l: LinhaHistorico; abrir: (endereco: string) => void }) {
  const tipo = rotuloMovimentacao(l.tipo);
  const origemDiz = l.origem.split(' ')[0] === tipo.split(' ')[0];
  const caminho = l.origemId === null ? undefined : ORIGENS[l.origemTipo];
  const origem = caminho ? (
    <button
      type="button"
      className="estoque-link"
      aria-label={`Ver ${l.origem}`}
      onClick={() => {
        abrir(`${caminho[0]}${l.origemId}${caminho[1]}`);
      }}
    >
      {l.origem}
    </button>
  ) : (
    !origemDiz && <span>{l.origem}</span>
  );
  const resto = [!l.origem.startsWith(l.motivo) && l.motivo !== tipo && l.motivo, l.observacao].filter(Boolean).join(' · ');
  return (
    <span className="estoque-aconteceu">
      {(!origemDiz || !caminho) && <b>{tipo}</b>}
      {origem}
      {resto && <span className="secundario">{resto}</span>}
      {l.estornada && <Situacao>Desfeito depois</Situacao>}
    </span>
  );
}

const colunasHistorico = (abrir: (endereco: string) => void, umaPeca: boolean): Coluna<LinhaHistorico>[] => [
  { titulo: 'Quando', conteudo: (l) => <span className="secundario estoque-numa-linha">{formatarMomento(l.criadoEm)}</span> },
  ...(umaPeca ? [] : [{ titulo: 'Peça', conteudo: (l: LinhaHistorico) => <span className="estoque-numa-linha">{l.variacao}</span> }]),
  { titulo: 'O que aconteceu', conteudo: (l) => <OQueAconteceu l={l} abrir={abrir} /> },
  { titulo: 'Na loja', alinhar: 'direita', conteudo: (l) => <Variou n={l.deltaDisponivel} /> },
  { titulo: 'Condicional', alinhar: 'direita', conteudo: (l) => <Variou n={l.deltaCondicional} /> },
  { titulo: 'Ficou com', alinhar: 'direita', conteudo: (l) => <b>{l.saldoDepois}</b> },
];

function Ficha({ produto }: { produto: ProdutoCompleto }) {
  const navegar = useNavigate();
  const [escolhida, setEscolhida] = useState<VariacaoCompleta | null>(null);
  const [limite, setLimite] = useState(POR_VEZ);
  const historico = useConsulta('estoque.produtos.historico', { produtoId: produto.id, variacaoId: escolhida?.id ?? null, limite });
  const mostradas = produto.variacoes.filter((v) => v.ativo || v.disponivel !== 0 || v.condicional !== 0);
  const total = (campo: 'disponivel' | 'condicional') => mostradas.reduce((s, v) => s + v[campo], 0);
  const vendidas = mostradas.filter((v) => v.ativo);
  const faltam = produto.ativo ? vendidas.filter((v) => v.disponivel < (v.estoqueMinimo ?? produto.estoqueMinimo)).length : 0;
  const linhas = historico.dados?.linhas;
  return (
    <Pagina
      titulo={produto.nome}
      descricao={[produto.referencia && `Referência ${produto.referencia}`, !produto.ativo && 'Desativado'].filter(Boolean).join(' · ')}
      acoes={
        <>
          <Voltar aoVoltar={() => void navegar('/estoque/consulta')} />
          <Botao onClick={() => void navegar(`/estoque/etiquetas?produto=${produto.id}`)}>
            <Icone nome="etiqueta" tamanho={18} /> Etiquetas
          </Botao>
          <Botao onClick={() => void navegar(`/estoque/produtos/${produto.id}`)}>
            <Icone nome="lapis" tamanho={18} /> Editar produto
          </Botao>
        </>
      }
    >
      <div className="cartao estoque-ficha">
        <div className="estoque-ficha-peca">
          <Miniatura nome={produto.nome} foto={produto.foto} corHex={(escolhida ?? mostradas[0])?.corHex} tamanho={escolhida?.tamanhoNome} lado={168} />
          <PrecoEtiqueta antigoCentavos={escolhida || produto.precoPromocionalCentavos === null ? null : produto.precoCentavos}>
            <span className="so-leitor">{produto.precoPromocionalCentavos === null ? 'Preço: ' : 'Promoção: '}</span>
            {formatarDinheiro(escolhida?.precoAtualCentavos ?? produto.precoPromocionalCentavos ?? produto.precoCentavos)}
          </PrecoEtiqueta>
        </div>
        <div className="estoque-ficha-grade">
          <p className="estoque-totais">
            <span>
              <b>{total('disponivel')}</b> {total('disponivel') === 1 ? 'peça na loja' : 'peças na loja'}
            </span>
            <span>
              <b>{total('condicional')}</b> em condicional
            </span>
            {faltam > 0 && (
              <span className="estoque-falta">
                {vendidas.length === 1 ? 'abaixo do mínimo' : `${faltam} de ${vendidas.length} abaixo do mínimo`}
              </span>
            )}
          </p>
          <GradeSaldo
            variacoes={mostradas}
            minimo={produto.estoqueMinimo}
            escolhida={escolhida}
            aoEscolher={(v) => {
              setEscolhida(v.id === escolhida?.id ? null : v);
              setLimite(POR_VEZ);
            }}
          />
          {/* O lugar é o mesmo com ou sem peça escolhida: a grade e o histórico não pulam. */}
          <div className="estoque-escolhida" role="status">
            {escolhida ? (
              <>
                <span>
                  <b>
                    {escolhida.corNome} {escolhida.tamanhoNome}
                  </b>
                  <small>
                    Código {escolhida.codigoBarras} · custo {formatarDinheiro(escolhida.custoAtualCentavos)}
                  </small>
                </span>
                <span className="acoes">
                  <Botao
                    tipo="discreto"
                    onClick={() => {
                      setEscolhida(null);
                    }}
                  >
                    Ver todas
                  </Botao>
                  {escolhida.ativo && produto.ativo && (
                    <Botao onClick={() => void navegar(`/estoque/ajustes?codigo=${encodeURIComponent(escolhida.codigoBarras)}`)}>
                      Ajustar esta peça
                    </Botao>
                  )}
                </span>
              </>
            ) : (
              <span className="secundario">Clique num número para ver só aquela peça.</span>
            )}
          </div>
        </div>
      </div>
      {historico.erro && <p role="alert">{historico.erro}</p>}
      <Tabela
        rotulo="Histórico"
        titulo={`Histórico ${escolhida ? `de ${escolhida.corNome} ${escolhida.tamanhoNome}` : 'de todos os tamanhos e cores'}`}
        linhas={linhas}
        carregando={historico.carregando}
        colunas={colunasHistorico((endereco) => void navegar(endereco), mostradas.length === 1 || escolhida !== null)}
        chave={(l) => l.id}
        vazio={<EstadoVazio titulo="Nada aconteceu com esta peça ainda." />}
      />
      {linhas && historico.dados && historico.dados.total > linhas.length && (
        <Botao
          className="estoque-mostrar-mais"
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
