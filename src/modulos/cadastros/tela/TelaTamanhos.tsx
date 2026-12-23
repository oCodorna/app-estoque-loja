import { useState } from 'react';
import {
  Botao,
  CampoCaixa,
  CampoTexto,
  Dialogo,
  Formulario,
  Pagina,
  Tabela,
  useAvisos,
  type Coluna,
} from '../../../tela/componentes';
import { chamar, useConsulta } from '../../../tela/ponte';
import { ID_SEM_GRADE, type ItemCadastro } from '../contrato';

export function TelaTamanhos() {
  const [incluirInativos, setIncluirInativos] = useState(false);
  const [editando, setEditando] = useState<ItemCadastro | 'novo' | null>(null);
  const [movendo, setMovendo] = useState(false);
  const todos = useConsulta('cadastros.tamanhos.listar', { incluirInativos: true });
  const avisos = useAvisos();
  const visiveis = todos.dados?.filter((t) => t.ativo || incluirInativos);

  const mudarAtivo = async (t: ItemCadastro) => {
    try {
      await chamar('cadastros.tamanhos.definirAtivo', { id: t.id, ativo: !t.ativo });
      avisos.sucesso(t.ativo ? `Tamanho "${t.nome}" desativado.` : `Tamanho "${t.nome}" reativado.`);
      todos.recarregar();
    } catch (erro) {
      avisos.erro(erro);
    }
  };
  /** Troca com o vizinho que aparece na tela; os inativos escondidos ficam onde estão. */
  const mover = async (t: ItemCadastro, passo: -1 | 1) => {
    const lista = todos.dados ?? [];
    const vizinho = visiveis?.[visiveis.indexOf(t) + passo];
    if (!vizinho || movendo) return;
    setMovendo(true);
    const ids = lista.map((x) => (x.id === t.id ? vizinho.id : x.id === vizinho.id ? t.id : x.id));
    try {
      await chamar('cadastros.tamanhos.ordenar', { ids });
      todos.recarregar();
    } catch (erro) {
      avisos.erro(erro);
    } finally {
      setMovendo(false);
    }
  };

  const colunas: Coluna<ItemCadastro>[] = [
    {
      titulo: 'Tamanho',
      conteudo: (t) => (
        <>
          {t.nome} {!t.ativo && <span className="etiqueta">Inativo</span>}
        </>
      ),
    },
    { titulo: 'Produtos', alinhar: 'direita', conteudo: (t) => t.produtos },
    {
      titulo: 'Ações',
      alinhar: 'direita',
      conteudo: (t) => (
        <>
          <Botao tipo="discreto" aria-label={`Subir ${t.nome}`} disabled={visiveis?.[0] === t} onClick={() => void mover(t, -1)}>
            Subir
          </Botao>
          <Botao
            tipo="discreto"
            aria-label={`Descer ${t.nome}`}
            disabled={visiveis?.at(-1) === t}
            onClick={() => void mover(t, 1)}
          >
            Descer
          </Botao>
          {t.id !== ID_SEM_GRADE && (
            <Botao tipo="discreto" aria-label={`${t.ativo ? 'Desativar' : 'Reativar'} ${t.nome}`} onClick={() => void mudarAtivo(t)}>
              {t.ativo ? 'Desativar' : 'Reativar'}
            </Botao>
          )}
        </>
      ),
    },
  ];

  return (
    <Pagina
      titulo="Tamanhos"
      descricao="A ordem daqui é a ordem em que os tamanhos aparecem na grade."
      acoes={
        <Botao
          tipo="principal"
          onClick={() => {
            setEditando('novo');
          }}
        >
          Novo tamanho
        </Botao>
      }
    >
      {todos.erro && <p role="alert">{todos.erro}</p>}
      <Tabela
        rotulo="Tamanhos"
        linhas={visiveis}
        carregando={todos.carregando}
        colunas={colunas}
        chave={(t) => t.id}
        aoAbrir={(t) => {
          if (t.id === ID_SEM_GRADE) avisos.sucesso('"Único" é usado pelas peças sem tamanho e não muda.');
          else setEditando(t);
        }}
        extra={<CampoCaixa rotulo="Mostrar inativos" marcado={incluirInativos} aoMudar={setIncluirInativos} />}
      />
      {editando && (
        <EditarTamanho
          item={editando === 'novo' ? null : editando}
          aoFechar={() => {
            setEditando(null);
          }}
          aoSalvar={() => {
            setEditando(null);
            todos.recarregar();
          }}
        />
      )}
    </Pagina>
  );
}

function EditarTamanho({ item, aoFechar, aoSalvar }: { item: ItemCadastro | null; aoFechar: () => void; aoSalvar: () => void }) {
  const [nome, setNome] = useState(item?.nome ?? '');
  const avisos = useAvisos();
  return (
    <Dialogo titulo={item ? 'Editar tamanho' : 'Novo tamanho'} aoFechar={aoFechar}>
      <Formulario
        aoCancelar={aoFechar}
        aoSalvar={async () => {
          await chamar('cadastros.tamanhos.salvar', { id: item?.id ?? null, nome });
          avisos.sucesso(`Tamanho "${nome.trim()}" salvo.`);
          aoSalvar();
        }}
      >
        <CampoTexto
          rotulo="Nome"
          nome="nome"
          valor={nome}
          aoMudar={setNome}
          ajuda={item ? 'O nome novo aparece em todas as peças deste tamanho.' : 'Ex.: G1, 52, 4 anos. Entra no fim da lista; use Subir para pôr no lugar.'}
          autoFocus
        />
      </Formulario>
    </Dialogo>
  );
}
