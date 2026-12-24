import { useState } from 'react';
import { formatarDia } from '../../../compartilhado/datas';
import {
  Botao,
  CampoCaixa,
  CampoTexto,
  CampoTextoLongo,
  Dialogo,
  EstadoVazio,
  Formulario,
  Icone,
  Pagina,
  Recolhido,
  Situacao,
  Tabela,
  useAvisos,
  type Coluna,
} from '../../../tela/componentes';
import { chamar, useConsulta } from '../../../tela/ponte';
import type { Fornecedor } from '../contrato';

export function TelaFornecedores() {
  const [incluirInativos, setIncluirInativos] = useState(false);
  const [editando, setEditando] = useState<Fornecedor | 'novo' | null>(null);
  const fornecedores = useConsulta('estoque.fornecedores.listar', { incluirInativos });
  const avisos = useAvisos();
  const mudarAtivo = async (f: Fornecedor) => {
    try {
      await chamar('estoque.fornecedores.definirAtivo', { id: f.id, ativo: !f.ativo });
      avisos.sucesso(f.ativo ? `"${f.nome}" desativado. O histórico continua guardado.` : `"${f.nome}" reativado.`);
      fornecedores.recarregar();
    } catch (erro) {
      avisos.erro(erro);
    }
  };
  const colunas: Coluna<Fornecedor>[] = [
    {
      titulo: 'Nome',
      ordenarPor: (f) => f.nome,
      conteudo: (f) => (
        <span className="estoque-duas-linhas">
          <span>
            <b>{f.nome}</b> {!f.ativo && <Situacao>Inativo</Situacao>}
          </span>
          {f.contato && <small className="secundario">Falar com {f.contato}</small>}
        </span>
      ),
    },
    { titulo: 'Telefone', conteudo: (f) => f.telefone ?? <span className="secundario">—</span> },
    { titulo: 'Produtos', alinhar: 'direita', ordenarPor: (f) => f.produtos, conteudo: (f) => f.produtos },
    {
      titulo: 'Última compra',
      ordenarPor: (f) => f.ultimaCompra ?? '',
      conteudo: (f) => (f.ultimaCompra ? formatarDia(f.ultimaCompra) : '—'),
    },
    {
      titulo: 'Ações',
      alinhar: 'direita',
      conteudo: (f) => (
        <span className="estoque-numa-linha">
          <Botao
            tipo="discreto"
            aria-label={`Editar ${f.nome}`}
            onClick={() => {
              setEditando(f);
            }}
          >
            Editar
          </Botao>
          <Botao tipo="discreto" aria-label={`${f.ativo ? 'Desativar' : 'Reativar'} ${f.nome}`} onClick={() => void mudarAtivo(f)}>
            {f.ativo ? 'Desativar' : 'Reativar'}
          </Botao>
        </span>
      ),
    },
  ];
  return (
    <Pagina
      titulo="Fornecedores"
      acoes={
        <Botao
          tipo="principal"
          onClick={() => {
            setEditando('novo');
          }}
        >
          <Icone nome="mais" /> Novo fornecedor
        </Botao>
      }
    >
      {fornecedores.erro && <p role="alert">{fornecedores.erro}</p>}
      <Tabela
        rotulo="Fornecedores"
        linhas={fornecedores.dados}
        carregando={fornecedores.carregando}
        colunas={colunas}
        chave={(f) => f.id}
        textoBusca={(f) => [f.nome, f.telefone, f.contato, f.documento].join(' ')}
        aoAbrir={setEditando}
        extra={<CampoCaixa rotulo="Mostrar inativos" marcado={incluirInativos} aoMudar={setIncluirInativos} />}
        vazio={<EstadoVazio titulo="Nenhum fornecedor cadastrado.">De quem você compra as roupas.</EstadoVazio>}
      />
      {editando && (
        <EditarFornecedor
          fornecedor={editando === 'novo' ? null : editando}
          aoFechar={() => {
            setEditando(null);
          }}
          aoSalvar={() => {
            setEditando(null);
            fornecedores.recarregar();
          }}
        />
      )}
    </Pagina>
  );
}

const CAMPOS = ['nome', 'documento', 'telefone', 'email', 'contato', 'endereco', 'observacao'] as const;
const ROTULOS = {
  nome: 'Nome',
  documento: 'CNPJ ou CPF',
  telefone: 'Telefone ou WhatsApp',
  email: 'E-mail',
  contato: 'Falar com',
  endereco: 'Endereço',
  observacao: 'Observação',
};

function EditarFornecedor({ fornecedor, aoFechar, aoSalvar }: { fornecedor: Fornecedor | null; aoFechar: () => void; aoSalvar: () => void }) {
  const [valores, setValores] = useState(
    () => Object.fromEntries(CAMPOS.map((c) => [c, fornecedor?.[c] ?? ''])) as Record<(typeof CAMPOS)[number], string>,
  );
  const avisos = useAvisos();
  /** O que já está preenchido na parte fechada. */
  const mais = (['documento', 'email', 'endereco', 'observacao'] as const).filter((c) => valores[c].trim());
  const campo = (c: (typeof CAMPOS)[number]) => ({
    rotulo: ROTULOS[c],
    nome: c,
    valor: valores[c],
    aoMudar: (v: string) => {
      setValores((antes) => ({ ...antes, [c]: v }));
    },
  });
  return (
    <Dialogo titulo={fornecedor ? 'Editar fornecedor' : 'Novo fornecedor'} aoFechar={aoFechar}>
      <Formulario
        aoCancelar={aoFechar}
        aoSalvar={async () => {
          await chamar('estoque.fornecedores.salvar', { ...valores, id: fornecedor?.id ?? null });
          avisos.sucesso(`"${valores.nome.trim()}" salvo.`);
          aoSalvar();
        }}
      >
        <CampoTexto {...campo('nome')} autoFocus />
        <div className="estoque-dois">
          <CampoTexto {...campo('telefone')} />
          <CampoTexto {...campo('contato')} />
        </div>
        <Recolhido
          titulo="Mais dados"
          resumo={mais.length > 0 ? mais.map((c) => ROTULOS[c]).join(', ') : 'CNPJ, e-mail, endereço e observação'}
        >
          <div className="estoque-dois">
            <CampoTexto {...campo('documento')} />
            <CampoTexto {...campo('email')} />
          </div>
          <CampoTexto {...campo('endereco')} />
          <CampoTextoLongo {...campo('observacao')} />
        </Recolhido>
      </Formulario>
    </Dialogo>
  );
}
