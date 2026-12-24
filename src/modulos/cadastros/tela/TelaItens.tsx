import { useState } from 'react';
import {
  Botao,
  CampoCaixa,
  CampoTexto,
  Dialogo,
  EstadoErro,
  EstadoVazio,
  Formulario,
  Icone,
  Pagina,
  Situacao,
  Tabela,
  useAvisos,
  useConfirmar,
  type Coluna,
} from '../../../tela/componentes';
import { chamar, useConsulta } from '../../../tela/ponte';
import type { ItemCadastro, ListaCadastro } from '../contrato';
import { Quantos } from './comum';

const TEXTOS = {
  categorias: { titulo: 'Categorias', um: 'categoria', nova: 'Nova categoria', exemplo: 'Ex.: Camisetas, Calças, Vestidos' },
  marcas: { titulo: 'Marcas', um: 'marca', nova: 'Nova marca', exemplo: 'Ex.: Hering, Malwee' },
  colecoes: { titulo: 'Coleções', um: 'coleção', nova: 'Nova coleção', exemplo: 'Ex.: Verão 2027, Dia das Mães' },
} as const;

export const TelaCategorias = () => <TelaItens lista="categorias" />;
export const TelaMarcas = () => <TelaItens lista="marcas" />;
export const TelaColecoes = () => <TelaItens lista="colecoes" />;

function TelaItens({ lista }: { lista: ListaCadastro }) {
  const textos = TEXTOS[lista];
  const [incluirInativos, setIncluirInativos] = useState(false);
  const [editando, setEditando] = useState<ItemCadastro | 'novo' | null>(null);
  const itens = useConsulta('cadastros.itens.listar', { lista, incluirInativos });
  const avisos = useAvisos();
  const confirmar = useConfirmar();

  const mudarAtivo = async (item: ItemCadastro) => {
    if (
      item.ativo &&
      !(await confirmar({
        titulo: `Desativar "${item.nome}"?`,
        mensagem: 'Ela some das listas de escolha. Os produtos e o histórico não mudam, e dá para reativar depois.',
        confirmar: 'Desativar',
      }))
    ) {
      return;
    }
    try {
      await chamar('cadastros.itens.definirAtivo', { lista, id: item.id, ativo: !item.ativo });
      avisos.sucesso(item.ativo ? `"${item.nome}" desativada.` : `"${item.nome}" reativada.`);
      itens.recarregar();
    } catch (erro) {
      avisos.erro(erro);
    }
  };

  const colunas: Coluna<ItemCadastro>[] = [
    {
      titulo: 'Nome',
      ordenarPor: (i) => i.nome,
      conteudo: (i) => (
        <span className={i.ativo ? 'cadastros-nome' : 'cadastros-nome cadastros-inativo'}>
          {i.nome} {!i.ativo && <Situacao>Inativa</Situacao>}
        </span>
      ),
    },
    { titulo: 'Produtos', alinhar: 'direita', ordenarPor: (i) => i.produtos, conteudo: (i) => <Quantos n={i.produtos} /> },
    {
      titulo: 'Ações',
      alinhar: 'direita',
      conteudo: (i) => (
        <>
          <Botao tipo="discreto" aria-label={`Editar ${i.nome}`} onClick={() => { setEditando(i); }}>
            Editar
          </Botao>
          <Botao tipo="discreto" aria-label={`${i.ativo ? 'Desativar' : 'Reativar'} ${i.nome}`} onClick={() => void mudarAtivo(i)}>
            {i.ativo ? 'Desativar' : 'Reativar'}
          </Botao>
        </>
      ),
    },
  ];
  const botaoNovo = (
    <Botao
      tipo="principal"
      onClick={() => {
        setEditando('novo');
      }}
    >
      <Icone nome="mais" /> {textos.nova}
    </Botao>
  );

  return (
    <Pagina titulo={textos.titulo} acoes={botaoNovo}>
      {itens.erro && <EstadoErro aoTentarDeNovo={itens.recarregar}>{itens.erro}</EstadoErro>}
      <div className="cadastros-lista">
        <Tabela
          rotulo={textos.titulo}
          linhas={itens.dados}
          carregando={itens.carregando}
          colunas={colunas}
          chave={(i) => i.id}
          textoBusca={(i) => i.nome}
          aoAbrir={setEditando}
          extra={<CampoCaixa rotulo="Mostrar inativas" marcado={incluirInativos} aoMudar={setIncluirInativos} />}
          vazio={<EstadoVazio titulo={`Nenhuma ${textos.um} cadastrada.`}>{textos.exemplo}</EstadoVazio>}
        />
      </div>
      {editando && (
        <EditarItem
          lista={lista}
          item={editando === 'novo' ? null : editando}
          aoFechar={() => {
            setEditando(null);
          }}
          aoSalvar={() => {
            setEditando(null);
            itens.recarregar();
          }}
        />
      )}
    </Pagina>
  );
}

function EditarItem({
  lista,
  item,
  aoFechar,
  aoSalvar,
}: {
  lista: ListaCadastro;
  item: ItemCadastro | null;
  aoFechar: () => void;
  aoSalvar: () => void;
}) {
  const textos = TEXTOS[lista];
  const [nome, setNome] = useState(item?.nome ?? '');
  const avisos = useAvisos();
  return (
    <Dialogo titulo={item ? `Editar ${textos.um}` : textos.nova} aoFechar={aoFechar}>
      <Formulario
        aoCancelar={aoFechar}
        aoSalvar={async () => {
          await chamar('cadastros.itens.salvar', { lista, id: item?.id ?? null, nome });
          avisos.sucesso(`"${nome.trim()}" salva.`);
          aoSalvar();
        }}
      >
        <CampoTexto rotulo="Nome" nome="nome" valor={nome} aoMudar={setNome} ajuda={textos.exemplo} autoFocus />
      </Formulario>
    </Dialogo>
  );
}
