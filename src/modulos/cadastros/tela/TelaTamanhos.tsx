import { useEffect, useRef, useState } from 'react';
import {
  Botao,
  CampoCaixa,
  CampoTexto,
  Dialogo,
  EstadoErro,
  Formulario,
  Icone,
  Pagina,
  Situacao,
  Tabela,
  useAvisos,
  type Coluna,
} from '../../../tela/componentes';
import { chamar, useConsulta } from '../../../tela/ponte';
import { ID_SEM_GRADE, type ItemCadastro } from '../contrato';
import { Quantos } from './comum';

export function TelaTamanhos() {
  const [incluirInativos, setIncluirInativos] = useState(false);
  const [editando, setEditando] = useState<ItemCadastro | 'novo' | null>(null);
  const [movendo, setMovendo] = useState(false);
  const todos = useConsulta('cadastros.tamanhos.listar', { incluirInativos: true });
  const avisos = useAvisos();
  const visiveis = todos.dados?.filter((t) => t.ativo || incluirInativos);

  const naGrade = todos.dados?.filter((t) => t.ativo && t.id !== ID_SEM_GRADE) ?? [];
  // A linha muda de lugar e o foco vai junto: dá para apertar Enter até o tamanho chegar onde deve.
  const [movido, setMovido] = useState<{ id: number; passo: -1 | 1 } | null>(null);
  const lista = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!movido) return;
    const foco = document.activeElement;
    if (foco && foco !== document.body && !foco.closest('[data-mover]')) return; // a pessoa já foi para outro lugar
    const botao = (passo: number) => lista.current?.querySelector<HTMLButtonElement>(`[data-mover="${movido.id} ${passo}"]`);
    const mesmo = botao(movido.passo);
    // Chegou na ponta: o botão se apagou, fica o outro.
    (mesmo?.disabled ? botao(-movido.passo) : mesmo)?.focus();
  }, [movido, todos.dados]);

  const mudarAtivo = async (t: ItemCadastro) => {
    setMovido(null);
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
    const vizinho = visiveis?.[visiveis.indexOf(t) + passo];
    if (!vizinho || movendo) return;
    setMovendo(true);
    const ids = (todos.dados ?? []).map((x) => (x.id === t.id ? vizinho.id : x.id === vizinho.id ? t.id : x.id));
    try {
      await chamar('cadastros.tamanhos.ordenar', { ids });
      setMovido({ id: t.id, passo });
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
        <span className={t.ativo ? 'cadastros-nome' : 'cadastros-nome cadastros-inativo'}>
          <span>
            {t.nome} {!t.ativo && <Situacao>Inativo</Situacao>}
            {t.id === ID_SEM_GRADE && <small>Usado pelas peças sem tamanho</small>}
          </span>
        </span>
      ),
    },
    { titulo: 'Produtos', alinhar: 'direita', conteudo: (t) => <Quantos n={t.produtos} /> },
    {
      titulo: 'Ações',
      alinhar: 'direita',
      conteudo: (t) => (
        <>
          {t.id !== ID_SEM_GRADE && (
            <>
              <Botao tipo="discreto" aria-label={`Editar ${t.nome}`} onClick={() => { setEditando(t); }}>
                Editar
              </Botao>
              <Botao tipo="discreto" aria-label={`${t.ativo ? 'Desativar' : 'Reativar'} ${t.nome}`} onClick={() => void mudarAtivo(t)}>
                {t.ativo ? 'Desativar' : 'Reativar'}
              </Botao>
            </>
          )}
          <Mover t={t} passo={-1} parado={visiveis?.[0] === t} aoMover={mover} />
          <Mover t={t} passo={1} parado={visiveis?.at(-1) === t} aoMover={mover} />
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
          <Icone nome="mais" /> Novo tamanho
        </Botao>
      }
    >
      {todos.erro && <EstadoErro aoTentarDeNovo={todos.recarregar}>{todos.erro}</EstadoErro>}
      {naGrade.length > 0 && (
        <ol className="cadastros-fita" aria-label="Como fica na grade">
          {naGrade.map((t) => (
            <li key={t.id} className={t.id === movido?.id ? 'cadastros-fita-movido' : undefined}>
              {t.nome}
            </li>
          ))}
        </ol>
      )}
      <div className="cadastros-lista" ref={lista}>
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
      </div>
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

function Mover({ t, passo, parado, aoMover }: { t: ItemCadastro; passo: -1 | 1; parado: boolean; aoMover: (t: ItemCadastro, passo: -1 | 1) => Promise<void> }) {
  const nome = passo < 0 ? 'Subir' : 'Descer';
  return (
    <Botao
      tipo="discreto"
      className="cadastros-mover"
      data-mover={`${t.id} ${passo}`}
      aria-label={`${nome} ${t.nome}`}
      title={nome}
      disabled={parado}
      onClick={() => void aoMover(t, passo)}
    >
      <Icone nome={passo < 0 ? 'saiu' : 'entrou'} />
    </Botao>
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
