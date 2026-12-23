import { useState } from 'react';
import {
  Botao,
  Campo,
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
import { ID_SEM_GRADE, type CorCadastro } from '../contrato';

export function TelaCores() {
  const [incluirInativos, setIncluirInativos] = useState(false);
  const [editando, setEditando] = useState<CorCadastro | 'novo' | null>(null);
  const cores = useConsulta('cadastros.cores.listar', { incluirInativos });
  const avisos = useAvisos();

  const mudarAtivo = async (c: CorCadastro) => {
    try {
      await chamar('cadastros.cores.definirAtivo', { id: c.id, ativo: !c.ativo });
      avisos.sucesso(c.ativo ? `Cor "${c.nome}" desativada.` : `Cor "${c.nome}" reativada.`);
      cores.recarregar();
    } catch (erro) {
      avisos.erro(erro);
    }
  };
  const colunas: Coluna<CorCadastro>[] = [
    {
      titulo: 'Cor',
      ordenarPor: (c) => c.nome,
      conteudo: (c) => (
        <>
          {c.hex && <span className="amostra-cor" style={{ background: c.hex }} aria-hidden="true" />}
          {c.nome} {!c.ativo && <span className="etiqueta">Inativa</span>}
        </>
      ),
    },
    { titulo: 'Produtos', alinhar: 'direita', ordenarPor: (c) => c.produtos, conteudo: (c) => c.produtos },
    {
      titulo: 'Ações',
      alinhar: 'direita',
      conteudo: (c) =>
        c.id !== ID_SEM_GRADE && (
          <Botao tipo="discreto" aria-label={`${c.ativo ? 'Desativar' : 'Reativar'} ${c.nome}`} onClick={() => void mudarAtivo(c)}>
            {c.ativo ? 'Desativar' : 'Reativar'}
          </Botao>
        ),
    },
  ];
  return (
    <Pagina
      titulo="Cores"
      acoes={
        <Botao
          tipo="principal"
          onClick={() => {
            setEditando('novo');
          }}
        >
          Nova cor
        </Botao>
      }
    >
      {cores.erro && <p role="alert">{cores.erro}</p>}
      <Tabela
        rotulo="Cores"
        linhas={cores.dados}
        carregando={cores.carregando}
        colunas={colunas}
        chave={(c) => c.id}
        textoBusca={(c) => c.nome}
        aoAbrir={(c) => {
          if (c.id === ID_SEM_GRADE) avisos.sucesso('"Única" é usada pelas peças sem cor e não muda.');
          else setEditando(c);
        }}
        extra={<CampoCaixa rotulo="Mostrar inativas" marcado={incluirInativos} aoMudar={setIncluirInativos} />}
      />
      {editando && (
        <EditarCor
          item={editando === 'novo' ? null : editando}
          aoFechar={() => {
            setEditando(null);
          }}
          aoSalvar={() => {
            setEditando(null);
            cores.recarregar();
          }}
        />
      )}
    </Pagina>
  );
}

function EditarCor({ item, aoFechar, aoSalvar }: { item: CorCadastro | null; aoFechar: () => void; aoSalvar: () => void }) {
  const [nome, setNome] = useState(item?.nome ?? '');
  const [hex, setHex] = useState(item?.hex ?? null);
  const avisos = useAvisos();
  return (
    <Dialogo titulo={item ? 'Editar cor' : 'Nova cor'} aoFechar={aoFechar}>
      <Formulario
        aoCancelar={aoFechar}
        aoSalvar={async () => {
          await chamar('cadastros.cores.salvar', { id: item?.id ?? null, nome, hex });
          avisos.sucesso(`Cor "${nome.trim()}" salva.`);
          aoSalvar();
        }}
      >
        <CampoTexto rotulo="Nome" nome="nome" valor={nome} aoMudar={setNome} ajuda="Ex.: Vinho, Xadrez, Listrado" autoFocus />
        <CampoCaixa
          rotulo="Mostrar uma amostra da cor na grade"
          marcado={hex !== null}
          aoMudar={(sim) => {
            setHex(sim ? '#888888' : null);
          }}
        />
        {hex !== null && (
          <Campo rotulo="Amostra" nome="hex">
            {(p) => (
              <input
                {...p}
                type="color"
                value={hex}
                onChange={(e) => {
                  setHex(e.target.value);
                }}
              />
            )}
          </Campo>
        )}
      </Formulario>
    </Dialogo>
  );
}
