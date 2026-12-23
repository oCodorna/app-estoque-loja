import { useNavigate, useParams, useSearchParams } from 'react-router';
import { Botao, EstadoVazio, Pagina, Tabela, useAvisos, useConfirmar, type Coluna } from '../../../tela/componentes';
import { chamar, useConsulta } from '../../../tela/ponte';
import type { ProdutoCompleto, ProdutoLinha } from '../contrato';
import { faixaDePreco, FiltrosProduto, plural, useFiltro } from './comum';
import { FormularioProduto } from './FormularioProduto';

const COLUNAS: Coluna<ProdutoLinha>[] = [
  {
    titulo: 'Produto',
    ordenarPor: (p) => p.nome,
    conteudo: (p) => (
      <>
        {p.nome} {p.referencia && <span className="secundario">({p.referencia})</span>}{' '}
        {!p.ativo && <span className="etiqueta">Desativado</span>}
      </>
    ),
  },
  { titulo: 'Categoria', ordenarPor: (p) => p.categoria ?? '', conteudo: (p) => p.categoria ?? '–' },
  { titulo: 'Marca', ordenarPor: (p) => p.marca ?? '', conteudo: (p) => p.marca ?? '–' },
  {
    titulo: 'Preço',
    alinhar: 'direita',
    ordenarPor: (p) => p.precoMinCentavos,
    conteudo: (p) => (
      <>
        {p.emPromocao && <span className="etiqueta">Promoção</span>} {faixaDePreco(p)}
      </>
    ),
  },
  { titulo: 'Em estoque', alinhar: 'direita', ordenarPor: (p) => p.disponivel, conteudo: (p) => p.disponivel },
];

export function TelaProdutos() {
  const navegar = useNavigate();
  const [filtro, setFiltro] = useFiltro('produtos');
  const opcoes = useConsulta('estoque.opcoes.listar');
  const produtos = useConsulta('estoque.produtos.listar', filtro);
  const semFiltro = Object.values(filtro).every((v) => !v);
  return (
    <Pagina
      titulo="Produtos"
      acoes={
        <Botao tipo="principal" onClick={() => void navegar('/estoque/produtos/novo')}>
          Novo produto
        </Botao>
      }
    >
      <FiltrosProduto filtro={filtro} aoMudar={setFiltro} opcoes={opcoes.dados} autoFocus />
      {produtos.erro && <p role="alert">{produtos.erro}</p>}
      {produtos.dados && <p className="secundario">{plural(produtos.dados.length, 'produto', 'produtos')}</p>}
      <Tabela
        rotulo="Produtos"
        linhas={produtos.dados}
        carregando={produtos.carregando}
        colunas={COLUNAS}
        chave={(p) => p.id}
        aoAbrir={(p) => void navegar(`/estoque/produtos/${p.id}`)}
        vazio={
          semFiltro ? (
            <EstadoVazio titulo="Nenhum produto cadastrado.">
              Clique em &quot;Novo produto&quot; ou traga tudo de uma vez em &quot;Importar planilha&quot;.
            </EstadoVazio>
          ) : (
            <EstadoVazio titulo="Nenhum produto com esses filtros.">Confira a escrita ou limpe os filtros.</EstadoVazio>
          )
        }
      />
    </Pagina>
  );
}

/** /estoque/produtos/novo, /estoque/produtos/novo?copiar=3 e /estoque/produtos/3 */
export function TelaProduto() {
  const { id = 'novo' } = useParams();
  const [parametros] = useSearchParams();
  const copiar = Number(parametros.get('copiar')) || null;
  const alvo = id === 'novo' ? copiar : Number(id);
  if (alvo === null) return <EditarProduto key="novo" produto={null} copia={false} />;
  return <CarregarProduto key={`${id}-${alvo}`} id={alvo} copia={id === 'novo'} />;
}

function CarregarProduto({ id, copia }: { id: number; copia: boolean }) {
  const produto = useConsulta('estoque.produtos.ler', { id });
  if (produto.dados) return <EditarProduto produto={produto.dados} copia={copia} />;
  return <Pagina titulo="Produto">{produto.erro ? <p role="alert">{produto.erro}</p> : <p className="carregando">Carregando…</p>}</Pagina>;
}

function EditarProduto({ produto, copia }: { produto: ProdutoCompleto | null; copia: boolean }) {
  const navegar = useNavigate();
  const avisos = useAvisos();
  const confirmar = useConfirmar();
  const opcoes = useConsulta('estoque.opcoes.listar');
  const editando = produto !== null && !copia;

  const mudarAtivo = async (p: ProdutoCompleto) => {
    if (
      p.ativo &&
      !(await confirmar({
        titulo: `Desativar "${p.nome}"?`,
        mensagem: 'Ele some da venda e das buscas. O histórico continua guardado, e dá para reativar depois.',
        confirmar: 'Desativar',
      }))
    ) {
      return;
    }
    try {
      await chamar('estoque.produtos.definirAtivo', { id: p.id, ativo: !p.ativo });
      avisos.sucesso(p.ativo ? `"${p.nome}" desativado.` : `"${p.nome}" reativado.`);
      void navegar('/estoque/produtos');
    } catch (erro) {
      avisos.erro(erro);
    }
  };
  const aoSalvar = async (id: number, nome: string) => {
    avisos.sucesso(`"${nome}" salvo.`);
    if (
      !editando &&
      (await confirmar({
        titulo: 'As peças já chegaram?',
        mensagem: `"${nome}" foi cadastrado, ainda sem nenhuma peça em estoque. Quer lançar as quantidades agora?`,
        confirmar: 'Lançar quantidades',
        cancelar: 'Depois',
      }))
    ) {
      void navegar(`/estoque/entradas/nova?produto=${id}`);
      return;
    }
    void navegar('/estoque/produtos');
  };

  return (
    <Pagina
      titulo={editando ? produto.nome : copia ? 'Duplicar produto' : 'Novo produto'}
      {...(copia ? { descricao: 'Mude o que for diferente e salve. O produto original não muda.' } : {})}
      acoes={
        editando && (
          <>
            <Botao onClick={() => void navegar(`/estoque/consulta/${produto.id}`)}>Estoque e histórico</Botao>
            <Botao onClick={() => void navegar(`/estoque/etiquetas?produto=${produto.id}`)}>Etiquetas</Botao>
            <Botao onClick={() => void navegar(`/estoque/produtos/novo?copiar=${produto.id}`)}>Duplicar</Botao>
            <Botao onClick={() => void mudarAtivo(produto)}>{produto.ativo ? 'Desativar' : 'Reativar'}</Botao>
          </>
        )
      }
    >
      {opcoes.erro && <p role="alert">{opcoes.erro}</p>}
      {opcoes.dados && (
        <FormularioProduto
          produto={produto}
          copia={copia}
          opcoes={opcoes.dados}
          aoRecarregarOpcoes={opcoes.recarregar}
          aoSalvar={(id, nome) => void aoSalvar(id, nome)}
          aoCancelar={() => void navegar('/estoque/produtos')}
        />
      )}
    </Pagina>
  );
}
