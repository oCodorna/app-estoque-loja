import { useState } from 'react';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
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
} from '../../../tela/componentes';
import { chamar, useConsulta } from '../../../tela/ponte';
import type { VendedorLista } from '../contrato';
import { CampoPercentual } from './comum';

const porcento = (pontos: number) => `${(pontos / 100).toLocaleString('pt-BR')}%`;

export function TelaVendedores() {
  const [incluirInativos, setIncluirInativos] = useState(false);
  const [editando, setEditando] = useState<VendedorLista | 'novo' | null>(null);
  const vendedores = useConsulta('vendas.vendedores.listar', { incluirInativos });
  const avisos = useAvisos();
  const confirmar = useConfirmar();
  const fechar = () => {
    setEditando(null);
  };
  const mudarAtivo = async (v: VendedorLista) => {
    if (
      v.ativo &&
      !(await confirmar({
        titulo: `Desativar "${v.nome}"?`,
        mensagem: 'Some da lista na hora de vender. As vendas antigas continuam no nome dele, e dá para reativar depois.',
        confirmar: 'Desativar',
      }))
    ) {
      return;
    }
    try {
      await chamar('vendas.vendedores.definirAtivo', { id: v.id, ativo: !v.ativo });
      avisos.sucesso(v.ativo ? `"${v.nome}" desativado.` : `"${v.nome}" reativado.`);
      vendedores.recarregar();
    } catch (erro) {
      avisos.erro(erro);
    }
  };
  return (
    <Pagina
      titulo="Vendedores"
      descricao="Com vendedor cadastrado, a tela de venda pede para escolher quem vendeu."
      acoes={
        <Botao
          tipo="principal"
          onClick={() => {
            setEditando('novo');
          }}
        >
          <Icone nome="mais" tamanho={18} /> Novo vendedor
        </Botao>
      }
    >
      {vendedores.erro && <EstadoErro aoTentarDeNovo={vendedores.recarregar}>{vendedores.erro}</EstadoErro>}
      <div className="vendas-estreita">
      <Tabela
        rotulo="Vendedores"
        linhas={vendedores.dados}
        carregando={vendedores.carregando}
        chave={(v) => v.id}
        aoAbrir={setEditando}
        extra={<CampoCaixa rotulo="Mostrar inativos" marcado={incluirInativos} aoMudar={setIncluirInativos} />}
        vazio={<EstadoVazio titulo="Nenhum vendedor cadastrado.">Se só uma pessoa vende, não precisa cadastrar.</EstadoVazio>}
        colunas={[
          {
            titulo: 'Nome',
            ordenarPor: (v) => v.nome,
            conteudo: (v) => (
              <>
                <b>{v.nome}</b> {!v.ativo && <Situacao>Inativo</Situacao>}
                {v.telefone && <div className="secundario">{v.telefone}</div>}
              </>
            ),
          },
          { titulo: 'Comissão', alinhar: 'direita', conteudo: (v) => (v.comissaoPontos > 0 ? porcento(v.comissaoPontos) : 'Não recebe') },
          {
            titulo: 'Vendido no mês',
            alinhar: 'direita',
            conteudo: (v) => (
              <>
                <b>{formatarDinheiro(v.vendidoNoMesCentavos)}</b>
                <div className="secundario">{v.vendasNoMes === 1 ? '1 venda' : `${v.vendasNoMes} vendas`}</div>
              </>
            ),
          },
          {
            titulo: 'Ações',
            alinhar: 'direita',
            conteudo: (v) => (
              <span className="vendas-junto">
                <Botao
                  tipo="discreto"
                  aria-label={`Editar ${v.nome}`}
                  onClick={() => {
                    setEditando(v);
                  }}
                >
                  Editar
                </Botao>
                <Botao tipo="discreto" aria-label={`${v.ativo ? 'Desativar' : 'Reativar'} ${v.nome}`} onClick={() => void mudarAtivo(v)}>
                  {v.ativo ? 'Desativar' : 'Reativar'}
                </Botao>
              </span>
            ),
          },
        ]}
      />
      </div>
      {editando && (
        <EditarVendedor
          vendedor={editando === 'novo' ? null : editando}
          aoFechar={fechar}
          aoSalvar={() => {
            fechar();
            vendedores.recarregar();
          }}
        />
      )}
    </Pagina>
  );
}

function EditarVendedor({ vendedor, aoFechar, aoSalvar }: { vendedor: VendedorLista | null; aoFechar: () => void; aoSalvar: () => void }) {
  const [nome, setNome] = useState(vendedor?.nome ?? '');
  const [telefone, setTelefone] = useState(vendedor?.telefone ?? '');
  const [comissao, setComissao] = useState<number | null>(vendedor?.comissaoPontos ?? 0);
  const avisos = useAvisos();
  return (
    <Dialogo titulo={vendedor ? 'Editar vendedor' : 'Novo vendedor'} aoFechar={aoFechar}>
      <Formulario
        aoCancelar={aoFechar}
        aoSalvar={async () => {
          await chamar('vendas.vendedores.salvar', { id: vendedor?.id ?? null, nome, telefone, comissaoPontos: comissao ?? 0 });
          avisos.sucesso(`"${nome.trim()}" salvo.`);
          aoSalvar();
        }}
      >
        <CampoTexto rotulo="Nome" nome="nome" valor={nome} aoMudar={setNome} />
        <CampoTexto rotulo="Telefone" nome="telefone" valor={telefone} aoMudar={setTelefone} />
        <CampoPercentual
          rotulo="Comissão"
          nome="comissaoPontos"
          ajuda="Zero se não paga comissão. A mudança vale só para as próximas vendas."
          valor={comissao}
          aoMudar={setComissao}
        />
      </Formulario>
    </Dialogo>
  );
}
