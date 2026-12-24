import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { formatarDia, formatarMomento } from '../../../compartilhado/datas';
import { formatarDinheiro } from '../../../compartilhado/dinheiro';
import {
  AvisoFixo,
  Botao,
  CampoCaixa,
  Dados,
  EstadoErro,
  EstadoVazio,
  Icone,
  Numeros,
  Pagina,
  Recolhido,
  Situacao,
  Tabela,
  Trocador,
  useAvisos,
  useConfirmar,
  type Coluna,
} from '../../../tela/componentes';
import { chamar, useConsulta } from '../../../tela/ponte';
import type { ClienteLista } from '../contrato';
import { ValorComSinal, Voltar } from './comum';
import { DialogoCliente } from './FormularioCliente';
import { hojeNaTela } from './guardado';
import { COLUNAS_VENDA, ListaDevolucoes } from './TelaVendas';

/** Quem não deve fica com a linha em branco: o olho vai direto para quem deve. */
const COLUNAS: Coluna<ClienteLista>[] = [
  {
    titulo: 'Nome',
    ordenarPor: (c) => c.nome,
    conteudo: (c) => (
      <>
        <b>{c.nome}</b> {!c.ativo && <Situacao>Inativo</Situacao>}
        <div className="secundario">{c.telefone ?? 'Sem telefone'}</div>
      </>
    ),
  },
  {
    titulo: 'Crédito na loja',
    alinhar: 'direita',
    ordenarPor: (c) => c.creditoCentavos,
    conteudo: (c) => (c.creditoCentavos > 0 ? formatarDinheiro(c.creditoCentavos) : <span className="so-leitor">Sem crédito</span>),
  },
  {
    titulo: 'Deve',
    alinhar: 'direita',
    ordenarPor: (c) => c.dividaCentavos,
    conteudo: (c) =>
      c.dividaCentavos > 0 ? (
        <>
          <b>{formatarDinheiro(c.dividaCentavos)}</b>
          {c.vencidoCentavos > 0 && <div className="vendas-atrasado">{formatarDinheiro(c.vencidoCentavos)} atrasado</div>}
        </>
      ) : (
        <span className="so-leitor">Não deve</span>
      ),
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
          <Icone nome="mais" tamanho={18} /> Novo cliente
        </Botao>
      }
    >
      {clientes.erro && <EstadoErro aoTentarDeNovo={clientes.recarregar}>{clientes.erro}</EstadoErro>}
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

type Assunto = 'parcelas' | 'compras' | 'trocas' | 'credito';

export function TelaCliente() {
  const id = Number(useParams()['id']);
  const consulta = useConsulta('vendas.clientes.obter', { id });
  const [editando, setEditando] = useState(false);
  const [assunto, setAssunto] = useState<Assunto | null>(null);
  const avisos = useAvisos();
  const confirmar = useConfirmar();
  const navegar = useNavigate();
  const c = consulta.dados;
  const voltar = <Voltar para="/vendas/clientes">Ver todos os clientes</Voltar>;
  if (!c) {
    return (
      <Pagina titulo="Cliente" acoes={voltar}>
        {consulta.erro ? <EstadoErro aoTentarDeNovo={consulta.recarregar}>{consulta.erro}</EstadoErro> : <p className="carregando">Carregando…</p>}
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
  const cadastro = [
    ['CPF', c.documento],
    ['Nascimento', c.nascimento && formatarDia(c.nascimento)],
    ['Endereço', c.endereco],
    ['E-mail', c.email],
  ].filter((l): l is [string, string] => Boolean(l[1]));
  const deve = c.dividaCentavos > 0;
  const numeroDeve = {
    rotulo: 'Deve',
    valor: formatarDinheiro(c.dividaCentavos),
    ...(c.vencidoCentavos > 0 ? { detalhe: <span className="vendas-atrasado">{formatarDinheiro(c.vencidoCentavos)} atrasado</span> } : {}),
  };
  const numeroComprou = { rotulo: 'Já comprou', valor: formatarDinheiro(c.compradoCentavos) };
  const assuntos: { valor: Assunto; rotulo: string }[] = [
    ...(c.parcelas.length > 0 ? [{ valor: 'parcelas' as const, rotulo: 'Parcelas em aberto' }] : []),
    { valor: 'compras', rotulo: 'Compras' },
    ...(c.devolucoes.length > 0 ? [{ valor: 'trocas' as const, rotulo: 'Trocas e devoluções' }] : []),
    ...(c.creditos.length > 0 ? [{ valor: 'credito' as const, rotulo: 'Crédito na loja' }] : []),
  ];
  // Quem deve abre nas parcelas. O assunto escolhido pode sumir: a última parcela foi paga, por exemplo.
  const mostrar = (assuntos.find((a) => a.valor === assunto) ?? assuntos[0])?.valor ?? 'compras';
  return (
    <Pagina
      titulo={c.nome}
      descricao={c.telefone ?? 'Sem telefone'}
      acoes={
        <>
          {voltar}
          <Botao
            onClick={() => {
              setEditando(true);
            }}
          >
            <Icone nome="lapis" tamanho={18} /> Editar cadastro
          </Botao>
          <Botao tipo={deve ? 'principal' : 'comum'} onClick={() => void navegar(`/rotinas/fiado/${id}`)}>
            <Icone nome="fiado" tamanho={18} /> {deve ? 'Receber fiado' : 'Ver fiado'}
          </Botao>
        </>
      }
    >
      {!c.ativo && (
        <AvisoFixo nivel="info" acao={<Botao onClick={() => void mudarAtivo()}>Reativar</Botao>}>
          Este cliente está inativo.
        </AvisoFixo>
      )}
      <Numeros
        itens={[
          deve ? numeroDeve : numeroComprou,
          { rotulo: 'Crédito na loja', valor: formatarDinheiro(c.creditoCentavos) },
          { rotulo: 'Limite de fiado', valor: c.limiteFiadoCentavos === null ? 'Sem limite' : formatarDinheiro(c.limiteFiadoCentavos) },
          deve ? numeroComprou : numeroDeve,
        ]}
      />
      {c.observacao && <p className="vendas-observacao">Observação: {c.observacao}</p>}
      <Recolhido titulo="Cadastro" resumo={c.ativo ? 'CPF, nascimento, endereço, e-mail e desativar' : 'CPF, nascimento, endereço e e-mail'}>
        {cadastro.length > 0 ? <Dados itens={cadastro} /> : <p className="secundario">Nada preenchido ainda. Use “Editar cadastro”.</p>}
        {c.ativo && (
          <Botao tipo="discreto" className="vendas-cancelar" onClick={() => void mudarAtivo()}>
            Desativar
          </Botao>
        )}
      </Recolhido>
      {assuntos.length > 1 ? <Trocador rotulo="O que mostrar" valor={mostrar} aoMudar={setAssunto} opcoes={assuntos} /> : <h2>Compras</h2>}
      {mostrar === 'parcelas' && (
        <Tabela
          rotulo="Parcelas em aberto"
          linhas={c.parcelas}
          chave={(p) => p.id}
          colunas={[
            {
              titulo: 'Vencimento',
              conteudo: (p) => (
                <>
                  <b>{formatarDia(p.vencimento)}</b> {p.vencimento < hojeNaTela() && <Situacao nivel="erro">Atrasada</Situacao>}
                </>
              ),
            },
            {
              titulo: 'De onde veio',
              conteudo: (p) => (
                <>
                  {p.vendaId ? <Link to={`/vendas/feitas/${p.vendaId}`}>Venda nº {p.vendaId}</Link> : 'Dívida do caderno'}, {p.numero}ª parcela
                </>
              ),
            },
            { titulo: 'Falta pagar', alinhar: 'direita', conteudo: (p) => <b>{formatarDinheiro(p.abertoCentavos)}</b> },
          ]}
        />
      )}
      {mostrar === 'compras' && (
        <Tabela
          rotulo="Compras"
          linhas={c.compras}
          colunas={COLUNAS_VENDA.filter((coluna) => coluna.titulo !== 'Cliente')}
          chave={(v) => v.id}
          aoAbrir={(v) => void navegar(`/vendas/feitas/${v.id}`)}
          vazio={<EstadoVazio titulo="Ainda não comprou nada." />}
        />
      )}
      {mostrar === 'trocas' && <ListaDevolucoes devolucoes={c.devolucoes} />}
      {mostrar === 'credito' && (
        <Tabela
          rotulo="Crédito na loja"
          linhas={c.creditos}
          chave={(k) => k.id}
          colunas={[
            { titulo: 'Data', conteudo: (k) => formatarMomento(k.criadoEm) },
            { titulo: 'Motivo', conteudo: (k) => k.motivo },
            { titulo: 'Valor', alinhar: 'direita', conteudo: (k) => <ValorComSinal centavos={k.valorCentavos} /> },
          ]}
        />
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
