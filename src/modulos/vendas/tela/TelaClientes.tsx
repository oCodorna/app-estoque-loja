import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { formatarDia, formatarMomento } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import {
  AvisoFixo,
  Botao,
  CampoCaixa,
  EstadoVazio,
  Pagina,
  Tabela,
  useAvisos,
  useConfirmar,
  type Coluna,
} from '../../../tela/componentes';
import { chamar, useConsulta } from '../../../tela/ponte';
import type { ClienteLista } from '../contrato';
import { Dados, Voltar } from './comum';
import { DialogoCliente } from './FormularioCliente';
import { hojeNaTela } from './guardado';
import { COLUNAS_VENDA, ListaDevolucoes } from './TelaVendas';

const COLUNAS: Coluna<ClienteLista>[] = [
  {
    titulo: 'Nome',
    ordenarPor: (c) => c.nome,
    conteudo: (c) => (
      <>
        {c.nome} {!c.ativo && <span className="etiqueta">Inativo</span>}
      </>
    ),
  },
  { titulo: 'Telefone', conteudo: (c) => c.telefone ?? '—' },
  {
    titulo: 'Deve',
    alinhar: 'direita',
    ordenarPor: (c) => c.dividaCentavos,
    conteudo: (c) => (
      <>
        {formatarDinheiro(c.dividaCentavos)}
        {c.vencidoCentavos > 0 && <div className="campo-erro">{formatarDinheiro(c.vencidoCentavos)} atrasado</div>}
      </>
    ),
  },
  {
    titulo: 'Crédito na loja',
    alinhar: 'direita',
    ordenarPor: (c) => c.creditoCentavos,
    conteudo: (c) => formatarDinheiro(c.creditoCentavos),
  },
];

export function TelaClientes() {
  const [incluirInativos, setIncluirInativos] = useState(false);
  const [novo, setNovo] = useState(false);
  const clientes = useConsulta('vendas.clientes.listar', { incluirInativos });
  const navegar = useNavigate();
  return (
    <Pagina
      titulo="Clientes"
      acoes={
        <Botao
          tipo="principal"
          onClick={() => {
            setNovo(true);
          }}
        >
          Novo cliente
        </Botao>
      }
    >
      {clientes.erro && <p role="alert">{clientes.erro}</p>}
      <Tabela
        rotulo="Clientes"
        linhas={clientes.dados}
        carregando={clientes.carregando}
        colunas={COLUNAS}
        chave={(c) => c.id}
        textoBusca={(c) => `${c.nome} ${c.telefone ?? ''} ${c.documento ?? ''}`}
        dicaBusca="Nome, telefone ou CPF"
        aoAbrir={(c) => void navegar(`/vendas/clientes/${c.id}`)}
        extra={<CampoCaixa rotulo="Mostrar inativos" marcado={incluirInativos} aoMudar={setIncluirInativos} />}
        vazio={<EstadoVazio titulo="Nenhum cliente cadastrado.">Cadastre quem compra fiado, leva condicional ou troca peça.</EstadoVazio>}
      />
      {novo && (
        <DialogoCliente
          cliente={null}
          aoFechar={() => {
            setNovo(false);
          }}
          aoSalvar={() => {
            setNovo(false);
            clientes.recarregar();
          }}
        />
      )}
    </Pagina>
  );
}

export function TelaCliente() {
  const id = Number(useParams()['id']);
  const consulta = useConsulta('vendas.clientes.obter', { id });
  const [editando, setEditando] = useState(false);
  const avisos = useAvisos();
  const confirmar = useConfirmar();
  const navegar = useNavigate();
  const c = consulta.dados;
  const voltar = <Voltar para="/vendas/clientes">Ver todos os clientes</Voltar>;
  if (!c) {
    return (
      <Pagina titulo="Cliente" acoes={voltar}>
        <p role={consulta.erro ? 'alert' : undefined}>{consulta.erro ?? 'Carregando…'}</p>
      </Pagina>
    );
  }
  const mudarAtivo = async () => {
    if (
      c.ativo &&
      !(await confirmar({
        titulo: `Desativar "${c.nome}"?`,
        mensagem: 'O cliente some das buscas. O histórico continua guardado e dá para reativar depois.',
        confirmar: 'Desativar',
      }))
    ) {
      return;
    }
    try {
      await chamar('vendas.clientes.definirAtivo', { id, ativo: !c.ativo });
      avisos.sucesso(c.ativo ? 'Cliente desativado.' : 'Cliente reativado.');
      consulta.recarregar();
    } catch (erro) {
      avisos.erro(erro);
    }
  };
  return (
    <Pagina titulo={c.nome} descricao={c.telefone ?? 'Sem telefone'} acoes={voltar}>
      {!c.ativo && <AvisoFixo nivel="info">Este cliente está inativo.</AvisoFixo>}
      {c.vencidoCentavos > 0 && (
        <AvisoFixo nivel="atencao">Tem {formatarDinheiro(c.vencidoCentavos)} de fiado atrasado.</AvisoFixo>
      )}
      <div className="pagina-acoes">
        <Botao tipo={c.dividaCentavos > 0 ? 'principal' : 'comum'} onClick={() => void navegar(`/rotinas/fiado/${id}`)}>
          {c.dividaCentavos > 0 ? 'Receber fiado' : 'Ver fiado'}
        </Botao>
        <Botao
          onClick={() => {
            setEditando(true);
          }}
        >
          Editar cadastro
        </Botao>
        <Botao onClick={() => void mudarAtivo()}>{c.ativo ? 'Desativar' : 'Reativar'}</Botao>
      </div>
      <div className="cartao">
        <Dados
          itens={[
            ['Deve', <strong key="d">{formatarDinheiro(c.dividaCentavos)}</strong>],
            ['Crédito na loja', <strong key="c">{formatarDinheiro(c.creditoCentavos)}</strong>],
            ['Já comprou', formatarDinheiro(c.compradoCentavos)],
            ['Limite de fiado', c.limiteFiadoCentavos === null ? 'Sem limite' : formatarDinheiro(c.limiteFiadoCentavos)],
            ['CPF', c.documento ?? '—'],
            ['Nascimento', c.nascimento ? formatarDia(c.nascimento) : '—'],
            ['Endereço', c.endereco ?? '—'],
            ['E-mail', c.email ?? '—'],
          ]}
        />
        {c.observacao && <p className="vendas-observacao">Observação: {c.observacao}</p>}
      </div>
      {c.parcelas.length > 0 && (
        <>
          <h2>Parcelas em aberto</h2>
          <Tabela
            rotulo="Parcelas em aberto"
            linhas={c.parcelas}
            chave={(p) => p.id}
            colunas={[
              {
                titulo: 'Vencimento',
                conteudo: (p) => (
                  <>
                    {formatarDia(p.vencimento)} {p.vencimento < hojeNaTela() && <span className="etiqueta vendas-etiqueta-cancelada">Atrasada</span>}
                  </>
                ),
              },
              { titulo: 'De onde veio', conteudo: (p) => (
                <>
                  {p.vendaId ? <Link to={`/vendas/feitas/${p.vendaId}`}>Venda nº {p.vendaId}</Link> : 'Dívida do caderno'}, {p.numero}ª parcela
                </>
              ) },
              { titulo: 'Falta pagar', alinhar: 'direita', conteudo: (p) => formatarDinheiro(p.abertoCentavos) },
            ]}
          />
        </>
      )}
      <h2>Compras</h2>
      <Tabela
        rotulo="Compras"
        linhas={c.compras}
        colunas={COLUNAS_VENDA.filter((coluna) => coluna.titulo !== 'Cliente')}
        chave={(v) => v.id}
        aoAbrir={(v) => void navegar(`/vendas/feitas/${v.id}`)}
        vazio={<EstadoVazio titulo="Ainda não comprou nada." />}
      />
      {c.devolucoes.length > 0 && (
        <>
          <h2>Trocas e devoluções</h2>
          <ListaDevolucoes devolucoes={c.devolucoes} />
        </>
      )}
      {c.creditos.length > 0 && (
        <>
          <h2>Crédito na loja: entradas e usos</h2>
          <Tabela
            rotulo="Crédito na loja"
            linhas={c.creditos}
            chave={(k) => k.id}
            colunas={[
              { titulo: 'Data', conteudo: (k) => formatarMomento(k.criadoEm) },
              { titulo: 'Motivo', conteudo: (k) => k.motivo },
              { titulo: 'Valor', alinhar: 'direita', conteudo: (k) => formatarDinheiro(k.valorCentavos) },
            ]}
          />
        </>
      )}
      {editando && (
        <DialogoCliente
          cliente={c}
          aoFechar={() => {
            setEditando(false);
          }}
          aoSalvar={() => {
            setEditando(false);
            consulta.recarregar();
          }}
        />
      )}
    </Pagina>
  );
}
