import { useState } from 'react';
import {
  Botao,
  Campo,
  CampoCaixa,
  CampoTexto,
  Dialogo,
  EstadoErro,
  Formulario,
  Icone,
  Miniatura,
  Pagina,
  Situacao,
  Tabela,
  useAvisos,
  type Coluna,
} from '../../../tela/componentes';
import { chamar, useConsulta } from '../../../tela/ponte';
import { ID_SEM_GRADE, type CorCadastro } from '../contrato';
import { Quantos } from './comum';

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
        <span className={c.ativo ? 'cadastros-nome' : 'cadastros-nome cadastros-inativo'}>
          <span className={c.hex ? 'cadastros-amostra' : 'cadastros-amostra cadastros-sem-amostra'} style={c.hex ? { background: c.hex } : undefined} aria-hidden="true" />
          <span>
            {c.nome} {!c.ativo && <Situacao>Inativa</Situacao>}
            {c.id === ID_SEM_GRADE && <small>Usada pelas peças sem cor</small>}
          </span>
        </span>
      ),
    },
    { titulo: 'Produtos', alinhar: 'direita', ordenarPor: (c) => c.produtos, conteudo: (c) => <Quantos n={c.produtos} /> },
    {
      titulo: 'Ações',
      alinhar: 'direita',
      conteudo: (c) =>
        c.id !== ID_SEM_GRADE && (
          <>
            <Botao tipo="discreto" aria-label={`Editar ${c.nome}`} onClick={() => { setEditando(c); }}>
              Editar
            </Botao>
            <Botao tipo="discreto" aria-label={`${c.ativo ? 'Desativar' : 'Reativar'} ${c.nome}`} onClick={() => void mudarAtivo(c)}>
              {c.ativo ? 'Desativar' : 'Reativar'}
            </Botao>
          </>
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
          <Icone nome="mais" /> Nova cor
        </Botao>
      }
    >
      {cores.erro && <EstadoErro aoTentarDeNovo={cores.recarregar}>{cores.erro}</EstadoErro>}
      <div className="cadastros-lista">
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
      </div>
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
        <div className="cadastros-cor">
          <div className="cadastros-cor-campos">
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
          </div>
          <Miniatura nome="camiseta" corHex={hex} lado={168} />
        </div>
      </Formulario>
    </Dialogo>
  );
}
